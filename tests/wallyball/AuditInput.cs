using System.Data;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.EntityFrameworkCore;

static class AuditInput
{
    public static async Task Write(string path)
    {
        await using var db=new DataContext();
        var connection=db.Database.GetDbConnection();
        if(connection.Database!="LeagueScramblerDev" || connection.DataSource!="lpc:localhost")
            throw new InvalidOperationException("Expected the verified local Development catalog.");
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var run=await db.Database.SqlQuery<long>($"SELECT PublishedRun Value FROM WsrPublication WHERE Id=1").SingleAsync();
        var cutoff=await db.Database.SqlQuery<DateOnly>($"SELECT Cutoff Value FROM WsrRun WHERE Id={run}").SingleAsync();
        var source=await RatingWorker.Read(db,cutoff);
        var playerDocs=await db.Database.SqlQuery<string>($"SELECT Document Value FROM WsrPlayer WHERE RunId={run} AND Games>0").ToListAsync();
        var gameDocs=await db.Database.SqlQuery<string>($"SELECT Document Value FROM WsrGame WHERE RunId={run}").ToListAsync();
        var fingerprint=await db.Database.SqlQuery<string>($"SELECT SourceHash Value FROM WsrRun WHERE Id={run}").SingleAsync();
        var algorithm=await db.Database.SqlQuery<string>($"SELECT Algorithm Value FROM WsrRun WHERE Id={run}").SingleAsync();
        var parameters=await db.Database.SqlQuery<string>($"SELECT Parameters Value FROM WsrRun WHERE Id={run}").SingleAsync();
        if(fingerprint!=source.Fingerprint()) throw new InvalidOperationException("Published snapshot differs from the source extraction.");
        var result=new {run,cutoff,algorithm,parameters=JsonSerializer.Deserialize<JsonElement>(parameters),fingerprint,
            source.Games,issues=source.Issues.Select(i=>new{i.Event,i.Source,i.Reason}),players=source.Players,
            published=playerDocs.Select(s=>JsonSerializer.Deserialize<JsonElement>(s)),publishedGames=gameDocs.Select(s=>JsonSerializer.Deserialize<JsonElement>(s))};
        await File.WriteAllTextAsync(path,RatingWorker.Serialize(result));
        await tx.CommitAsync();
    }
}
