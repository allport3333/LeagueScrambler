using System;
using System.Collections.Generic;
using System.Data;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Hubs;
using Microsoft.Extensions.Logging;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers
{
    public partial class LeagueNightWorkflowController
    {
        private const string KingQueen = "kq";
        private const string KingQueenUrl = "/api/leagues/{leagueId:int}/night-workflows/kq";

        public record KingQueenAttendanceEdit(int[] Expected, int[] SignIn, int[] SignOut);
        public record KingQueenProgress(Guid? Version, int Step, string Configuration, bool Complete, KingQueenAttendanceEdit Attendance);
        public record NightRoster(int[] Selected, int[] ReviewedAttendance);
        public record KingQueenDraw(Guid RequestId, Guid Version, int ExpectedRounds, int[][] Teams, int[] Byes,
            int[] AvoidScrambles, bool AllowRepeats, bool FromManagement = false, KingQueenDrawPriorities Priorities = null,
            int[][] OriginalTeams = null);

        [HttpGet(KingQueenUrl)]
        public IActionResult GetKingQueen(int leagueId)
        {
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            return Ok(db.LeagueNightWorkflows.AsNoTracking().Where(row => row.LeagueId == leagueId && row.Activity == KingQueen)
                .OrderByDescending(row => row.Date).ToList());
        }

        [HttpGet(KingQueenUrl + "/{date}/scrambles")]
        public IActionResult GetKingQueenScrambles(int leagueId, string date)
        {
            if (!TryNightDate(date, out var day)) return BadRequest();
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            return Ok(KingQueenScrambles(db, leagueId, day));
        }

        [HttpPut(KingQueenUrl + "/{date}")]
        [SameOrigin]
        public async Task<IActionResult> SaveKingQueen(int leagueId, string date, KingQueenProgress progress,
            [FromServices] LeagueAttendanceNotifications notifications, [FromServices] ILogger<LeagueNightWorkflowController> logger)
        {
            if (!TryNightDate(date, out var day) || progress == null || progress.Step < 1 || progress.Step > 9 ||
                progress.Configuration?.Length > 50000) return BadRequest();
            if (!ReadNightCourtLimit(progress.Configuration, out _))
                return BadRequest(new { message = "Maximum courts must be a whole number from 1 to 20." });
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            LockKingQueen(db, leagueId);
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            var night = db.LeagueNightWorkflows.Find(leagueId, KingQueen, day);
            if (night?.Version != progress.Version) return Conflict(new { message = "This night changed. Reload before continuing." });
            if (night?.CompletedUtc != null)
                return progress.Attendance == null ? Ok(night) : Conflict(new { message = "Attendance for a completed King Queen night is protected." });

            var attendanceChanged = progress.Attendance != null;
            if (!TryReadNightRoster(progress.Configuration, out var roster))
                return BadRequest(new { message = "Review the draw roster before saving." });
            if (attendanceChanged || progress.Step is 6 or 7 && roster?.ReviewedAttendance != null)
            {
                await AttendanceSerialization.Acquire(db, leagueId, day);
                var records = NightAttendance(db, leagueId, day).ToList();
                var actual = records.Select(row => row.PlayerId).ToHashSet();
                if (progress.Attendance is { } edit)
                {
                    if (night == null || night.Step < 5 || progress.Step < 5 || !ValidAttendanceEdit(edit, actual))
                        return Conflict(new { message = "Attendance changed. Use Refresh Attendance in Step 5, then try saving again." });
                    var changes = edit.SignIn.Concat(edit.SignOut).ToArray();
                    if (db.PlayersLeagues.Where(row => row.LeagueID == leagueId && changes.Contains(row.PlayerID))
                        .Select(row => row.PlayerID).Distinct().Count() != changes.Length)
                        return BadRequest(new { message = "Every attendance change must concern a registered league player." });
                    var now = await LeagueAttendanceAvailability.LocalNow(db, leagueId, DateTime.UtcNow);
                    var availability = await LeagueAttendanceAvailability.ForDate(db, leagueId, now, day, true);
                    if (availability.Locked || records.Any(row => row.LockedSignIn && edit.SignOut.Contains(row.PlayerId)))
                        return StatusCode(423, new { message = "Attendance is locked for this night. Use the Sign In Sheet to review its availability." });

                    db.PlayerSignIn.RemoveRange(records.Where(row => edit.SignOut.Contains(row.PlayerId)));
                    db.PlayerSignIn.AddRange(edit.SignIn.Select(id => new PlayerSignIn
                        { LeagueId = leagueId, PlayerId = id, DateTime = day.Add(now.TimeOfDay) }));
                    actual.ExceptWith(edit.SignOut);
                    actual.UnionWith(edit.SignIn);
                }
                if (!IsReviewedNightRoster(roster, actual))
                    return Conflict(new { message = "Attendance changed. Refresh Attendance in Step 5 before continuing." });
            }
            else if (progress.Step is 6 or 7)
                return Conflict(new { message = "Review attendance in Step 5 before continuing." });
            if (progress.Complete)
            {
                var scrambles = KingQueenScrambles(db, leagueId, day);
                if (scrambles.Count == 0 || scrambles.Any(row => row.ExpectedGames == 0 || row.ScoredGames != row.ExpectedGames))
                    return Conflict(new { message = "Save scores for all planned rounds before completing the night." });
            }
            if (night == null)
            {
                night = new LeagueNightWorkflow { LeagueId = leagueId, Activity = KingQueen, Date = day };
                db.LeagueNightWorkflows.Add(night);
            }
            night.Step = progress.Complete ? 9 : progress.Step;
            night.Version = Guid.NewGuid();
            night.Configuration = progress.Configuration;
            if (progress.Complete) night.CompletedUtc = DateTimeOffset.UtcNow;
            db.SaveChanges();
            transaction.Commit();
            if (attendanceChanged)
            {
                logger.LogInformation("Organizer {Organizer} changed attendance for league {LeagueId} on {Date}: signed in {SignIn}, signed out {SignOut}",
                    User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, leagueId, day,
                    string.Join(",", progress.Attendance.SignIn), string.Join(",", progress.Attendance.SignOut));
                await notifications.Changed(leagueId, day);
            }
            return Ok(night);
        }

        [HttpGet(KingQueenUrl + "/{date}/roster")]
        public async Task<IActionResult> CheckKingQueenRoster(int leagueId, string date, Guid version)
        {
            if (!TryNightDate(date, out var day)) return BadRequest();
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            LockKingQueen(db, leagueId);
            await AttendanceSerialization.Acquire(db, leagueId, day);
            var night = db.LeagueNightWorkflows.Find(leagueId, KingQueen, day);
            if (night?.Version != version || night.CompletedUtc != null ||
                !TryReadNightRoster(night.Configuration, out var roster) ||
                !IsReviewedNightRoster(roster, NightAttendance(db, leagueId, day).Select(row => row.PlayerId).ToHashSet()))
                return Conflict(new { message = "The saved draw or attendance changed. Refresh Attendance in Step 5 and save before generating." });
            transaction.Commit();
            return NoContent();
        }

        [HttpPost(KingQueenUrl + "/{date}/scrambles")]
        [SameOrigin]
        public async Task<IActionResult> SaveKingQueenDraw(int leagueId, string date, KingQueenDraw draw)
        {
            if (!TryNightDate(date, out var day) || draw == null || draw.RequestId == Guid.Empty ||
                draw.ExpectedRounds < 1 || draw.ExpectedRounds > 10 || draw.Teams == null ||
                draw.Teams.Length < 2 || draw.Teams.Length % 2 != 0 || draw.Teams.Length > 40 ||
                draw.Teams.Any(team => team == null || team.Length < 2 || team.Length > 10))
                return BadRequest(new { message = "Supply a full draw with paired teams and one to ten rounds." });
            var byes = draw.Byes ?? Array.Empty<int>();
            var original = draw.OriginalTeams ?? draw.Teams;
            if (draw.OriginalTeams != null && (draw.Priorities == null || original.Length != draw.Teams.Length ||
                original.Any(t=>t == null || t.Length < 2 || t.Length > 10) ||
                !original.SelectMany(t=>t).Order().SequenceEqual(draw.Teams.SelectMany(t=>t).Order())))
                return BadRequest("Edited teams must preserve the generated participants.");
            if (draw.Priorities != null && !draw.Priorities.Valid(original, byes))
                return BadRequest("Generation priorities do not match this draw.");
            var participants = draw.Teams.SelectMany(team => team).Concat(byes).ToArray();
            if (participants.Length > 400 || participants.Distinct().Count() != participants.Length)
                return BadRequest(new { message = "A player can occupy only one team or bye position." });

            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            LockKingQueen(db, leagueId);
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            var duplicate = db.LeagueNightScrambles.Find(leagueId, KingQueen, day, draw.RequestId);
            if (duplicate != null)
            {
                if (!db.KingQueenTeam.Any(team => team.LeagueID == leagueId && team.ScrambleNumber == duplicate.ScrambleNumber && team.ScrambleWithScoresToBeSaved))
                    return Conflict(new { message = "This draw was removed. Generate a new scramble." });
                return Ok(DrawResponse(db, leagueId, duplicate.ScrambleNumber, duplicate.VersionAfterSave));
            }
            var night = db.LeagueNightWorkflows.Find(leagueId, KingQueen, day);
            if (night == null || night.Version != draw.Version || night.CompletedUtc != null)
                return Conflict(new { message = "The nightly record changed or is complete. Reload before saving a draw." });
            if (db.PlayersLeagues.Where(row => row.LeagueID == leagueId && participants.Contains(row.PlayerID))
                .Select(row => row.PlayerID).Distinct().Count() != participants.Length)
                return BadRequest(new { message = "Every participant must belong to this league." });

            await AttendanceSerialization.Acquire(db, leagueId, day);
            if (!TryReadNightRoster(night.Configuration, out var roster) ||
                !IsReviewedNightRoster(roster, NightAttendance(db, leagueId, day).Select(row => row.PlayerId).ToHashSet()))
                return Conflict(new { message = "Attendance changed. Refresh Attendance in Step 5 and save before generating another draw." });

            if (!ReadNightCourtLimit(night.Configuration, out var limit) || limit is not int maximumCourts)
                return Conflict(new { message = "Save a valid maximum court count in Team Configuration before saving a draw." });
            if (draw.Teams.Length / 2 > maximumCourts)
                return BadRequest(new { message = $"{draw.Teams.Length} teams require {draw.Teams.Length / 2} courts. Only {maximumCourts} courts are available." });

            if (!MatchesTeamConfiguration(night.Configuration, draw.Teams))
                return BadRequest(new { message = "The teams do not match the saved team count or maximum size. Review Team Configuration and generate again." });

            var numbers = (draw.AvoidScrambles ?? Array.Empty<int>()).Distinct().ToArray();
            if (!MatchesReviewedSettings(night.Configuration, participants, byes, numbers, draw.AllowRepeats))
                return Conflict(new { message = "The draw differs from the saved participants, bye rules, or history options. Review and save those settings before generating again." });
            if (numbers.Length > 150) return BadRequest(new { message = "Select no more than 150 prior scrambles." });
            if (numbers.Length != 0)
            {
                var history = db.KingQueenTeam.Where(team => team.LeagueID == leagueId &&
                    team.ScrambleWithScoresToBeSaved && numbers.Contains(team.ScrambleNumber))
                    .Select(team => new { team.ScrambleNumber, Players = team.KingQueenPlayers.Select(player => player.PlayerId).ToList() }).ToList();
                if (numbers.Except(history.Where(team => team.Players.Count > 0).Select(team => team.ScrambleNumber)).Any())
                    return BadRequest(new { message = "Selected history must contain saved teams from this league." });
                if (!draw.AllowRepeats && draw.Teams.Any(team => history.Any(prior => prior.Players.Intersect(team).Skip(1).Any())))
                    return BadRequest(new { message = "The proposed draw repeats a prohibited teammate pairing." });
            }

            var number = (db.KingQueenTeam.Where(team => team.LeagueID == leagueId).Max(team => (int?)team.ScrambleNumber) ?? 0) + 1;
            var savedTeamIds = new List<int>();
            foreach (var teamRoster in draw.Teams)
            {
                var saved = db.KingQueenTeam.Add(new KingQueenTeam {
                    LeagueID = leagueId, DateOfTeam = day, ScrambleNumber = number, ScrambleWithScoresToBeSaved = true,
                    KingQueenPlayers = teamRoster.Select(playerId => new KingQueenPlayer { PlayerId = playerId }).ToList()
                });
                // The existing score editor pairs teams by saved ID order.
                db.SaveChanges();
                savedTeamIds.Add(saved.Entity.Id);
            }
            draw.Priorities?.Record(db, leagueId, day, number, savedTeamIds, original);
            var byeRound = new ByeRounds { LeagueID = leagueId, DateOfRound = day, ScrambleNumber = number };
            db.ByeRounds.Add(byeRound);
            db.SaveChanges();
            db.ByePlayer.AddRange(byes.Select(id => new ByePlayer { ByeRoundId = byeRound.Id, PlayerId = id }));
            if (draw.FromManagement) night.Step = Math.Max(night.Step, 8);
            night.Version = Guid.NewGuid();
            db.LeagueNightScrambles.Add(new LeagueNightScramble {
                LeagueId = leagueId, Activity = KingQueen, Date = day, RequestId = draw.RequestId,
                ScrambleNumber = number, ExpectedRounds = draw.ExpectedRounds, VersionAfterSave = night.Version
            });
            db.SaveChanges();
            transaction.Commit();
            return Ok(DrawResponse(db, leagueId, number, night.Version));
        }

        [HttpDelete(KingQueenUrl + "/{date}/scrambles/{scrambleNumber:int}")]
        [SameOrigin]
        public IActionResult RemoveKingQueenDraw(int leagueId, string date, int scrambleNumber, Guid version,
            [FromServices] ILogger<LeagueNightWorkflowController> logger)
        {
            if (!TryNightDate(date, out var day) || scrambleNumber <= 0 || version == Guid.Empty) return BadRequest();
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            LockKingQueen(db, leagueId);
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            var night = db.LeagueNightWorkflows.Find(leagueId, KingQueen, day);
            if (night == null || !db.LeagueNightScrambles.Any(link => link.LeagueId == leagueId && link.Activity == KingQueen &&
                link.Date == day && link.ScrambleNumber == scrambleNumber)) return NotFound();
            if (night.CompletedUtc != null) return Conflict(new { message = "A completed night’s scrambles are protected." });
            if (night.Version != version) return Conflict(new { message = "This night changed. Reload it before removing the scramble." });
            var teams = db.KingQueenTeam.Where(team => team.LeagueID == leagueId && team.ScrambleNumber == scrambleNumber).ToList();
            if (teams.Count == 0 || teams.Any(team => !team.ScrambleWithScoresToBeSaved))
                return Conflict(new { message = "This scramble is no longer available for removal." });
            var ids = teams.Select(team => team.Id).ToArray();
            if (db.KingQueenRoundScores.Any(score => ids.Contains(score.KingQueenTeamId)))
                return Conflict(new { message = "This scramble has saved round scores and cannot be removed for a redraw." });

            // Keep the nightly link as a permanent record and to keep legacy draft finalization away from these teams.
            var remaining = KingQueenScrambles(db, leagueId, day).Where(draw => draw.ScrambleNumber != scrambleNumber).ToList();
            foreach (var team in teams) team.ScrambleWithScoresToBeSaved = false;
            night.Step = 7;
            night.Version = Guid.NewGuid();
            if (night.Configuration != null && JsonNode.Parse(night.Configuration) is JsonObject settings)
            {
                if (settings["history"] is JsonArray history)
                    for (var i = history.Count - 1; i >= 0; i--)
                        if (history[i] is JsonValue value && value.TryGetValue<int>(out var number) && number == scrambleNumber)
                            history.RemoveAt(i);
                if (remaining.Count > 0) settings["additionalDrawAfter"] = remaining[^1].ScrambleNumber;
                else settings.Remove("additionalDrawAfter");
                night.Configuration = settings.ToJsonString();
            }
            db.SaveChanges();
            transaction.Commit();
            logger.LogInformation("Organizer {Organizer} removed King Queen scramble {ScrambleNumber} for league {LeagueId} on {Date}",
                User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, scrambleNumber, leagueId, day);
            return Ok(new { Night = night, Scrambles = remaining });
        }

        private static IQueryable<PlayerSignIn> NightAttendance(DataContext db, int leagueId, DateTime date)
        {
            var end = date.AddDays(1);
            return db.PlayerSignIn.Where(row => row.LeagueId == leagueId && row.DateTime >= date && row.DateTime < end);
        }

        private static bool ValidAttendanceEdit(KingQueenAttendanceEdit edit, HashSet<int> actual) =>
            edit.Expected != null && edit.SignIn != null && edit.SignOut != null &&
            edit.SignIn.Length + edit.SignOut.Length is > 0 and <= 400 &&
            actual.SetEquals(edit.Expected) && edit.SignIn.All(id => !actual.Contains(id)) &&
            edit.SignOut.All(actual.Contains) &&
            edit.SignIn.Concat(edit.SignOut).Distinct().Count() == edit.SignIn.Length + edit.SignOut.Length;

        private static bool IsReviewedNightRoster(NightRoster roster, HashSet<int> actual) =>
            roster?.ReviewedAttendance != null && actual.SetEquals(roster.ReviewedAttendance) &&
            roster.Selected.All(actual.Contains);

        private static bool TryReadNightRoster(string configuration, out NightRoster roster)
        {
            roster = null;
            if (string.IsNullOrWhiteSpace(configuration)) return true;
            try
            {
                using var document = JsonDocument.Parse(configuration);
                var settings = document.RootElement;
                var selected = settings.TryGetProperty("players", out var players)
                    ? players.EnumerateArray().Select(player => player.GetProperty("id").GetInt32()).ToArray() : Array.Empty<int>();
                var reviewed = settings.TryGetProperty("reviewedAttendance", out var attendance)
                    ? attendance.EnumerateArray().Select(id => id.GetInt32()).ToArray() : null;
                roster = new NightRoster(selected, reviewed);
                return selected.Distinct().Count() == selected.Length;
            }
            catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
            {
                return false;
            }
        }

        private static bool ReadNightCourtLimit(string configuration, out int? maximumCourts)
        {
            maximumCourts = null;
            if (string.IsNullOrWhiteSpace(configuration)) return true;
            try
            {
                using var document = JsonDocument.Parse(configuration);
                if (document.RootElement.ValueKind != JsonValueKind.Object) return false;
                if (!document.RootElement.TryGetProperty("maximumCourts", out var limit) || limit.ValueKind == JsonValueKind.Null)
                    return true;
                if (limit.ValueKind != JsonValueKind.Number || !limit.TryGetInt32(out var count) || count is < 1 or > 20)
                    return false;
                maximumCourts = count;
                return true;
            }
            catch (JsonException) { return false; }
        }

        private static bool MatchesTeamConfiguration(string configuration, int[][] teams)
        {
            try
            {
                using var document = JsonDocument.Parse(configuration);
                var settings = document.RootElement;
                var playing = teams.Sum(team => team.Length);
                var requested = settings.GetProperty("mode").GetString() switch
                {
                    "count" when settings.GetProperty("count").TryGetInt32(out var count) => count,
                    "size" when settings.GetProperty("size").TryGetInt32(out var size) && size is >= 2 and <= 5
                        => 2 * ((playing + 2 * size - 1) / (2 * size)),
                    _ => 0
                };
                if (requested != teams.Length) return false;
                // Scrambler V2 balances capacities with each larger team holding one extra player.
                return teams.All(team => team.Length >= playing / requested &&
                    team.Length <= (playing + requested - 1) / requested);
            }
            catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
            {
                return false;
            }
        }

        private static bool MatchesReviewedSettings(string configuration, int[] participants, int[] byes, int[] history, bool allowRepeats)
        {
            if (string.IsNullOrWhiteSpace(configuration)) return false;
            try
            {
                using var document = JsonDocument.Parse(configuration);
                var settings = document.RootElement;
                if (settings.TryGetProperty("noByes", out var noByes) &&
                    (noByes.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
                     noByes.ValueKind == JsonValueKind.True && byes.Length != 0)) return false;
                var players = settings.GetProperty("players").EnumerateArray().ToArray();
                if (settings.TryGetProperty("targetPlaying", out var target) && target.ValueKind != JsonValueKind.Null &&
                    target.GetInt32() != participants.Length - byes.Length) return false;
                return participants.ToHashSet().SetEquals(players.Select(player => player.GetProperty("id").GetInt32())) &&
                    byes.ToHashSet().SetEquals(players.Where(player => player.TryGetProperty("bye", out var flag) &&
                        flag.ValueKind == JsonValueKind.True).Select(player => player.GetProperty("id").GetInt32())) &&
                    history.ToHashSet().SetEquals(settings.GetProperty("history").EnumerateArray().Select(number => number.GetInt32())) &&
                    (!allowRepeats || settings.GetProperty("fallback").GetBoolean());
            }
            catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
            {
                return false;
            }
        }

        private static object DrawResponse(DataContext db, int leagueId, int number, Guid? version) => new {
            Version = version,
            ScrambleNumber = number,
            TeamIds = db.KingQueenTeam.Where(team => team.LeagueID == leagueId && team.ScrambleNumber == number)
                .OrderBy(team => team.Id).Select(team => team.Id).ToList()
        };

        private record ScoreProgress(int ScrambleNumber, int ExpectedRounds, int ExpectedGames, int ScoredGames, bool HasScores, int[] PlayerIds);

        private static List<ScoreProgress> KingQueenScrambles(DataContext db, int leagueId, DateTime date)
        {
            var links = db.LeagueNightScrambles.AsNoTracking().Where(row => row.LeagueId == leagueId &&
                row.Activity == KingQueen && row.Date == date).OrderBy(row => row.ScrambleNumber).ToList();
            if (links.Count == 0) return new List<ScoreProgress>();
            var numbers = links.Select(row => row.ScrambleNumber).ToList();
            var teams = db.KingQueenTeam.AsNoTracking().Where(team => team.LeagueID == leagueId &&
                team.ScrambleWithScoresToBeSaved && numbers.Contains(team.ScrambleNumber)).OrderBy(team => team.Id)
                .Select(team => new { team.ScrambleNumber,
                    Players = team.KingQueenPlayers.Select(player => player.PlayerId).ToList(),
                    Rounds = team.KingQueenRoundScores.Select(score => score.RoundId).ToList() }).ToList();
            var groups = teams.ToLookup(team => team.ScrambleNumber);
            return links.Where(link => groups.Contains(link.ScrambleNumber)).Select(link => {
                var group = groups[link.ScrambleNumber].ToList();
                var scored = 0;
                for (var i = 1; i < group.Count; i += 2)
                    scored += Enumerable.Range(1, link.ExpectedRounds).Count(round =>
                        group[i-1].Rounds.Count(value => value == round) == 1 && group[i].Rounds.Count(value => value == round) == 1);
                return new ScoreProgress(link.ScrambleNumber, link.ExpectedRounds, group.Count / 2 * link.ExpectedRounds,
                    scored, group.Any(team => team.Rounds.Count != 0), group.SelectMany(team => team.Players).Distinct().ToArray());
            }).ToList();
        }

        private static bool TryNightDate(string date, out DateTime day) =>
            DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out day) &&
            day.Year >= 1753 && day.Year < 9999;

        private static bool IsKingQueenLeague(DataContext db, int leagueId) =>
            LeagueFormatPolicy.AllowsKingQueen(db, leagueId) && db.Leagues.Any(row => row.ID == leagueId && row.EventTypeId == 1);

        private static void LockKingQueen(DataContext db, int leagueId) => db.Database.ExecuteSqlRaw(
            "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000, 'A King Queen update is in progress.', 1;",
            "LeagueScrambler:KingQueenNight:" + leagueId);
    }
}
