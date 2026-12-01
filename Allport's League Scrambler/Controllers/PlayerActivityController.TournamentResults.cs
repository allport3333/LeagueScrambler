using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers;

public sealed partial class PlayerActivityController
{
    private sealed record ResultPlayer(int Id, string Name, bool Top = false);
    private sealed record ResultScore(int? Game, int Points, bool? Won);
    private sealed record ResultTeam(int Id, string Name, ResultPlayer[] Players, ResultScore[] Scores);
    private sealed record FixedScore(int LeagueTeamId, int OpponentId, DateTime Date, int? GameNumber, int Points, bool Won);
    private sealed record ResultMatchup(int? Round, int? Number, DateOnly? Date, ResultTeam First, ResultTeam Second,
        int? WinnerId, string Status, bool Guided);

    private async Task<IActionResult> TournamentResults(DataContext db, int playerId, Activity activity)
    {
        var eventId = activity.Id;
        var (history, _) = await ActivityHistory(db, playerId, new[] { activity });
        var details = history.Single();
        var rounds = await db.TournamentRounds.AsNoTracking().Where(round => round.LeagueId == eventId)
            .OrderBy(round => round.RoundNumber).ToListAsync();
        var voided = rounds.Where(round => round.VoidedAtUtc != null).Select(round => round.ScrambleNumber).ToHashSet();
        var teams = await db.KingQueenTeam.AsNoTracking()
            .Where(team => team.LeagueID == eventId && team.ScrambleWithScoresToBeSaved && !voided.Contains(team.ScrambleNumber))
            .Include(team => team.KingQueenPlayers).ThenInclude(player => player.Player)
            .Include(team => team.KingQueenRoundScores).AsSplitQuery().OrderBy(team => team.Id).ToListAsync();

        var participants = teams.SelectMany(team => team.KingQueenPlayers).Select(player => player.PlayerId).ToHashSet();
        var teamScoresByPlayer = teams.SelectMany(team => team.KingQueenPlayers.Select(player => new
            {
                player.PlayerId, team.Id, GameCount = team.KingQueenRoundScores.Count
            })).Distinct().GroupBy(row => row.PlayerId)
            .ToDictionary(group => group.Key, group => group.Sum(row => row.GameCount));
        var drawHistory = teams.ToDictionary(team => team.Id);
        var teamsByScramble = teams.ToLookup(team => team.ScrambleNumber);
        var matchups = new List<ResultMatchup>();
        var orphanedGuidedRound = false;
        foreach (var round in rounds.Where(round => round.VoidedAtUtc == null))
        {
            var roundTeams = teamsByScramble[round.ScrambleNumber].ToArray();
            if (roundTeams.Length < 2 || roundTeams.Length % 2 != 0 ||
                roundTeams.Select(team => team.DateOfTeam.Date).Distinct().Count() != 1)
            {
                orphanedGuidedRound = true;
                continue;
            }
            var top = TournamentsController.SavedGenerationSettings(round)?.TopPlayerIds?.ToHashSet();
            foreach (var (first, second, number) in TournamentMatchupResults.Pairs(roundTeams))
            {
                var complete = TournamentMatchupResults.IsComplete(new[] { first, second }, round.GamesPerMatchup);
                var winner = complete ? TournamentMatchupResults.WinningTeam(first, second)?.Id : null;
                matchups.Add(new ResultMatchup(round.RoundNumber, number, DateOnly.FromDateTime(first.DateOfTeam),
                    DrawTeam(first, top, "Team " + (number * 2 - 1)), DrawTeam(second, top, "Team " + (number * 2)),
                    winner, complete ? "Completed" : first.KingQueenRoundScores.Count + second.KingQueenRoundScores.Count > 0
                        ? "Partially scored" : "Unplayed", true));
                drawHistory.Remove(first.Id);
                drawHistory.Remove(second.Id);
            }
        }
        var guidedNumbers = rounds.Where(round => round.VoidedAtUtc == null).Select(round => round.ScrambleNumber).ToArray();
        var legacyScoreCount = drawHistory.Values.Sum(team => team.KingQueenRoundScores.Count);
        var historicalDraws = new List<object>();
        var unpairedReasons = new Dictionary<int, string>();
        if (!details.HasFixedTeams && activity.Format is LeagueFormat.KingQueenOnly or LeagueFormat.TeamPlayAndKingQueen)
        {
            var legacyGroups = teamsByScramble.Where(group => !guidedNumbers.Contains(group.Key))
                .OrderByDescending(group => group.Max(team => team.DateOfTeam.Date))
                .ThenByDescending(group => group.Key).ToArray();
            var legacyNumbers = legacyGroups.Select(group => group.Key).ToArray();
            var drafts = legacyNumbers.Length == 0 ? [] :
                (await db.KingQueenTeam.AsNoTracking().Where(team => team.LeagueID == eventId &&
                    !team.ScrambleWithScoresToBeSaved && legacyNumbers.Contains(team.ScrambleNumber)).ToListAsync()).ToArray();
            var draftsByDraw = drafts.ToLookup(team => team.ScrambleNumber);
            foreach (var group in legacyGroups)
            {
                var slots = group.Concat(draftsByDraw[group.Key]).OrderBy(team => team.Id).ToArray();
                var firstId = slots[0].Id;
                var lastId = slots[^1].Id;
                var otherDrawIds = (long)lastId - firstId + 1 > slots.Length
                    ? (await db.KingQueenTeam.AsNoTracking().Where(team => team.Id > firstId && team.Id < lastId &&
                        (team.LeagueID != eventId || team.ScrambleNumber != group.Key))
                        .Select(team => team.Id).ToListAsync()).ToHashSet()
                    : null;
                var sequence = HistoricalTournamentDrawOrder.VerifiedSequence(slots, otherDrawIds);
                var unresolvedOrder = sequence.Length == 0
                    ? "Original team ordering could not be verified for this draw."
                    : "A gap in the saved sequence leaves this team's matchup slot uncertain.";
                foreach (var team in group)
                    unpairedReasons[team.Id] = unresolvedOrder;
                if (sequence.Length == 0) continue;

                var date = DateOnly.FromDateTime(sequence[0].DateOfTeam);
                var pairs = new List<ResultMatchup>();
                foreach (var (firstTeam, secondTeam, number) in TournamentMatchupResults.Pairs(sequence))
                {
                    if (!HasHistoricalAssignments(firstTeam) || !HasHistoricalAssignments(secondTeam) ||
                        firstTeam.KingQueenPlayers.Select(player => player.PlayerId)
                            .Intersect(secondTeam.KingQueenPlayers.Select(player => player.PlayerId)).Any())
                    {
                        const string reason = "This matchup slot is missing distinct saved team assignments.";
                        unpairedReasons[firstTeam.Id] = reason;
                        unpairedReasons[secondTeam.Id] = reason;
                        continue;
                    }
                    var first = DrawTeam(firstTeam, name: "Team " + (number * 2 - 1));
                    var second = DrawTeam(secondTeam, name: "Team " + (number * 2));
                    pairs.Add(new ResultMatchup(group.Key, number, date, first, second, null,
                        HistoricalScoreStatus(first, second), false));
                    drawHistory.Remove(first.Id);
                    drawHistory.Remove(second.Id);
                }
                if (sequence.Length % 2 != 0 && sequence[^1].ScrambleWithScoresToBeSaved)
                {
                    var trailing = sequence[^1];
                    var byes = await db.ByeRounds.AsNoTracking().Where(row => row.LeagueID == eventId &&
                        row.ScrambleNumber == group.Key && row.DateOfRound.Date == trailing.DateOfTeam.Date)
                        .SelectMany(row => row.ByePlayers).Select(player => player.PlayerId).ToListAsync();
                    unpairedReasons[trailing.Id] = HasHistoricalAssignments(trailing) &&
                        trailing.KingQueenPlayers.All(player => byes.Contains(player.PlayerId))
                        ? "These players were recorded as byes for this draw."
                        : "No opposing team was saved for this slot.";
                }
                if (pairs.Count > 0)
                    historicalDraws.Add(new { ScrambleNumber = group.Key, Date = date, Matchups = pairs });
            }
        }
        if (guidedNumbers.Length > 0)
        {
            var byePlayers = await db.ByeRounds.AsNoTracking()
                .Where(row => row.LeagueID == eventId && guidedNumbers.Contains(row.ScrambleNumber))
                .SelectMany(row => row.ByePlayers).Select(player => player.PlayerId).ToListAsync();
            participants.UnionWith(byePlayers);
        }

        var matchupMode = details.StandingsSettings["standingsType"] == "matchup";
        object standings = null;
        object teamStandings = null;
        var fixedScoreCount = 0;
        if (details.HasFixedTeams)
        {
            teamStandings = StatisticsController.ReadLeagueStandings(db, eventId);
            var (fixedMatchups, fixedParticipants, scoreCount) = await FixedTeamResults(db, eventId);
            matchups.AddRange(fixedMatchups);
            participants.UnionWith(fixedParticipants);
            fixedScoreCount = scoreCount;
        }
        else if (teams.Any(team => team.KingQueenRoundScores.Count > 0))
        {
            standings = matchupMode
                ? await ScrambleDataController.ReadStandingsMatchup(db, eventId, summary: true)
                : await ScrambleDataController.ReadStandings(db, eventId, summary: true);
        }

        var dates = teams.Select(team => DateOnly.FromDateTime(team.DateOfTeam))
            .Concat(matchups.Where(matchup => matchup.Date.HasValue).Select(matchup => matchup.Date.Value))
            .Distinct().Order().ToArray();
        var status = orphanedGuidedRound && details.TournamentStatus == "Completed" ? "Review required" : details.TournamentStatus ?? (activity.IsActive
            ? (teams.Count > 0 || matchups.Count > 0 ? "In Progress" : "Setup In Progress")
            : "Ended");
        var drawCount = teams.Select(team => (team.DateOfTeam.Date, team.ScrambleNumber)).Distinct().Count();
        var fixedRounds = matchups.Where(matchup => !matchup.Guided && matchup.Round.HasValue)
            .Select(matchup => (matchup.Date, matchup.Round)).Distinct().Count();
        var historyTeams = drawHistory.Values.OrderByDescending(team => team.DateOfTeam)
            .ThenBy(team => team.ScrambleNumber).ThenBy(team => team.Id)
            .Select(team => new { team.ScrambleNumber, team.DateOfTeam, Team = DrawTeam(team), Reason = unpairedReasons.GetValueOrDefault(team.Id,
                "Saved round assignments could not establish opponents for this team.") });
        return Ok(new
        {
            activity.Name, activity.ActivityType, activity.Format, status,
            Date = details.DateConflict ? null : dates.Length == 1 ? dates[0] : dates.Length == 0 ? details.Date : null,
            dates, details.DateConflict, details.StandingsSettings, details.HasFixedTeams, details.TeamIds,
            standings, teamStandings, teamScoresByPlayer, matchups, historicalDraws, drawHistory = historyTeams,
            Participants = participants.Count, RecordedRounds = drawCount + fixedRounds,
            RecordedGames = matchups.Where(matchup => matchup.Guided).Sum(matchup =>
                matchup.First.Scores.Select(score => score.Game).Union(matchup.Second.Scores.Select(score => score.Game)).Count()),
            LegacyScoreCount = legacyScoreCount,
            FixedScoreCount = fixedScoreCount,
            Partial = orphanedGuidedRound || teams.Any(team => team.KingQueenRoundScores.Count == 0) ||
                matchups.Any(matchup => matchup.Status is "Partially scored" or "Unplayed" or "No scores linked")
        });
    }

