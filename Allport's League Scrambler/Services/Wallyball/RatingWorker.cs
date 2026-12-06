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
    public const string SourceVersion = "WSR sources 2";
    private readonly SemaphoreSlim wake=new(0,1);
    public void Wake() { if(wake.CurrentCount==0) try { wake.Release(); } catch(SemaphoreFullException) {} }
    public static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    public static string Serialize<T>(T data)=>JsonSerializer.Serialize(data,Json);
    public sealed record SportReview(int LeagueId,string Sport);
    public sealed record Previous(long Id,string SourceHash,string SkillHash,string Algorithm,string Parameters);
    private sealed record Queue(bool Enabled,bool Pending,long? ProcessedRevision,long Revision,DateOnly? ScannedDate,
        DateTime? RetryAfterUtc,long? PublishedRun,DateTime? LastCheckedUtc);
    private sealed record SavedPrediction(string SourceId,string Document);
    private static async Task<SkillFit> PreviousFit(DataContext db,long run)
    {
        var docs=await db.Database.SqlQuery<string>($"SELECT Document Value FROM dbo.WsrPlayer WHERE RunId={run} AND Games>0").ToListAsync();
        var rows=docs.Select(s=>JsonSerializer.Deserialize<PlayerResult>(s,Json)).ToArray();
        var games=await db.Database.SqlQuery<SavedPrediction>($"SELECT SourceId,JSON_QUERY(Document,'$.prediction') Document FROM dbo.WsrGame WHERE RunId={run}").ToListAsync();
        var current=rows.Where(p=>p.Standing.Model=="Current").ToArray();
        return new(current.ToDictionary(p=>p.Standing.Id,p=>p.History.ToList()),
            rows.Where(p=>p.Standing.Model=="Career").ToDictionary(p=>p.Standing.Id,p=>p.History.ToList()),
            games.ToDictionary(g=>g.SourceId,g=>JsonSerializer.Deserialize<GamePrediction>(g.Document,Json)),
            current.ToDictionary(p=>p.Standing.Id,p=>p.Standing.Pool.Value));
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while(!stoppingToken.IsCancellationRequested)
        {
            try { await Check(stoppingToken); }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested) { break; }
            catch(Exception ex) { log.LogError(ex,"WSR refresh failed. Previous publication remains available."); }
            // This fixed polling interval coalesces ordinary score batches and survives missed in-memory signals.
            await wake.WaitAsync(TimeSpan.FromSeconds(10),stoppingToken);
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
        if(await db.Database.SqlQuery<int>($"SELECT CASE WHEN COL_LENGTH('dbo.WsrPublication','ProcessedRevision') IS NULL THEN 0 ELSE 1 END Value").SingleAsync(token)==0) return;
        var locked=await db.Database.SqlQuery<int>($"DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource=N'LeagueHub.Wsr.Worker', @LockMode='Exclusive', @LockOwner='Session', @LockTimeout=0; SELECT @r Value").ToListAsync(token);
        if(locked[0]<0) return;
        long run=0;
        bool requested=false;
        var cfg=configuration.GetSection("WallyballRatings").Get<RatingParameters>()??new();
        var configurationDocument=JsonSerializer.SerializeToNode(cfg,Json).AsObject();
        configurationDocument["sourceVersion"]=SourceVersion;
        var parameters=configurationDocument.ToJsonString(Json);
        var date=DateOnly.FromDateTime(DateTime.Today);
        try
        {
            var interrupted=await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrRun SET State='Failed',FinishedUtc=SYSUTCDATETIME(),Failure='Interrupted. Requeued.' WHERE State='Calculating'",token);
            if(interrupted>0) await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Pending=1,Progress=NULL WHERE Id=1",token);
            var queue=await db.Database.SqlQuery<Queue>($@"SELECT Enabled,Pending,ProcessedRevision,ScannedDate,
                COALESCE(CHANGE_TRACKING_CURRENT_VERSION(),CONVERT(bigint,0)) Revision,RetryAfterUtc,PublishedRun,LastCheckedUtc FROM dbo.WsrPublication WHERE Id=1").SingleAsync(token);
            if(!queue.Enabled || queue.RetryAfterUtc>DateTime.UtcNow) return;
            requested=queue.Pending;
            if(queue.RetryAfterUtc.HasValue)
                await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET RetryAfterUtc=NULL WHERE Id=1",token);
            if(cfg.MinimumGames<1 || cfg.MinimumDates<1 || cfg.MinimumOpponents<1 || cfg.MaximumDeviation<=0 ||
                cfg.ActiveMonths<1 || cfg.PriorDeviation<=0 || cfg.AnnualDrift<0 || cfg.MarginWeight is <0 or >.35 ||
                cfg.NightCorrelation is <0 or >1) throw new InvalidOperationException("Invalid WSR configuration.");
            if(await db.Database.SqlQuery<int>($"SELECT CASE WHEN CHANGE_TRACKING_CURRENT_VERSION() IS NULL THEN 0 ELSE 1 END Value").SingleAsync(token)==0)
                throw new InvalidOperationException("WSR requires the source change-tracking migration.");
            var last=await db.Database.SqlQuery<Previous>($"SELECT Id,SourceHash,SkillHash,Algorithm,Parameters FROM dbo.WsrRun WHERE Id={queue.PublishedRun}").FirstOrDefaultAsync(token);
            bool sameModel=last?.Algorithm==SkillModels.Version && last.Parameters==parameters;
            if(!queue.Pending && sameModel && queue.ProcessedRevision==queue.Revision && queue.ScannedDate==date &&
                queue.LastCheckedUtc>DateTime.UtcNow.AddMinutes(-10)) return;
            await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Progress='Checking competitive evidence' WHERE Id=1",token);
            RatingEvidence evidence;
            await using(var read=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token))
            {
                evidence=await Read(db,date);
                await read.CommitAsync(token);
            }
            var hash=evidence.Fingerprint();
            var skillHash=evidence.SkillFingerprint();
            if(!queue.Pending && sameModel && hash==last.SourceHash)
            {
                // A directory edit, sign-in, or bookkeeping write with no change to game evidence.
                await db.Database.ExecuteSqlInterpolatedAsync($@"UPDATE dbo.WsrPublication SET Progress=NULL,LastCheckedUtc=SYSUTCDATETIME(),
                    ProcessedRevision={queue.Revision},ScannedDate={date},FailureCount=0,RetryAfterUtc=NULL WHERE Id=1",token);
                return;
            }
            bool reuse=!queue.Pending && sameModel && last.SkillHash==skillHash;

            await using(var begin=await db.Database.BeginTransactionAsync(token))
            {
                run=(await db.Database.SqlQuery<long>($@"INSERT dbo.WsrRun(Algorithm,Parameters,SourceHash,SkillHash,SourceRevision,Cutoff,TriggerSource,State)
                    OUTPUT inserted.Id Value VALUES({SkillModels.Version},{parameters},{hash},{skillHash},{queue.Revision},{date},
                    {(reuse?"Coverage refresh":queue.Pending?"Requested":"Competitive evidence")},'Calculating')").ToListAsync(token)).Single();
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrPublication SET Pending=0, Progress={(reuse?"Updating source coverage":"Fitting Current Skill and All Time Career")} WHERE Id=1",token);
                await begin.CommitAsync(token);
            }
            log.LogInformation(new EventId(3101,"WsrCalculation"),"Preparing WSR publication {RunId} at source revision {Revision}",run,queue.Revision);
            var result=RatingPublication.Build(evidence,cfg,reuse?await PreviousFit(db,last.Id):null);
            if(result.Players.Any(p=>p.Standing.Rating.HasValue && (!double.IsFinite(p.Standing.Rating.Value) ||
                !(p.Standing.Deviation>0))) || result.Fit.Predictions.Count!=evidence.Games.Count(g=>g.Eligible))
                throw new InvalidOperationException("Rating snapshot validation failed.");
            await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Progress='Verifying sources and publishing' WHERE Id=1",token);
            await using(var publish=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token))
            {
                if(date!=DateOnly.FromDateTime(DateTime.Today) || (await Read(db,date)).Fingerprint()!=hash)
                {
                    await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrRun SET State='Stale',FinishedUtc=SYSUTCDATETIME() WHERE Id={run}",token);
                    // Keep the previous checkpoint. The next poll consumes the entire committed batch.
                    await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Progress=NULL,ScannedDate=NULL WHERE Id=1",token);
                    await publish.CommitAsync(token); return;
                }
                await Publish(db,run,evidence,result,token);
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrPublication SET ProcessedRevision={queue.Revision},ScannedDate={date},Progress=NULL,RetryAfterUtc=NULL,FailureCount=0 WHERE Id=1",token);
                await publish.CommitAsync(token);
            }
        }
        catch(Exception)
        {
            if(run>0) await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.WsrRun SET State='Failed',Failure='Calculation failed. Review server logs and retry.',FinishedUtc=SYSUTCDATETIME() WHERE Id={run}");
            else await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrRun(Algorithm,Parameters,SourceHash,Cutoff,TriggerSource,State,Failure,FinishedUtc)
                VALUES({SkillModels.Version},{parameters},{new string('0',64)},{date},'Source check','Failed','Source read failed. Review server logs and retry.',SYSUTCDATETIME())");
            await db.Database.ExecuteSqlInterpolatedAsync($@"UPDATE dbo.WsrPublication SET Pending=CASE WHEN {requested} = 1 THEN 1 ELSE Pending END,
                Progress=NULL,FailureCount=FailureCount+1,ScannedDate=NULL,
                RetryAfterUtc=DATEADD(second,CASE WHEN FailureCount<4 THEN 10*POWER(2,FailureCount) ELSE 180 END,SYSUTCDATETIME()) WHERE Id=1");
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
        var games=evidence.Games.Where(g=>g.Eligible).Select(g=>new {g.Id,g.Date,g.Event,g.A,g.B,g.ScoreA,g.ScoreB,g.Target,g.Participation,
            Prediction=result.Fit.Predictions[g.Id]}).ToArray();
        await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrGame SELECT {run},Id,Played,Format,Document FROM OPENJSON({Serialize(games)})
            WITH(Id varchar(240) '$.id',Played date '$.date',Format varchar(40) '$.event.format',Document nvarchar(max) '$' AS JSON);
            INSERT dbo.WsrGamePlayer SELECT RunId,player.Value,SourceId FROM dbo.WsrGame
            CROSS APPLY (SELECT VALUE FROM OPENJSON(Document,'$.a') UNION ALL SELECT VALUE FROM OPENJSON(Document,'$.b')) player
            WHERE RunId={run}",token);
        await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrIssue(RunId,Source,Event,Format,Reason)
            SELECT {run},source,event,format,reason FROM OPENJSON({Serialize(result.Issues)})
            WITH(source nvarchar(240),event nvarchar(240),format nvarchar(50),reason nvarchar(180))",token);
        var byModel=result.Players.ToLookup(p=>p.Standing.Model);
        var summary=Serialize(new[]{"Current","Career"}.ToDictionary(m=>m,m=>byModel[m]).ToDictionary(item=>item.Key,item=> {
            var g=item.Value;return new {
            Rated=g.Count(p=>p.Standing.Games>0),Established=g.Count(p=>p.Standing.Reliability=="Established"),
            Provisional=g.Count(p=>p.Standing.Reliability=="Provisional"),Unrated=g.Count(p=>p.Standing.Games==0),
            Eligible=games.Length,Excluded=evidence.Games.Count-games.Length,Pools=g.Where(p=>p.Standing.Pool!=null).Select(p=>p.Standing.Pool).Distinct().Count()};}));
        await db.Database.ExecuteSqlInterpolatedAsync($@"UPDATE dbo.WsrRun SET State='Published',FinishedUtc=SYSUTCDATETIME(),
            Coverage={Serialize(result.Coverage)},Summary={summary} WHERE Id={run};
            UPDATE dbo.WsrPublication SET PublishedRun={run},LastCheckedUtc=SYSUTCDATETIME() WHERE Id=1",token);
    }
}
