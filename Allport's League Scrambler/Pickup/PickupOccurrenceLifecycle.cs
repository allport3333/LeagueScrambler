using System;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Allport_s_League_Scrambler.Security;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    private sealed class OccurrenceRow
    {
        public PickupSession Session { get; init; }
        public int Playing { get; init; }
        public int GameSets { get; init; }
    }

    private static IQueryable<OccurrenceRow> OccurrenceRows(DataContext db, IQueryable<PickupSession> sessions) =>
        sessions.Select(session => new OccurrenceRow {
            Session = session,
            Playing = db.PickupRegistrations.Count(row => row.SessionId == session.Id && row.State == RegistrationState.Confirmed &&
                (row.Playing ?? (row.SeriesRsvp || !session.CheckedInOnly))),
            GameSets = db.PickupGameSets.Count(row => row.SessionId == session.Id && row.IsActive)
        });

    private static IQueryable<PickupRegistration> PlayingRegistrations(DataContext db, Guid id, bool checkedInOnly) =>
        db.PickupRegistrations.Where(row => row.SessionId == id && row.State == RegistrationState.Confirmed &&
            (row.Playing ?? (row.SeriesRsvp || !checkedInOnly)));

    private static async Task<bool> HasRecordedPlay(DataContext db, Guid id) =>
        (await ActiveGameSets(db).Where(set => set.SessionId == id).Select(set => set.ScoresJson).ToListAsync())
            .Any(json => JsonSerializer.Deserialize<GameScore[]>(json).Length != 0);

    private static bool IsFutureOccurrence(PickupSession session) =>
        TryZone(Snapshot(session)?.TimeZone ?? "America/Detroit", out var zone, out _) &&
        session.LocalDate > DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(PickupEnvironment.UtcNow, zone).DateTime);

    private static bool HasUnverifiedLegacyAttendance(PickupSession session) =>
        Snapshot(session)?.AttendanceRecorded == null && session.AttendanceVersion > (IsClosed(session.State) ? 1 : 0);

    private static void RecordOccurrenceAttendance(PickupSession session)
    {
        if (Snapshot(session) is { AttendanceRecorded: not true } snapshot)
            session.SeriesDefaultsJson = JsonSerializer.Serialize(snapshot with { AttendanceRecorded = true });
    }

    private static void RecordOccurrenceLifecycle(PickupSession session)
    {
        if (Snapshot(session) is not { } snapshot) return;
        var attendance = snapshot.AttendanceRecorded ?? (HasUnverifiedLegacyAttendance(session) ? (bool?)null : false);
        var updated = snapshot with { AttendanceRecorded = attendance };
        if (updated != snapshot) session.SeriesDefaultsJson = JsonSerializer.Serialize(updated);
    }

    private static async Task<string> RemovalBlock(DataContext db, PickupSession session)
    {
        if (!IsFutureOccurrence(session)) return "Only a future occurrence can be removed.";
        if (await db.PickupGameSets.AnyAsync(row => row.SessionId == session.Id))
            return "This occurrence has saved game sets or scores. Keep it and view its results, or reopen it to resume play.";
        if (await db.PickupRegistrations.AnyAsync(row => row.SessionId == session.Id &&
            (row.PlayerId == null || row.State != RegistrationState.Confirmed || row.Playing != false || row.SeriesRsvp ||
             row.VerifiedUtc != null || row.AccessHash != null || row.VerificationHash != null)))
        {
            const string activity = "This occurrence has player signups, attendance, or guest requests.";
            return activity + (IsClosed(session.State) ? " Reopen it to keep working with those records." :
                session.State == SessionState.InProgress ? " Return to Open to keep those spots." :
                " Keep it, or cancel it to close signup.");
        }
        if (Snapshot(session)?.AttendanceRecorded == true)
            return "This occurrence has recorded attendance changes. Keep it, or cancel it to close signup.";
        if (HasUnverifiedLegacyAttendance(session))
            return "Earlier changes to this occurrence cannot be verified as unused. Keep it, or cancel it to close signup.";
        return null;
    }

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/return-to-open")]
    public Task<IActionResult> ReturnToOpen(Guid id, OccurrenceVersion input) => WithSession(id, async (db, session) =>
    {
        if (!session.SeriesId.HasValue || !IsOwner(session)) return NotFound();
        if (session.State == SessionState.Published) return NoContent();
        if (session.State != SessionState.InProgress) return ConflictMessage("Only an in-progress occurrence can return to Open.");
        if (await HasRecordedPlay(db, id))
            return ConflictMessage("This occurrence has recorded scores. Continue the session to keep working with its results.");
        if (IsStaleOccurrence(session, input.AttendanceVersion)) return OccurrenceChanged();
        RecordOccurrenceLifecycle(session);
        session.State = SessionState.Published;
        return NoContent();
    }, lockSeries: true, attendanceChangesOnly: true);

    public sealed record OccurrenceVersion(int? AttendanceVersion);

    private static bool IsStaleOccurrence(PickupSession session, int? version) =>
        session.SeriesId.HasValue && version.HasValue && version != session.AttendanceVersion;

    private IActionResult OccurrenceChanged() => ConflictMessage("This occurrence changed. Review it and try again.");

    [Authorize, SameOrigin, HttpDelete("sessions/{id:guid}/occurrence")]
    public Task<IActionResult> RemoveOccurrence(Guid id, int? attendanceVersion) => WithSession(id, async (db, session) =>
    {
        if (!session.SeriesId.HasValue || !IsOwner(session)) return NotFound();
        if (await RemovalBlock(db, session) is { } reason) return ConflictMessage(reason);
        if (IsStaleOccurrence(session, attendanceVersion)) return OccurrenceChanged();
        // The transaction holds the dated lock used by signup, attendance and game writes.
        await db.PickupRegistrations.Where(row => row.SessionId == id).ExecuteDeleteAsync();
        db.PickupSessions.Remove(session);
        return NoContent();
    }, lockSeries: true);
}