    private static bool HasHistoricalAssignments(KingQueenTeam team) =>
        team.ScrambleWithScoresToBeSaved && team.KingQueenPlayers is { Count: > 0 } &&
        team.KingQueenPlayers.All(player => player.PlayerId > 0) &&
        team.KingQueenPlayers.Select(player => player.PlayerId).Distinct().Count() == team.KingQueenPlayers.Count;

    private static string HistoricalScoreStatus(ResultTeam first, ResultTeam second)
    {
        var scores = first.Scores.Concat(second.Scores).ToArray();
        if (scores.Length == 0) return "Scores not recorded";
        var lastGame = scores.Max(score => score.Game) ?? 0;
        return lastGame > 0 && first.Scores.Length == lastGame && second.Scores.Length == lastGame &&
            first.Scores.Select(score => score.Game).SequenceEqual(second.Scores.Select(score => score.Game)) &&
            first.Scores.Select(score => score.Game).Distinct().Count() == lastGame &&
            first.Scores.All(score => score.Game > 0)
            ? "Recorded scores" : "Partially scored";
    }

    private static ResultTeam DrawTeam(KingQueenTeam team, HashSet<int> top = null, string name = null) =>
        new(team.Id, name,
            team.KingQueenPlayers.OrderBy(player => player.Id).Select(player => new ResultPlayer(player.PlayerId,
                player.Player.FirstName + " " + player.Player.LastName, top?.Contains(player.PlayerId) == true)).ToArray(),
            team.KingQueenRoundScores.OrderBy(score => score.RoundId)
                .Select(score => new ResultScore(score.RoundId, score.RoundScore, score.RoundWon)).ToArray());

