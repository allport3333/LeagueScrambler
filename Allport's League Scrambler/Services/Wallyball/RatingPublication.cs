using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed record PlayerStanding(int Id,string Name,string Model,double? Rating,double? Deviation,double? RankingValue,
    int? Rank,int? Pool,string Reliability,string[] Reasons,bool Active,bool Recent,int Games,int Wins,int Losses,int Ties,
    long PointsFor,long PointsAgainst,double? WinPercent,double? Margin,DateOnly? LastPlayed,int Days,int Opponents,int Teammates,double? Trend,bool LimitedComparison);
public sealed record FormatLine(string Format,int Games,int Wins,int Losses,int Ties,long PointsFor,long PointsAgainst,int Events);
public sealed record PlayerResult(PlayerStanding Standing,SkillPoint[] History,FormatLine[] Formats);
public sealed record ParticipationCoverage(int RecordedLineups,int VerifiedAttendance,int Inferred,int VerifiedSubstitutes,int Unresolved);
public sealed record CoverageLine(string Format,int Events,int Games,int BothScores,int Opponents,int Participants,int Sport,
    int Eligible,int Excluded,int Players,DateOnly? First,DateOnly? Last,int UnpairedSources,Dictionary<string,int> Reasons,
    ParticipationCoverage Participation=null);
public sealed record EvidenceIssue(string Source,string Event,string Format,string Reason);
public sealed record Publication(List<PlayerResult> Players,CoverageLine[] Coverage,EvidenceIssue[] Issues,SkillFit Fit);

public static class RatingPublication
{
    internal static List<string> ProvisionalReasons(int games,int dates,int opponents,double? deviation,RatingParameters config)
    {
        var reasons=new List<string>();
        if(games<config.MinimumGames) reasons.Add($"Fewer than {config.MinimumGames} games");
        if(dates<config.MinimumDates) reasons.Add($"Fewer than {config.MinimumDates} dates");
        if(opponents<config.MinimumOpponents) reasons.Add($"Fewer than {config.MinimumOpponents} opponents");
        if(deviation>config.MaximumDeviation) reasons.Add("High model uncertainty");
        return reasons;
    }
    // A single bridge player can connect otherwise isolated fields. Mark the whole pool
    // as weakly comparable even when its members clear the individual precision threshold.
    private static HashSet<int> WeakPools(RatingGame[] games,Dictionary<int,int> pools)
    {
        var neighbors=pools.Keys.ToDictionary(id=>id,_=>new HashSet<int>());
        foreach(var g in games)
        {
            var ids=g.A.Concat(g.B).ToArray();
            foreach(var id in ids) foreach(var other in ids) if(id!=other) neighbors[id].Add(other);
        }
        var weak=new HashSet<int>();
        var order=new Dictionary<int,int>();
        var low=new Dictionary<int,int>();
        void Visit(int id,int parent)
        {
            order[id]=low[id]=order.Count+1;
            int children=0;
            foreach(var other in neighbors[id])
            {
                if(!order.ContainsKey(other))
                {
                    children++;Visit(other,id);low[id]=Math.Min(low[id],low[other]);
                    if(parent!=0 && low[other]>=order[id]) weak.Add(pools[id]);
                }
                else if(other!=parent) low[id]=Math.Min(low[id],order[other]);
            }
            if(parent==0 && children>1) weak.Add(pools[id]);
        }
        foreach(var id in neighbors.Keys) if(!order.ContainsKey(id)) Visit(id,0);
        return weak;
    }
    private static double? Trend(SkillPoint[] history,DateOnly? last)
    {
        var points=history.Where(p=>p.Date<=last).TakeLast(2).ToArray();
        return points.Length<2?null:points[1].Rating-points[0].Rating;
    }

