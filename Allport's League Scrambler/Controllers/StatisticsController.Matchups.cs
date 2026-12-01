using System;
using System.Data;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers
{
    public partial class StatisticsController
    {
        [HttpGet("GetMatchupScores/{leagueId}")]
        [Authorize(Policy = "LeagueManagement")]
        public IActionResult GetMatchupScores(int leagueId, string date)
        {
            DateTime day;
            if (!TryScoreDate(date, out day)) return BadRequest("Select a valid date (yyyy-MM-dd).");
            using (var context = new DataContext())
            {
                if (!LeagueAccess.CanManage(User, context, leagueId)) return Forbid();
                return Ok(ReadMatchupScores(context, leagueId, day));
            }
        }

        [HttpPost("RecordMatchupScores")]
        [Authorize(Policy = "LeagueManagement")]
        [SameOrigin]
        public IActionResult RecordMatchupScores([FromBody] MatchupScoresDto dto)
        {
            if (!ModelState.IsValid || dto == null) return BadRequest("Enter valid matchup scores.");
            return RecordScoreSeries(new[] { dto }, false);
        }

        [HttpPost("RecordNightMatchupScores")]
        [Authorize(Policy = "LeagueManagement")]
        [SameOrigin]
        public IActionResult RecordNightMatchupScores([FromBody] List<MatchupScoresDto> matchups)
        {
            if (!ModelState.IsValid) return BadRequest("Enter valid matchup scores.");
            return RecordScoreSeries(matchups, true);
        }

        private IActionResult RecordScoreSeries(IReadOnlyList<MatchupScoresDto> matchups, bool scheduledNight)
        {
            if (matchups == null || matchups.Count == 0 || matchups[0] == null
                || !TryScoreDate(matchups[0].Date, out var day))
                return BadRequest("Choose a valid date and at least one matchup.");

            var leagueId = matchups[0].LeagueId;
            var date = matchups[0].Date;
            var pairs = new HashSet<(int, int)>();
            foreach (var dto in matchups)
            {
                var correcting = dto?.Corrections != null;
                if (dto == null || leagueId <= 0 || dto.LeagueId != leagueId || dto.Date != date
                    || dto.Team1Id <= 0 || dto.Team2Id <= 0 || dto.Team1Id == dto.Team2Id
                    || (scheduledNight && !dto.ScheduleId.HasValue)
                    || (correcting
                        ? !scheduledNight || dto.Games != null || dto.Corrections.Count == 0
                            || dto.Corrections.Any(row => row == null || row.Id <= 0 || !row.Score.HasValue || row.Score < 0)
                            || dto.Corrections.Select(row => row.Id).Distinct().Count() != dto.Corrections.Count
                        : dto.Games == null || dto.Games.Count < 1 || dto.Games.Count > 10
                            || dto.Games.Any(g => g == null || !g.Team1Score.HasValue || !g.Team2Score.HasValue
                                || g.Team1Score < 0 || g.Team2Score < 0)))
                    return BadRequest("Choose two different league teams and complete scores for every game (1–10 games).");
                if (!pairs.Add((Math.Min(dto.Team1Id, dto.Team2Id), Math.Max(dto.Team1Id, dto.Team2Id))))
                    return BadRequest("Only one score series per team pair can be saved on the same date.");
            }

            using var context = new DataContext();
            if (!LeagueAccess.CanManage(User, context, leagueId)) return Forbid();
            using var transaction = context.Database.BeginTransaction(IsolationLevel.Serializable);
            context.Database.ExecuteSqlRaw(
                "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000, 'Another score save is in progress. Retry after refreshing.', 1;",
                "LeagueScrambler:MatchupScores:" + leagueId);
            if (!Services.LeagueFormatPolicy.AllowsFixedTeams(context, leagueId))
                return Conflict("This league format does not use fixed team scores.");
            if (scheduledNight && context.LeagueNightWorkflows.Any(w => w.LeagueId == leagueId
                && w.Activity == "team" && w.Date == day && w.CompletedUtc.HasValue))
                return Conflict(new { message = "This league night is complete. Its saved scores were kept." });

            var teamIds = matchups.SelectMany(dto => new[] { dto.Team1Id, dto.Team2Id }).Distinct().ToList();
            var teams = context.LeagueTeam.Where(t => t.LeagueID == leagueId && teamIds.Contains(t.Id)).ToList();
            if (teams.Count != teamIds.Count) return BadRequest("Both teams must belong to the selected league.");

            var teamNames = teams.ToDictionary(team => team.Id, team => team.TeamName);
            var end = day.AddDays(1);
            LeagueAccess.TryGetAccountId(User, out var userId);
            foreach (var dto in matchups)
            {
                var matchupName = teamNames[dto.Team1Id] + " vs " + teamNames[dto.Team2Id];
                if (dto.ScheduleId.HasValue && !context.LeagueSchedule.Any(s => s.Id == dto.ScheduleId.Value
                    && s.LeagueId == leagueId && s.Date >= day && s.Date < end
                    && s.Team1Id == dto.Team1Id && s.Team2Id == dto.Team2Id))
                    return BadRequest(new { message = "The scheduled matchup " + matchupName + " has changed. Reload scores before trying again." });

                var existing = context.LeagueTeamScore.Where(s => s.Date >= day && s.Date < end
                    && ((s.LeagueTeamId == dto.Team1Id && s.OpponentsLeagueTeamId == dto.Team2Id)
                     || (s.LeagueTeamId == dto.Team2Id && s.OpponentsLeagueTeamId == dto.Team1Id)));
                if (dto.Corrections != null)
                {
                    if (userId <= 0) return Forbid();
                    if (context.LeagueSchedule.Count(s => s.LeagueId == leagueId && s.Date >= day && s.Date < end
                        && ((s.Team1Id == dto.Team1Id && s.Team2Id == dto.Team2Id)
                         || (s.Team1Id == dto.Team2Id && s.Team2Id == dto.Team1Id))) != 1)
                        return Conflict(new { message = "This schedule repeats the same team pairing. The saved scores cannot identify a single scheduled matchup." });
                    if (!ApplyScoreCorrections(context, dto, existing.ToList(), userId))
                        return Conflict(new { message = "Saved scores changed for " + matchupName + ". Reload scores before correcting them." });
                    continue;
                }
                if (existing.Any())
                    return Conflict(new { message = "Scores already exist for " + matchupName + ". Reload scores to inspect the saved records." });

                for (int index = 0; index < dto.Games.Count; index++)
                {
                    var game = dto.Games[index];
                    context.LeagueTeamScore.Add(new LeagueTeamScore { LeagueTeamId = dto.Team1Id,
                        OpponentsLeagueTeamId = dto.Team2Id, Date = day, GameNumber = index + 1, TeamScore = game.Team1Score.Value,
                        WonGame = game.Team1Score > game.Team2Score });
                    context.LeagueTeamScore.Add(new LeagueTeamScore { LeagueTeamId = dto.Team2Id,
                        OpponentsLeagueTeamId = dto.Team1Id, Date = day, GameNumber = index + 1, TeamScore = game.Team2Score.Value,
                        WonGame = game.Team2Score > game.Team1Score });
                }
            }
            context.SaveChanges();
            foreach (var team in teams)
            {
                team.TotalWins = context.LeagueTeamScore.Count(s => s.LeagueTeamId == team.Id && s.WonGame);
                team.TotalLosses = context.LeagueTeamScore.Count(s => s.LeagueTeamId == team.Id && !s.WonGame);
            }
            context.SaveChanges();
            var scores = scheduledNight ? ReadMatchupScores(context, leagueId, day) : null;
            transaction.Commit();
            var gamesSaved = matchups.Sum(dto => dto.Games?.Count ?? 0);
            return scheduledNight
                ? Ok(new { scores, matchupsSaved = matchups.Count, gamesSaved })
                : Ok(new { message = "Scores saved and standings updated.", gamesSaved });
        }

        private static bool ApplyScoreCorrections(DataContext context, MatchupScoresDto dto,
            List<LeagueTeamScore> rows, int userId)
        {
            var edits = dto.Corrections.ToDictionary(edit => edit.Id);
            if (rows.Count != edits.Count || rows.Any(row => !edits.TryGetValue(row.Id, out var edit)
                || edit.Version != row.CorrectionVersion)) return false;

            var wins = rows.ToDictionary(row => row.Id, row => row.WonGame);
            foreach (var game in rows.Where(row => row.GameNumber.HasValue).GroupBy(row => row.GameNumber))
            {
                var pair = game.ToArray();
                if (pair.Length != 2 || pair[0].LeagueTeamId == pair[1].LeagueTeamId) return false;
                wins[pair[0].Id] = edits[pair[0].Id].Score.Value > edits[pair[1].Id].Score.Value;
                wins[pair[1].Id] = edits[pair[1].Id].Score.Value > edits[pair[0].Id].Score.Value;
            }

            var now = DateTime.UtcNow;
            foreach (var row in rows)
            {
                var score = edits[row.Id].Score.Value;
                var won = wins[row.Id];
                if (row.TeamScore == score && row.WonGame == won) continue;
                context.LeagueTeamScoreCorrections.Add(new LeagueTeamScoreCorrection {
                    ScheduleId = dto.ScheduleId.Value, ScoreId = row.Id, UserId = userId, CorrectedUtc = now,
                    OriginalScore = row.TeamScore, CorrectedScore = score,
                    OriginalWonGame = row.WonGame, CorrectedWonGame = won
                });
                row.TeamScore = score;
                row.WonGame = won;
                row.CorrectionVersion = Guid.NewGuid();
            }
            return true;
        }

        private static object ReadMatchupScores(DataContext context, int leagueId, DateTime day)
        {
            var end = day.AddDays(1);
            return context.LeagueTeamScore.AsNoTracking()
                .Where(s => s.LeagueTeam.LeagueID == leagueId && s.OpponentsTeam.LeagueID == leagueId
                    && s.Date >= day && s.Date < end).OrderBy(s => s.Id)
                .Select(s => new { s.Id, TeamId = s.LeagueTeamId, OpponentsTeamId = s.OpponentsLeagueTeamId,
                    s.TeamScore, s.WonGame, s.GameNumber, Version = s.CorrectionVersion }).ToList();
        }

        private static bool TryScoreDate(string value, out DateTime day)
        {
            return DateTime.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out day) && day.Year >= 1753 && day.Year < 9999;
        }
    }
}
