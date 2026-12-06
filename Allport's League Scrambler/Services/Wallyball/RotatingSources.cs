using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed partial class RatingSources
{
    private async Task Rotating()
    {
        foreach (var league in leagues.Values.Where(l=>l.Format==LeagueFormat.RotatingPairs))
        {
            var (_,season)=await RotatingPairsStore.Read(db,league.ID);
            var item=League(league.ID,"Rotating Pairs");
            foreach (var w in season.Weeks)
            foreach (var court in w.Courts)
            {
                var source=$"pairs/{league.ID}/{w.Date}/{court.Slot}/{court.Number}";
                if (court.Games.All(g=>g==null))
                {
                    evidence.Issues.Add((item,source,"Court without individual game scores"));
                    continue;
                }
                var seats=court.Seats.Select(s=>s.PairId).ToArray();
                var rotations=seats.Length==4 && seats.Distinct().Count()==4?RotatingPairsSeason.Rotations(seats):[];
                for (int i=0;i<court.Games.Length;i++)
                {
                    var g=court.Games[i];
                    var sides=i/2<rotations.Length?rotations[i/2]:null;
                    var changes=court.Replacements.Where(r=>r.FromGame<=i+1 && r.ThroughGame>=i+1).ToArray();
                    bool unknownAttendance=false;
                    int[] Players(int[] pairs)
                    {
                        var ids=new List<int>();
                        foreach (var seat in court.Seats.Where(s=>pairs.Contains(s.PairId)))
                        {
                            var m=season.ScheduledMembers(court,seat);
                            foreach (var member in new[]{m.First,m.Second})
                            {
                                if (!member.HasValue) { ids.Add(0); continue; }
                                var replacement=changes.SingleOrDefault(r=>r.Original==member);
                                if (replacement!=null)
                                {
                                    // An approved absence with no replacement leaves this seat empty.
                                    if (replacement.Player is int substitute) ids.Add(substitute);
                                }
                                else if (changes.Any(r=>r.Split && r.Player==member)) continue;
                                else if (season.Appearance(w,court,member.Value,i)==true) ids.Add(member.Value);
                                else { unknownAttendance=true; ids.Add(member.Value); } // Known profile, unverified appearance. Exclude the game.
                            }
                        }
                        return ids.ToArray();
                    }
                    DateOnly.TryParseExact(w.Date,"yyyy-MM-dd",out var date);
                    evidence.Record(item,$"{source}/{i+1}",date,$"{item.Id}/{w.Date}",Players(sides?.Left??[]),
                        Players(sides?.Right??[]),g?.Left,g?.Right,w.Target,sides!=null,
                        unknownAttendance?"Unknown participation":null,g!=null && g.Kind!="Ordinary"?"Forfeit or standings award":null,
                        !RotatingPairsEncounters.Scheduled(w)||!season.PublishedCourt(w,court)?"Unpublished or replaced court":null,
                        g?.Left is int x && g.Right is int y && (Math.Max(x,y)!=w.Target || x==y)?"Incomplete rotating pairs game":null);
                }
            }
        }
    }
}
