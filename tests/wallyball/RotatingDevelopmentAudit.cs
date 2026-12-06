using System.Data;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.EntityFrameworkCore;

static class RotatingDevelopmentAudit
{
    public static async Task Run(int playerId)
    {
        await using var db=new DataContext();
        var cn=db.Database.GetDbConnection();
        if(cn.Database!="LeagueScramblerDev" || cn.DataSource!="lpc:localhost")
            throw new InvalidOperationException("Expected local Development.");
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var run=await db.Database.SqlQuery<long>($"SELECT PublishedRun Value FROM WsrPublication WHERE Id=1").SingleAsync();
        var cutoff=await db.Database.SqlQuery<DateOnly>($"SELECT Cutoff Value FROM WsrRun WHERE Id={run}").SingleAsync();
        var version=await db.Database.SqlQuery<string>($"SELECT Algorithm Value FROM WsrRun WHERE Id={run}").SingleAsync();
        if(version!=SkillModels.Version) throw new InvalidOperationException("Checkout and publication use different algorithms.");
        var parameters=await db.Database.SqlQuery<string>($"SELECT Parameters Value FROM WsrRun WHERE Id={run}").SingleAsync();
        var config=JsonSerializer.Deserialize<RatingParameters>(parameters,RatingWorker.Json);
        var source=await RatingWorker.Read(db,cutoff);
        var published=await db.Database.SqlQuery<string>($"SELECT Document Value FROM WsrPlayer WHERE RunId={run}").ToListAsync();
        await tx.CommitAsync();

        var without=new RatingEvidence(cutoff);
        foreach(var person in source.Players) without.Players.Add(person.Key,person.Value);
        without.Games.AddRange(source.Games.Where(g=>g.Event.Format!="Rotating Pairs"));
        var all=RatingPublication.Build(source,config);
        var omitted=RatingPublication.Build(without,config).Players.ToDictionary(p=>(p.Standing.Id,p.Standing.Model),p=>p.Standing);
        var saved=published.Select(d=>JsonSerializer.Deserialize<PlayerResult>(d,RatingWorker.Json).Standing)
            .ToDictionary(p=>(p.Id,p.Model));
        Console.WriteLine($"Development run {run}, {version}, {cutoff:yyyy-MM-dd}");
        var pairs=source.Games.Where(g=>g.Event.Format=="Rotating Pairs").ToArray();
        foreach(var day in pairs.GroupBy(g=>(g.Event.Id,g.Date)).OrderBy(g=>g.Key))
            Console.WriteLine($"{day.Key}: {day.Count()} slots, {day.Count(g=>g.ScoreA.HasValue && g.ScoreB.HasValue)} two scores, {day.Count(g=>g.Eligible)} eligible");
        foreach(var group in pairs.GroupBy(g=>string.Join(", ",g.Issues)))
            Console.WriteLine($"{group.Count()} slots: {group.Key}");
        foreach(var model in new[]{"Current","Career"})
        {
            var players=all.Players.Select(p=>p.Standing).Where(p=>p.Model==model && p.Rating.HasValue).ToArray();
            var unreconciled=saved.Values.Count(p=>p.Model==model && p.Rating.HasValue &&
                !players.Any(r=>r.Id==p.Id));
            int changed=0,rankChanges=0;
            double maxDelta=0;
            foreach(var p in players)
            {
                var key=(p.Id,p.Model);
                if(!saved.TryGetValue(key,out var old) || old.Games!=p.Games || old.Rank!=p.Rank ||
                    old.Rating==null || Math.Abs(old.Rating.Value-p.Rating.Value)>1e-7) unreconciled++;
                var other=omitted[key];
                if(other.Rating==null) changed++;
                else
                {
                    var delta=Math.Abs(p.Rating.Value-other.Rating.Value);
                    if(delta>1e-7) changed++;
                    maxDelta=Math.Max(maxDelta,delta);
                }
                if(p.Rank!=other.Rank) rankChanges++;
            }
            var subject=all.Players.Single(p=>p.Standing.Model==model && p.Standing.Id==playerId);
            Console.WriteLine($"{model}: {players.Length} rated, {unreconciled} differ from published, {changed} skill and {rankChanges} rank changes with pairs, max delta {maxDelta:F6}. "+
                $"Player {playerId}: {subject.Standing.Rating:F6}, rank {subject.Standing.Rank}, {subject.Formats.SingleOrDefault(f=>f.Format=="Rotating Pairs")?.Games??0} pairs games.");
        }
    }
}
