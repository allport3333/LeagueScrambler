using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services
{
    public static class LadderCompetition
    {
        public sealed record Game(int[] First, int[] Second);
        public sealed record Score(int First, int Second);
        public sealed record Slot(int RegisteredPlayerId, int PlayingPlayerId, int Deduction = 0, bool SubPlaying = false);
        public sealed record Result(int PlayerId, int PlayingPlayerId, int RawPoints, int Deduction, int Wins, bool SubPlaying = false)
        {
            public int AdjustedPoints => RawPoints - Deduction;
            public bool UsedSubstitute => SubPlaying || PlayingPlayerId != PlayerId;
        }
        public sealed record Court(int Number, IReadOnlyList<Result> Results);
        public sealed record Move(int PlayerId, int From, int To, string Reason = null);
        public sealed record TieBreak(int SeasonPoints, int? PreviousNight, int Seat);

        public static int SeasonCredit(Result result, bool creditSubstitutePoints) =>
            result.UsedSubstitute && !creditSubstitutePoints ? 0 : result.AdjustedPoints;

        public static int UniqueGames(int players) => players switch { 4 => 3, 6 => 10, 8 => 35, _ => 0 };

        public static Game[] Generate(IReadOnlyList<int> playerIds, int? gameCount = null)
        {
            var size = playerIds.Count;
            var maximum = UniqueGames(size);
            var count = gameCount ?? maximum;
            if (maximum == 0 || count < 1 || count > maximum || playerIds.Any(id => id <= 0) ||
                playerIds.Distinct().Count() != size)
                throw new ArgumentException("Supply four, six, or eight distinct players and a valid unique game count.");

            var players = playerIds.Order().ToArray();
            var games = new List<Game>(maximum);
            // Fix the smallest ID on the first team to identify each unordered partition once.
            var team = new int[size / 2];
            team[0] = players[0];
            void Partition(int next, int position)
            {
                if (position == team.Length)
                {
                    games.Add(new Game(team.ToArray(), players.Except(team).ToArray()));
                    return;
                }
                for (var i = next; i <= size - (team.Length - position); i++)
                {
                    team[position] = players[i];
                    Partition(i + 1, position + 1);
                }
            }
            Partition(1, 1);
            if (count == maximum) return games.ToArray();

            // At every step minimize squared teammate exposure across all pairs. Opponent
            // exposure is its complement since every player participates in every game.
            var pairs = players.SelectMany((first,index) => players.Skip(index+1).Select(second => (first,second))).ToArray();
            var exposure = new int[pairs.Length];
            var candidates = games.Select(game => (Game:game, Together:pairs.Select((pair,index) =>
                (pair.first, pair.second, index)).Where(pair =>
                    game.First.Contains(pair.first) == game.First.Contains(pair.second)).Select(pair => pair.index).ToArray())).ToList();
            var selected = new List<Game>(count);
            while (selected.Count < count)
            {
                var nextGame = candidates.MinBy(candidate => candidate.Together.Sum(index => exposure[index]));
                foreach (var index in nextGame.Together) exposure[index]++;
                selected.Add(nextGame.Game);
                candidates.Remove(nextGame);
            }
            return selected.ToArray();
        }

        public static bool IsFinalScore(Score score, int target, int margin)
        {
            if (target is < 1 or > 99 || margin is < 1 or > 9 || score.First < 0 || score.Second < 0) return false;
            var winner = Math.Max(score.First, score.Second);
            var loser = Math.Min(score.First, score.Second);
            return winner == Math.Max(target, (long)loser + margin);
        }

        public static Result[] ScoreCourt(IReadOnlyList<Slot> slots, IReadOnlyList<Score> scores, int target = 15, int margin = 1,
            IReadOnlyList<Game> savedGames = null, int? gameCount = null)
        {
            var players = slots.Select(slot => slot.RegisteredPlayerId).ToArray();
            var expected = Generate(players, gameCount);
            var games = savedGames ?? expected;
            var participants = players.Order().ToArray();
            if (games.Count != expected.Length || games.Any(game => game.First.Length != players.Length / 2 || game.Second.Length != players.Length / 2 ||
                !game.First.Concat(game.Second).Order().SequenceEqual(participants)) ||
                games.Select(game => string.Join(",", (game.First.Contains(participants[0]) ? game.First : game.Second).Order()))
                    .Distinct().Count() != expected.Length)
                throw new ArgumentException("Saved games must contain the configured number of distinct court partitions.");
            if (slots.Any(slot => slot.PlayingPlayerId <= 0 || slot.Deduction < 0) ||
                slots.Select(slot => slot.PlayingPlayerId).Distinct().Count() != players.Length)
                throw new ArgumentException("Each court slot needs a distinct playing participant and a nonnegative deduction.");
            if (scores.Count != games.Count || scores.Any(score => score == null || !IsFinalScore(score, target, margin)))
                throw new ArgumentException("Enter a valid result for every court game.");

            return slots.Select(slot =>
            {
                int points = 0, wins = 0;
                for (int i = 0; i < games.Count; i++)
                {
                    var scoredFirst = games[i].First.Contains(slot.RegisteredPlayerId);
                    var own = scoredFirst ? scores[i].First : scores[i].Second;
                    var other = scoredFirst ? scores[i].Second : scores[i].First;
                    points = checked(points + own);
                    if (own > other) wins++;
                }
                return new Result(slot.RegisteredPlayerId, slot.PlayingPlayerId, points, slot.Deduction, wins, slot.SubPlaying);
            }).ToArray();
        }

        public static Move[] PreviewMovement(IReadOnlyList<Court> courts, int exchanges = 2, bool restrictSubstitutes = true,
            IReadOnlyList<int> adjustedExchanges = null, IReadOnlyDictionary<int, int> manualRanks = null,
            IReadOnlyDictionary<int, TieBreak> tieBreaks = null)
        {
            var ordered = courts.OrderBy(court => court.Number).ToArray();
            var courtSize = ordered.FirstOrDefault()?.Results.Count ?? 0;
            var maximumExchange = ordered.Length > 2 ? courtSize / 2 : courtSize;
            if (UniqueGames(courtSize) == 0 || exchanges < 0 || exchanges > maximumExchange ||
                ordered.Where((court, index) => court.Number != index + 1 || court.Results.Count != courtSize).Any() ||
                ordered.SelectMany(court => court.Results).Select(result => result.PlayerId).Distinct().Count() != ordered.Length * courtSize ||
                ordered.SelectMany(court => court.Results).Select(result => result.PlayingPlayerId).Distinct().Count() != ordered.Length * courtSize)
                throw new ArgumentException("Supply complete, sequential courts with unique registered and playing participants.");

            var counts = adjustedExchanges?.ToArray() ?? Enumerable.Repeat(exchanges, ordered.Length - 1).ToArray();
            if (counts.Length != ordered.Length - 1 || counts.Any(count => count < 0 || count > exchanges))
                throw new ArgumentException("Use a valid, symmetric exchange count across each court boundary.");

            var movement = new List<Move>(ordered.Length * courtSize);
            foreach (var court in ordered)
            {
                int up = court.Number > 1 ? counts[court.Number - 2] : 0;
                int down = court.Number < ordered.Length ? counts[court.Number - 1] : 0;
                var savedOrder = court.Results.Select((result, seat) => (result.PlayerId, seat)).ToDictionary(entry => entry.PlayerId, entry => entry.seat);
                TieBreak Ranking(Result result) => tieBreaks?.GetValueOrDefault(result.PlayerId) ??
                    new TieBreak(0, null, savedOrder[result.PlayerId]);
                var eligible = court.Results.Where(r => !restrictSubstitutes || !r.UsedSubstitute)
                    .OrderByDescending(r => r.AdjustedPoints)
                    .ThenBy(r => manualRanks?.GetValueOrDefault(r.PlayerId, int.MaxValue) ?? int.MaxValue)
                    .ThenByDescending(r => Ranking(r).SeasonPoints)
                    .ThenByDescending(r => Ranking(r).PreviousNight)
                    .ThenBy(r => Ranking(r).Seat)
                    .ToArray();
                if (eligible.Length < up + down)
                    throw new InvalidOperationException($"Court {court.Number} needs {up + down} eligible players for the configured exchange, but has {eligible.Length}. Players represented by substitutes cannot move under this week's rules.");
                var promotionTie = BoundaryTie(eligible, up, Ranking, manualRanks);
                var relegationTie = down > 0 ? BoundaryTie(eligible, eligible.Length - down, Ranking, manualRanks) : null;

                var promote = eligible.Take(up).Select(r => r.PlayerId).ToHashSet();
                var relegate = eligible.TakeLast(down).Select(r => r.PlayerId).ToHashSet();
                foreach (var result in court.Results.OrderByDescending(r => r.AdjustedPoints).ThenBy(r => Ranking(r).Seat))
                {
                    var direction = promote.Contains(result.PlayerId) ? -1 : relegate.Contains(result.PlayerId) ? 1 : 0;
                    var tie = direction < 0 ? promotionTie : direction > 0 ? relegationTie : null;
                    var reason = restrictSubstitutes && result.UsedSubstitute ? "Substitute restriction" :
                        tie?.Points == result.AdjustedPoints ? tie.Reason : null;
                    movement.Add(new Move(result.PlayerId, court.Number, court.Number + direction, reason));
                }
            }
            return movement.ToArray();
        }

        private sealed record TiedBoundary(int Points, string Reason);

        private static TiedBoundary BoundaryTie(Result[] rows, int boundary, Func<Result, TieBreak> ranking,
            IReadOnlyDictionary<int, int> manualRanks)
        {
            if (boundary <= 0 || boundary >= rows.Length) return null;
            var above = rows[boundary - 1];
            var below = rows[boundary];
            if (above.AdjustedPoints != below.AdjustedPoints) return null;
            if (manualRanks?.GetValueOrDefault(above.PlayerId, int.MaxValue) !=
                manualRanks?.GetValueOrDefault(below.PlayerId, int.MaxValue)) return null;
            var first = ranking(above);
            var second = ranking(below);
            var criterion = first.SeasonPoints != second.SeasonPoints ? "Season Total" :
                first.PreviousNight != second.PreviousNight ? "Previous finalized Night Total" : "Saved court placement order";
            return new(above.AdjustedPoints, $"Night Total tied at {above.AdjustedPoints}. {criterion} used as tiebreaker.");
        }
    }
}
