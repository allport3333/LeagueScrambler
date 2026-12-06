using System;
using System.Data;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Configuration;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed class RatingWorker(ILogger<RatingWorker> log,IConfiguration configuration) : BackgroundService
{
    private readonly SemaphoreSlim wake=new(0,1);
    public void Wake() { if(wake.CurrentCount==0) try { wake.Release(); } catch(SemaphoreFullException) {} }
    public static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    public static string Serialize<T>(T data)=>JsonSerializer.Serialize(data,Json);
    public sealed record SportReview(int LeagueId,string Sport);
    public sealed record Previous(string SourceHash,string Algorithm,string Parameters,string State);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while(!stoppingToken.IsCancellationRequested)
        {
            try { await Check(stoppingToken); }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested) { break; }
            catch(Exception ex) { log.LogError(ex,"WSR refresh failed. Previous publication remains available."); }
            await wake.WaitAsync(TimeSpan.FromMinutes(2),stoppingToken);
        }
    }

    public static async Task<RatingEvidence> Read(DataContext db,DateOnly date)
    {
        var sports=await db.Database.SqlQuery<SportReview>($"SELECT LeagueId,Sport FROM dbo.WsrSportReview").ToDictionaryAsync(x=>x.LeagueId,x=>x.Sport);
        return await RatingSources.Read(db,date,sports);
    }

    public async Task Check(CancellationToken token)
    {
        await using var db=new DataContext();
        await db.Database.OpenConnectionAsync(token);
        if(await db.Database.SqlQuery<int>($"SELECT CASE WHEN OBJECT_ID('dbo.WsrPublication','U') IS NULL THEN 0 ELSE 1 END Value").SingleAsync(token)==0) return;
        var locked=await db.Database.SqlQuery<int>($"DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource=N'LeagueHub.Wsr.Worker', @LockMode='Exclusive', @LockOwner='Session', @LockTimeout=0; SELECT @r Value").ToListAsync(token);
        if(locked[0]<0) return;
        long run=0;
        var cfg=configuration.GetSection("WallyballRatings").Get<RatingParameters>()??new();
        if(cfg.MinimumGames<1 || cfg.MinimumDates<1 || cfg.MinimumOpponents<1 || cfg.MaximumDeviation<=0 ||
            cfg.ActiveMonths<1 || cfg.PriorDeviation<=0 || cfg.AnnualDrift<0 || cfg.MarginWeight is <0 or >.35 ||
            cfg.NightCorrelation is <0 or >1) throw new InvalidOperationException("Invalid WSR configuration.");
        var parameters=Serialize(cfg);
        var date=DateOnly.FromDateTime(DateTime.Today);
        try
        {
            await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrRun SET State='Failed',FinishedUtc=SYSUTCDATETIME(),Failure='Calculation interrupted. Retry available.' WHERE State='Calculating'",token);
            var pending=await db.Database.SqlQuery<bool>($"SELECT Pending Value FROM dbo.WsrPublication WHERE Id=1").SingleAsync(token);
            RatingEvidence evidence;
            await using(var read=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token))
            {
                evidence=await Read(db,date);
                await read.CommitAsync(token);
            }
            var hash=evidence.Fingerprint();
            var last=await db.Database.SqlQuery<Previous>($"SELECT TOP(1) SourceHash,Algorithm,Parameters,State FROM dbo.WsrRun ORDER BY Id DESC").ToListAsync(token);
            await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET LastCheckedUtc=SYSUTCDATETIME() WHERE Id=1",token);
            if(!pending && last.FirstOrDefault() is {} p && p.SourceHash==hash && p.Parameters==parameters &&
                p.Algorithm==SkillModels.Version && p.State is "Published" or "Failed") return;

            await using(var begin=await db.Database.BeginTransactionAsync(token))
            {
                run=(await db.Database.SqlQuery<long>($@"INSERT dbo.WsrRun(Algorithm,Parameters,SourceHash,Cutoff,TriggerSource,State)
                    OUTPUT inserted.Id Value VALUES({SkillModels.Version},{parameters},{hash},{date},{(pending?"Requested":"Source check")},'Calculating')").ToListAsync(token)).Single();
                await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Pending=0 WHERE Id=1",token);
                await begin.CommitAsync(token);
            }
            var result=RatingPublication.Build(evidence,cfg);
            await using(var publish=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token))
            {
                if(date!=DateOnly.FromDateTime(DateTime.Today) || (await Read(db,date)).Fingerprint()!=hash)
                {
                    await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrRun SET State='Stale',FinishedUtc=SYSUTCDATETIME() WHERE Id={run}",token);
                    await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Pending=1 WHERE Id=1",token);
                    await publish.CommitAsync(token); Wake(); return;
                }
                await Publish(db,run,evidence,result,token);
                await publish.CommitAsync(token);
            }
        }
        catch(Exception)
        {
            if(run>0) await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrRun SET State='Failed',Failure='Calculation failed. Review server logs and retry.',FinishedUtc=SYSUTCDATETIME() WHERE Id={run}");
            else await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrRun(Algorithm,Parameters,SourceHash,Cutoff,TriggerSource,State,Failure,FinishedUtc)
                VALUES({SkillModels.Version},{parameters},{new string('0',64)},{date},'Source check','Failed','Source read failed. Review server logs and retry.',SYSUTCDATETIME())");
            throw;
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("EXEC sys.sp_releaseapplock @Resource=N'LeagueHub.Wsr.Worker',@LockOwner='Session'");
        }
    }

    private static async Task Publish(DataContext db,long run,RatingEvidence evidence,Publication result,CancellationToken token)
    {
        var players=Serialize(result.Players);
        await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrPlayer(RunId,Model,PlayerId,Name,Rating,RankingValue,Pool,Rank,Reliability,Active,Games,WinPercent,Document)
            SELECT {run},Model,Id,Name,Rating,RankingValue,Pool,Rank,Reliability,Active,Games,WinPercent,Document FROM OPENJSON({players})
            WITH(Model varchar(8) '$.standing.model',Id int '$.standing.id',Name nvarchar(300) '$.standing.name',Rating float '$.standing.rating',
            RankingValue float '$.standing.rankingValue',Pool int '$.standing.pool',Rank int '$.standing.rank',Reliability varchar(16) '$.standing.reliability',
            Active bit '$.standing.active',Games int '$.standing.games',WinPercent float '$.standing.winPercent',Document nvarchar(max) '$' AS JSON)",token);
        var games=evidence.Games.Where(g=>g.Eligible).Select(g=>new {g.Id,g.Date,g.Event,g.A,g.B,g.ScoreA,g.ScoreB,g.Target,
            Prediction=result.Fit.Predictions[g.Id]}).ToArray();
        await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrGame SELECT {run},Id,Played,Format,Document FROM OPENJSON({Serialize(games)})
            WITH(Id varchar(240) '$.id',Played date '$.date',Format varchar(40) '$.event.format',Document nvarchar(max) '$' AS JSON);
            INSERT dbo.WsrGamePlayer SELECT RunId,player.Value,SourceId FROM dbo.WsrGame
            CROSS APPLY (SELECT VALUE FROM OPENJSON(Document,'$.a') UNION ALL SELECT VALUE FROM OPENJSON(Document,'$.b')) player
            WHERE RunId={run}",token);
        await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrIssue(RunId,Source,Event,Format,Reason)
            SELECT {run},source,event,format,reason FROM OPENJSON({Serialize(result.Issues)})
            WITH(source nvarchar(240),event nvarchar(240),format nvarchar(50),reason nvarchar(180))",token);
        var summary=Serialize(result.Players.GroupBy(p=>p.Standing.Model).ToDictionary(g=>g.Key,g=>new {
            Rated=g.Count(p=>p.Standing.Games>0),Established=g.Count(p=>p.Standing.Reliability=="Established"),
            Provisional=g.Count(p=>p.Standing.Reliability=="Provisional"),Unrated=g.Count(p=>p.Standing.Games==0),
            Eligible=games.Length,Excluded=evidence.Games.Count-games.Length,Pools=g.Where(p=>p.Standing.Pool!=null).Select(p=>p.Standing.Pool).Distinct().Count()}));
        await db.Database.ExecuteSqlInterpolatedAsync($@"UPDATE dbo.WsrRun SET State='Published',FinishedUtc=SYSUTCDATETIME(),
            Coverage={Serialize(result.Coverage)},Summary={summary} WHERE Id={run};
            UPDATE dbo.WsrPublication SET PublishedRun={run},LastCheckedUtc=SYSUTCDATETIME() WHERE Id=1",token);
    }
}
