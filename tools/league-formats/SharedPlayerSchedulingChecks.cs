using Allport_s_League_Scrambler.Services;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

internal static class SharedPlayerSchedulingChecks
{
    internal static void Run()
    {
        var season = new RotatingPairsSeason { Settings = new Rules(4, ["19:00","19:45","20:30"], SessionMinutes:90) };
        var players = Enumerable.Range(1,32).ToDictionary(i => i,i => i%2==1);
        var week = new Week {Date="2027-01-04",Purpose="Split",Target=21};
        season.Weeks.Add(week);
        void Apply(PairsCommand command) => RotatingPairsOperations.Apply(season,command,players);
        void Check(bool result, string why) { if (!result) throw new InvalidOperationException(why); }
        void Reject(Action action, string contains)
        {
            try { action(); }
            catch (ArgumentException e) when (e.Message.Contains(contains)) {return;}
            throw new InvalidOperationException("Expected rejection: "+contains);
        }
        for (int id=1; id<=8; id++)
        {
            var name = id == 1 ? "Todd/Crissey" : id == 5 ? "Brett/Crissey" : "Pair "+id;
            // Two additional pairs also share a registered member across divisions.
            var second = id == 5 ? 2 : id == 6 ? 4 : id*2;
            Apply(new(){Action="pair", Pair=new(0,name,id*2-1,second,true),Reason="Authorized shared roster"});
        }
        int[] silver = [1,2,3,4], gold = [5,6,7,8];
        season.Divisions.Add(new(week.Date,gold,silver));
        void Assign(int number,string slot,int[] ids) => Apply(new(){Action="assignment",Date=week.Date,Court=number,Slot=slot,Ids=ids});
        void Publish() => Apply(new(){Action="publish",Date=week.Date});
        foreach (var times in new[]{("19:00","20:30"),("20:30","19:00")})
        {
            week.Courts.Clear(); week.Status = "Draft";
            Assign(1,times.Item1,silver);
            Reject(()=>Assign(2,times.Item1,gold),"Todd/Crissey");
            Reject(()=>Assign(2,"19:45",gold),"Brett/Crissey");
            Assign(2,times.Item2,gold);
            var saved = System.Text.Json.JsonSerializer.Serialize(week.Courts);
            Reject(()=>Apply(new(){Action="schedule-draft",Date=week.Date,Assignments=[
                new(2,times.Item2,[]),new(2,times.Item1,gold)]}),"Todd/Crissey");
            Check(System.Text.Json.JsonSerializer.Serialize(week.Courts)==saved,"Invalid move overwrote a court.");
            Publish();
            var a=week.Courts[0]; var b=week.Courts[1];
            b.Slot=times.Item1;
            Reject(Publish,"Todd/Crissey");
            b.Slot=times.Item2;
            foreach(var court in week.Courts)
                Apply(new(){Action="scores",Date=week.Date,Confirm=true,Scores=[new(court.Number,court.Slot,
                    Enumerable.Repeat(new Game(21,15),6).ToArray())]});
            Check(RotatingPairsStore.Played(season,2)==12,"Shared member did not receive exactly twelve distinct appearances.");
        }
        week.Courts.Clear(); week.Status="Draft"; week.Availability[5]=["20:30"];
        week.OpenCourts=new(){["19:00"]=[1],["19:45"]=[2],["20:30"]=[3]};
        var generated=season.Suggest(week);
        Check(generated.Count==2 && generated.All(c=>c.Slot!="19:45") &&
            generated.Single(c=>c.Seats.Any(s=>s.PairId==5)).Slot=="20:30","Shared players, availability or split divisions conflicted.");
        week.Availability.Clear();
        foreach (int id in gold) week.Availability[id] = ["19:00"];
        week.OpenCourts=new(){["19:00"]=[1],["20:30"]=[1]};
        var restricted=season.Suggest(week);
        Check(restricted.Count==2 && restricted.Single(c=>c.Slot=="19:00").Seats.All(s=>gold.Contains(s.PairId)),
            "A flexible division consumed the only slot for another division.");
        var previous = new Week {Date="2027-01-03", SessionMinutes=90};
        Check(season.Overlaps(previous,"23:30",week,"00:15") && !season.Overlaps(previous,"23:30",week,"01:00"),
            "Midnight or touching session bounds were compared incorrectly.");
        week.Availability.Clear(); week.OpenCourts=new(){["19:00"]=[1,2]};
        Check(season.Suggest(week).Count==1,"One time slot double booked a shared member.");
        week.Courts.Add(season.Assignment(week,1,"19:00",silver));
        week.Courts[0].Seats[0]=week.Courts[0].Seats[0] with {Second=null};
        Reject(Publish,"roster or division changed");
        season.Pairs[0]=season.Pairs[0] with {Second=null};
        Publish();
        week.Status="Draft";
        week.Courts.Clear();
        week.OpenCourts=null;
        season.Pairs=season.Pairs.Select(p=>p with {First=null}).ToList();
        season.ImportedRoster[1]=new("Todd","Crissey",null,2);
        week.Availability[1]=[];
        Check(!season.Available(week,season.Pairs[0],"19:00") && season.Available(week,season.Pairs[1],"19:00") &&
            !season.Available(week,season.Pairs[1],"23:00"),"Missing, empty and unconfigured availability were conflated.");
        week.Availability.Clear();
        week.Courts=season.Suggest(week);
        Check(week.Courts.Count==2,"Unresolved player IDs excluded eligible pairs.");
        week.Courts[0].Generated=false; // This assignment was manually fixed.
        Check(week.Courts.Single(c=>c.Seats.Any(s=>s.PairId==1)).Slot!=week.Courts.Single(c=>c.Seats.Any(s=>s.PairId==5)).Slot,
            "Ignored the confirmed imported Crissey mapping.");
        var original=System.Text.Json.JsonSerializer.Serialize(week.Courts);
        var entry=week.Courts[0].Seats[0].PairId;
        Apply(new(){Action="availability",Date=week.Date,Availability=new(){[entry]=[]}});
        Check(!season.FitsAvailability(week,week.Courts[0]),"Affected draft court was counted as schedulable.");
        Reject(Publish,"unavailable");
        Reject(()=>Apply(new(){Action="suggest",Date=week.Date}),"changed availability");
        Check(System.Text.Json.JsonSerializer.Serialize(week.Courts)==original,"A checkbox moved an existing assignment.");
        Apply(new(){Action="availability",Date=week.Date,Availability=new(){[entry]=[week.Courts[0].Slot]}});
        Publish();
        var c=week.Courts[0];
        Apply(new(){Action="scores",Date=week.Date,Confirm=true,Scores=[new(c.Number,c.Slot,Enumerable.Repeat(new Game(21,11),6).ToArray())]});
        Check(season.Standings().Sum(r=>r.Games)==24,"Pair scoring lost games when roster identities were pending.");
        week.Status="Draft"; week.Purpose="Playoff"; week.Courts.Clear();
        Check(season.Suggest(week).Count==0,"Automatic regular-season groupings on a playoff date.");
        Reject(()=>Apply(new(){Action="suggest",Date=week.Date}),"playoff court assignments manually");
        Console.WriteLine("Shared roster checks passed for both time orders, overlapping durations, manual swaps, one slot, two divisions, unresolved members and personal games.");
    }
}
