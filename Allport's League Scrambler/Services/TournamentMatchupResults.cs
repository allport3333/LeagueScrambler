using System.Collections.Generic;
using System.Linq;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services
{
    public static class TournamentMatchupResults
    {
        public static Dictionary<int, int> WinsByPlayer(IEnumerable<TournamentRound> rounds, IEnumerable<KingQueenTeam> teams)
        {
            var wins = new Dictionary<int, int>();
            var byScramble = teams.ToLookup(team => team.ScrambleNumber);
            foreach (var round in rounds)
            {
                foreach (var (first, second, _) in Pairs(byScramble[round.ScrambleNumber]))
                {
                    if (!HasAllGames(first, round.GamesPerMatchup) || !HasAllGames(second, round.GamesPerMatchup)) continue;
                    var winner = WinningTeam(first, second);
                    if (winner == null) continue;
                    foreach (var player in winner.KingQueenPlayers.Select(row => row.PlayerId).Distinct())
                        wins[player] = wins.GetValueOrDefault(player) + 1;
                }
            }
            return wins;
        }

        public static IEnumerable<(KingQueenTeam First, KingQueenTeam Second, int Number)> Pairs(IEnumerable<KingQueenTeam> teams) =>
            teams.OrderBy(team => team.Id).Chunk(2).Select((pair, index) => (Pair: pair, Number: index + 1))
                .Where(item => item.Pair.Length == 2).Select(item => (item.Pair[0], item.Pair[1], item.Number));

        public static KingQueenTeam WinningTeam(KingQueenTeam first, KingQueenTeam second)
        {
            var firstScore = first.KingQueenRoundScores.Sum(score => (long)score.RoundScore);
            var secondScore = second.KingQueenRoundScores.Sum(score => (long)score.RoundScore);
            return firstScore == secondScore ? null : firstScore > secondScore ? first : second;
        }

        public static bool IsComplete(IEnumerable<KingQueenTeam> teams, int games)
        {
            var list = teams.ToArray();
            return list.Length >= 2 && list.Length % 2 == 0 && list.All(team => HasAllGames(team, games));
        }

        public static string RoundStatus(IReadOnlyList<KingQueenTeam> teams, int games) =>
            IsComplete(teams, games) ? "completed" :
                teams.Any(team => team.KingQueenRoundScores.Count > 0) ? "partial" : "unplayed";

        public static string TournamentStatus(int total, int generated, int completed, int step, bool isActive = true) =>
            total > 0 && completed == total ? "Completed" :
                !isActive ? "Ended" : generated > 0 ? "In Progress" : step >= 6 ? "Ready" : "Setup In Progress";

        private static bool HasAllGames(KingQueenTeam team, int games) =>
            team.KingQueenRoundScores.Count == games &&
            team.KingQueenRoundScores.Select(score => score.RoundId).ToHashSet().SetEquals(Enumerable.Range(1, games));
    }
}
