using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.EntityFrameworkCore;

if (args.Contains("--development-publish"))
{
    await using var db=new DataContext();
    if(db.Database.GetDbConnection().Database!="LeagueScramblerDev" || db.Database.GetDbConnection().DataSource!="lpc:localhost")
        throw new Exception("Expected verified local Development target.");
    var worker=new RatingWorker(Microsoft.Extensions.Logging.Abstractions.NullLogger<RatingWorker>.Instance,
        new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());
    await worker.Check(CancellationToken.None);
}
else if (args.Contains("--development-inventory"))
{
    await using var db = new DataContext();
    if (db.Database.GetDbConnection().Database != "LeagueScramblerDev")
        throw new InvalidOperationException("Expected the verified Development catalog.");
    // Explicitly enumerated event IDs from the owner's 2026-12-05 Development review.
    var reviewed = new[]{2,15,26,27,29,30,31,32,33,37,133,240,399,400,401,446,521}.ToDictionary(id=>id,_=>"Wallyball");
    var evidence = await RatingSources.Read(db,new DateOnly(2026,12,5),reviewed);
    foreach (var format in evidence.Events.Values.Select(e=>e.Format).Distinct().Order())
    {
        var rows=evidence.Games.Where(g=>g.Event.Format==format).ToArray();
        Console.WriteLine($"{format}: {evidence.Events.Values.Count(e=>e.Format==format)} events, {rows.Length} games, {rows.Count(g=>g.Eligible)} eligible, {evidence.Issues.Count(i=>i.Event.Format==format)} source issues");
    }
    var eligible=evidence.Games.Where(g=>g.Eligible).ToArray();
    Check(eligible.All(g=>g.ScoreA.HasValue && g.ScoreB.HasValue && g.A.Concat(g.B).All(evidence.Players.ContainsKey)), "verified games");
    Check(eligible.Select(g=>g.Id).Distinct().Count()==eligible.Length,"unique games");
    Console.WriteLine($"Eligible profiles: {eligible.SelectMany(g=>g.A.Concat(g.B)).Distinct().Count()}.");
}
else
{
    ModelChecks.Run();
    var evidence=new RatingEvidence(new DateOnly(2026,12,5));
    evidence.Players.Add(1,"A"); evidence.Players.Add(2,"B");
    var item=evidence.Event("test","Test event","Pickup","Wallyball");
    evidence.Record(item,"score/1",evidence.Cutoff,"session",[1],[2],21,0);
    evidence.Record(item,"score/2",evidence.Cutoff,"session",[0],[2],21,19);
    evidence.Record(item,"score/3",evidence.Cutoff,"session",[1],[2],21,19,null,true,"Inactive Pickup scramble");
    evidence.Record(item with { Sport=null },"score/4",evidence.Cutoff,"session",[1],[2],21,19);
    Check(evidence.Games.Count(g=>g.Eligible)==1,"eligibility including zero, identity, deletion and sport");
    try { evidence.Record(item,"score/1",evidence.Cutoff,"session",[1],[2],21,0); throw new Exception("accepted duplicate"); }
    catch (InvalidOperationException) {}
}
static void Check(bool ok,string label) { if (!ok) throw new Exception(label); Console.WriteLine("PASS "+label); }
