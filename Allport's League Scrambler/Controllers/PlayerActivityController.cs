using System;
using System.ComponentModel.DataAnnotations;
using System.Collections.Generic;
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

[ApiController, Route("api/player-activity")]
public sealed partial class PlayerActivityController : ControllerBase
{
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("{playerId:int}")]
    public async Task<IActionResult> History(int playerId, int? category = null, int? seasonId = null, bool performance = false)
    {
        await using var db = new DataContext();
        if (category.HasValue && category is < 1 or > 3) return BadRequest();
        var events = (await Events(db, playerId, seasonId)).Where(row => !category.HasValue || row.ActivityType == category).ToArray();
        var (items, legacyPickupDates) = await ActivityHistory(db, playerId, events);
        var leagues = items.Where(row => row.ActivityType == 1 && row.Participated).ToArray();
        var seasons = performance ? await PlayerPerformanceReader.Read(db, playerId,
            leagues.Where(row => row.Format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.KingQueenOnly)
                .Select(row => row.Id).ToArray(),
            leagues.Where(row => row.Format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.TeamPlayOnly)
                .Select(row => row.Id).ToArray()) : null;
        var pairs = new Dictionary<int, object>();
        var playedLeagues = new HashSet<int>();
        foreach (var league in items.Where(l => performance && l.Format == LeagueFormat.RotatingPairs && RotatingPairsController.CanView(User, db, l.Id)))
        {
            var (_, season) = await RotatingPairsStore.Read(db, league.Id);
            var pairIds = season.Pairs.Where(p => p.First == playerId || p.Second == playerId ||
                (season.FormerMembers.GetValueOrDefault(p.Id)?.Contains(playerId) ?? false)).Select(p => p.Id)
                .Concat(season.Weeks.SelectMany(w => w.Courts).SelectMany(c => c.Seats)
                    .Where(s => s.First == playerId || s.Second == playerId).Select(s => s.PairId)).ToHashSet();
            var played = RotatingPairsStore.Played(season, playerId);
            if (played > 0) playedLeagues.Add(league.Id);
            var partners = season.Pairs.Where(p => p.First == playerId || p.Second == playerId)
                .ToDictionary(p => p.Id, p => p.First == playerId ? p.Second : p.First);
            var partnerIds = partners.Values.OfType<int>().Distinct().ToArray();
            var names = await db.Players.AsNoTracking().Where(p => partnerIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.FirstName + " " + p.LastName);
            pairs[league.Id] = new { played, season.Settings.Starts, season.Settings.Ends,
                teams = season.Standings().Where(s => pairIds.Contains(s.Id)).Select(s => new {
                    s.Id, s.Name, s.Division, s.DivisionRank, s.Rank, s.Points, s.Games, s.Wins, s.Losses, s.WinPercent, s.Average,
                    Partner = partners.GetValueOrDefault(s.Id) is int partnerId ? names.GetValueOrDefault(partnerId) : null
                }) };
        }
        var activities = items.Select(row => playedLeagues.Contains(row.Id) ? row with { Participated = true } : row);
        return Ok(new { activities, legacyPickupDates, seasons, pairs });
    }

    private static async Task<(ActivityHistoryItem[] Items, int LegacyPickupDates)> ActivityHistory(
        DataContext db, int playerId, Activity[] events)
    {
        var standingsKeys = new[] { "numberOfSubsAllowed", "dropLowest", "subScorePercent", "standingsType" };
        var rankedEventIds = events.Where(row => row.ActivityType is 1 or 2).Select(row => row.Id).ToArray();
        var savedSettings = await db.LeagueSettings.AsNoTracking().Where(row =>
            rankedEventIds.Contains(row.LeagueId) && standingsKeys.Contains(row.SettingName))
            .Select(row => new { row.LeagueId, row.SettingName, row.SettingValue }).ToListAsync();
        var settingsByEvent = savedSettings.ToLookup(row => row.LeagueId);
        var playerTeams = await (from member in db.LeagueTeamPlayer
                                 join team in db.LeagueTeam on member.LeagueTeamId equals team.Id
                                 where member.PlayerId == playerId
                                 select new { team.LeagueID, team.Id }).Distinct().ToListAsync();
        var teamIdsByLeague = playerTeams.ToLookup(team => team.LeagueID, team => team.Id);
        var assigned = await Assignments(db, playerId, events.Select(row => row.Id).ToArray())
            .Select(team => new { team.LeagueID, team.ScrambleNumber, team.DateOfTeam,
                Games = team.KingQueenRoundScores.Count(), Wins = team.KingQueenRoundScores.Count(score => score.RoundWon == true) })
            .ToListAsync();
        var eventIds = events.Select(row => row.Id).ToArray();
        var attendance = await db.Set<PlayerSignIn>().AsNoTracking().Where(row => row.PlayerId == playerId && eventIds.Contains(row.LeagueId))
            .Select(row => new { row.LeagueId, row.DateTime }).ToListAsync();
        var recordedLeagueEvents = await LeagueEvidence(db, playerId).Where(id => eventIds.Contains(id)).ToListAsync();
        var closed = await HistoricalEventReviewController.HasStorage(db)
            ? (await db.HistoricalEventClosures.AsNoTracking().Where(row => eventIds.Contains(row.LeagueId))
                .OrderByDescending(row => row.Id).ToListAsync()).DistinctBy(row => row.LeagueId).ToDictionary(row => row.LeagueId)
            : new Dictionary<int, HistoricalEventClosure>();
        var today = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTimeOffset.UtcNow, "America/New_York").Date;
        var upcomingLeagueIds = (await db.LeagueSchedule.Where(row => eventIds.Contains(row.LeagueId) && row.Date.Date >= today)
            .Select(row => row.LeagueId).Union(db.LeagueScheduleEvent
                .Where(row => eventIds.Contains(row.LeagueId) && row.Date.Date >= today).Select(row => row.LeagueId)).ToListAsync()).ToHashSet();
        var tournamentIds = events.Where(row => row.ActivityType == 2).Select(row => row.Id).ToArray();
        var tournamentDrawDates = (await db.KingQueenTeam.AsNoTracking().Where(team => tournamentIds.Contains(team.LeagueID) &&
            team.ScrambleWithScoresToBeSaved && !db.TournamentRounds.Any(round => round.LeagueId == team.LeagueID &&
                round.ScrambleNumber == team.ScrambleNumber && round.VoidedAtUtc != null))
            .Select(team => new { team.LeagueID, Date = team.DateOfTeam.Date }).Distinct().ToListAsync())
            .ToLookup(team => team.LeagueID, team => DateOnly.FromDateTime(team.Date));
        var fixedTournamentIds = (await db.LeagueTeam.Where(team => tournamentIds.Contains(team.LeagueID))
            .Select(team => team.LeagueID).Distinct().ToListAsync()).ToHashSet();
        var nativeTournaments = events.Where(row => row.OriginalType == 2).Select(row => row.Id).ToArray();
        var configurations = await db.TournamentConfigurations.AsNoTracking().Where(row => nativeTournaments.Contains(row.LeagueId))
            .ToDictionaryAsync(row => row.LeagueId);
        var legacyTournamentIds = (await db.KingQueenTeam.Where(team => nativeTournaments.Contains(team.LeagueID) &&
                team.ScrambleWithScoresToBeSaved && !db.TournamentRounds.Any(round =>
                    round.LeagueId == team.LeagueID && round.ScrambleNumber == team.ScrambleNumber))
            .Select(team => team.LeagueID).Distinct().ToListAsync()).ToHashSet();
        var tournamentRounds = await db.TournamentRounds.AsNoTracking().Where(row =>
            nativeTournaments.Contains(row.LeagueId) && row.VoidedAtUtc == null).ToListAsync();
        var tournamentTeams = await db.KingQueenTeam.AsNoTracking().Where(team => nativeTournaments.Contains(team.LeagueID) &&
            db.TournamentRounds.Any(round => round.LeagueId == team.LeagueID && round.ScrambleNumber == team.ScrambleNumber &&
                round.VoidedAtUtc == null))
            .Select(team => new { team.LeagueID, team.ScrambleNumber,
                Games = team.KingQueenRoundScores.Count(),
                FirstGame = team.KingQueenRoundScores.Min(score => (int?)score.RoundId),
                LastGame = team.KingQueenRoundScores.Max(score => (int?)score.RoundId),
                DistinctGames = team.KingQueenRoundScores.Select(score => score.RoundId).Distinct().Count() }).ToListAsync();
        var teamsByRound = tournamentTeams.ToLookup(team => (team.LeagueID, team.ScrambleNumber));
        var roundsByEvent = tournamentRounds.ToLookup(round => round.LeagueId);
        string TournamentStatus(int eventId, TournamentConfiguration config)
        {
            var rounds = roundsByEvent[eventId].ToArray();
            if (config == null && rounds.Length == 0) return null;
            var completed = rounds.Count(round =>
            {
                var teams = teamsByRound[(round.LeagueId, round.ScrambleNumber)].ToArray();
                return teams.Length >= 2 && teams.Length % 2 == 0 && teams.All(team =>
                    team.Games == round.GamesPerMatchup && team.FirstGame == 1 &&
                    team.LastGame == round.GamesPerMatchup && team.DistinctGames == round.GamesPerMatchup);
            });
            var planned = config?.RoundSettingsJson == null ? 0 : TournamentsController.DecodeSettings(config).NumberOfRounds;
            var status = TournamentMatchupResults.TournamentStatus(planned, rounds.Length, completed, config?.WorkflowStep ?? 1);
            if (status == "Completed" && (legacyTournamentIds.Contains(eventId) ||
                !rounds.Select(round => round.RoundNumber).ToHashSet().SetEquals(Enumerable.Range(1, planned))))
                return "Review required";
            return status;
        }
        var byEvent = assigned.ToLookup(row => row.LeagueID);
        var checkIns = attendance.ToLookup(row => row.LeagueId);
        var items = events.Select(row =>
        {
            var teams = byEvent[row.Id];
            var config = configurations.GetValueOrDefault(row.Id);
            var configured = config?.EventDate ?? default;
            var checkedIn = configured != default
                ? checkIns[row.Id].Any(entry => DateOnly.FromDateTime(entry.DateTime) == configured)
                : checkIns.Contains(row.Id);
            var firstTeamDate = teams.Select(team => (DateOnly?)DateOnly.FromDateTime(team.DateOfTeam)).Min();
            var closure = !row.IsActive ? closed.GetValueOrDefault(row.Id) : null;
            var scheduled = upcomingLeagueIds.Contains(row.Id);
            var leagueStatus = row.IsActive ? "Current" : scheduled ? "Scheduled" : closure?.Status ?? "Ended";
            var dates = tournamentDrawDates[row.Id].Order().ToArray();
            var dateConflict = configured != default && dates.Any(date => date != configured);
            var tournamentStatus = row.ActivityType == 2 ? TournamentStatus(row.Id, config) : null;
            if (row.ActivityType == 2 && tournamentStatus != "Completed" && !row.IsActive)
                tournamentStatus = "Ended";
            if (dateConflict) tournamentStatus = "Review required";
            return new ActivityHistoryItem(row.Id, row.Name, row.ActivityType, row.IsActive, row.Format, row.IsSub, row.Registered,
                Legacy: row.OriginalType == 1 && row.ActivityType != 1,
                Participated: teams.Any() || checkedIn || (row.ActivityType == 1 && recordedLeagueEvents.Contains(row.Id)),
                Assigned: teams.Any(), CheckedIn: checkedIn,
                StandingsSettings: standingsKeys.ToDictionary(key => key, key => settingsByEvent[row.Id]
                    .FirstOrDefault(setting => setting.SettingName == key)?.SettingValue ?? LoginController.GetDefaultSettingValue(key)),
                LeagueStatus: leagueStatus, KingQueenFinal: !scheduled && closure?.KingQueenFinal == true,
                TournamentStatus: tournamentStatus, HasFixedTeams: fixedTournamentIds.Contains(row.Id),
                TeamIds: teamIdsByLeague[row.Id].ToArray(),
                Date: configured == default && dates.Length == 1 ? dates[0] : configured == default ? firstTeamDate : configured,
                DateConflict: dateConflict, RecordedDate: dates.Length == 1 ? (DateOnly?)dates[0] : null,
                Scrambles: teams.Select(team => team.ScrambleNumber).Distinct().Count(),
                ScoredRounds: teams.Sum(team => team.Games), RoundWins: teams.Sum(team => team.Wins));
        }).ToArray();
        // A recurring legacy pickup event is shown once, with a separate count of verified dates.
        var pickupIds = items.Where(row => row.ActivityType == 3).Select(row => row.Id).ToHashSet();
        var legacyPickupDates = assigned.Where(row => pickupIds.Contains(row.LeagueID))
            .Select(row => (row.LeagueID, row.DateOfTeam.Date))
            .Concat(attendance.Where(row => pickupIds.Contains(row.LeagueId)).Select(row => (row.LeagueId, row.DateTime.Date)))
            .Distinct().Count();
        return (items, legacyPickupDates);
    }

    private sealed record ActivityHistoryItem(int Id, string Name, int ActivityType, bool IsActive, LeagueFormat Format,
        bool IsSub, bool Registered, bool Legacy, bool Participated, bool Assigned, bool CheckedIn,
        Dictionary<string, string> StandingsSettings, string LeagueStatus, bool KingQueenFinal, string TournamentStatus,
        bool HasFixedTeams, int[] TeamIds, DateOnly? Date, bool DateConflict, DateOnly? RecordedDate,
        int Scrambles, int ScoredRounds, int RoundWins);

    [Authorize, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("mine/past-leagues")]
    public async Task<IActionResult> MyPastLeagues()
    {
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        var playerIds = await db.UsersPlayer.Where(link => link.UserId == account).Select(link => link.PlayerId).Distinct().ToListAsync();
        var today = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTimeOffset.UtcNow, "America/New_York").Date;
        var past = new Dictionary<int, Activity>();
        foreach (var playerId in playerIds)
            foreach (var entry in await Events(db, playerId))
                if (entry.ActivityType == 1 && !entry.IsActive) past.TryAdd(entry.Id, entry);
        var ids = past.Keys.ToArray();
        var scheduled = (await db.LeagueSchedule.Where(row => ids.Contains(row.LeagueId) && row.Date.Date >= today)
            .Select(row => row.LeagueId).Union(db.LeagueScheduleEvent.Where(row => ids.Contains(row.LeagueId) && row.Date.Date >= today)
                .Select(row => row.LeagueId)).ToListAsync()).ToHashSet();
        return Ok(past.Values.Where(entry => !scheduled.Contains(entry.Id)).OrderBy(entry => entry.Name)
            .Select(entry => new { entry.Id, LeagueName = entry.Name, EventTypeId = 1, entry.Format, entry.IsActive }));
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("{playerId:int}/events/{eventId:int}")]
    public async Task<IActionResult> Results(int playerId, int eventId)
    {
        await using var db = new DataContext();
        var activity = (await Events(db, playerId, eventId)).SingleOrDefault();
        if (activity == null || activity.ActivityType == 1) return NotFound();
        if (activity.ActivityType == 2) return await TournamentResults(db, playerId, activity);
        var teams = await Assignments(db, playerId, new[] { eventId }).OrderByDescending(team => team.DateOfTeam)
            .ThenBy(team => team.Id).Select(team => new {
                team.DateOfTeam, team.ScrambleNumber,
                Players = team.KingQueenPlayers.OrderBy(player => player.Id).Select(player => player.Player.FirstName + " " + player.Player.LastName),
                Scores = team.KingQueenRoundScores.OrderBy(score => score.RoundId).Select(score => new { score.RoundId, score.RoundScore, score.RoundWon })
            }).ToListAsync();
        return Ok(new { activity.Name, activity.ActivityType, teams });
    }

    private async Task<Activity[]> Events(DataContext db, int playerId, int? eventId = null)
    {
        LeagueAccess.TryGetAccountId(User, out var account);
        var roster = db.PlayersLeagues.AsNoTracking().Where(row => row.PlayerID == playerId);
        var eventIds = roster.Select(row => row.LeagueID)
            .Union(db.KingQueenTeam.Where(row => row.ScrambleWithScoresToBeSaved &&
                row.KingQueenPlayers.Any(player => player.PlayerId == playerId)).Select(row => row.LeagueID))
            .Union(db.Set<PlayerSignIn>().Where(row => row.PlayerId == playerId).Select(row => row.LeagueId))
            .Union(LeagueEvidence(db, playerId));
        var hasClassifications = await HasClassifications(db);
        var activeClassifications = hasClassifications
            ? await db.HistoricalActivityClassifications.AsNoTracking().Where(entry => eventIds.Contains(entry.LeagueId))
                .GroupBy(entry => new { entry.LeagueId, entry.OriginalType })
                .Select(group => new { group.Key.LeagueId, group.Key.OriginalType,
                    Type = group.OrderByDescending(entry => entry.Id).Select(entry => entry.ActivityType).First() })
                .ToDictionaryAsync(entry => (entry.LeagueId, entry.OriginalType), entry => entry.Type)
            : new Dictionary<(int, int), int>();
        var candidates = await db.Leagues.AsNoTracking().Where(row => eventIds.Contains(row.ID) &&
                (!eventId.HasValue || row.ID == eventId.Value))
            .OrderByDescending(row => row.IsActive).ThenBy(row => row.LeagueName).Select(row => new {
                row.ID, row.LeagueName, row.EventTypeId, row.IsActive, row.Format,
                Registration = roster.Any(member => member.LeagueID == row.ID),
                IsSub = roster.Any(member => member.LeagueID == row.ID && member.IsSub == true),
                Member = db.PlayersLeagues.Any(member => member.LeagueID == row.ID &&
                    db.UsersPlayer.Any(link => link.UserId == account && link.PlayerId == member.PlayerID))
            }).ToListAsync();

        return candidates.Where(row => row.EventTypeId != 2 || row.Member || LeagueAccess.CanManage(User, db, row.ID))
            .Select(row => new Activity(row.ID, row.LeagueName, row.EventTypeId, activeClassifications.GetValueOrDefault((row.ID, row.EventTypeId), row.EventTypeId),
                row.IsActive, row.Format, row.IsSub, row.Registration)).ToArray();
    }

    internal static Task<int> ClassificationSchema(DataContext db) => db.Database.SqlQueryRaw<int>(
        "SELECT CASE WHEN OBJECT_ID(N'dbo.HistoricalActivityClassification', N'U') IS NULL THEN 0 ELSE 1 END AS [Value]").SingleAsync();

    internal static async Task<bool> HasClassifications(DataContext db) => await ClassificationSchema(db) != 0;

    internal static IQueryable<int> LeagueEvidence(DataContext db, int playerId)
    {
        var fixedTeams = from membership in db.LeagueTeamPlayer.AsNoTracking()
                         join team in db.LeagueTeam.AsNoTracking() on membership.LeagueTeamId equals team.Id
                         where membership.PlayerId == playerId
                         select team.LeagueID;
        var finalizedLadder = from slot in db.LadderWeekSlots.AsNoTracking()
                              join week in db.LadderWeeks.AsNoTracking() on slot.WeekId equals week.Id
                              where slot.PlayingPlayerId == playerId && slot.Court > 0 && week.FinalizedUtc != null
                              select week.LeagueId;
        return fixedTeams.Union(finalizedLadder);
    }

    private static IQueryable<KingQueenTeam> Assignments(DataContext db, int playerId, int[] events) =>
        db.KingQueenTeam.AsNoTracking().Where(team => events.Contains(team.LeagueID) &&
            team.ScrambleWithScoresToBeSaved && team.KingQueenPlayers.Any(player => player.PlayerId == playerId) &&
            !db.TournamentRounds.Any(round => round.LeagueId == team.LeagueID && round.ScrambleNumber == team.ScrambleNumber &&
                round.VoidedAtUtc != null));

    [Authorize(Roles = "Admin,Manager"), HttpGet("classifications")]
    public async Task<IActionResult> Classifications()
    {
        await using var db = new DataContext();
        if (!await HasClassifications(db)) return StatusCode(503, new { message = "Legacy classification storage is unavailable." });
        var events = await db.Leagues.AsNoTracking().Where(row => row.EventTypeId == 1).OrderBy(row => row.LeagueName)
            .Select(row => new { row.ID, row.LeagueName, row.EventTypeId,
                Latest = db.HistoricalActivityClassifications.Where(entry => entry.LeagueId == row.ID && entry.OriginalType == row.EventTypeId)
                    .OrderByDescending(entry => entry.Id).FirstOrDefault(),
                Fixtures = db.LeagueSchedule.Count(game => game.LeagueId == row.ID),
                HasTournamentSetup = db.TournamentConfigurations.Any(entry => entry.LeagueId == row.ID) }).ToListAsync();
        return Ok(events.Where(row => LeagueAccess.CanManage(User, db, row.ID)));
    }

    public sealed record ClassificationChange(int ActivityType, int? ExpectedRevision, [Required, StringLength(400)] string Reason);

    [Authorize(Roles = "Admin,Manager"), SameOrigin, HttpPost("classifications/{eventId:int}")]
    public async Task<IActionResult> Classify(int eventId, ClassificationChange change)
    {
        if (change.ActivityType is < 1 or > 3 || string.IsNullOrWhiteSpace(change.Reason)) return BadRequest();
        await using var db = new DataContext();
        if (!LeagueAccess.TryGetAccountId(User, out var account) || !LeagueAccess.CanManage(User, db, eventId)) return Forbid();
        if (!await HasClassifications(db)) return StatusCode(503, new { message = "Legacy classification storage is unavailable." });
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var activity = await db.Leagues.SingleOrDefaultAsync(row => row.ID == eventId && row.EventTypeId == 1);
        if (activity == null) return NotFound();
        var previous = await db.HistoricalActivityClassifications.Where(row => row.LeagueId == eventId && row.OriginalType == activity.EventTypeId)
            .OrderByDescending(row => row.Id).FirstOrDefaultAsync();
        if (previous?.Id != change.ExpectedRevision) return Conflict(new { message = "Classification changed. Reload and review it again." });
        if ((previous?.ActivityType ?? activity.EventTypeId) == change.ActivityType) return NoContent();
        db.HistoricalActivityClassifications.Add(new HistoricalActivityClassification {
            LeagueId = eventId, OriginalType = activity.EventTypeId, ActivityType = change.ActivityType,
            Reason = change.Reason.Trim(), ChangedBy = "account:" + account, ChangedUtc = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return NoContent();
    }

    private sealed record Activity(int Id, string Name, int OriginalType, int ActivityType, bool IsActive,
        LeagueFormat Format, bool IsSub, bool Registered);
}
