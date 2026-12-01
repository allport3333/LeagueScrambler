using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Models;

public static class PlayerSeasonPerformance
{
    public sealed record Matchup(int ScrambleNumber, DateOnly? Date, int Points, int Wins, int ScoredRounds, int CompletedRounds);
    public sealed record KingQueenSeason(Matchup[] Matchups, int Points, int Wins, int ScoredRounds, int CompletedRounds, int Nights);
    public sealed record TeamSeason(int Games, int Points, int Wins, int Losses, int Nights);

    public static KingQueenSeason KingQueen(IEnumerable<ProfileRound> rounds)
    {
        var matchups = rounds.Where(round => round.ScoreId > 0 && round.RoundScore >= 0 && round.RoundNumber > 0)
            .DistinctBy(round => round.ScoreId)
            .GroupBy(round => (round.ScrambleNumber, Team: round.ScrambleNumber > 0 ? 0 : round.Id))
            .Select(group =>
            {
                var dates = group.Where(round => round.DateOfTeam != default)
                    .Select(round => DateOnly.FromDateTime(round.DateOfTeam)).Distinct().ToArray();
                return new Matchup(group.Key.ScrambleNumber, dates.Length == 1 && group.All(round => round.DateOfTeam != default)
                    ? dates[0] : null, group.Sum(round => round.RoundScore), group.Count(round => round.RoundWon == true),
                    group.Count(), group.Count(round => round.RoundWon.HasValue));
            }).OrderBy(matchup => matchup.Date ?? DateOnly.MaxValue).ThenBy(matchup => matchup.ScrambleNumber).ToArray();
        return new KingQueenSeason(matchups, matchups.Sum(matchup => matchup.Points), matchups.Sum(matchup => matchup.Wins),
            matchups.Sum(matchup => matchup.ScoredRounds), matchups.Sum(matchup => matchup.CompletedRounds),
            matchups.Where(matchup => matchup.Date.HasValue).Select(matchup => matchup.Date).Distinct().Count());
    }

    public static TeamSeason Team(IEnumerable<LeagueTeamScore> source, ISet<int> ownTeams, ISet<int> seasonTeams)
    {
        // Opposing rows for teams that both list this player cannot identify the player's side.
        var games = PlayerProfileStatistics.EligibleTeamGames(source, ownTeams, seasonTeams)
            .Where(score => !ownTeams.Contains(score.OpponentsLeagueTeamId)).ToArray();
        return new TeamSeason(games.Length, games.Sum(game => game.TeamScore), games.Count(game => game.WonGame),
            games.Count(game => !game.WonGame), games.Select(game => game.Date.Date).Distinct().Count());
    }
}
