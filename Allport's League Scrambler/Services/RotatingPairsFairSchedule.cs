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
        RotatingPairsEncounters.From(Weeks.Where(w => string.CompareOrdinal(w.Date,week.Date) < 0),PublishedCourt);

    public List<Court> Suggest(Week week, PairsCommand.CourtKey[] releaseDraftCourts = null)
    {
        Require(Purposes.Contains(week.Purpose), "Select a supported round type in Review Courts and Round.");
        if (week.Purpose == "Playoff") return [..week.Courts];
        if (DivisionCourts(week.Purpose,week.Date))
            Require(Pairs.Where(p => p.Active && Settings.Slots.Any(slot => Available(week,p,slot)))
                .All(p => Division(p.Id,week.Date) != ""), $"Confirm division membership for the available pairs in Management > Divisions before generating this {week.Purpose} round.");
        var history = PriorEncounters(week);
        var ranks = Standings(week.Date).ToDictionary(r => r.Id, r => r.Rank);
        var fairness = new Fairness(week,history,ranks);
        var released = (releaseDraftCourts ?? []).ToHashSet();
        Require(released.All(key => week.Status == "Draft" && week.PreviouslyPublished != true && key != null &&
            week.Courts.Any(c => c.Number == key.Number && c.Slot == key.Slot && c.Generated != true && !c.Protected)),
            "Only manually held, unscored courts from an unpublished draft can be replaced.");
        var locked = week.Courts.Where(c => week.Status != "Draft" || c.Protected ||
            c.Generated != true && !released.Contains(new(c.Number,c.Slot))).ToList();
        var planning = new Week { Date=week.Date, Purpose=week.Purpose, Availability=week.Availability,
            OpenCourts=week.OpenCourts, SessionMinutes=Duration(week), Courts=locked };
        foreach (var court in locked)
        {
            try
            {
                ValidateCourtDivision(week.Purpose,week.Date,court.Number,court.Seats.Select(s => s.PairId));
                if (!court.Protected)
                {
                    Require(court.Seats.Length == 4, "A held assignment needs four pairs before generating the rest of the week.");
                    Assignment(planning,court.Number,court.Slot,court.DraftPositions ?? court.Seats.Select(s => s.PairId).ToArray());
                }
                ValidateBooking(planning,court);
            }
            catch (ArgumentException e) when (e is not PlayerBookingConflict && !court.Protected && week.Status == "Draft")
            {
                var action = week.PreviouslyPublished == true ? "Edit this court in Management." : "Select this held court for replacement or edit it in Review Assignments.";
                throw new ArgumentException($"Held court {court.Number} at {court.Slot}: {e.Message} {action}");
            }
        }
        var slots = Settings.Slots.Where(t => week.OpenCourts == null || week.OpenCourts.GetValueOrDefault(t)?.Length > 0).ToArray();
        var shared = Pairs.Where(p => p.Active).Select(SchedulingRoster).SelectMany(p => new[] {p.First,p.Second}).OfType<int>()
            .GroupBy(id=>id).Where(g=>g.Count()>1).Select(g=>g.Key).ToHashSet();
        var candidates = new List<List<Court>>();
        var previous = week.Courts.Except(locked).Where(c => c.Generated == true).ToList();
        if (previous.Count>0 && previous.All(c=>c.Seats.Length == 4 && FitsAvailability(week,c)))
        {
            try
            {
                foreach (var c in previous)
                {
                    var current=Assignment(planning,c.Number,c.Slot,c.Seats.Select(s=>s.PairId).ToArray());
                    ValidateBooking(week,current);
                    if (!current.Seats.SequenceEqual(c.Seats)) throw new ArgumentException("Changed roster.");
                }
                candidates.Add(previous);
            }
            catch (ArgumentException) { /* A changed restriction invalidated the previous suggestion. */ }
        }
        int trials = Math.Clamp(420 / Math.Max(1,Pairs.Count),2,16);
        for (int attempt=0; attempt<trials; attempt++)
        {
            var random = new Random(113 * attempt);
            var priorities = Pairs.OrderBy(p=>p.Id).ToDictionary(p=>p.Id,p=>attempt==0?p.Id:random.Next());
            var order = attempt==0 ? slots : slots.OrderBy(_=>random.Next()).ToArray();
            candidates.Add(BuildCandidate(planning,history,ranks,priorities,order,attempt%2==1 ? shared : null));
        }
        // Refine several distinct whole-week arrangements, including the saved suggestion when valid.
        var finalists=candidates.OrderBy(fairness.Evaluate).DistinctBy(courts=>string.Join("|",courts.Select(c=>
            c.Slot+"/"+c.Number+":"+string.Join(",",c.Seats.Select(s=>s.PairId).Order())))).Take(4).ToArray();
        var best=finalists.Select(seed=>Refine(planning,locked,seed,fairness)).OrderBy(fairness.Evaluate).First();
        foreach(var c in best) c.Generated=true;
        // Use the same lower-repeat exchange comparisons that the organizer will see at review.
        planning.Courts=[..locked,..best];
        for(int pass=0;pass<6;pass++)
        {
            List<Court> improvement=null;
            ExplainRepeats(planning,planning.Courts.Select(c=>c.Seats.Select(s=>s.PairId).ToArray()).ToArray(),
                planning.Courts.Select(c=>new PairsCommand.CourtKey(c.Number,c.Slot)).ToArray(),history,null,4,
                candidate=>improvement=candidate);
            if(improvement==null)break;
            planning.Courts=improvement.Select(c => locked.Find(original => original.Number == c.Number && original.Slot == c.Slot) ?? c).ToList();
        }
        foreach (var court in planning.Courts)
        {
            ValidateCourtDivision(week.Purpose,week.Date,court.Number,court.Seats.Select(s=>s.PairId));
            ValidateBooking(planning,court);
        }
        return planning.Courts;
    }

    private List<Court> Exchange(Week week,IReadOnlyList<Court> courts,int from,int seat,int replacement,int to,int otherSeat)
    {
        var candidate=courts.ToList();
        Court Replace(int index,int position,int pair)
        {
            var court=courts[index];
            var ids=court.Seats.Select(s=>s.PairId).ToArray();
            ids[position]=pair;
            var changed=Assignment(week,court.Number,court.Slot,ids);
            changed.Generated=court.Generated;
            return changed;
        }
        candidate[from]=Replace(from,seat,replacement);
        if(to>=0) candidate[to]=Replace(to,otherSeat,courts[from].Seats[seat].PairId);
        return candidate;
    }

    private List<Court> Refine(Week week, List<Court> locked, List<Court> initial, Fairness fairness)
    {
        // Compare seat swaps and eligible bench replacements without disturbing fixed courts.
        var best = initial.ToList();
        var quality = fairness.Evaluate(best);
        int budget = Math.Min(9000, 100000 / Math.Max(1,best.Count));
        for (int pass = 0; pass < 24 && budget > 0; pass++)
        {
            var next = best;
            var nextQuality = quality;
            var occupied = locked.Concat(best).SelectMany(c => c.Seats).Select(s => s.PairId).ToHashSet();
            var bench = Pairs.Where(p => p.Active && !occupied.Contains(p.Id)).OrderBy(p => p.Id).ToArray();
            void Consider(int from, int seat, int replacement, int to = -1, int otherSeat = -1)
            {
                if (--budget < 0) return;
                try
                {
                    var candidate=Exchange(week,best,from,seat,replacement,to,otherSeat);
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
