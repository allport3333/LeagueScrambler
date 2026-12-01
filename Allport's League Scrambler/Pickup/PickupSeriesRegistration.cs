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
    public sealed record SeriesMembership(bool Joined, Guid? OccurrenceId = null);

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
        PickupSession occurrence = null;
        if (!input.Joined && membership == null) return Ok(new { Joined = false });
        if (input.Joined)
        {
            if (!series.RegistrationEnabled || !NextDate(series, Array.Empty<DateOnly>()).HasValue)
                return ConflictMessage("Registration is closed for this series.");
            var next = await SignupOccurrence(db, series);
            if (input.OccurrenceId.HasValue && (next?.Id != input.OccurrenceId || !SeriesRsvpOpen(next)))
                return ConflictMessage("The available session changed. Refresh before joining.");
            if (next != null && SeriesRsvpOpen(next))
            {
                if (!await AcquirePickupLock(db, "pickup-session:" + next.Id))
                    return ConflictMessage("The session is busy. Try again.");
                occurrence = await db.PickupSessions.SingleAsync(row => row.Id == next.Id);
                if (!SeriesRsvpOpen(occurrence)) return ConflictMessage("Registration is closed for this session.");
            }
            if (membership == null)
            {
                if (await db.PickupSeriesPlayers.CountAsync(row => row.SeriesId == id) >= 250)
                    return ConflictMessage("The series roster is full.");
                membership = new PickupSeriesPlayer { SeriesId = id, PlayerId = player.Id };
                db.PickupSeriesPlayers.Add(membership);
                series.Version++;
            }
            if (occurrence != null)
            {
                var result = await ApplySeriesRsvp(db, occurrence, membership, player, account, true);
                if (result is not NoContentResult) return result;
                if (db.ChangeTracker.Entries<PickupRegistration>().Any(entry => entry.State is EntityState.Added or EntityState.Modified))
                    occurrence.AttendanceVersion++;
            }
        }
        else
        {
            db.PickupSeriesPlayers.Remove(membership);
            series.Version++;
        }
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return Ok(new { input.Joined, OccurrenceId = occurrence?.Id, Playing = occurrence != null });
    }

    private static async Task<PickupSession> SignupOccurrence(DataContext db, PickupSeries series)
    {
        var schedule = db.PickupSessions.AsNoTracking().Where(row => row.SeriesId == series.Id);
        var closed = await schedule.Where(row => row.State == SessionState.Completed || row.State == SessionState.Cancelled)
            .Select(row => row.LocalDate).ToArrayAsync();
        var date = NextDate(series, closed);
        return date.HasValue ? await schedule.SingleOrDefaultAsync(row => row.LocalDate == date.Value) : null;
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
        var series = await db.PickupSeries.FindAsync(session.SeriesId.Value);
        if (series?.Status != "Active") return NotFound();
        var player = await RegistrationPlayer(db, account);
        if (player == null) return Invalid("Link your player profile before registering for Pickup.");
        if (!SeriesRsvpOpen(session)) return ConflictMessage("Registration is closed for this session.");
        if (registered && (!series.RegistrationEnabled || (series.EndDate is DateOnly end && session.LocalDate > end)))
            return ConflictMessage("Registration is closed for this series.");
        var member = await db.PickupSeriesPlayers.FindAsync(series.Id, player.Id);
        if (registered && member == null) return ConflictMessage("Join the recurring series before signing up for a session.");
        return await ApplySeriesRsvp(db, session, member, player, account, registered);
    }

    private async Task<IActionResult> ApplySeriesRsvp(DataContext db, PickupSession session, PickupSeriesPlayer member,
        Player player, int account, bool registered)
    {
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
                if (registration.Playing == false) registration.Playing = null;
            }
            else if (registration.SeriesRsvp)
            {
                registration.Playing = false;
            }
            registration.SeriesRsvp = registered;
        }
        return NoContent();
    }
}
