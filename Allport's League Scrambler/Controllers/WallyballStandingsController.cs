using System;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json.Linq;

namespace Allport_s_League_Scrambler.Controllers;

[ApiController,Authorize(Roles="Admin"),Route("api/wallyball-standings")]
[ResponseCache(NoStore=true,Location=ResponseCacheLocation.None)]
public sealed class WallyballStandingsController(RatingWorker worker):ControllerBase
{
    public sealed record StatusRow(long? PublishedRun,bool Pending,DateTime? LastCheckedUtc,string State,string Failure,
        DateTime? PublishedUtc,string Algorithm,string Summary,string Coverage,bool Enabled,bool Dirty,string Progress,DateTime? RetryAfterUtc,int Profiles,int ActiveMonths,string SourceVersion);
    [HttpGet("status")]
    public async Task<IActionResult> Status()
    {
        await using var db=new DataContext();
        var status=await db.Database.SqlQuery<StatusRow>($@"SELECT p.PublishedRun,p.Pending,p.LastCheckedUtc,
            latest.State,latest.Failure,r.FinishedUtc PublishedUtc,r.Algorithm,r.Summary,r.Coverage,p.Enabled,p.Progress,p.RetryAfterUtc,
            CAST(CASE WHEN p.ProcessedRevision<>COALESCE(CHANGE_TRACKING_CURRENT_VERSION(),0) THEN 1 ELSE 0 END AS bit) Dirty,
            COALESCE(TRY_CONVERT(int,JSON_VALUE(r.Parameters,'$.activeMonths')),24) ActiveMonths, (SELECT COUNT(*) FROM dbo.Player) Profiles,
            JSON_VALUE(r.Parameters,'$.sourceVersion') SourceVersion FROM dbo.WsrPublication p
            LEFT JOIN dbo.WsrRun r ON r.Id=p.PublishedRun OUTER APPLY(SELECT TOP(1) State,Failure FROM dbo.WsrRun ORDER BY Id DESC) latest WHERE p.Id=1").SingleAsync();
        var summary=status.Summary==null?null:JObject.Parse(status.Summary);
        if(summary!=null) foreach(var mode in summary.Properties())
            mode.Value["unrated"]=Math.Max(0,status.Profiles-(int)mode.Value["rated"]);
        static DateTime? Utc(DateTime? value)=>value.HasValue?DateTime.SpecifyKind(value.Value,DateTimeKind.Utc):null;
        return Ok(new { status.PublishedRun,LastCheckedUtc=Utc(status.LastCheckedUtc),PublishedUtc=Utc(status.PublishedUtc),status.Algorithm,status.SourceVersion,
            conservativeOfficialRanks=status.Algorithm is "WSR-1.0" or "WSR-1.1",
            Failure=status.RetryAfterUtc.HasValue?status.Failure:null,status.Progress,RetryAfterUtc=Utc(status.RetryAfterUtc),status.Enabled,status.ActiveMonths,
            freshness=!status.Enabled?"Ready for initial calculation":status.RetryAfterUtc!=null?"Failed":status.State=="Calculating"||status.Progress!=null?"Calculating":
                status.State=="Stale" && status.Dirty?"Stale":status.Pending||status.Dirty?"Recalculation pending":status.PublishedRun.HasValue?"Current":"Recalculation pending",
            summary,coverage=status.Coverage==null?null:JArray.Parse(status.Coverage) });
    }

    public sealed record InitialRequest(bool ConfirmExistingWallyball=false);
    [HttpPost("initial"),SameOrigin]
    public async Task<IActionResult> Initial(InitialRequest request)
    {
        await using var db=new DataContext();
        await using var tx=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
        int changed=await db.Database.ExecuteSqlRawAsync("UPDATE dbo.WsrPublication SET Enabled=1,Pending=1 WHERE Id=1 AND Enabled=0");
        if(changed==1 && request.ConfirmExistingWallyball && LeagueAccess.TryGetAccountId(User,out var actor))
            await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrSportReview(LeagueId,Sport,Evidence)
                SELECT l.ID,'Wallyball',{("Existing unclassified events confirmed by administrator account "+actor)}
                FROM dbo.LeagueType l WHERE NOT EXISTS(SELECT 1 FROM dbo.WsrSportReview r WHERE r.LeagueId=l.ID)
                AND NOT EXISTS(SELECT 1 FROM dbo.EventFacility f WHERE f.LeagueId=l.ID AND NULLIF(LTRIM(RTRIM(f.Sport)),'') IS NOT NULL)
                AND NOT EXISTS(SELECT 1 FROM dbo.PickupSeries s WHERE s.LegacyLeagueId=l.ID)");
        await tx.CommitAsync();worker.Wake();
        return Accepted();
    }

    [HttpPost("recalculate"),SameOrigin]
    public async Task<IActionResult> Recalculate(long? publishedRun=null)
    {
        await using var db=new DataContext();
        await db.Database.ExecuteSqlInterpolatedAsync($@"UPDATE dbo.WsrPublication SET Pending=1,RetryAfterUtc=NULL WHERE Id=1 AND Enabled=1 AND (Pending=0 OR RetryAfterUtc IS NOT NULL)
            AND ({publishedRun} IS NULL OR PublishedRun={publishedRun})
            AND COALESCE((SELECT TOP(1) State FROM dbo.WsrRun ORDER BY Id DESC),'')<>'Calculating'");
        worker.Wake();
        return Accepted();
    }

    public sealed record Row(string Document,string Name,int PlayerId,double? Rating,int? Pool,int? Rank,int? GenderRank,long SortPosition,
        string Reliability,bool Active,int Games,double? WinPercent);
    private static Task<bool> Published(DataContext db,long run)=>db.Database.SqlQuery<int>(
        $"SELECT 1 Value FROM dbo.WsrRun WHERE Id={run} AND State='Published'").AnyAsync();
    [HttpGet("players")]
    public async Task<IActionResult> Players(long run,string model="Current",string search="",string reliability="Rated",string activity="All",
        string sort="Rank",int page=1,string gender="All")
    {
        if(run<1 || model is not ("Current" or "Career") || search?.Length>150 || page is <1 or >100000 ||
            reliability is not ("All" or "Rated" or "Established" or "Provisional" or "Unrated") || activity is not ("All" or "Active" or "Inactive") ||
            sort is not ("Rank" or "Rating" or "Conservative" or "Games" or "Wins" or "Name") ||
            gender is not ("All" or "Male" or "Female" or "Unspecified")) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        // Both windows see the complete gender population. Only official ranks are pool-specific.
        // Statistical positions use full stored precision, with permanent player ID breaking exact ties.
        var rows=db.Database.SqlQuery<Row>($@"SELECT JSON_QUERY(w.Document,'$.standing') Document,CONCAT(p.FirstName,' ',p.LastName) Name,p.Id PlayerId,w.Rating,
            CASE WHEN {gender}<>'All' AND w.Rank IS NOT NULL THEN
                COUNT(w.Rank) OVER (PARTITION BY w.Pool ORDER BY w.Rank,p.Id ROWS UNBOUNDED PRECEDING) END GenderRank,
            ROW_NUMBER() OVER (ORDER BY
                CASE WHEN {sort}='Rating' THEN w.Rating END DESC,
                CASE WHEN {sort}='Conservative' THEN w.RankingValue END DESC,
                CASE WHEN {sort}='Games' THEN COALESCE(w.Games,0) END DESC,
                CASE WHEN {sort}='Wins' THEN w.WinPercent END DESC,
                CASE WHEN {sort}='Name' THEN CONCAT(p.FirstName,' ',p.LastName) END,
                p.Id) SortPosition,
            w.Pool,w.Rank,COALESCE(w.Reliability,'Unrated') Reliability,COALESCE(w.Active,CAST(0 AS bit)) Active,COALESCE(w.Games,0) Games,w.WinPercent
            FROM dbo.Player p LEFT JOIN dbo.WsrPlayer w ON w.RunId={run} AND w.Model={model} AND w.PlayerId=p.Id
            WHERE {gender}='All' OR {gender}=CASE LTRIM(RTRIM(p.Gender))
                WHEN 'Male' THEN 'Male' WHEN 'Female' THEN 'Female' ELSE 'Unspecified' END");
        if(!string.IsNullOrWhiteSpace(search)) rows=rows.Where(p=>p.Name.Contains(search.Trim()));
        if(reliability=="Rated") rows=rows.Where(p=>p.Games>0);
        else if(reliability!="All") rows=rows.Where(p=>p.Reliability==reliability);
        if(activity!="All") rows=rows.Where(p=>p.Active==(activity=="Active"));
        var count=await rows.CountAsync();
        var ordered=sort=="Rank"
            ? rows.OrderBy(p=>p.Rank==null).ThenBy(p=>p.Pool).ThenBy(p=>p.Rank).ThenByDescending(p=>p.Rating).ThenBy(p=>p.PlayerId)
            : rows.OrderBy(p=>p.SortPosition);
        var data=await ordered.Skip((page-1)*50).Take(50).ToListAsync();
        return Ok(new { count, gender, sort, rows=data.Select(p=> {
            var row=p.Document==null?Unrated(p.PlayerId,p.Name,model):JObject.Parse(p.Document);
            row["name"]=p.Name;
            row["genderRank"]=p.GenderRank;
            long? position=sort switch {
                "Rank"=>gender=="All"?p.Rank:p.GenderRank,
                "Rating" when p.Rating==null=>null,
                _=>p.SortPosition
            };
            row["position"]=position;
            return row;
        }) });
    }

    private static JObject Unrated(int id,string name,string model) => JObject.Parse(RatingWorker.Serialize(
        new PlayerStanding(id,name,model,null,null,null,null,null,"Unrated",["No eligible games"],false,false,0,0,0,0,0,0,null,null,null,0,0,0,null,false)));

    [HttpGet("players/{id:int}")]
    public async Task<IActionResult> Player(long run,int id)
    {
        if(run<1 || id<=0) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        var data=await db.Database.SqlQuery<string>($"SELECT Document Value FROM dbo.WsrPlayer WHERE RunId={run} AND PlayerId={id} ORDER BY Model").ToListAsync();
        var name=await db.Players.Where(p=>p.Id==id).Select(p=>p.FirstName+" "+p.LastName).SingleOrDefaultAsync();
        if(name==null) return NotFound();
        if(data.Count==0) return Ok(new[]{"Current","Career"}.Select(m=>new {standing=Unrated(id,name,m), history=Array.Empty<object>(),formats=Array.Empty<object>()}));
        var docs=data.Select(JObject.Parse).ToArray();
        foreach(var d in docs) d["standing"]["name"]=name;
        var current=docs.SingleOrDefault(d=>(string)d["standing"]["model"]=="Current");
        if((double?)current?["standing"]["rating"] is double currentRating)
        {
            var parameters=await db.Database.SqlQuery<string>($"SELECT Parameters AS Value FROM dbo.WsrRun WHERE Id={run}").SingleAsync();
            var games=await db.Database.SqlQuery<PeakGameRow>($@"
                SELECT g.Played,JSON_QUERY(g.Document,'$.a') SideA,JSON_QUERY(g.Document,'$.b') SideB
                FROM dbo.WsrGamePlayer p JOIN dbo.WsrGame g ON g.RunId=p.RunId AND g.SourceId=p.SourceId
                WHERE p.RunId={run} AND p.PlayerId={id}").ToListAsync();
            var playingDates=games.Select(g=>g.Played).Distinct().Order().ToArray();
            current["playingDates"]=JArray.Parse(RatingWorker.Serialize(playingDates));
            var history=JsonSerializer.Deserialize<HistoricalEstimate[]>(current["history"].ToString(),RatingWorker.Json);
            var peak=CurrentSkillPeak.From(history,games.Select(g=>g.ForPlayer(id)),
                JsonSerializer.Deserialize<RatingParameters>(parameters,RatingWorker.Json),currentRating);
            if(peak!=null) current["peak"]=JObject.Parse(RatingWorker.Serialize(peak));
        }
        return Ok(docs);
    }
    public sealed record PeakGameRow(DateOnly Played,string SideA,string SideB)
    {
        public PeakGame ForPlayer(int id)
        {
            var a=JsonSerializer.Deserialize<int[]>(SideA);
            return new(Played,a.Contains(id)?JsonSerializer.Deserialize<int[]>(SideB):a);
        }
    }
    [HttpGet("king-queen/{leagueId:int}/{number:int}/priorities")]
    public async Task<IActionResult> DrawPriorities(int leagueId,int number)
    {
        if (leagueId <= 0 || number <= 0) return BadRequest();
        using var db = new DataContext();
        var teams = await db.KingQueenTeam.AsNoTracking()
            .Where(t => t.LeagueID == leagueId && t.ScrambleNumber == number).OrderBy(t => t.Id)
            .Select(t => new { teamId = t.Id, t.DateOfTeam, saved = t.ScrambleWithScoresToBeSaved,
                membersByAssociationId = t.KingQueenPlayers.OrderBy(p => p.Id).Select(p => p.PlayerId).ToArray() })
            .ToListAsync();
        if (teams.Count == 0) return NotFound();
        var record = await db.Set<Models.KingQueenPriorityHistory>().FindAsync(leagueId, number);
        var snapshot = record == null ? null : JObject.Parse(record.Document);
        var retained = snapshot?["retainedTop"]?.Values<int>().ToHashSet();
        var generated = snapshot?["teams"]?.SelectMany(t => t["players"].Values<int>()
            .Select((id,index) => new { id, teamId=(int)t["teamId"], position=index+1 })).ToDictionary(p=>p.id);
        var currentList = await db.KingQueenTopPlayer.AsNoTracking().Where(p => p.LeagueId == leagueId)
            .Select(p => new { p.PlayerId,p.Rank }).ToListAsync();
        var ranks = currentList.GroupBy(p=>p.PlayerId).ToDictionary(g=>g.Key,g=>g.Min(p=>p.Rank));
        return Ok(new { leagueId, scrambleNumber = number, evidence = record?.Evidence ?? "Unresolved",
            generation = snapshot, teams = teams.Select(t => new { t.teamId,t.DateOfTeam,t.saved,
                seats = t.membersByAssociationId.Select((id,index) => {
                    var original = generated?.GetValueOrDefault(id);
                    return new { playerId=id, associationPosition=index+1, originalTeamId=original?.teamId,
                        originalPosition=original?.position, designatedTop=original==null?(bool?)null:retained?.Contains(id),
                        firstSeatMatchesCurrentList=index==0 && ranks.ContainsKey(id),
                        currentLeagueListRank=ranks.TryGetValue(id,out var rank)?rank:(int?)null };
                })
            }) });
    }

    [HttpGet("players/{id:int}/games")]
    public async Task<IActionResult> Games(long run,int id,string format="",DateOnly? from=null, DateOnly? to=null,int page=1)
    {
        if(run<1 || id<1 || page is <1 or >100000 || from>to || format?.Length>50) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        var games=db.Database.SqlQuery<GameRow>($@"SELECT g.SourceId,g.Played,g.Format,g.Document FROM dbo.WsrGame g
            JOIN dbo.WsrGamePlayer p ON p.RunId=g.RunId AND p.SourceId=g.SourceId WHERE g.RunId={run} AND p.PlayerId={id}");
        if(!string.IsNullOrEmpty(format)) games=games.Where(g=>g.Format==format);
        if(from.HasValue) games=games.Where(g=>g.Played>=from);
        if(to.HasValue) games=games.Where(g=>g.Played<=to);
        var count=await games.CountAsync();
        var data=(await games.OrderByDescending(g=>g.Played).ThenBy(g=>g.SourceId).Skip((page-1)*25).Take(25)
            .Select(g=>g.Document).ToListAsync()).Select(JObject.Parse).ToArray();
        var ids=data.SelectMany(g=>g["a"].Concat(g["b"]).Select(x=>(int)x)).Distinct().ToArray();
        var names=await db.Database.SqlQuery<Person>($"SELECT PlayerId,Name FROM dbo.WsrPlayer WHERE RunId={run} AND Model='Current'")
            .Where(p=>ids.Contains(p.PlayerId)).ToDictionaryAsync(p=>p.PlayerId,p=>p.Name);
        return Ok(new {count,rows=data,names});
    }
    public sealed record GameRow(string SourceId,DateOnly Played,string Format,string Document);
    public sealed record Person(int PlayerId,string Name);

    [HttpGet("issues")]
    public async Task<IActionResult> Issues(long run,int page=1,string format="")
    {
        if(run<1 || page is <1 or >100000 || format?.Length>50) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        var issues=db.Database.SqlQuery<EvidenceIssue>($"SELECT Source,Event,Format,Reason FROM dbo.WsrIssue WHERE RunId={run}");
        if(!string.IsNullOrEmpty(format)) issues=issues.Where(i=>i.Format==format);
        return Ok(new { count=await issues.CountAsync(),rows=await issues.OrderBy(i=>i.Source).ThenBy(i=>i.Reason)
            .Skip((page-1)*50).Take(50).ToListAsync() });
    }
}
