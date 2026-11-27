using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services
{
    public static class CasualCompetition
    {
        public enum Scoring { Lowest, Highest, WinsAndLosses, DiscGolf }
        public sealed record Entry(int PlayerId, IReadOnlyList<int?> Scores, int Losses = 0);
        public sealed record Result(int PlayerId, int? Total, int? RelativeToPar, int? Place);

        public static Result[] Rank(Scoring scoring, IReadOnlyList<Entry> entries, IReadOnlyList<int> coursePar = null)
        {
            if (!Enum.IsDefined(scoring)) throw new ArgumentOutOfRangeException(nameof(scoring));
            if (entries.Any(entry => entry.PlayerId <= 0) ||
                entries.Select(entry => entry.PlayerId).Distinct().Count() != entries.Count)
                throw new ArgumentException("Each participant must have a unique player ID.");
            if (scoring == Scoring.DiscGolf && (coursePar == null || coursePar.Count is < 1 or > 36 ||
                coursePar.Any(par => par is < 1 or > 9)))
                throw new ArgumentException("Disc golf requires a valid par for every hole.");

            int count = scoring == Scoring.DiscGolf ? coursePar.Count : 1;
            int? parTotal = scoring == Scoring.DiscGolf ? coursePar.Sum() : null;
            var scorecards = entries.Select(entry =>
            {
                if (entry.Scores.Count != count || entry.Losses < 0 ||
                    (scoring != Scoring.WinsAndLosses && entry.Losses != 0) ||
                    entry.Scores.Any(score => score.HasValue && (scoring == Scoring.DiscGolf ? score < 1 : score < 0)))
                    throw new ArgumentException("Enter valid scores for the selected scoring method.");
                return new { Entry = entry, Total = entry.Scores.Any(score => score == null) ? null : (int?)entry.Scores.Sum() };
            }).ToArray();
            var complete = scorecards.Where(row => row.Total != null)
                .OrderBy(row => scoring is Scoring.Lowest or Scoring.DiscGolf ? row.Total : -row.Total)
                .ThenBy(row => row.Entry.Losses)
                .ToArray();

            var results = new List<Result>(entries.Count);
            var place = 0;
            for (int i = 0; i < complete.Length; i++)
            {
                var row = complete[i];
                if (i == 0 || row.Total != complete[i - 1].Total || row.Entry.Losses != complete[i - 1].Entry.Losses)
                    place = i + 1;
                results.Add(new Result(row.Entry.PlayerId, row.Total, row.Total - parTotal, place));
            }
            results.AddRange(scorecards.Where(row => row.Total == null)
                .Select(row => new Result(row.Entry.PlayerId, null, null, null)));
            return results.ToArray();
        }
    }
}
