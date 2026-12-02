using System.Diagnostics;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services;
using Microsoft.EntityFrameworkCore;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;
using static Allport_s_League_Scrambler.Services.RotatingPairsEncounters;

internal static class EncounterChecks
{
    private static void Check(bool ok,string why) { if (!ok) throw new InvalidOperationException(why); }
    private static RotatingPairsSeason Fixture(int size = 12)
    {
        var season = new RotatingPairsSeason();
        for (int n=1;n<=size;n++) season.Pairs.Add(new(n,"Pair "+n,n*2-1,n*2,true));
        return season;
    }
    private static Week WeekOf(RotatingPairsSeason s,string date,string status)
    {
        var week = new Week {Date=date,Status=status,Purpose="Seeding",Target=21};
        s.Weeks.Add(week);
        return week;
    }
    private static List<Court> SameGroups(RotatingPairsSeason s,Week w) =>
        s.Pairs.Select(p=>p.Id).Chunk(4).Select((ids,i)=>s.Assignment(w,i+1,"19:00",ids)).ToList();
    internal static void Run()
    {
        var s=Fixture();
        foreach (var date in new[]{"2026-09-01","2026-09-08","2026-09-15","2026-09-22"})
        {
            var w=WeekOf(s,date,date.EndsWith("22") ? "Recorded" : "Complete");
            w.Courts=SameGroups(s,w);
        }
        var cancelled=WeekOf(s,"2026-09-23","Cancelled"); cancelled.Courts=SameGroups(s,cancelled);
        var next=WeekOf(s,"2026-09-29","Draft"); next.Courts=SameGroups(s,next);
        var all=new Options(0,next.Date);
        var baseReport=Report(s,all);
        Check(baseReport.Summary == new Summary(4,72,4,48,18,0),"Incorrect court counts or historical scope.");
        var preview=Report(s,all with {IncludeDraft=true});
        Check(preview.Summary.Total==90 && preview.Summary.Maximum==5 && baseReport.Summary.Maximum==4,"Draft not overlaid correctly.");
        var changed=next.Courts.Select(c=>c.Seats.Select(p=>p.PairId).ToArray()).ToArray();
        (changed[0][0],changed[1][0])=(changed[1][0],changed[0][0]);
        var swap=Report(s,all with {IncludeDraft=true,Draft=changed});
        Check(swap.Summary.Total==90 && !swap.Counts.SelectMany(x=>x).SequenceEqual(preview.Counts.SelectMany(x=>x)),
            "Live draft double counted saved courts or ignored a swap.");
        var locked=JsonSerializer.Serialize(next.Courts[2]);
        next.Courts[0].Generated=next.Courts[1].Generated=true;
        RotatingPairsOperations.Apply(s,new(){Action="suggest",Date=next.Date,SchedulingStep=5},new());
        Check(next.Courts.Any(c=>JsonSerializer.Serialize(c)==locked) && next.SchedulingStep==5 &&
            Report(s,all with {IncludeDraft=true}).Counts.SelectMany(row=>row).Count(n=>n==5) <
            preview.Counts.SelectMany(row=>row).Count(n=>n==5),"Generation left a known improvement unapplied or moved a fixed court.");
        next.Courts.Clear();
        var built=s.Suggest(next);
        Check(built.Count==3 && JsonSerializer.Serialize(built)==JsonSerializer.Serialize(s.Suggest(next)),"Coverage or deterministic generation failed.");
        next.Courts=built;
        var proposal=Report(s,all with {IncludeDraft=true});
        Check(proposal.Summary.Maximum<=5 && proposal.Counts.SelectMany(x=>x).Count(n=>n==5)<12,"Avoidable repeats left throughout proposal.");
        Check(s.Suggest(next).Count==3,"Repeated generation duplicated a court.");
        next.Status="Published";
        Check(Report(s,all).Summary.Total==90 && Report(s,all with {Scope="Completed"}).Summary.Total==72 &&
            Report(s,all with {Scope="Through",Date="2026-09-08"}).Summary.Total==36,"Published, completed or through-week filter failed.");
        var revision=Report(s,all); next.Courts[0].Slot="20:30";
        Check(Report(s,all).Summary==revision.Summary,"Moving or republishing a court added encounters.");
        var eight=Fixture(10);
        for(int i=0;i<4;i++)
        {
            var earlier=WeekOf(eight,"2026-10-"+(10+i), "Recorded");
            earlier.Courts.Add(eight.Assignment(earlier,1,"19:00",[1,2,9,10]));
        }
        for(int i=8;i<10;i++) eight.Pairs[i]=eight.Pairs[i] with {Active=false};
        var fresh=WeekOf(eight,"2026-10-20","Draft");
        fresh.Courts=eight.Suggest(fresh);
        Check(fresh.Courts.Count==2 && fresh.Courts.All(c=>!new[]{1,2}.All(id=>c.Seats.Any(s=>s.PairId==id))),
            "Scheduled a fifth encounter despite higher-coverage-equivalent alternatives.");
        var partial=Report(eight,new(0,fresh.Date,IncludeDraft:true,Draft:[[1,2,0,0]]));
        Check(partial.Summary.Total==25 && partial.Summary.IncompletePairs==10,"Incomplete draft participation or encounter incidence was misstated.");
        var four=Fixture(4); var only=WeekOf(four,"2026-11-11","Complete"); only.Courts=SameGroups(four,only);
        var draft=WeekOf(four,"2026-11-18","Draft"); draft.Courts=four.Suggest(draft);
        Check(Report(four,new(0,draft.Date,IncludeDraft:true)).Summary==new Summary(2,12,2,0,0,0),"Forced repeat or different league size failed.");
        var heldCourt=draft.Courts.Single();
        heldCourt.Generated=false;
        void RejectRelease()
        {
            var before=JsonSerializer.Serialize(draft);
            try
            {
                RotatingPairsOperations.Apply(four,new(){Action="suggest",Date=draft.Date,
                    ReleaseDraftCourts=[new(heldCourt.Number,heldCourt.Slot)]},[]);
                throw new InvalidOperationException("Released a previously published or protected assignment.");
            }
            catch(ArgumentException error) when(error.Message.Contains("unpublished draft")) {}
            Check(JsonSerializer.Serialize(draft)==before,"A failed release modified the saved court.");
        }
        heldCourt.Games[0]=new Game(21,15);
        RejectRelease();
        heldCourt.Games[0]=null;
        draft.PreviouslyPublished=true;
        RejectRelease();
        Console.WriteLine("Encounter matrix, week scopes, draft overlays, deterministic whole-week fairness and locked courts passed.");
    }

