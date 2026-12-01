using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers;

[ApiController, Authorize(Roles = "Admin,Manager"), Route("api/historical-event-review")]
public sealed class HistoricalEventReviewController : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Review()
    {
        await using var db = new DataContext();
        if (!await HasStorage(db)) return StatusCode(503);
        var events = await db.Leagues.AsNoTracking().Where(row => row.EventTypeId == 1 || row.EventTypeId == 2)
            .OrderBy(row => row.LeagueName).ToListAsync();
        var types = await Classifications(db);
        var result = new List<ReviewRow>();
        foreach (var row in events.Where(row => LeagueAccess.CanManage(User, db, row.ID)))
        {
            var type = EffectiveType(row, types);
            if (type is 1 or 2) result.Add(await Inspect(db, row, type));
        }
        return Ok(result);
    }

    public sealed record ClosureInput(string Status, int? ExpectedRevision, bool KingQueenFinal,
        [Required, StringLength(500)] string Reason);

    [SameOrigin, HttpPost("{eventId:int}")]
    public async Task<IActionResult> Close(int eventId, ClosureInput input)
    {
        if (input.Status is not ("Ended" or "Completed") || string.IsNullOrWhiteSpace(input.Reason)) return BadRequest();
        await using var db = new DataContext();
        if (!LeagueAccess.TryGetAccountId(User, out var actor) || !LeagueAccess.CanManage(User, db, eventId)) return Forbid();
        if (!await HasStorage(db)) return StatusCode(503);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var row = await db.Leagues.SingleOrDefaultAsync(row => row.ID == eventId);
        if (row == null) return NotFound();
        var type = EffectiveType(row, await Classifications(db));
        if (type is not (1 or 2)) return BadRequest();
        var review = await Inspect(db, row, type);
        if (!row.IsActive && review.Latest?.Status == input.Status && review.Latest.KingQueenFinal == input.KingQueenFinal)
            return NoContent();
        if (review.Latest?.Id != input.ExpectedRevision)
            return Conflict(new { message = "The review changed. Reload before closing the event." });
        if (review.ProposedStatus == null || (input.Status == "Completed" && !review.CanComplete) ||
            (input.Status == "Ended" && review.CanComplete) || (input.KingQueenFinal && !review.CanVerifyKingQueen))
            return Conflict(new { message = "The saved dates or scoring records do not support that closure." });
        db.HistoricalEventClosures.Add(new HistoricalEventClosure {
            LeagueId = row.ID, WasActive = row.IsActive, Status = input.Status, KingQueenFinal = input.KingQueenFinal,
            Reason = input.Reason.Trim(), ChangedBy = "account:" + actor, ChangedUtc = DateTime.UtcNow
        });
        row.IsActive = false;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return NoContent();
    }

    internal static async Task<bool> HasStorage(DataContext db) => await db.Database.SqlQueryRaw<int>(
        "SELECT CASE WHEN OBJECT_ID(N'dbo.HistoricalEventClosure',N'U') IS NULL THEN 0 ELSE 1 END AS [Value]").SingleAsync() == 1;

    private static async Task<HistoricalActivityClassification[]> Classifications(DataContext db) =>
        await PlayerActivityController.HasClassifications(db)
            ? await db.HistoricalActivityClassifications.AsNoTracking().OrderByDescending(row => row.Id).ToArrayAsync()
            : [];

    private static int EffectiveType(LeagueType row, HistoricalActivityClassification[] types) =>
        types.FirstOrDefault(entry => entry.LeagueId == row.ID && entry.OriginalType == row.EventTypeId)?.ActivityType ?? row.EventTypeId;

    private static async Task<ReviewRow> Inspect(DataContext db, LeagueType row, int type)
    {
        var id = row.ID;
        var latest = await db.HistoricalEventClosures.AsNoTracking().Where(item => item.LeagueId == id)
            .OrderByDescending(item => item.Id).FirstOrDefaultAsync();
        var fixtures = await db.LeagueSchedule.AsNoTracking().Where(item => item.LeagueId == id)
            .Select(item => new { item.Date, item.Team1Id, item.Team2Id }).ToListAsync();
        var calendar = await db.LeagueScheduleEvent.AsNoTracking().Where(item => item.LeagueId == id)
            .Select(item => item.Date).ToListAsync();
        var finalizedNights = await db.LeagueNightWorkflows.AsNoTracking().Where(item => item.LeagueId == id && item.CompletedUtc != null)
            .Select(item => new { item.Date, item.Activity }).ToListAsync();
        var teamIds = db.LeagueTeam.Where(team => team.LeagueID == id).Select(team => team.Id);
        var scores = (await db.LeagueTeamScore.AsNoTracking().Where(score => teamIds.Contains(score.LeagueTeamId))
            .Select(score => new { score.Date, score.LeagueTeamId, score.OpponentsLeagueTeamId }).ToListAsync())
            .Select(score => (score.Date.Date, score.LeagueTeamId, score.OpponentsLeagueTeamId)).ToHashSet();
        var paired = fixtures.Count(fixture => scores.Contains((fixture.Date.Date, fixture.Team1Id, fixture.Team2Id)) &&
            scores.Contains((fixture.Date.Date, fixture.Team2Id, fixture.Team1Id)));
        var rounds = await db.TournamentRounds.AsNoTracking().Where(round => round.LeagueId == id).ToListAsync();
        var voided = rounds.Where(round => round.VoidedAtUtc != null).Select(round => round.ScrambleNumber).ToHashSet();
        var saved = (await db.KingQueenTeam.AsNoTracking().Where(team => team.LeagueID == id && team.ScrambleWithScoresToBeSaved)
            .Include(team => team.KingQueenRoundScores).Include(team => team.KingQueenPlayers).AsSplitQuery().ToListAsync()).Where(team => !voided.Contains(team.ScrambleNumber)).ToArray();
        var draws = saved.ToLookup(team => team.ScrambleNumber);
        var drawDates = saved.Select(team => DateOnly.FromDateTime(team.DateOfTeam)).Distinct().Order().ToArray();
        var config = type == 2 ? await db.TournamentConfigurations.AsNoTracking().SingleOrDefaultAsync(item => item.LeagueId == id) : null;
        var configured = config?.EventDate == default(DateOnly) ? null : config?.EventDate;
        var activeRounds = rounds.Where(round => round.VoidedAtUtc == null).ToArray();
        var finishedRounds = activeRounds.Count(round => TournamentMatchupResults.IsComplete(draws[round.ScrambleNumber], round.GamesPerMatchup));
        var expected = config?.RoundSettingsJson == null ? 0 : TournamentsController.DecodeSettings(config).NumberOfRounds;
        var registered = await db.PlayersLeagues.CountAsync(member => member.LeagueID == id);
        var scheduled = fixtures.Select(item => DateOnly.FromDateTime(item.Date))
            .Concat(calendar.Select(DateOnly.FromDateTime)).Concat(configured.HasValue ? [configured.Value] : []).Distinct().ToArray();
        var dates = scheduled.Concat(drawDates).Order().ToArray();
        DateOnly? last = dates.Length == 0 ? null : dates[^1];
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTimeOffset.UtcNow, "America/New_York").DateTime);
        var dateConflict = type == 2 && configured.HasValue && drawDates.Any(date => date != configured.Value);
        var ended = last.HasValue && last.Value < today && !dateConflict;
        var supportsKq = row.Format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.KingQueenOnly;
        var wholeDrawsScored = draws.Count > 0 && draws.All(draw =>
        {
            var games = draw.First().KingQueenRoundScores.Count;
            return games > 0 && draw.All(team => team.KingQueenPlayers.Count > 0) && TournamentMatchupResults.IsComplete(draw, games);
        });
        var teamFinalized = fixtures.Count > 0 && paired == fixtures.Count && fixtures.All(fixture => finalizedNights
            .Any(night => night.Activity == "team" && night.Date.Date == fixture.Date.Date));
        var kingQueenFinalized = supportsKq && wholeDrawsScored && drawDates.All(date =>
            finalizedNights.Any(night => night.Activity == "kq" && DateOnly.FromDateTime(night.Date) == date)) &&
            scheduled.All(date => finalizedNights.Any(night => night.Activity == "kq" && DateOnly.FromDateTime(night.Date) == date));
        var canComplete = ended && (type == 2
            ? !await teamIds.AnyAsync() && expected > 0 && finishedRounds == expected &&
                activeRounds.Select(round => round.RoundNumber).ToHashSet().SetEquals(Enumerable.Range(1, expected)) &&
                saved.All(team => team.KingQueenPlayers.Count > 0 && activeRounds.Any(round => round.ScrambleNumber == team.ScrambleNumber))
            : row.Format switch {
                LeagueFormat.TeamPlayOnly => teamFinalized,
                LeagueFormat.KingQueenOnly => kingQueenFinalized,
                LeagueFormat.TeamPlayAndKingQueen => teamFinalized && kingQueenFinalized,
                _ => false
            });
        var canVerifyKq = ended && type == 1 && supportsKq && wholeDrawsScored;
        var note = dateConflict ? "Configured date differs from saved draws."
            : !last.HasValue ? "No schedule or saved draw date establishes when this event ended."
            : !ended ? "The schedule or saved activity includes today or a future date."
            : null;
        var current = type == 2
            ? TournamentMatchupResults.TournamentStatus(expected, activeRounds.Length, finishedRounds, config?.WorkflowStep ?? 1, row.IsActive)
            : row.IsActive ? "Current" : latest?.Status ?? "Ended";
        return new ReviewRow(id, row.LeagueName, type, current, row.IsActive, configured,
            dates.Length == 0 ? null : dates[0], last, drawDates, registered,
            saved.SelectMany(team => team.KingQueenPlayers).Select(player => player.PlayerId).Distinct().Count(), fixtures.Count, paired,
            saved.Length, saved.Sum(team => team.KingQueenRoundScores.Count), saved.Count(team => team.KingQueenRoundScores.Count == 0),
            activeRounds.Length, finishedRounds, expected, ended ? canComplete ? "Completed" : "Ended" : null,
            canComplete, canVerifyKq, type == 2 && canComplete, note, latest);
    }

    private sealed record ReviewRow(int Id, string Name, int EventType, string CurrentStatus, bool IsActive,
        DateOnly? ConfiguredDate, DateOnly? FirstDate, DateOnly? LastDate, DateOnly[] RecordedDrawDates,
        int Registrations, int SavedParticipants, int Fixtures, int PairedFixtures, int SavedTeams, int Scores, int UnscoredTeams,
        int GuidedRounds, int CompletedRounds, int PlannedRounds, string ProposedStatus, bool CanComplete,
        bool CanVerifyKingQueen, bool CanEstablishFinalPlacement, string Note, HistoricalEventClosure Latest);
}
