using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services
{
    public static class LadderCompetition
    {
        public const int CourtSize = 6;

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

        public static Game[] Generate(IReadOnlyList<int> playerIds)
        {
            if (playerIds.Count != CourtSize || playerIds.Any(id => id <= 0) || playerIds.Distinct().Count() != CourtSize)
                throw new ArgumentException("A court requires six distinct player IDs.", nameof(playerIds));

            var players = playerIds.OrderBy(id => id).ToArray();
            var games = new List<Game>(10);
            // Fix the smallest ID on the first team to identify each partition once.
            for (int first = 1; first < players.Length - 1; first++)
                for (int second = first + 1; second < players.Length; second++)
                    games.Add(new Game(
                        [players[0], players[first], players[second]],
                        players.Where((_, i) => i != 0 && i != first && i != second).ToArray()));
            return games.ToArray();
        }

        public static bool IsFinalScore(Score score, int target, int margin)
        {
            if (target is < 1 or > 99 || margin is < 1 or > 9 || score.First < 0 || score.Second < 0) return false;
            var winner = Math.Max(score.First, score.Second);
            var loser = Math.Min(score.First, score.Second);
            return winner == Math.Max(target, (long)loser + margin);
        }

        public static Result[] ScoreCourt(IReadOnlyList<Slot> slots, IReadOnlyList<Score> scores, int target = 15, int margin = 1,
            IReadOnlyList<Game> savedGames = null)
        {
            var players = slots.Select(slot => slot.RegisteredPlayerId).ToArray();
            var expected = Generate(players);
            var games = savedGames ?? expected;
            var participants = players.Order().ToArray();
            if (games.Count != expected.Length || games.Any(game => game.First.Length != 3 || game.Second.Length != 3 ||
                !game.First.Concat(game.Second).Order().SequenceEqual(participants)) ||
                games.Select(game => string.Join(",", (game.First.Contains(participants[0]) ? game.First : game.Second).Order()))
                    .Distinct().Count() != expected.Length)
                throw new ArgumentException("Saved games must contain every unique court partition exactly once.");
            if (slots.Any(slot => slot.PlayingPlayerId <= 0 || slot.Deduction < 0) ||
                slots.Select(slot => slot.PlayingPlayerId).Distinct().Count() != CourtSize)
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
            if (exchanges is < 0 or > 3 || ordered.Length == 0 ||
                ordered.Where((court, index) => court.Number != index + 1 || court.Results.Count != CourtSize).Any() ||
                ordered.SelectMany(court => court.Results).Select(result => result.PlayerId).Distinct().Count() != ordered.Length * CourtSize ||
                ordered.SelectMany(court => court.Results).Select(result => result.PlayingPlayerId).Distinct().Count() != ordered.Length * CourtSize)
                throw new ArgumentException("Supply complete, sequential courts with unique registered and playing participants.");

            var counts = adjustedExchanges?.ToArray() ?? Enumerable.Repeat(exchanges, ordered.Length - 1).ToArray();
            if (counts.Length != ordered.Length - 1 || counts.Any(count => count < 0 || count > exchanges))
                throw new ArgumentException("Use a valid, symmetric exchange count across each court boundary.");

            var movement = new List<Move>(ordered.Length * CourtSize);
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
