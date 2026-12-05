using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    private sealed record PickupActivity(int PlayerId, DateOnly LastPlayed);

    private static async Task<HashSet<int>> InactiveSignInPlayers(DataContext db, PickupSession session, List<RosterPlayer> roster)
    {
        var candidates = roster.Where(row => row.PlayerId.HasValue && row.State == RegistrationState.Confirmed &&
            !row.AttendanceTouched && !Eligible(session, row)).Select(row => row.PlayerId.Value).Distinct().ToArray();
        if (candidates.Length == 0) return [];

        var zoneId = Snapshot(session)?.TimeZone ?? await db.PickupVenues.Where(venue => venue.Id == session.VenueId)
            .Select(venue => venue.TimeZone).FirstOrDefaultAsync();
        var today = DateOnly.FromDateTime(TryZone(zoneId ?? "America/Detroit", out var zone, out _)
            ? TimeZoneInfo.ConvertTime(PickupEnvironment.UtcNow, zone).DateTime : PickupEnvironment.UtcNow.UtcDateTime);
        var through = session.LocalDate < today ? session.LocalDate : today;
        var lastPlayed = await LastPickupDates(db, candidates, through);
        return lastPlayed.Where(row => IsInactive(row.Value, session.LocalDate)).Select(row => row.Key).ToHashSet();
    }

    private static bool IsInactive(DateOnly? lastPlayed, DateOnly onDate) => lastPlayed < onDate.AddMonths(-24);

    private static async Task<Dictionary<int, DateOnly?>> LastPickupDates(DataContext db, int[] candidates, DateOnly through)
    {
        if (candidates.Length == 0) return [];
        // Aggregate dated evidence in SQL rather than fetching past boards for each roster refresh.
        var activity = await db.Database.SqlQuery<PickupActivity>($"""
            WITH Candidate AS (
                SELECT CONVERT(int, value) AS PlayerId FROM OPENJSON({JsonSerializer.Serialize(candidates)})
            ), CheckedIn AS (
                SELECT c.PlayerId, s.LocalDate AS Played
                FROM dbo.PickupRegistration r
                JOIN dbo.PickupSession s ON s.Id=r.SessionId
                JOIN Candidate c ON c.PlayerId=r.PlayerId OR (r.PlayerId IS NULL AND EXISTS
                    (SELECT 1 FROM dbo.UsersPlayer link WHERE link.UserId=r.AccountId AND link.PlayerId=c.PlayerId))
                WHERE s.State<>0 AND s.LocalDate<={through} AND r.State=2 AND r.Playing=1
            ), Assigned AS (
                SELECT c.PlayerId, s.LocalDate AS Played
                FROM dbo.PickupGameSet g
                JOIN dbo.PickupSession s ON s.Id=g.SessionId
                CROSS APPLY OPENJSON(g.BoardJson,'$.Teams') t
                CROSS APPLY OPENJSON(t.value) p
                CROSS APPLY OPENJSON(p.value) WITH (PlayerId int '$.PlayerId', RegistrationId uniqueidentifier '$.Id') member
                LEFT JOIN dbo.PickupRegistration r ON r.Id=member.RegistrationId AND r.SessionId=s.Id AND member.PlayerId IS NULL
                JOIN Candidate c ON c.PlayerId=member.PlayerId OR (member.PlayerId IS NULL AND EXISTS
                    (SELECT 1 FROM dbo.UsersPlayer link WHERE link.UserId=r.AccountId AND link.PlayerId=c.PlayerId))
                WHERE g.IsActive=1 AND s.State<>0 AND s.LocalDate<={through}
            ), Imported AS (
                SELECT c.PlayerId, CONVERT(date, a.[DateTime]) AS Played
                FROM dbo.PlayerSignIn a
                JOIN Candidate c ON c.PlayerId=a.PlayerId
                JOIN dbo.PickupSeries series ON series.LegacyLeagueId=a.LeagueId
                WHERE CONVERT(date,a.[DateTime])<={through}
                UNION ALL
                SELECT c.PlayerId, CONVERT(date,t.DateOfTeam)
                FROM dbo.KingQueenPlayer p
                JOIN Candidate c ON c.PlayerId=p.PlayerId
                JOIN dbo.KingQueenTeam t ON t.Id=p.KingQueenTeamId
                JOIN dbo.PickupSeries series ON series.LegacyLeagueId=t.LeagueID
                WHERE t.ScrambleWithScoresToBeSaved=1 AND CONVERT(date,t.DateOfTeam)<={through}
            )
            SELECT PlayerId, MAX(Played) AS LastPlayed
            FROM (SELECT * FROM CheckedIn UNION ALL SELECT * FROM Assigned UNION ALL SELECT * FROM Imported) activity
            GROUP BY PlayerId
            """).ToListAsync();
        return activity.ToDictionary(row => row.PlayerId, row => (DateOnly?)row.LastPlayed);
    }
}
