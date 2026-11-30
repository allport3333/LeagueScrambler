using System;
using System.Data;
using System.Globalization;
using System.Linq;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers
{
    [ApiController]
    [Authorize(Policy = "LeagueManagement")]
    [Route("api/leagues/{leagueId:int}/night-workflows/team")]
    public partial class LeagueNightWorkflowController : ControllerBase
    {
        private const string Activity = "team";

        public record Progress(Guid? Version, int Step, bool Complete);

        [HttpGet]
        public IActionResult Get(int leagueId)
        {
            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!IsTeamLeague(db, leagueId)) return NotFound();
            return Ok(db.LeagueNightWorkflows.AsNoTracking().Where(row => row.LeagueId == leagueId && row.Activity == Activity)
                .OrderByDescending(row => row.Date).ToList());
        }

        [HttpPut("{date}")]
        [SameOrigin]
        public IActionResult Save(int leagueId, string date, Progress progress)
        {
            if (progress == null || progress.Step < 1 || progress.Step > 5 ||
                !DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ||
                day.Year < 1753 || day.Year >= 9999)
                return BadRequest(new { message = "Select a valid scheduled night and step." });

            using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            using var transaction = db.Database.BeginTransaction(IsolationLevel.Serializable);
            db.Database.ExecuteSqlRaw(
                "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000, 'Another score or schedule update is in progress.', 1;",
                "LeagueScrambler:MatchupScores:" + leagueId);
            if (!IsTeamLeague(db, leagueId)) return NotFound();

            var end = day.AddDays(1);
            var matches = db.LeagueSchedule.AsNoTracking().Where(row => row.LeagueId == leagueId && row.Date >= day && row.Date < end)
                .Select(row => new { row.Team1Id, row.Team2Id }).ToList();
            if (matches.Count == 0) return Conflict(new { message = "This date no longer has scheduled matchups." });

            var night = db.LeagueNightWorkflows.Find(leagueId, Activity, day);
            if (night?.Version != progress.Version)
                return Conflict(new { message = "Another organizer updated this night. Reload before continuing." });
            if (night?.CompletedUtc != null) return Ok(night);
            if (progress.Complete)
            {
                var duplicatePair = matches.GroupBy(row => (Math.Min(row.Team1Id,row.Team2Id), Math.Max(row.Team1Id,row.Team2Id)))
                    .Any(group => group.Count() > 1);
                if (duplicatePair) return Conflict(new { message = "This schedule repeats a team pairing on the same date. Review the schedule before completing the night." });
                var counts = db.LeagueTeamScore.AsNoTracking().Where(row => row.Date >= day && row.Date < end &&
                    row.LeagueTeam.LeagueID == leagueId && row.OpponentsTeam.LeagueID == leagueId)
                    .GroupBy(row => new { row.LeagueTeamId, row.OpponentsLeagueTeamId })
                    .Select(group => new { group.Key.LeagueTeamId, group.Key.OpponentsLeagueTeamId, Count = group.Count() })
                    .ToDictionary(row => (row.LeagueTeamId,row.OpponentsLeagueTeamId), row => row.Count);
                if (matches.Any(row => !counts.TryGetValue((row.Team1Id,row.Team2Id), out var first) ||
                    !counts.TryGetValue((row.Team2Id,row.Team1Id), out var second) || first != second))
                    return Conflict(new { message = "Every scheduled matchup needs a complete saved score series." });
            }

            if (night == null)
            {
                night = new LeagueNightWorkflow { LeagueId = leagueId, Activity = Activity, Date = day };
                db.LeagueNightWorkflows.Add(night);
            }
            night.Step = progress.Complete ? 5 : progress.Step;
            night.Version = Guid.NewGuid();
            if (progress.Complete) night.CompletedUtc = DateTimeOffset.UtcNow;
            db.SaveChanges();
            transaction.Commit();
            return Ok(night);
        }

        private static bool IsTeamLeague(DataContext db, int leagueId) =>
            LeagueFormatPolicy.AllowsFixedTeams(db, leagueId) &&
            db.Leagues.Any(row => row.ID == leagueId && row.EventTypeId == 1);
    }
}
