using System;
using System.Linq;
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
    public static int Played(RotatingPairsSeason season, int playerId) => season.Weeks.SelectMany(w => w.Courts)
        .Where(c => c.SourceSheet == null).Sum(c => c.Games.Where((g, i) => g?.Kind is "Ordinary" or "Award" && g.Left.HasValue && g.Right.HasValue &&
            RotatingPairsOperations.Participants(c, i + 1).Contains(playerId)).Count());
}