    private static async Task<(List<ResultMatchup> Matchups, int[] Participants, int ScoreCount)> FixedTeamResults(
        DataContext db, int eventId)
    {
        var teams = await db.LeagueTeam.AsNoTracking().Where(team => team.LeagueID == eventId)
            .ToDictionaryAsync(team => team.Id);
        var ids = teams.Keys.ToArray();
        var roster = await db.LeagueTeamPlayer.AsNoTracking().Where(member => ids.Contains(member.LeagueTeamId))
            .OrderBy(member => member.Id).Select(member => new { member.LeagueTeamId, member.PlayerId,
                Name = member.Player.FirstName + " " + member.Player.LastName }).ToListAsync();
        var byTeam = roster.ToLookup(member => member.LeagueTeamId, member => new ResultPlayer(member.PlayerId, member.Name));
        var fixtures = await db.LeagueSchedule.AsNoTracking().Where(game => game.LeagueId == eventId &&
            ids.Contains(game.Team1Id) && ids.Contains(game.Team2Id) && game.Team1Id != game.Team2Id)
            .OrderBy(game => game.WeekNumber).ThenBy(game => game.Id).ToListAsync();
        var teamScores = db.LeagueTeamScore.AsNoTracking().Where(score => ids.Contains(score.LeagueTeamId) &&
            ids.Contains(score.OpponentsLeagueTeamId) && score.LeagueTeamId != score.OpponentsLeagueTeamId)
            .OrderBy(score => score.Id);
        // Older installations and records can establish opponents without a per-game identifier.
        var hasGameNumbers = await db.Database.SqlQueryRaw<int>(
            "SELECT CASE WHEN COL_LENGTH(N'dbo.LeagueTeamScore', N'GameNumber') IS NULL THEN 0 ELSE 1 END AS [Value]").SingleAsync() == 1;
        var scores = await (hasGameNumbers
            ? teamScores.Select(score => new FixedScore(score.LeagueTeamId, score.OpponentsLeagueTeamId,
                score.Date, score.GameNumber, score.TeamScore, score.WonGame))
            : teamScores.Select(score => new FixedScore(score.LeagueTeamId, score.OpponentsLeagueTeamId,
                score.Date, null, score.TeamScore, score.WonGame))).ToListAsync();
        var games = scores.ToLookup(score => PairKey(score.Date, score.LeagueTeamId, score.OpponentId));
        var schedule = fixtures.ToLookup(game => PairKey(game.Date, game.Team1Id, game.Team2Id));
        var matchups = new List<ResultMatchup>();

        ResultTeam Side(int id, IEnumerable<FixedScore> results) => new(id, teams[id].TeamName, byTeam[id].ToArray(),
            results.Where(score => score.LeagueTeamId == id)
                .OrderBy(score => score.GameNumber)
                .Select(score => new ResultScore(score.GameNumber, score.Points, score.Won)).ToArray());

        var numbers = new Dictionary<int, int>();
        foreach (var fixture in fixtures)
        {
            var key = PairKey(fixture.Date, fixture.Team1Id, fixture.Team2Id);
            var results = schedule[key].Count() == 1 ? games[key].ToArray() : Array.Empty<FixedScore>();
            var count = numbers[fixture.WeekNumber] = numbers.GetValueOrDefault(fixture.WeekNumber) + 1;
            matchups.Add(new ResultMatchup(fixture.WeekNumber, count, key.Date,
                Side(fixture.Team1Id, results), Side(fixture.Team2Id, results), null,
                results.Length > 0 ? TeamScoreStatus(results) : "No scores linked", false));
        }

        foreach (var group in games.Where(group => schedule[group.Key].Count() != 1)
            .OrderBy(group => group.Key.Date).ThenBy(group => group.Key.First).ThenBy(group => group.Key.Second))
        {
            var (date, first, second) = group.Key;
            matchups.Add(new ResultMatchup(null, null, date, Side(first, group), Side(second, group), null, TeamScoreStatus(group), false));
        }
        return (matchups, roster.Select(member => member.PlayerId).Distinct().ToArray(), scores.Count);
    }

    private static string TeamScoreStatus(IEnumerable<FixedScore> scores)
    {
        var games = scores.ToArray();
        return games.Any(score => score.GameNumber.HasValue) && games.Where(score => score.GameNumber.HasValue)
            .GroupBy(score => score.GameNumber).Any(game => game.Count() != 2 || game.Select(score => score.LeagueTeamId).Distinct().Count() != 2)
            ? "Partially scored" : "Recorded scores";
    }

    private static (DateOnly Date, int First, int Second) PairKey(DateTime date, int first, int second) =>
        (DateOnly.FromDateTime(date), Math.Min(first, second), Math.Max(first, second));
}
