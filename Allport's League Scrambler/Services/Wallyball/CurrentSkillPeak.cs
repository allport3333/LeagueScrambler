using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed record HistoricalEstimate(DateOnly? Date,double Rating,double? Deviation);
public sealed record PeakGame(DateOnly Played,int[] Opponents);
public sealed record PeakEstimate(double Rating,DateOnly? Date,string Reliability);
public sealed record CurrentSkillPeak(PeakEstimate Highest,PeakEstimate Established,double Difference)
{
    // Both inputs belong to the same immutable publication. Establishment uses only
    // evidence available by the snapshot date, including every game on that date.
    public static CurrentSkillPeak From(IEnumerable<HistoricalEstimate> history,IEnumerable<PeakGame> played,
        RatingParameters config,double current)
    {
        var games=played.OrderBy(g=>g.Played).ToArray();
        if(games.Length==0) return null;
        var opponents=new HashSet<int>();
        int count=0,dates=0;
        PeakEstimate highest=null, established=null;
        foreach(var point in history.OrderBy(p=>p.Date??DateOnly.MaxValue))
        {
            var date=point.Date;
            string reliability=null;
            if(date.HasValue)
            {
                while(count<games.Length && games[count].Played<=date)
                {
                    var game=games[count];
                    if(count==0 || game.Played!=games[count-1].Played) dates++;
                    opponents.UnionWith(game.Opponents);
                    count++;
                }
                if(count==0) continue;
                if(point.Deviation.HasValue)
                    reliability=RatingPublication.ProvisionalReasons(count,dates,opponents.Count,point.Deviation,config).Count==0
                        ?"Established":"Provisional";
            }
            else if(point.Rating==1500) continue; // Undated neutral prior has no evidence of achievement.

            var candidate=new PeakEstimate(point.Rating,date,reliability);
            if(highest==null || point.Rating>highest.Rating) highest=candidate;
            if(reliability=="Established" && (established==null || point.Rating>established.Rating)) established=candidate;
        }
        return highest==null?null:new(highest,established,highest.Rating-current);
    }
}
