using System;
using System.Linq;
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
        DateTime? PublishedUtc,string Algorithm,string Summary,string Coverage);
    [HttpGet("status")]
    public async Task<IActionResult> Status()
    {
        await using var db=new DataContext();
        var status=await db.Database.SqlQuery<StatusRow>($@"SELECT p.PublishedRun,p.Pending,p.LastCheckedUtc,
            latest.State,latest.Failure,r.FinishedUtc PublishedUtc,r.Algorithm,r.Summary,r.Coverage FROM dbo.WsrPublication p
            LEFT JOIN dbo.WsrRun r ON r.Id=p.PublishedRun OUTER APPLY(SELECT TOP(1) State,Failure FROM dbo.WsrRun ORDER BY Id DESC) latest WHERE p.Id=1").SingleAsync();
        return Ok(new { status.PublishedRun,status.LastCheckedUtc,status.PublishedUtc,status.Algorithm,status.Failure,
            freshness=status.State=="Calculating"?"Calculating":status.Pending?"Recalculation pending":status.State=="Published"?"Current":status.State??"Recalculation pending",
            summary=status.Summary==null?null:JObject.Parse(status.Summary),coverage=status.Coverage==null?null:JArray.Parse(status.Coverage) });
    }

    [HttpPost("recalculate"),SameOrigin]
    public async Task<IActionResult> Recalculate()
    {
        await using var db=new DataContext();
        await db.Database.ExecuteSqlRawAsync(@"UPDATE dbo.WsrPublication SET Pending=1 WHERE Id=1 AND Pending=0
            AND COALESCE((SELECT TOP(1) State FROM dbo.WsrRun ORDER BY Id DESC),'')<>'Calculating'");
        worker.Wake();
        return Accepted();
    }

    public sealed record Row(string Document,string Name,int PlayerId,double? Rating,double? RankingValue,int? Pool,int? Rank,
        string Reliability,bool Active,int Games,double? WinPercent);
    private static Task<bool> Published(DataContext db,long run)=>db.Database.SqlQuery<int>(
        $"SELECT 1 Value FROM dbo.WsrRun WHERE Id={run} AND State='Published'").AnyAsync();
    [HttpGet("players")]
    public async Task<IActionResult> Players(long run,string model="Current",string search="",string reliability="Rated",string activity="All",
        string sort="Rank",int page=1)
    {
        if(run<1 || model is not ("Current" or "Career") || search?.Length>150 || page is <1 or >100000 ||
            reliability is not ("All" or "Rated" or "Established" or "Provisional" or "Unrated") || activity is not ("All" or "Active" or "Inactive") ||
            sort is not ("Rank" or "Rating" or "Games" or "Wins" or "Name")) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        var rows=db.Database.SqlQuery<Row>($@"SELECT JSON_QUERY(Document,'$.standing') Document,Name,PlayerId,Rating,RankingValue,
            Pool,Rank,Reliability,Active,Games,WinPercent FROM dbo.WsrPlayer WHERE RunId={run} AND Model={model}");
        if(!string.IsNullOrWhiteSpace(search)) rows=rows.Where(p=>p.Name.Contains(search.Trim()));
        if(reliability=="Rated") rows=rows.Where(p=>p.Games>0);
        else if(reliability!="All") rows=rows.Where(p=>p.Reliability==reliability);
        if(activity!="All") rows=rows.Where(p=>p.Active==(activity=="Active"));
        var count=await rows.CountAsync();
        var ordered=sort switch { "Rating"=>rows.OrderByDescending(p=>p.Rating),"Games"=>rows.OrderByDescending(p=>p.Games),
            "Wins"=>rows.OrderByDescending(p=>p.WinPercent),"Name"=>rows.OrderBy(p=>p.Name),
            _=>rows.OrderBy(p=>p.Rank==null).ThenBy(p=>p.Pool).ThenBy(p=>p.Rank).ThenByDescending(p=>p.RankingValue) };
        var data=await ordered.ThenBy(p=>p.PlayerId).Skip((page-1)*50).Take(50).Select(p=>p.Document).ToListAsync();
        return Ok(new { count, rows=data.Select(JObject.Parse) });
    }

    [HttpGet("players/{id:int}")]
    public async Task<IActionResult> Player(long run,int id)
    {
        if(run<1 || id<=0) return BadRequest();
        await using var db=new DataContext();
        if(!await Published(db,run)) return NotFound();
        var data=await db.Database.SqlQuery<string>($"SELECT Document Value FROM dbo.WsrPlayer WHERE RunId={run} AND PlayerId={id} ORDER BY Model").ToListAsync();
        return data.Count==0?NotFound():Ok(data.Select(JObject.Parse));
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
