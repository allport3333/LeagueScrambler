using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    public sealed record Repetition(int First,int Second,int Previous,int Proposed,int Court,string Slot,string Reason,int Tested,int Legal);

    internal Repetition[] ExplainRepeats(Week week,int[][] groups,PairsCommand.CourtKey[] locations,
        RotatingPairsEncounters baseline,RotatingPairsEncounters projected,int threshold,Action<List<Court>> acceptImprovement=null)
    {
        locations ??= groups.Select(ids=>{
            var saved=week.Courts.Find(c=>ids.SequenceEqual(c.DraftPositions ?? c.Seats.Select(s=>s.PairId)));
            return new PairsCommand.CourtKey(saved?.Number??0,saved?.Slot??"");
        }).ToArray();
        Require(locations.Length==groups.Length && locations.All(k=>k!=null),"Provide a court and time for every proposed grouping.");
        var repeats=groups.SelectMany((ids,index)=>RotatingPairsEncounters.Combinations(ids)
            .Select(k=>new {k.First,k.Second,Index=index,Previous=baseline.Count(k.First,k.Second),
                Proposed=projected?.Count(k.First,k.Second) ?? baseline.Count(k.First,k.Second)+1}))
            .Where(r=>r.Proposed>=threshold && r.Proposed>r.Previous)
            .OrderByDescending(r=>r.Proposed).ThenBy(r=>r.First).ThenBy(r=>r.Second).ToArray();
        if(repeats.Length==0)return [];
        var courts=new List<Court>();
        var invalid=false;
        try
        {
            foreach(var (ids,i) in groups.Select((ids,i)=>(ids,i)))
            {
                var location=locations[i];
                var saved=week.Courts.Find(c=>c.Number==location.Number && c.Slot==location.Slot);
                var same=saved!=null && ids.SequenceEqual(saved.DraftPositions ?? saved.Seats.Select(s=>s.PairId));
                if(saved?.Protected==true && !same) { invalid=true; break; }
                var court=same && saved.Protected ? saved : Assignment(week,location.Number,location.Slot,ids);
                if (!court.Protected) court.Generated=same && saved.Generated==true;
                courts.Add(court);
            }
            if(courts.Any(c=>c.Seats.Length!=4) || locations.Distinct().Count()!=locations.Length)invalid=true;
            var trial=new Week{Date=week.Date,SessionMinutes=Duration(week),Courts=courts};
            foreach(var c in courts)ValidateBooking(trial,c);
        }
        catch(ArgumentException){invalid=true;}
        var history=PriorEncounters(week);
        var fairness=new Fairness(week,history,Standings(week.Date).ToDictionary(r=>r.Id,r=>r.Rank));
        var original=invalid?null:fairness.Evaluate(courts);
        var bestQuality=original;
        List<Court> bestExchange=null;
        var bench=Pairs.Where(p=>p.Active && !groups.Any(g=>g.Contains(p.Id))).ToList();
        int remaining=4000;
        var reasonsByPair=repeats.Select(r=>
        {
            var location=locations[r.Index];
            int tested=0,legal=0,wider=0,rank=0,worse=0,equal=0,better=0,fixedCourts=0;
            var exclusions=new Dictionary<string,int>();
            void TryAlternative(int replacing,int other,int target,int destination,int seat)
            {
                if(tested>=96 || remaining==0 || history.Count(other,target)>=history.Count(r.First,r.Second))return;
                tested++;remaining--;
                try
                {
                    int pos=Array.FindIndex(courts[r.Index].Seats,s=>s.PairId==replacing);
                    var changed=Exchange(week,courts,r.Index,pos,target,destination,seat);
                    var trial=new Week { Date=week.Date,SessionMinutes=Duration(week),Courts=changed };
                    ValidateBooking(trial,changed[r.Index]);
                    if(destination>=0)ValidateBooking(trial,changed[destination]);
                    var score=fairness.Evaluate(changed);
                    legal++;
                    if(score.RequiredRanks>original.RequiredRanks)rank++;
                    else if(score.RequiredRanks==original.RequiredRanks && score.PositionSpread>original.PositionSpread)wider++;
                    else if(score.CompareTo(original)>0)worse++;
                    else if(score.CompareTo(original)==0)equal++;
                    else {
                        better++;
                        if(score.CompareTo(bestQuality)<0){bestQuality=score;bestExchange=changed;}
                    }
                }
                catch(ArgumentException e)
                {
                    string reason=e is PlayerBookingConflict ? "a shared player's booking" : e.Message.Contains("unavailable") ? "availability" :
                        e.Message.Contains("division") ? "division rules" : "court or time restrictions";
                    exclusions[reason]=exclusions.GetValueOrDefault(reason)+1;
                }
            }
            string Explain()
            {
                if(invalid)return "Complete the courts and resolve booking conflicts to compare exchanges.";
                if(week.Purpose=="Playoff")return "The organizer chose this playoff grouping.";
                if(courts[r.Index].Protected)return "This court has protected assignments.";
                if(courts[r.Index].Generated!=true)return "This grouping is held fixed. Generation can rearrange only automatically assigned draft courts.";
                for(int j=0;j<courts.Count;j++)
                {
                    if(j==r.Index)continue;
                    if(courts[j].Generated!=true){fixedCourts++;continue;}
                    for(int k=0;k<courts[j].Seats.Length;k++)
                    {
                        int id=courts[j].Seats[k].PairId;
                        TryAlternative(r.First,r.Second,id,j,k);
                        TryAlternative(r.Second,r.First,id,j,k);
                    }
                }
                foreach(var p in bench){TryAlternative(r.First,r.Second,p.Id,-1,-1);TryAlternative(r.Second,r.First,p.Id,-1,-1);}
                if(tested==0)return remaining==0 ? "The comparison limit was reached before this pairing was tested." :
                    fixedCourts>0 ? $"No less-frequent partner found among movable assignments. {fixedCourts} other courts were held fixed." :
                    "No less-frequent partner was available among the other assigned pairs and the bench.";
                var reasons=new List<string>();
                if(wider>0)reasons.Add($"{wider} widened Position Round standings gaps");
                if(rank>0)reasons.Add($"{rank} displaced a higher-ranked pair");
                if(worse>0)reasons.Add($"{worse} increased repetition elsewhere");
                if(equal>0)reasons.Add($"{equal} gave the same overall distribution");
                if(better>0)reasons.Add($"{better} improved the current draft");
                reasons.AddRange(exclusions.Select(e=>$"{e.Value} blocked by {e.Key}"));
                return $"Tested {tested} lower-repeat exchanges: "+string.Join(", ",reasons)+".";
            }
            var explanation=Explain();
            return new Repetition(r.First,r.Second,r.Previous,r.Proposed,location.Number,location.Slot,explanation,tested,legal);
        }).ToArray();
        if(bestExchange!=null)acceptImprovement?.Invoke(bestExchange);
        return reasonsByPair;
    }
}
