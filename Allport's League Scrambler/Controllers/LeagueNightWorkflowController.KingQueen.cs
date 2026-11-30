using System;
using System.Collections.Generic;
using System.Data;
using System.Globalization;
using System.Linq;
using System.Text.Json;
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

        public record KingQueenProgress(Guid? Version, int Step, string Configuration, bool Complete);
        public record KingQueenDraw(Guid RequestId, Guid Version, int ExpectedRounds, int[][] Teams, int[] Byes,
            int[] AvoidScrambles, bool AllowRepeats);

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
        public IActionResult SaveKingQueen(int leagueId, string date, KingQueenProgress progress)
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
            if (night?.CompletedUtc != null) return Ok(night);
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
            return Ok(night);
        }

        [HttpPost(KingQueenUrl + "/{date}/scrambles")]
        [SameOrigin]
        public IActionResult SaveKingQueenDraw(int leagueId, string date, KingQueenDraw draw)
        {
            if (!TryNightDate(date, out var day) || draw == null || draw.RequestId == Guid.Empty ||
                draw.ExpectedRounds < 1 || draw.ExpectedRounds > 10 || draw.Teams == null ||
                draw.Teams.Length < 2 || draw.Teams.Length % 2 != 0 || draw.Teams.Length > 40 ||
                draw.Teams.Any(team => team == null || team.Length == 0 || team.Length > 10))
                return BadRequest(new { message = "Supply a full draw with paired teams and one to ten rounds." });
            var byes = draw.Byes ?? Array.Empty<int>();
            var participants = draw.Teams.SelectMany(team => team).Concat(byes).ToArray();
            if (participants.Length > 400 || participants.Distinct().Count() != participants.Length)
                return BadRequest(new { message = "A player can occupy only one team or bye position." });

            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            LockKingQueen(db, leagueId);
            if (!IsKingQueenLeague(db, leagueId)) return NotFound();
            var duplicate = db.LeagueNightScrambles.Find(leagueId, KingQueen, day, draw.RequestId);
            if (duplicate != null) return Ok(DrawResponse(db, leagueId, duplicate.ScrambleNumber, duplicate.VersionAfterSave));
            var night = db.LeagueNightWorkflows.Find(leagueId, KingQueen, day);
            if (night == null || night.Version != draw.Version || night.CompletedUtc != null)
                return Conflict(new { message = "The nightly record changed or is complete. Reload before saving a draw." });
            if (db.PlayersLeagues.Where(row => row.LeagueID == leagueId && participants.Contains(row.PlayerID))
                .Select(row => row.PlayerID).Distinct().Count() != participants.Length)
                return BadRequest(new { message = "Every participant must belong to this league." });

            if (!ReadNightCourtLimit(night.Configuration, out var limit) || limit is not int maximumCourts)
                return Conflict(new { message = "Save a valid maximum court count in Team Configuration before saving a draw." });
            if (draw.Teams.Length / 2 > maximumCourts)
                return BadRequest(new { message = $"{draw.Teams.Length} teams require {draw.Teams.Length / 2} courts. Only {maximumCourts} courts are available." });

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
            foreach (var roster in draw.Teams)
            {
                db.KingQueenTeam.Add(new KingQueenTeam {
                    LeagueID = leagueId, DateOfTeam = day, ScrambleNumber = number, ScrambleWithScoresToBeSaved = true,
                    KingQueenPlayers = roster.Select(playerId => new KingQueenPlayer { PlayerId = playerId }).ToList()
                });
                // The existing score editor pairs teams by saved ID order.
                db.SaveChanges();
            }
            var byeRound = new ByeRounds { LeagueID = leagueId, DateOfRound = day, ScrambleNumber = number };
            db.ByeRounds.Add(byeRound);
            db.SaveChanges();
            db.ByePlayer.AddRange(byes.Select(id => new ByePlayer { ByeRoundId = byeRound.Id, PlayerId = id }));
            night.Version = Guid.NewGuid();
            db.LeagueNightScrambles.Add(new LeagueNightScramble {
                LeagueId = leagueId, Activity = KingQueen, Date = day, RequestId = draw.RequestId,
                ScrambleNumber = number, ExpectedRounds = draw.ExpectedRounds, VersionAfterSave = night.Version
            });
            db.SaveChanges();
            transaction.Commit();
            return Ok(DrawResponse(db, leagueId, number, night.Version));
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

        private record ScoreProgress(int ScrambleNumber, int ExpectedRounds, int ExpectedGames, int ScoredGames, int[] PlayerIds);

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
            return links.Select(link => {
                var group = teams.Where(team => team.ScrambleNumber == link.ScrambleNumber).ToList();
                var scored = 0;
                for (var i = 1; i < group.Count; i += 2)
                    scored += Enumerable.Range(1, link.ExpectedRounds).Count(round =>
                        group[i-1].Rounds.Count(value => value == round) == 1 && group[i].Rounds.Count(value => value == round) == 1);
                return new ScoreProgress(link.ScrambleNumber, link.ExpectedRounds, group.Count / 2 * link.ExpectedRounds,
                    scored, group.SelectMany(team => team.Players).Distinct().ToArray());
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
