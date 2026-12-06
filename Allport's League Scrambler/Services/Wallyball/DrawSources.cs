using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Models;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed partial class RatingSources
{
    private async Task Draws()
    {
        var teams = await db.KingQueenTeam.AsNoTracking().Include(t=>t.KingQueenPlayers)
            .Include(t=>t.KingQueenRoundScores).AsSplitQuery().ToListAsync();
        var allIds = teams.Select(t=>t.Id).ToHashSet();
        var rounds = await db.TournamentRounds.AsNoTracking().ToDictionaryAsync(r=>(r.LeagueId,r.ScrambleNumber));
        var tournamentDates = await db.TournamentConfigurations.AsNoTracking().ToDictionaryAsync(t=>t.LeagueId,t=>t.EventDate);
        var nights = (await db.LeagueNightScrambles.AsNoTracking().Where(n=>n.Activity=="kq").ToListAsync())
            .ToLookup(n=>(n.LeagueId,n.ScrambleNumber));
        var attendance = (await db.PlayerSignIn.AsNoTracking().Select(p=>new {p.LeagueId,p.DateTime,p.PlayerId}).ToListAsync())
            .Select(p=>(p.LeagueId,DateOnly.FromDateTime(p.DateTime),p.PlayerId)).ToHashSet();
        foreach (var group in teams.GroupBy(t=>(t.LeagueID,t.ScrambleNumber)))
        {
            var (league,number)=group.Key;
            if (!types.ContainsKey(league))
            {
                var unknown=evidence.Event("missing/"+league,"Missing event "+league,"Unresolved events",null);
                foreach (var t in group) evidence.Issues.Add((unknown,"draw-team/"+t.Id,"Source event no longer identifiable"));
                continue;
            }
            var format=types[league] switch {2=>"Tournaments",3=>"Pickup",_=>"King Queen"};
            var item=League(league,format);
            var round=rounds.GetValueOrDefault(group.Key);
            var night=nights[group.Key].ToArray();
            var slots=group.OrderBy(t=>t.Id).ToArray();
            var source=$"draw/{league}/{number}";
            // Some legacy K/Q draws retained empty team shells on another date under the
            // same number. Keep the complete dated lineup, including its unscored teams.
            if (format=="King Queen" && slots.Select(t=>t.DateOfTeam.Date).Distinct().Count()>1)
            {
                var usedDates=slots.Where(t=>t.KingQueenPlayers.Count>0 || t.KingQueenRoundScores.Any(r=>r.RoundScore>0))
                    .Select(t=>t.DateOfTeam.Date).Distinct().ToArray();
                if (usedDates.Length==1)
                {
                    foreach(var shell in slots.Where(t=>t.DateOfTeam.Date!=usedDates[0]))
                        evidence.Issues.Add((item,$"{source}/team/{shell.Id}","Empty draw on another date"));
                    slots=slots.Where(t=>t.DateOfTeam.Date==usedDates[0]).ToArray();
                }
            }
            var sequence=HistoricalTournamentDrawOrder.VerifiedSequence(slots,allIds);
            foreach (var team in slots.Skip(sequence.Length/2*2))
                evidence.Issues.Add((item,$"{source}/team/{team.Id}","Original opponent slot unverified"));
            foreach (var (first,second,match) in TournamentMatchupResults.Pairs(sequence))
            {
                var day=round!=null && tournamentDates.TryGetValue(league,out var eventDate)?eventDate:
                    night.Length==1?DateOnly.FromDateTime(night[0].Date):DateOnly.FromDateTime(first.DateOfTeam);
                var a=first.KingQueenPlayers.Select(p=>p.PlayerId).ToArray();
                var b=second.KingQueenPlayers.Select(p=>p.PlayerId).ToArray();
                // Sub Score changes standings credit on a named assignment. Require an
                // independent dated sign-in before using a flagged K/Q seat as played.
                var substituted=first.KingQueenPlayers.Concat(second.KingQueenPlayers).Any(p=>p.isSubScore==true &&
                    (format!="King Queen" || !attendance.Contains((league,day,p.PlayerId))));
                var left=first.KingQueenRoundScores.ToLookup(r=>r.RoundId);
                var right=second.KingQueenRoundScores.ToLookup(r=>r.RoundId);
                var expected=round?.GamesPerMatchup ?? (night.Length==1?night[0].ExpectedRounds:0);
                var numbers=left.Select(r=>r.Key).Union(right.Select(r=>r.Key)).Union(Enumerable.Range(1,expected)).ToArray();
                if (numbers.Length==0) evidence.Issues.Add((item,$"{source}/{match}","Draw without recorded games"));
                foreach (var game in numbers)
                {
                    var l=left[game].ToArray(); var r=right[game].ToArray();
                    var x=l.Length==1?l[0]:null; var y=r.Length==1?r[0]:null;
                    var ambiguousZero=format=="King Queen" && (x?.RoundScore==0 || y?.RoundScore==0)
                        && !a.Concat(b).All(id=>attendance.Contains((league,day,id)));
                    evidence.Record(item,$"{source}/{first.Id}/{second.Id}/{game}",day,$"{item.Id}/{day:yyyy-MM-dd}",
                        a,b,x?.RoundScore,y?.RoundScore,null,true,
                        !first.ScrambleWithScoresToBeSaved || !second.ScrambleWithScoresToBeSaved?"Inactive draw":null,
                        round?.VoidedAtUtc!=null?"Voided tournament round":null,
                        substituted?"Substitute identity unverified":null,ambiguousZero?"Ambiguous King Queen zero":null,
                        game<=0 || expected>0 && game>expected || night.Length>1?"Ambiguous round identity":null,
                        l.Length>1 || r.Length>1?"Duplicate round score":null,
                        x!=null && y!=null && (x.RoundScore==y.RoundScore || x.RoundWon!=(x.RoundScore>y.RoundScore)
                            || y.RoundWon!=(y.RoundScore>x.RoundScore))?"Unverified outcome":null);
                }
            }
        }
    }

    private async Task FixedTeams()
    {
        // A fixed team is a league membership, not an immutable game-day lineup.
        var scores=await db.LeagueTeamScore.AsNoTracking().Select(r=>new {r.Id,r.LeagueTeamId,r.OpponentsLeagueTeamId,
            r.LeagueTeam.LeagueID,r.GameNumber,r.Date,r.TeamScore}).ToListAsync();
        foreach (var g in scores.GroupBy(r=>(r.LeagueID,r.Date.Date,First:Math.Min(r.LeagueTeamId,r.OpponentsLeagueTeamId),
            Second:Math.Max(r.LeagueTeamId,r.OpponentsLeagueTeamId),r.GameNumber)))
        {
            var item=League(g.Key.LeagueID,types[g.Key.LeagueID]==2?"Tournaments":"League Play");
            if (g.Key.GameNumber==null)
            {
                foreach (var side in g) evidence.Issues.Add((item,"team-score/"+side.Id,
                    "Unnumbered side score without a verified individual game or lineup"));
                continue;
            }
            var left=g.Where(r=>r.LeagueTeamId==g.Key.First).ToArray();
            var right=g.Where(r=>r.LeagueTeamId==g.Key.Second).ToArray();
            var date=DateOnly.FromDateTime(g.Key.Date);
            evidence.Record(item,$"team/{g.Key.First}/{g.Key.Second}/{date:yyyy-MM-dd}/{g.Key.GameNumber}",date,
                $"{item.Id}/{date:yyyy-MM-dd}",[],[],left.Length==1?left[0].TeamScore:null,right.Length==1?right[0].TeamScore:null,
                null,left.Length==1 && right.Length==1,"No game-specific fixed team lineup");
        }
    }
}
