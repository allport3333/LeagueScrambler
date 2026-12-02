using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    // On an eligible week each permanent pair plays at most once. Sorting the previous counts for
    // the new court combinations lets us compare their effect on the entire season histogram:
    // first the highest repetition, then how many combinations reach it, then lower repetitions.
    private sealed record ScheduleQuality(int Courts, long RequiredRanks, long PositionSpread, int[] PriorCounts) : IComparable<ScheduleQuality>
    {
        public int CompareTo(ScheduleQuality other)
        {
            int coverage = other.Courts.CompareTo(Courts);
            if (coverage != 0) return coverage;
            int priority = RequiredRanks.CompareTo(other.RequiredRanks);
            if (priority != 0) return priority;
            int position = PositionSpread.CompareTo(other.PositionSpread);
            if (position != 0) return position;
            for (int i = 0; i < PriorCounts.Length; i++)
            {
                int repeat = PriorCounts[i].CompareTo(other.PriorCounts[i]);
                if (repeat != 0) return repeat;
            }
            return 0;
        }
    }

    private sealed class Fairness(Week week, RotatingPairsEncounters history, Dictionary<int,int> ranks)
    {
        public ScheduleQuality Evaluate(IReadOnlyList<Court> courts)
        {
            long spread = 0;
            var prior = new List<int>(courts.Count * 6);
            foreach (var court in courts)
            foreach (var (a,b) in RotatingPairsEncounters.Combinations(court.Seats.Select(s => s.PairId)))
            {
                if (week.Purpose == "Position") spread += Math.Abs(ranks[a] - ranks[b]);
                prior.Add(history.Count(a,b));
            }
            prior.Sort((a,b) => b.CompareTo(a));
            long priority = week.Purpose == "Position" ? courts.SelectMany(c => c.Seats).Sum(s => (long)ranks[s.PairId]) : 0;
            return new(courts.Count, priority, spread, prior.ToArray());
        }
    }

    private RotatingPairsEncounters PriorEncounters(Week week) =>
        RotatingPairsEncounters.From(Weeks.Where(w => string.CompareOrdinal(w.Date,week.Date) < 0));

    public List<Court> Suggest(Week week)
    {
        if (week.Purpose == "Playoff") return [];
        var history = PriorEncounters(week);
        var ranks = Standings(week.Date).ToDictionary(r => r.Id, r => r.Rank);
        var fairness = new Fairness(week,history,ranks);
        var slots = Settings.Slots.Where(t => week.OpenCourts == null || week.OpenCourts.GetValueOrDefault(t)?.Length > 0).ToArray();
        var canonical = Pairs.ToDictionary(p => p.Id, p => p.Id);
        var best = BuildCandidate(week,history,ranks,canonical,slots);
        if (Pairs.Count < 4) return best;
        var quality = fairness.Evaluate(best);
        var shared = Pairs.Where(p => p.Active).Select(SchedulingRoster).SelectMany(p => new[] {p.First,p.Second}).OfType<int>()
            .GroupBy(id => id).Where(group => group.Count() > 1).Select(group => group.Key).ToHashSet();
        var trials = Math.Clamp(420 / Math.Max(1,Pairs.Count), 2, 16);
        for (int attempt = 1; attempt < trials; attempt++)
        {
            var random = new Random(113 * attempt);
            var priorities = Pairs.OrderBy(p => p.Id).ToDictionary(p => p.Id, p => random.Next());
            var order = slots.OrderBy(_ => random.Next()).ToArray();
            var candidate = BuildCandidate(week,history,ranks,priorities,order,attempt % 2 == 1 ? shared : null);
            var score = fairness.Evaluate(candidate);
            if (score.CompareTo(quality) < 0) { best = candidate; quality = score; }
        }
        return Refine(week,week.Courts,best,fairness);
    }

    internal string ReviewDraftRepeats(Week week,int[][] groups,PairsCommand.CourtKey[] locations)
    {
        if (week.Purpose == "Playoff") return "Playoff assignments follow the organizer’s chosen structure.";
        locations ??= week.Courts.Select(c => new PairsCommand.CourtKey(c.Number,c.Slot)).ToArray();
        if (locations.Length != groups.Length || locations.Any(k => k == null) || locations.Distinct().Count()!=locations.Length ||
            groups.Any(ids => ids.Count(n => n>0)!=4)) return "Complete the draft courts to compare available exchanges.";
        var draft = new Week {Date=week.Date,Purpose=week.Purpose,Availability=week.Availability,
            OpenCourts=week.OpenCourts,SessionMinutes=Duration(week)};
        try
        {
            for (int i=0;i<groups.Length;i++)
            {
                var key = locations[i];
                var saved = week.Courts.Find(c => c.Number==key.Number && c.Slot==key.Slot);
                draft.Courts.Add(saved?.Protected == true ? saved : Assignment(week,key.Number,key.Slot,groups[i]));
            }
            foreach (var c in draft.Courts) ValidateBooking(draft,c);
        }
        catch (ArgumentException) { return "Resolve the assignment conflicts before comparing alternatives."; }
        var locked = draft.Courts.Where(c=>c.Protected).ToList();
        var editable = draft.Courts.Except(locked).ToList();
        if (editable.Count == 0) return "All these court assignments are protected.";
        var fairness = new Fairness(draft,PriorEncounters(draft),Standings(week.Date).ToDictionary(r=>r.Id,r=>r.Rank));
        var improved = Refine(draft,locked,editable,fairness);
        return fairness.Evaluate(improved).CompareTo(fairness.Evaluate(editable)) < 0
            ? "A valid exchange improved the week in the comparison. Select the courts you want to improve."
            : "The tested exchanges found no better distribution at the same coverage and round priority.";
    }

    public List<Court> ImproveSelected(Week week, IReadOnlySet<(int Number,string Slot)> selected)
    {
        Require(week.Status == "Draft" && week.Purpose != "Playoff" && selected.Count > 0, "Select unscored draft courts outside playoffs.");
        var movable = week.Courts.Where(c => selected.Contains((c.Number,c.Slot))).ToList();
        Require(movable.Count == selected.Count && movable.All(c => !c.Protected && c.Seats.Length == 4),
            "Select only full, unscored courts for schedule improvement.");
        var locked = week.Courts.Except(movable).ToList();
        var ranks = Standings(week.Date).ToDictionary(r => r.Id,r => r.Rank);
        return Refine(week,locked,movable,new Fairness(week,PriorEncounters(week),ranks));
    }

    private List<Court> Refine(Week week, List<Court> locked, List<Court> initial, Fairness fairness)
    {
        // Keep all saved/unchecked courts fixed. Test valid seat swaps across the whole proposal,
        // and available unscheduled pairs for the selected seats. Never drop a court for variety.
        var best = initial.ToList();
        var quality = fairness.Evaluate(best);
        int budget = Math.Min(4000, 80000 / Math.Max(1,best.Count));
        for (int pass = 0; pass < 6 && budget > 0; pass++)
        {
            var next = best;
            var nextQuality = quality;
            var occupied = locked.Concat(best).SelectMany(c => c.Seats).Select(s => s.PairId).ToHashSet();
            var bench = Pairs.Where(p => p.Active && !occupied.Contains(p.Id)).OrderBy(p => p.Id).ToArray();
            void Consider(int from, int seat, int replacement, int to = -1, int otherSeat = -1)
            {
                if (--budget < 0) return;
                var candidate = best.ToList();
                Court Replace(int index,int position,int pair)
                {
                    var court = best[index];
                    var ids = court.Seats.Select(s => s.PairId).ToArray();
                    ids[position] = pair;
                    return Assignment(week,court.Number,court.Slot,ids);
                }
                try
                {
                    candidate[from] = Replace(from,seat,replacement);
                    if (to >= 0) candidate[to] = Replace(to,otherSeat,best[from].Seats[seat].PairId);
                    var score = fairness.Evaluate(candidate);
                    if (score.CompareTo(nextQuality) >= 0) return;
                    var trial = new Week { Date=week.Date, SessionMinutes=Duration(week), Courts=[..locked,..candidate] };
                    ValidateBooking(trial,candidate[from]);
                    if (to >= 0) ValidateBooking(trial,candidate[to]);
                    next = candidate;
                    nextQuality = score;
                }
                catch (ArgumentException) { /* A hard constraint excludes this candidate. */ }
            }
            for (int i=0; i<best.Count && budget>0; i++)
            for (int k=0; k<4 && budget>0; k++)
            {
                for (int j=i+1; j<best.Count && budget>0; j++)
                    for (int l=0; l<4 && budget>0; l++) Consider(i,k,best[j].Seats[l].PairId,j,l);
                foreach (var pair in bench)
                {
                    if (budget <= 0) break;
                    if (Available(week,pair,best[i].Slot)) Consider(i,k,pair.Id);
                }
            }
            if (ReferenceEquals(best,next)) break;
            best=next;
            quality=nextQuality;
        }
        return best;
    }
}
