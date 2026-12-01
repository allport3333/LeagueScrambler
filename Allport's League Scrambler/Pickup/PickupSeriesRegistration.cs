using System;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    public sealed record SeriesMembership(bool Joined);

    [Authorize, SameOrigin, HttpPut("series/{id:guid}/membership")]
    public async Task<IActionResult> SetSeriesMembership(Guid id, SeriesMembership input)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        if (!await AcquirePickupLock(db, "pickup-series:" + id)) return ConflictMessage("The series is busy. Try again.");
        var series = await db.PickupSeries.FindAsync(id);
        if (series == null || (series.Status != "Active" && !CanManageSeries(db, series))) return NotFound();
        var player = await RegistrationPlayer(db, account);
        if (player == null) return Invalid("Link your player profile before registering for Pickup.");
        var membership = await db.PickupSeriesPlayers.FindAsync(id, player.Id);
        if (input.Joined == (membership != null)) return NoContent();
        if (input.Joined)
        {
            if (!series.RegistrationEnabled || !NextDate(series, Array.Empty<DateOnly>()).HasValue)
                return ConflictMessage("Registration is closed for this series.");
            if (await db.PickupSeriesPlayers.CountAsync(row => row.SeriesId == id) >= 250)
                return ConflictMessage("The series roster is full.");
            db.PickupSeriesPlayers.Add(new PickupSeriesPlayer { SeriesId = id, PlayerId = player.Id });
        }
        else
        {
            db.PickupSeriesPlayers.Remove(membership);
        }
        series.Version++;
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    private static async Task<Player> RegistrationPlayer(DataContext db, int account)
    {
        if (account <= 0) return null;
        var ids = await db.UsersPlayer.Where(link => link.UserId == account)
            .Select(link => link.PlayerId).Distinct().Take(2).ToArrayAsync();
        return ids.Length == 1 ? await db.Players.FindAsync(ids[0]) : null;
    }

    private static bool SeriesRsvpOpen(PickupSession session) =>
        (session.State is SessionState.Published or SessionState.InProgress) &&
        (session.DeadlineUtc ?? (Snapshot(session)?.HasStartTime == false ? session.EndsUtc : session.StartsUtc)) > DateTimeOffset.UtcNow &&
        session.EndsUtc > DateTimeOffset.UtcNow;

    private async Task<IActionResult> ChangeSeriesRsvp(DataContext db, PickupSession session, bool registered)
    {
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        if (!await AcquirePickupLock(db, "pickup-series:" + session.SeriesId))
            return ConflictMessage("The series is busy. Try again.");
        var series = await db.PickupSeries.FindAsync(session.SeriesId.Value);
        if (series?.Status != "Active") return NotFound();
        var player = await RegistrationPlayer(db, account);
        if (player == null) return Invalid("Link your player profile before registering for Pickup.");
        if (!SeriesRsvpOpen(session)) return ConflictMessage("Registration is closed for this session.");
        if (registered && (!series.RegistrationEnabled || (series.EndDate is DateOnly end && session.LocalDate > end)))
            return ConflictMessage("Registration is closed for this series.");
        var member = await db.PickupSeriesPlayers.FindAsync(series.Id, player.Id);
        if (registered && member == null) return ConflictMessage("Join the recurring series before signing up for a session.");
        var rows = await db.PickupRegistrations.Where(row => row.SessionId == session.Id &&
            (row.PlayerId == player.Id || row.AccountId == account)).Take(2).ToArrayAsync();
        var registration = rows.FirstOrDefault();
        if (rows.Length > 1 || (registration != null && (registration.PlayerId != player.Id ||
            registration.AccountId.HasValue && registration.AccountId != account || registration.State != RegistrationState.Confirmed)))
            return ConflictMessage("Ask the organizer to review your existing session registration.");
        if (registered && registration == null)
        {
            registration = NewPlayer(session.Id, member.DisplayName ?? (player.FirstName + " " + player.LastName).Trim(),
                Hash(Guid.NewGuid().ToString()), player.Id, account);
            registration.Playing = false;
            db.PickupRegistrations.Add(registration);
        }
        if (registration != null)
        {
            if (registered)
            {
                registration.AccountId = account;
                if (!registration.SeriesRsvp && registration.Playing != true) registration.Playing = null;
            }
            registration.SeriesRsvp = registered;
        }
        return NoContent();
    }
}
