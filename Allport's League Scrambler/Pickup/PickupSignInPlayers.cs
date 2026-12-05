using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    public sealed record SignInPlayersInput(int[] PlayerIds, int Version);
    public sealed record SignInProfileInput([Required, StringLength(45)] string FirstName,
        [Required, StringLength(45)] string LastName, string Gender, int Version, Guid RequestId,
        int[] ReviewedMatches);

    private bool CanManageSignIn(PickupSession session) => IsOwner(session) || User.IsInRole("Admin");

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/sign-in/players")]
    public Task<IActionResult> AddSignInPlayers(Guid id, SignInPlayersInput input) => ManageSignInPlayers(id, async (db, session) =>
    {
        var ids = input.PlayerIds?.Distinct().ToArray() ?? [];
        if (ids.Length is < 1 or > ScrambleLimit) return Invalid("Select between 1 and 80 existing players.");
        if (session.AttendanceVersion != input.Version) return SignInChanged();
        var players = await db.Players.Where(row => ids.Contains(row.Id)).ToListAsync();
        if (players.Count != ids.Length) return Invalid("One or more selected profiles no longer exist.");
        return await AddToSignInRoster(db, session, players);
    });

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/sign-in/profile")]
    public Task<IActionResult> CreateSignInProfile(Guid id, SignInProfileInput input) => ManageSignInPlayers(id, async (db, session) =>
    {
        var first = NormalizeGuestName(input.FirstName);
        var last = NormalizeGuestName(input.LastName);
        if (first.Length == 0 || last.Length == 0 || input.Gender is not ("Male" or "Female" or "Unspecified") || input.RequestId == Guid.Empty)
            return Invalid("Enter a first name, last name and gender selection.");
        // The dated registration also identifies a retry of this profile creation.
        var key = Hash("pickup-player-entry:" + input.RequestId);
        var saved = await db.PickupRegistrations.AsNoTracking().SingleOrDefaultAsync(row => row.SessionId == id && row.EmailKey == key);
        if (saved != null)
        {
            var profile = await db.Players.FindAsync(saved.PlayerId);
            return profile?.FirstName == first && profile.LastName == last && profile.Gender == input.Gender
                ? Ok(new { profile.Id }) : ConflictMessage("This request has already created a different player.");
        }
        if (session.AttendanceVersion != input.Version) return SignInChanged();
        var (player, error) = await CreatePickupProfile(db, first, last, input.Gender, input.ReviewedMatches);
        if (error != null) return error;
        var result = await AddToSignInRoster(db, session, [player], key);
        return result is NoContentResult ? Ok(new { player.Id }) : result;
    });

    private async Task<(Player Player, IActionResult Error)> CreatePickupProfile(DataContext db, string first, string last,
        string gender, int[] reviewedMatches)
    {
        if (first.Length == 0 || last.Length == 0 || gender is not ("Male" or "Female" or "Unspecified"))
            return (null, Invalid("Enter a first name, last name and gender selection."));
        if (!await AcquirePickupLock(db, "pickup-player-name:" + first.ToUpperInvariant() + ":" + last.ToUpperInvariant()))
            return (null, ConflictMessage("The player directory is busy. Try again."));
        var candidates = await ProfileSearch.Match(db, first + " " + last).ToListAsync();
        var exact = PlayerNameMatches.Find(first, last, candidates).Where(match => match.Exact).Select(match => match.Id).ToHashSet();
        if (exact.Any(id => reviewedMatches?.Contains(id) != true))
        {
            var matches = candidates.Where(player => exact.Contains(player.Id)).OrderBy(player => player.Id)
                .Select(player => new { player.Id, player.FirstName, player.LastName, player.Gender });
            return (null, Conflict(new { message = "Review the matching profiles before creating a separate player.", matches }));
        }
        var created = new Player { FirstName = first, LastName = last, Gender = gender, IsMale = gender == "Male" };
        db.Players.Add(created);
        await db.SaveChangesAsync();
        return (created, null);
    }

    private IActionResult SignInChanged() => Conflict(new
    {
        message = "Attendance changed. Review your selections and try again.",
        refreshAttendance = true
    });

    private Task<IActionResult> ManageSignInPlayers(Guid id, Func<DataContext, PickupSession, Task<IActionResult>> action) =>
        WithSession(id, (db, session) => !CanManageSignIn(session) ? Task.FromResult<IActionResult>(NotFound()) :
            session.State is not (SessionState.Published or SessionState.InProgress)
                ? Task.FromResult(ConflictMessage("Reopen this session before adding players.")) : action(db, session),
            lockSeries: true, attendanceChangesOnly: true);

    private async Task<IActionResult> AddToSignInRoster(DataContext db, PickupSession session, List<Player> players,
        string profileKey = null, bool approvingRequest = false)
    {
        if (session.SeriesId is not Guid seriesId)
            return await AddDatedPlayers(db, session, players, profileKey: profileKey, approvingRequest: approvingRequest);

        var series = await db.PickupSeries.FindAsync(seriesId);
        if (series == null || !CanManageSeries(db, series)) return NotFound();
        var roster = await db.PickupSeriesPlayers.Where(row => row.SeriesId == seriesId).ToListAsync();
        var membership = roster.ToDictionary(row => row.PlayerId);
        var newMembers = players.Where(player => !membership.ContainsKey(player.Id)).ToList();
        if (roster.Count + newMembers.Count > 250) return ConflictMessage("The Pickup roster is full.");
        var result = await AddDatedPlayers(db, session, players, profileKey: profileKey, membership: membership,
            approvingRequest: approvingRequest);
        if (result is not NoContentResult || newMembers.Count == 0) return result;

        db.PickupSeriesPlayers.AddRange(newMembers.Select(player => new PickupSeriesPlayer { SeriesId = seriesId, PlayerId = player.Id }));
        series.Version++;
        // Opening a new date and updating existing dates share the series lock.
        // Each dated lock also protects existing attendance from concurrent edits.
        var later = await db.PickupSessions.Where(row => row.SeriesId == seriesId && row.LocalDate > session.LocalDate &&
            (row.State == SessionState.Published || row.State == SessionState.InProgress))
            .OrderBy(row => row.LocalDate).ToListAsync();
        foreach (var date in later)
        {
            if (!await AcquirePickupLock(db, "pickup-session:" + date.Id)) return ConflictMessage("A later session is busy. Try again.");
            await db.Entry(date).ReloadAsync();
            if (date.State is not (SessionState.Published or SessionState.InProgress)) continue;
            if (await SeedDatedCandidates(db, date, newMembers))
            {
                RecordOccurrenceLifecycle(date);
                date.AttendanceVersion++;
            }
        }
        return NoContent();
    }

    private static Task<List<PickupRegistration>> DatedRegistrations(DataContext db, Guid id) =>
        db.PickupRegistrations.Where(row => row.SessionId == id).ToListAsync();

    private sealed record PlayerAccount(int PlayerId, int UserId, string Email);

    private static async Task<ILookup<int, PlayerAccount>> PlayerAccounts(DataContext db, IReadOnlyCollection<Player> players)
    {
        var ids = players.Select(player => player.Id).ToArray();
        return (await db.UsersPlayer.Where(link => ids.Contains(link.PlayerId)).Join(db.Users, link => link.UserId, user => user.UserId,
            (link, user) => new PlayerAccount(link.PlayerId, user.UserId, user.Email)).ToListAsync()).ToLookup(row => row.PlayerId);
    }

    private static string ProfileName(Player player) => (player.FirstName + " " + player.LastName).Trim();

    private static async Task<bool> SeedDatedCandidates(DataContext db, PickupSession date, List<Player> players)
    {
        var existing = await DatedRegistrations(db, date.Id);
        var accounts = await PlayerAccounts(db, players);
        var added = false;
        foreach (var player in players)
        {
            var linked = accounts[player.Id].Take(2).ToArray();
            if (existing.Any(row => row.State != RegistrationState.ApprovedForPlayer &&
                (row.PlayerId == player.Id || linked.Any(account => row.AccountId == account.UserId)))) continue;
            var row = DatedProfile(date.Id, player, ProfileName(player), linked, existing, false);
            if (row == null) continue;
            db.PickupRegistrations.Add(row);
            existing.Add(row);
            added = true;
        }
        return added;
    }

    private async Task<IActionResult> AddDatedPlayers(DataContext db, PickupSession session, List<Player> players,
        string guestName = "", string profileKey = null, Dictionary<int, PickupSeriesPlayer> membership = null,
        bool approvingRequest = false)
    {
        var existing = await DatedRegistrations(db, session.Id);
        var accounts = await PlayerAccounts(db, players);
        var filled = existing.Count(row => row.State == RegistrationState.Confirmed &&
            (!session.SeriesId.HasValue || IsPlaying(session, row.Playing, row.SeriesRsvp)));
        var extra = 0;
        foreach (var player in players)
        {
            var linked = accounts[player.Id].ToArray();
            var matches = existing.Where(row => row.State != RegistrationState.ApprovedForPlayer &&
                (row.PlayerId == player.Id || linked.Any(account => row.AccountId == account.UserId))).ToArray();
            if (matches.Length > 1 || matches.Any(row => row.PlayerId != player.Id ||
                (row.State != RegistrationState.Confirmed && !(approvingRequest &&
                    row.State is RegistrationState.PendingApproval or RegistrationState.Waitlisted or RegistrationState.Offered))))
                return ConflictMessage(ProfileName(player) + " already has a registration. Review it before adding the player.");
            var row = matches.SingleOrDefault();
            var name = row?.Name ?? membership?.GetValueOrDefault(player.Id)?.DisplayName ?? ProfileName(player);
            var conflict = FindGuestConflict(session, existing, name, row?.Id);
            if (conflict == null && name != ProfileName(player))
                conflict = FindGuestConflict(session, existing, ProfileName(player), row?.Id);
            if (conflict != null) return conflict;
            if (row == null)
            {
                row = DatedProfile(session.Id, player, name, linked, existing, true, profileKey);
                if (row == null) return ConflictMessage("A selected player's account already has a registration.");
                db.PickupRegistrations.Add(row);
                existing.Add(row);
                extra++;
            }
            else
            {
                if (row.State != RegistrationState.Confirmed ||
                    session.SeriesId.HasValue && !IsPlaying(session, row.Playing, row.SeriesRsvp)) extra++;
                row.State = RegistrationState.Confirmed;
                row.Playing = true;
                row.AttendanceTouched = true;
            }
        }
        if (guestName.Length > 0)
        {
            if (FindGuestConflict(session, existing, guestName, walkIn: true) is { } conflict) return conflict;
            var row = NewPlayer(session.Id, guestName, Hash(Guid.NewGuid().ToString()), null, null);
            row.Playing = true;
            db.PickupRegistrations.Add(row);
            extra++;
        }
        if (extra > 0 && session.Capacity is int limit && filled + extra > limit)
            return ConflictMessage("There are not enough available spots.");
        return NoContent();
    }

    private static PickupRegistration DatedProfile(Guid id, Player player, string name, PlayerAccount[] linked,
        List<PickupRegistration> existing, bool signIn, string profileKey = null)
    {
        var account = linked.Length == 1 ? linked[0] : null;
        var key = profileKey ?? (string.IsNullOrWhiteSpace(account?.Email) ? Hash(Guid.NewGuid().ToString()) : EmailKey(account.Email));
        if (existing.Any(row => row.EmailKey == key || account != null && row.AccountId == account.UserId)) return null;
        var row = NewPlayer(id, name, key, player.Id, account?.UserId);
        row.Playing = signIn;
        row.AttendanceTouched = signIn;
        return row;
    }

    private async Task<IActionResult> FindGuestConflict(DataContext db, PickupSession session, string name, Guid? skip) =>
        FindGuestConflict(session, await DatedRegistrations(db, session.Id), name, skip);

    private IActionResult FindGuestConflict(PickupSession session, List<PickupRegistration> rows, string name,
        Guid? skip = null, bool walkIn = false)
    {
        var matching = rows.Where(row => row.Id != skip &&
            string.Equals(NormalizeGuestName(row.Name), NormalizeGuestName(name), StringComparison.OrdinalIgnoreCase)).ToList();
        if (matching.Any(row => row.State == RegistrationState.Confirmed &&
            (walkIn && row.PlayerId == null && row.AccountId == null ||
             (walkIn || row.PlayerId == null) && IsPlaying(session, row.Playing, row.SeriesRsvp))))
            return ConflictMessage(name + " already has a spot for this game. Review the attendance list.");
        var pending = matching.FirstOrDefault(row => row.PlayerId == null && row.AccountId == null &&
            row.State == RegistrationState.PendingApproval);
        if (pending != null)
            return Conflict(new { message = name + " has a pending request. You can approve it as a guest.",
                pendingGuest = new { pending.Id, pending.Name } });
        return walkIn && matching.Any(row => row.State == RegistrationState.ApprovedForPlayer ||
            row.PlayerId == null && row.AccountId == null)
            ? ConflictMessage(name + " already has a registration decision for this game.") : null;
    }
}
