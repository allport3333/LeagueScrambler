using System;
using System.Collections.Generic;
using System.Linq;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

namespace Allport_s_League_Scrambler.Services;

// A court contributes once per unordered pair of permanent pair IDs, regardless of scores.
public sealed class RotatingPairsEncounters
{
    private readonly Dictionary<(int, int), int> counts = new();
    private readonly Dictionary<int, HashSet<string>> fullDates = new();
    private readonly SortedSet<string> dates = new(StringComparer.Ordinal);

    public static bool Scheduled(Week week) => week.Status is "Published" or "Complete" or "Recorded";
    public static IEnumerable<(int First, int Second)> Combinations(IEnumerable<int> positions)
    {
        var ids = positions.Where(id => id > 0).Distinct().Order().ToArray();
        for (int i = 0; i < ids.Length; i++)
            for (int j = i + 1; j < ids.Length; j++)
                yield return (ids[i], ids[j]);
    }
    public int Count(int a, int b) => counts.GetValueOrDefault((Math.Min(a,b), Math.Max(a,b)));
    public static RotatingPairsEncounters From(IEnumerable<Week> weeks,Func<Week,Court,bool> includeCourt=null)
    {
        var history = new RotatingPairsEncounters();
        foreach (var week in weeks.Where(Scheduled))
            history.Add(week.Date, week.Courts.Where(c=>includeCourt==null || includeCourt(week,c)).Select(c => c.Seats.Select(s => s.PairId).ToArray()));
        return history;
    }
    private void Add(string date, IEnumerable<int[]> courts)
    {
        foreach (var court in courts)
        {
            var ids = court.Where(id => id > 0).Distinct().ToArray();
            if (ids.Length == 0) continue;
            dates.Add(date);
            if (ids.Length == 4)
                foreach (var id in ids)
                {
                    if (!fullDates.ContainsKey(id)) fullDates[id] = new();
                    fullDates[id].Add(date);
                }
            foreach (var key in Combinations(ids)) counts[key] = counts.GetValueOrDefault(key) + 1;
        }
    }

    public sealed record Options(int Revision, string Date, string Scope = "All", string Division = "All",
        bool IncludeDraft = false, int[][] Draft = null, PairsCommand.CourtKey[] DraftCourts = null, int? Threshold = null);
    public sealed record Axis(int Id, string Name, string Division);
    public sealed record Summary(int Weeks, int Total, int Maximum, int Never, int ThreeOrMore, int IncompletePairs);
    public sealed record Matrix(Axis[] Pairs, string[] Dates, int[][] Previous, int[][] Counts, int[] Totals,
        Summary Baseline, Summary Summary, bool IncludesDraft, string DivisionDate, Repetition[] Repeats, int Threshold);

    public static Matrix Report(RotatingPairsSeason season, Options options)
    {
        Require(options.Scope is "All" or "Completed" or "Through", "Choose an available week filter.");
        Require(options.Division is "All" or "Gold" or "Silver", "Choose an available division.");
        var selected = season.Weeks.SingleOrDefault(w => w.Date == options.Date);
        Require(options.Scope != "Through" || !string.IsNullOrEmpty(options.Date), "Select a week for this report.");
        var eligible = season.Weeks.Where(Scheduled)
            .Where(w => options.Scope != "Completed" || w.Status is "Complete" or "Recorded")
            .Where(w => options.Scope != "Through" || string.CompareOrdinal(w.Date, options.Date) <= 0).ToArray();
        var baseline = From(eligible,season.PublishedCourt);
        var include = options.IncludeDraft && (selected?.Status == "Draft" || selected?.Status == "Published" && options.Draft != null);
        var projection = baseline;
        var threshold=options.Threshold ?? Math.Max(4,2+(int)Math.Ceiling(baseline.counts.Values.Sum()/
            Math.Max(1d,season.Pairs.Count*(season.Pairs.Count-1d)/2)));
        Require(threshold>=2,"Choose a repeat threshold of at least two.");
        Repetition[] repeats=[];
        if (include)
        {
            var courts = options.Draft ?? selected.Courts.Select(c => c.Seats.Select(s => s.PairId).ToArray()).ToArray();
            var ids = season.Pairs.Select(p => p.Id).ToHashSet();
            Require(courts.Length <= 960 && courts.All(c => c != null && c.Length <= 4 &&
                c.All(id => id == 0 || ids.Contains(id))), "Unknown pair or invalid court in draft preview.");
            var assigned = courts.SelectMany(c => c).Where(id => id != 0).ToArray();
            Require(assigned.Length == assigned.Distinct().Count(), "Resolve duplicate draft assignments to preview encounters.");
            projection = From(eligible.Where(w => w.Date != selected.Date),season.PublishedCourt);
            projection.Add(selected.Date, courts);
            repeats=season.ExplainRepeats(selected,courts,options.DraftCourts,baseline,projection,threshold);
        }
        var divisionDate = options.Scope == "Through" ? options.Date : projection.dates.LastOrDefault() ?? options.Date ?? "9999-12-31";
        var pairs = season.Pairs.Select(p => new Axis(p.Id, p.Name, season.Division(p.Id,divisionDate)))
            .Where(p => options.Division == "All" || p.Division == options.Division)
            .OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ThenBy(p => p.Id).ToArray();
        int[][] Values(RotatingPairsEncounters data) => pairs.Select(a => pairs.Select(b => data.Count(a.Id,b.Id)).ToArray()).ToArray();
        Summary Stats(RotatingPairsEncounters data)
        {
            var values = Combinations(pairs.Select(p => p.Id)).Select(key => data.Count(key.First,key.Second)).ToArray();
            return new(data.dates.Count, values.Sum(), values.DefaultIfEmpty().Max(), values.Count(n => n == 0),
                values.Count(n => n >= 3), pairs.Count(p => (data.fullDates.GetValueOrDefault(p.Id)?.Count ?? 0) < data.dates.Count));
        }
        var cells = Values(projection);
        return new(pairs, projection.dates.ToArray(), include ? Values(baseline) : cells, cells,
            cells.Select(row => row.Sum()).ToArray(), Stats(baseline), Stats(projection), include, divisionDate,
            repeats.Where(r=>pairs.Any(p=>p.Id==r.First) && pairs.Any(p=>p.Id==r.Second)).ToArray(),threshold);
    }
}
