using System;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services;

public static class RotatingPairsStore
{
    public sealed record Snapshot(int Revision, string Document);
    public static async Task<(int Revision, RotatingPairsSeason Season)> Read(DataContext db, int leagueId, int? revision = null)
    {
        var row = await db.Database.SqlQuery<Snapshot>($@"SELECT TOP (1) Revision,CONVERT(nvarchar(max),DECOMPRESS(Season)) Document
            FROM dbo.RotatingPairsRevision WHERE LeagueId={leagueId} AND Revision<={revision ?? int.MaxValue} ORDER BY Revision DESC").ToListAsync();
        return row.Count == 0 ? (0, new()) : (row[0].Revision, JsonSerializer.Deserialize<RotatingPairsSeason>(row[0].Document));
    }
    public static Task Append(DataContext db, int leagueId, int actor, int revision, PairsCommand cmd, RotatingPairsSeason season) =>
        db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.RotatingPairsRevision(LeagueId,Revision,ActorId,Action,Reason,Season)
            VALUES ({leagueId},{revision},{actor},{cmd.Action},{cmd.Reason},COMPRESS(CONVERT(nvarchar(max),{JsonSerializer.Serialize(season)})))");

    public static async Task ResolveLegacyPlayoffStandings(DataContext db, int leagueId, int revision,
        RotatingPairsSeason season, RotatingPairsSeason.Week owner)
    {
        if (owner?.Bracket == null || owner.Bracket.All(d => d.DefaultSeeds != null) && owner.PlayoffStandings != null) return;
        if (owner.PlayoffStandings?.Revision is > 0 and var recorded)
        {
            var (existing, original) = await Read(db, leagueId, recorded);
            if (existing == recorded) season.RecoverPlayoffStandings(owner, original, existing);
            return;
        }
        // A format save on another week carries the old bracket forward verbatim.
        var saved = await db.Database.SqlQuery<int>($@"
            SELECT TOP (1) r.Revision AS Value
            FROM dbo.RotatingPairsRevision r
            LEFT JOIN dbo.RotatingPairsRevision p ON p.LeagueId=r.LeagueId AND p.Revision=r.Revision-1
            CROSS APPLY OPENJSON(CONVERT(nvarchar(max),DECOMPRESS(r.Season)), '$.Weeks')
                WITH ([Date] varchar(10), Bracket nvarchar(max) AS JSON) w
            OUTER APPLY (SELECT Bracket FROM OPENJSON(CONVERT(nvarchar(max),DECOMPRESS(p.Season)), '$.Weeks')
                WITH ([Date] varchar(10), Bracket nvarchar(max) AS JSON) WHERE [Date]={owner.Date}) priorWeek
            WHERE r.LeagueId={leagueId} AND r.Revision<={revision} AND r.Action='playoff-format'
                AND w.[Date]={owner.Date} AND w.Bracket IS NOT NULL AND (priorWeek.Bracket IS NULL OR priorWeek.Bracket<>w.Bracket)
            ORDER BY r.Revision DESC").ToListAsync();
        if (saved.Count != 1) return;
        var (basis, source) = await Read(db, leagueId, saved[0] - 1);
        if (basis == saved[0] - 1) season.RecoverPlayoffStandings(owner, source, basis);
    }

    public sealed record CourtRevision(string Action,string Status,string Courts);
    public static async Task ResolveDraftOrigins(DataContext db,int leagueId,int revision,RotatingPairsSeason.Week week)
    {
        if (week?.Status != "Draft" ||
            (week.PreviouslyPublished.HasValue && week.Courts.All(c => c.Protected || c.Generated.HasValue))) return;
        var versions=await db.Database.SqlQuery<CourtRevision>($@"
            SELECT r.Action,w.Status,w.Courts FROM dbo.RotatingPairsRevision r
            OUTER APPLY (SELECT Status,Courts FROM OPENJSON(CONVERT(nvarchar(max),DECOMPRESS(r.Season)),'$.Weeks')
                WITH (Date varchar(10), Status nvarchar(32), Courts nvarchar(max) AS JSON) WHERE Date={week.Date}) w
            WHERE r.LeagueId={leagueId} AND r.Revision<={revision}
            ORDER BY r.Revision").ToListAsync();
        week.PreviouslyPublished = week.PreviouslyPublished == true || versions.Any(v => v.Status is "Published" or "Complete" or "Recorded");
        var prior=new Dictionary<(string,int),(string Seats,bool Generated)>();
        foreach (var version in versions)
        {
            var next=new Dictionary<(string,int),(string Seats,bool Generated)>();
            foreach(var court in JsonSerializer.Deserialize<RotatingPairsSeason.Court[]>(version.Courts ?? "[]") ?? [])
            {
                var key=(court.Slot,court.Number);
                var seats=string.Join(",",court.DraftPositions ?? court.Seats.Select(s=>s.PairId).ToArray());
                bool retained=prior.TryGetValue(key,out var old) && old.Seats==seats;
                bool generated=court.Generated ?? (retained ? old.Generated : version.Action=="suggest");
                next[key]=(seats,version.Status=="Draft" && !court.Protected && generated);
            }
            // Older manual saves without a seat delta did not identify which court was approved.
            if (version.Action is "assignment" or "schedule-draft" && next.Count==prior.Count &&
                next.All(entry=>prior.TryGetValue(entry.Key,out var old) && old.Seats==entry.Value.Seats))
                foreach (var key in next.Keys.ToArray()) next[key]=(next[key].Seats,false);
            prior=next;
        }
        foreach(var c in week.Courts.Where(c=>c.Generated==null && !c.Protected))
            c.Generated=prior.GetValueOrDefault((c.Slot,c.Number)).Generated;
    }
    public static int Played(RotatingPairsSeason season, int playerId) => season.Weeks.Sum(w => w.Courts
        .Sum(c => Enumerable.Range(0,c.Games.Length).Count(i => season.Appearance(w,c,playerId,i) == true)));
}