    public static Publication Build(RatingEvidence evidence,RatingParameters config,SkillFit previousFit=null)
    {
        var games=evidence.Games.Where(g=>g.Eligible).ToArray();
        var fit=previousFit??SkillModels.Fit(games,evidence.Cutoff,config);
        var output=new List<PlayerResult>();
        var weakPools=WeakPools(games,fit.Pools);
        var byPlayer=games.SelectMany(g=>g.A.Concat(g.B).Select(id=>(id,g))).ToLookup(row=>row.id,row=>row.g);
        foreach(var (id,name) in evidence.Players)
        {
            var played=byPlayer[id].ToArray();
            var lines=played.GroupBy(g=>g.Event.Format).OrderBy(g=>g.Key).Select(group=>
            {
                var scores=group.Select(g=>g.A.Contains(id)?(x:g.ScoreA.Value,y:g.ScoreB.Value):(x:g.ScoreB.Value,y:g.ScoreA.Value)).ToArray();
                return new FormatLine(group.Key,scores.Length,scores.Count(s=>s.x>s.y),scores.Count(s=>s.x<s.y),scores.Count(s=>s.x==s.y),
                    scores.Sum(s=>(long)s.x),scores.Sum(s=>(long)s.y),group.Select(g=>g.Event.Id).Distinct().Count());
            }).ToArray();
            var dates=played.Select(g=>g.Date).Distinct().Order().ToArray();
            DateOnly? last=dates.Length==0?null:dates[^1];
            var opponents=played.SelectMany(g=>g.A.Contains(id)?g.B:g.A).Distinct().Count();
            var teammates=played.SelectMany(g=>g.A.Contains(id)?g.A:g.B).Where(p=>p!=id).Distinct().Count();
            bool active=last>=evidence.Cutoff.AddMonths(-config.ActiveMonths),recent=last>=evidence.Cutoff.AddDays(-90);
            int wins=lines.Sum(f=>f.Wins);long pf=lines.Sum(f=>f.PointsFor),pa=lines.Sum(f=>f.PointsAgainst);
            foreach(var model in new[]{"Current","Career"})
            {
                var history=(model=="Current"?fit.Current:fit.Career).GetValueOrDefault(id)?.ToArray()??[];
                var value=history.LastOrDefault();
                var reasons=ProvisionalReasons(played.Length,dates.Length,opponents,value?.Deviation,config);
                string status=value==null?"Unrated":reasons.Count>0?"Provisional":"Established";
                var standing=new PlayerStanding(id,name,model,value?.Rating,value?.Deviation,value?.Rating-value?.Deviation,null,
                    value==null?null:fit.Pools[id],status,reasons.ToArray(),active,recent,played.Length,wins,lines.Sum(f=>f.Losses),
                    lines.Sum(f=>f.Ties),pf,pa,played.Length==0?null:100d*wins/played.Length,played.Length==0?null:(double)(pf-pa)/played.Length,
                    last,dates.Length,opponents,teammates,Trend(history,model=="Career"?evidence.Cutoff:last),value!=null && weakPools.Contains(fit.Pools[id]));
                output.Add(new(standing,history,lines));
            }
        }
        foreach(var pool in output.Where(p=>p.Standing.Reliability=="Established" && (p.Standing.Model=="Career"||p.Standing.Active))
            .GroupBy(p=>(p.Standing.Model,p.Standing.Pool)).ToArray())
        {
            int rank=1;
            foreach(var p in pool.OrderByDescending(p=>p.Standing.Rating).ThenBy(p=>p.Standing.Id))
                output[output.IndexOf(p)]=p with {Standing=p.Standing with {Rank=rank++}};
        }
        var issues=evidence.Issues.Select(i=>new EvidenceIssue(i.Source,i.Event.Name,i.Event.Format,i.Reason))
            .Concat(evidence.Games.SelectMany(g=>g.Issues.Select(reason=>new EvidenceIssue(g.Id,g.Event.Name,g.Event.Format,reason))))
            .OrderBy(i=>i.Source,StringComparer.Ordinal).ThenBy(i=>i.Reason,StringComparer.Ordinal).ToArray();
        CoverageLine Coverage(string format,Func<RatingEvent,bool> include)
        {
            var rows=evidence.Games.Where(g=>include(g.Event)).ToArray();
            var eligible=rows.Where(g=>g.Eligible).ToArray();
            var sourceIssues=evidence.Issues.Where(i=>include(i.Event)).ToArray();
            var reasons=rows.SelectMany(g=>g.Issues).Concat(sourceIssues.Select(i=>i.Reason)).CountBy(x=>x).ToDictionary();
            var participation=format!="Rotating Pairs" ? null : new ParticipationCoverage(
                eligible.Count(g=>g.Participation?.Source==RatingParticipation.Lineup),
                eligible.Count(g=>g.Participation?.Source==RatingParticipation.Attendance),
                eligible.Count(g=>g.Participation?.Source==RatingParticipation.Inferred),
                eligible.Count(g=>g.Participation?.VerifiedSubstitute==true),
                rows.Count(g=>g.Participation?.Source==RatingParticipation.Unresolved));
            return new(format,evidence.Events.Values.Where(include).Select(e=>e.Id).Distinct().Count(),rows.Length,
                rows.Count(g=>g.ScoreA.HasValue&&g.ScoreB.HasValue),rows.Count(g=>g.Opponents),
                rows.Count(g=>g.A.Length>0 && g.B.Length>0 && !g.Issues.Any(RatingEvidence.IsParticipationIssue)),
                rows.Count(g=>string.Equals(g.Event.Sport,"Wallyball",StringComparison.OrdinalIgnoreCase)),eligible.Length,rows.Length-eligible.Length,
                eligible.SelectMany(g=>g.A.Concat(g.B)).Distinct().Count(),eligible.Min(g=>(DateOnly?)g.Date),eligible.Max(g=>(DateOnly?)g.Date),sourceIssues.Length,reasons,participation);
        }
        var coverage=evidence.Events.Values.Select(e=>e.Format).Distinct().Order().Select(f=>Coverage(f,e=>e.Format==f))
            .Append(Coverage("Combined leagues (subset)",e=>e.Combined)).ToArray();
        return new(output,coverage,issues,fit);
    }
}