    internal static async Task VerifyFall(string output)
    {
        Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION","Data Source=lpc:localhost;Initial Catalog=LeagueScramblerDev;Integrated Security=True;TrustServerCertificate=True;ApplicationIntent=ReadOnly");
        await using var db=new DataContext();
        var target=await db.Database.SqlQuery<string>($"SELECT CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))+'/'+DB_NAME() AS Value").SingleAsync();
        Check(target==Environment.MachineName+"/LeagueScramblerDev","Unverified Development connection.");
        var (revision,s)=await RotatingPairsStore.Read(db,521);
        var raw=JsonSerializer.Serialize(s);
        var options=new Options(revision,"2026-12-02","Through");
        var m=Report(s,options);
        Check(m.Summary==new Summary(11,462,4,134,59,0) && m.Pairs.Length==28,"Official encounter summary differs from this Development schedule.");
        var frequencies=new int[5]; var most=new List<string>();
        for(int i=0;i<m.Pairs.Length;i++)
        {
            Check(m.Counts[i][i]==0 && m.Totals[i]==33 && m.Counts.Sum(row=>row[i])==33,"Diagonal or row/column total failed.");
            for(int j=i+1;j<m.Pairs.Length;j++)
            {
                int n=m.Counts[i][j];
                Check(n==m.Counts[j][i],"Asymmetric counts.");
                frequencies[n]++;
                if(n==4) most.Add(m.Pairs[i].Name+" & "+m.Pairs[j].Name);
            }
        }
        Check(frequencies.SequenceEqual([134,88,97,56,3]) && most.ToHashSet().SetEquals([
            "James/Jenny & Matt/Casey","Andrew/Andrea & Sean/Stephany","Hemory/Tara & Nick/Jamie"]),"Fall reference pair distribution differs.");
        var json=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        Directory.CreateDirectory(output);
        await FallProfileChecks.Run(s,output);
        foreach(var scope in new[]{"All","Completed","Through"})
        foreach(var division in new[]{"All","Gold","Silver"})
        {
            var filtered=Report(s,options with {Scope=scope,Division=division});
            Check(filtered.Pairs.Length==(division=="All"?28:division=="Gold"?12:16),"Wrong division roster.");
            foreach(var (a,b) in Combinations(filtered.Pairs.Select(p=>p.Id)))
            {
                int Cell(Matrix matrix)=>matrix.Counts[Array.FindIndex(matrix.Pairs,p=>p.Id==a)][Array.FindIndex(matrix.Pairs,p=>p.Id==b)];
                Check(Cell(filtered)==Cell(Report(s,options with {Scope=scope})),"Division removed earlier seeding history.");
            }
            File.WriteAllText(Path.Combine(output,scope+"-"+division+".json"),JsonSerializer.Serialize(filtered,json));
        }
        // Exercise the imported memberships as saved, including unresolved and shared members.
        var sim=JsonSerializer.Deserialize<RotatingPairsSeason>(raw)!;
        var december=sim.Weeks.Single(w=>w.Date=="2026-12-09");
        if (december.Status == "Draft" && december.Purpose == "Position" && december.Courts.Count == 7 &&
            december.Courts.All(c => !c.Protected) && december.Availability.Values.All(times => times.Length == 2) &&
            december.OpenCourts?.Values.Sum(c => c.Length) >= 7)
        {
            await RotatingPairsStore.ResolveDraftOrigins(db,521,revision,december);
            var priorWeeks=JsonSerializer.Serialize(sim.Weeks.Where(w => w != december));
            var mixed=december.Courts.Where(c => c.Seats.Select(seat=>sim.Division(seat.PairId,december.Date)).Distinct().Count()>1).ToArray();
            var held=mixed.Where(c=>c.Generated!=true).Select(c=>new PairsCommand.CourtKey(c.Number,c.Slot)).ToArray();
            RotatingPairsOperations.Apply(sim,new(){Action="capacity",Date=december.Date,Purpose="Split",OpenCourts=december.OpenCourts},[]);
            RotatingPairsOperations.Apply(sim,new(){Action="suggest",Date=december.Date,ReleaseDraftCourts=held,SchedulingStep=5},[]);
            Check(december.Courts.Count==7 && december.Courts.SelectMany(c=>c.Seats).Select(seat=>seat.PairId).Distinct().Count()==28 &&
                december.Courts.All(c=>c.Seats.Length==4 && c.Seats.Select(seat=>seat.Division).Distinct().Count()==1) &&
                december.Courts.Count(c=>c.Seats[0].Division=="Gold")==3,"The existing draft did not regenerate into seven divisional courts.");
            foreach(var court in december.Courts) sim.ValidateBooking(december,court);
            RotatingPairsOperations.Apply(sim,new(){Action="publish",Date=december.Date},[]);
            Check(JsonSerializer.Serialize(sim.Weeks.Where(w=>w!=december))==priorWeeks,"A previous week changed during regeneration.");
            Console.WriteLine($"Replayed revision {revision} entirely in memory: {mixed.Length} mixed courts, {held.Length} explicitly released, 3 Gold and 4 Silver courts published.");
            sim=JsonSerializer.Deserialize<RotatingPairsSeason>(raw)!;
            december=sim.Weeks.Single(w=>w.Date=="2026-12-09");
        }
        if (december.Status=="Draft" && december.Purpose=="Position" && december.Availability.Count==0 &&
            december.OpenCourts?.Values.Sum(c=>c.Length)==11 && december.Courts.Count==1 && december.Courts[0].Seats.Length==4)
        {
            var retained=JsonSerializer.Serialize(december.Courts[0]);
            december.Courts=sim.Suggest(december);
            Check(december.Courts.Count==7 && december.Courts.SelectMany(c=>c.Seats).Select(s=>s.PairId).Distinct().Count()==28,
                "Imported week lost eligible pairs with unresolved roster positions.");
            foreach(var c in december.Courts)sim.ValidateBooking(december,c);
            RotatingPairsOperations.Apply(sim,new(){Action="publish",Date=december.Date},[]);
            Check(JsonSerializer.Serialize(december.Courts[0])==retained,"Generation changed the saved draft court.");
            Console.WriteLine($"December 9 saved {december.Purpose} draft replay: 28 pairs published in memory with existing assignments retained.");
            sim=JsonSerializer.Deserialize<RotatingPairsSeason>(raw)!;
        }
        foreach (var mode in new[]{"Seeding","Split","Position","Interdivision"})
        {
            var wk=new Week{Date="2026-12-16",Purpose=mode,OpenCourts=new(){["19:00"]=[1,2,3,4],["20:30"]=[5,6,7]}};
            if(mode!="Seeding") wk.Availability[sim.Pairs.Single(p=>p.Name=="Brett/Crissey").Id]=["19:00"];
            var clock=Stopwatch.StartNew(); wk.Courts=sim.Suggest(wk);
            Check(wk.Courts.Count==7,"Coverage decreased with equivalent openings.");
            if (mode is "Position" or "Split") {
                Check(wk.Courts.All(c=>c.Seats.Select(s=>s.Division).Distinct().Count()==1) &&
                    wk.Courts.Count(c=>c.Seats[0].Division=="Gold")==3,"Mixed courts or incorrect 12/16 allocation.");
                var shortDivision = new Week {Date=wk.Date,Purpose=mode,OpenCourts=wk.OpenCourts};
                shortDivision.Availability[wk.Courts.First(c=>c.Seats[0].Division=="Gold").Seats[0].PairId]=[];
                var shortCourts = sim.Suggest(shortDivision);
                Check(shortCourts.Count==6 && shortCourts.All(c=>c.Seats.Select(s=>s.Division).Distinct().Count()==1),
                    "An incomplete division borrowed players or lost an available full court.");
            }
            if (mode=="Interdivision") Check(wk.Courts.Any(c=>c.Seats.Select(s=>s.Division).Distinct().Count()>1),
                "The explicitly selected Interdivision round did not permit cross-division encounters.");
            foreach(var c in wk.Courts)sim.ValidateBooking(wk,c);
            string Slot(string name)=>wk.Courts.Single(c=>c.Seats.Any(s=>s.Name==name)).Slot;
            Check(Slot("Todd/Crissey")!=Slot("Brett/Crissey"),"Generated overlapping Crissey assignments.");
            var elapsed=clock.ElapsedMilliseconds;
            var history=From(sim.Weeks.Where(w=>string.CompareOrdinal(w.Date,wk.Date)<0));
            int High(IEnumerable<Court> courts) => courts.SelectMany(c=>Combinations(c.Seats.Select(s=>s.PairId))).Count(k=>history.Count(k.First,k.Second)>=3);
            int replay=High(sim.Weeks.Single(w=>w.Date=="2026-12-02").Courts);
            Console.WriteLine($"{mode}: 28 pairs, 7 valid courts in {elapsed} ms. Combinations reaching 4+ this week: {High(wk.Courts)} (repeating December 2 would add {replay}).");
        }
        var (latest,after)=await RotatingPairsStore.Read(db,521);
        Check(revision==latest && raw==JsonSerializer.Serialize(after),"Development revision changed during read-only verification.");
        if(revision>=19)
        {
            // Replay the archived screenshot revision in memory. Later organizer changes stay intact.
            var (originalRevision,review)=await RotatingPairsStore.Read(db,521,19);
            var draft=review.Weeks.Single(w=>w.Date=="2026-12-09");
            await RotatingPairsStore.ResolveDraftOrigins(db,521,originalRevision,draft);
            var settings=new Options(originalRevision,draft.Date,"Through",IncludeDraft:true);
            void Describe(string label,Matrix report) {
                Console.WriteLine($"{label}: max {report.Baseline.Maximum} to {report.Summary.Maximum}; 3+ {report.Baseline.ThreeOrMore} to {report.Summary.ThreeOrMore}; {report.Summary.Total-report.Baseline.Total} encounters.");
                foreach(var r in report.Repeats.Where(r=>r.Proposed>=5))
                    Console.WriteLine($"{review.Pairs.Find(p=>p.Id==r.First).Name} & {review.Pairs.Find(p=>p.Id==r.Second).Name}, court {r.Court} at {r.Slot}, {r.Previous} to {r.Proposed}. {r.Reason}");
            }
            var before=Report(review,settings);
            Describe("Saved proposal",before);
            Check(before.Summary.Maximum==5 && before.Baseline.Maximum==4 && before.Summary.ThreeOrMore==76 &&
                before.Repeats.Count(r=>r.Proposed==5)==1, "Screenshot revision reproduction failed.");
            // A legacy mixed manual court requires explicit release in this isolated replay.
            var mixedFixed=draft.Courts.Where(c=>c.Generated!=true && c.Seats.Select(s=>review.Division(s.PairId,draft.Date)).Distinct().Count()>1).ToArray();
            if(mixedFixed.Length>0)
            {
                foreach(var action in new[]{"suggest","publish"})
                {
                    try {RotatingPairsOperations.Apply(review,new(){Action=action,Date=draft.Date},[]);throw new InvalidOperationException("Accepted mixed Position court.");}
                    catch(ArgumentException error) when(error.Message.Contains("mixes Gold and Silver")) {}
                }

            }
            var fixedCourts=draft.Courts.Except(mixedFixed).Where(c=>c.Generated!=true).Select(c=>JsonSerializer.Serialize(c)).ToArray();
            Console.WriteLine($"Preserved {fixedCourts.Length} held courts and released {mixedFixed.Length} mixed held courts for this replay.");
            RotatingPairsOperations.Apply(review,new(){Action="suggest",Date=draft.Date,SchedulingStep=5,
                ReleaseDraftCourts=mixedFixed.Select(c=>new PairsCommand.CourtKey(c.Number,c.Slot)).ToArray()},[]);
            var updated=Report(review,settings);
            Describe("Regenerated proposal",updated);
            Check(draft.Courts.Count==7 && draft.Courts.SelectMany(c=>c.Seats).Select(s=>s.PairId).Distinct().Count()==28 &&
                fixedCourts.All(original=>draft.Courts.Any(c=>JsonSerializer.Serialize(c)==original)),"Coverage or fixed courts changed.");
            foreach(var c in draft.Courts) {
                review.ValidateBooking(draft,c);
                Check(c.Seats.Select(s=>s.Division).Distinct().Count()==1,"Replay retained a cross-division Position court.");
            }
            File.WriteAllText(Path.Combine(output,"December-review.json"),JsonSerializer.Serialize(new {revision=originalRevision,season=review,report=updated},json));
        }
        Console.WriteLine($"{target}, league 521 revision {revision}. 11 weeks, 462 occurrences, 378 combinations: {string.Join(", ",frequencies)}. All 28 row and column totals are 33.");
    }
}
