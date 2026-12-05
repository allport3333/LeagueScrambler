using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    private const int ScrambleLimit = 80;

    [Authorize, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("selector")]
    public async Task<IActionResult> Selector()
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        var now = PickupEnvironment.UtcNow;
        var assigned = db.PickupSeriesManagers.Where(row => row.AccountId == account).Select(row => row.SeriesId);
        var rows = await OccurrenceRows(db, db.PickupSessions.AsNoTracking().Where(s =>
            (s.State == SessionState.Published || s.State == SessionState.InProgress) &&
            (s.EndsUtc > now || s.SeriesId == null && (s.OrganizerId == account || s.State == SessionState.InProgress))))
            .Select(row => new { row.Session, row.Playing, row.GameSets,
                Owned = row.Session.OrganizerId == account || row.Session.SeriesId.HasValue && assigned.Contains(row.Session.SeriesId.Value),
                Registered = db.PickupRegistrations.Any(r => r.SessionId == row.Session.Id && r.AccountId == account &&
                    (r.State == RegistrationState.PendingApproval || r.State == RegistrationState.Waitlisted ||
                     r.State == RegistrationState.Confirmed && (row.Session.SeriesId == null ||
                        (r.Playing ?? (r.SeriesRsvp || !row.Session.CheckedInOnly))))) })
            .Where(row => row.Owned || row.Registered).ToListAsync();
        return Ok(rows.Select(row =>
            {
                var session = row.Session;
                var state = session.State;
                var today = session.SeriesId == null ||
                    TryZone(Snapshot(session)?.TimeZone ?? "America/Detroit", out var zone, out _) &&
                    session.LocalDate == DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).DateTime);
                return new { session.Id, session.Name, session.SeriesId, session.LocalDate, session.StartsUtc, state, row.Owned, row.Playing,
                    Underway = today && state == SessionState.InProgress };
            }).OrderByDescending(row => row.Owned).ThenByDescending(row => row.Underway)
            .ThenBy(row => row.StartsUtc).ThenBy(row => row.Id).Take(100));
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("sessions/{id:guid}/workspace")]
    public async Task<IActionResult> Workspace(Guid id, bool signIn = false)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(s => s.Id == id);
        var mine = await FindRegistration(db, id);
        if (session == null || (!CanRead(session, mine) && !CanDelete(session))) return NotFound();
        var owner = signIn ? CanManageSignIn(session) : IsOwner(session);
        if (signIn && !owner) return NotFound();
        var players = await Roster(db, id);
        var saved = await db.PickupGameSets.AsNoTracking().Where(s => s.SessionId == id && (s.IsActive || owner))
            .OrderBy(s => s.Number).ToListAsync();
        var sets = saved.Where(set => set.IsActive).ToArray();
        var removed = saved.Where(set => !set.IsActive).ToArray();
        var removerIds = removed.Where(set => set.RemovedBy.HasValue).Select(set => set.RemovedBy.Value).Distinct().ToArray();
        var removers = removerIds.Length == 0 ? new Dictionary<int, string>() : await db.Users
            .Where(user => removerIds.Contains(user.UserId))
            .ToDictionaryAsync(user => user.UserId, user => user.FirstName + " " + user.LastName);
        return Ok(new {
            players = owner ? players : null,
            cancelledGuestRequests = owner && await SessionSignupOpen(db, session)
                ? await CancelledGuestRequests(db, id).OrderBy(row => row.Name).ThenBy(row => row.Id)
                    .Select(row => new { row.Id, row.Name }).ToListAsync()
                : null,
            session.CheckedInOnly, session.SeriesId, session.State, session.AttendanceVersion, defaults = Snapshot(session)?.Defaults,
            playing = players.Count(r => Eligible(session, r)),
            gameSets = sets.Length,
            gamesPlayed = sets.Sum(s => Scores(s).Length),
            myRegistrationId = mine?.Id,
            sets = owner || mine?.State == RegistrationState.Confirmed ? sets.Select(PresentGameSet) : null,
            removedSets = owner ? removed.Select(set => {
                var board = Board(set);
                return new { set.Id, set.Number, set.Version, set.CreatedUtc, set.RemovedUtc,
                    removedBy = set.RemovedBy is int by ? removers.GetValueOrDefault(by) : null,
                    players = board.Teams.Sum(team => team.Length) + board.Byes.Length, teams = board.Teams.Length,
                    scored = Scores(set).Length != 0 };
            }) : null
        });
    }

    [Authorize, HttpGet("sessions/{id:guid}/player-options")]
    public async Task<IActionResult> PlayerOptions(Guid id, bool rosterOnly = false)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.FindAsync(id);
        if (session == null || !(rosterOnly ? CanManageSignIn(session) : IsOwner(session))) return NotFound();
        var roster = await db.PickupRegistrations.AsNoTracking().Where(row => row.SessionId == id && row.State != RegistrationState.ApprovedForPlayer)
            .Select(row => new { row.PlayerId, row.AccountId, row.State, row.Playing, row.SeriesRsvp, row.Name }).ToListAsync();
        var unavailable = roster.Where(row => row.PlayerId.HasValue && (row.State != RegistrationState.Confirmed ||
            (row.Playing ?? (row.SeriesRsvp || !session.CheckedInOnly)))).Select(row => row.PlayerId.Value).ToHashSet();
        var registeredAccounts = roster.Where(row => row.AccountId.HasValue).ToLookup(row => row.AccountId.Value);
        var accountIds = registeredAccounts.Select(group => group.Key).ToArray();
        var links = await db.UsersPlayer.Where(link => accountIds.Contains(link.UserId))
            .Select(link => new { link.UserId, link.PlayerId }).ToListAsync();
        foreach (var link in links)
        {
            if (registeredAccounts[link.UserId].Any(row => row.PlayerId != link.PlayerId))
                unavailable.Add(link.PlayerId);
        }
        var seriesRoster = session.SeriesId.HasValue
            ? (await db.PickupSeriesPlayers.Where(row => row.SeriesId == session.SeriesId).Select(row => row.PlayerId).ToListAsync()).ToHashSet()
            : new HashSet<int>();
        var players = await db.Players.AsNoTracking().OrderBy(p => p.LastName).ThenBy(p => p.FirstName).ThenBy(p => p.Id)
            .Select(p => new { p.Id, p.FirstName, p.LastName, p.Gender }).ToListAsync();
        var aliases = roster.Where(row => row.PlayerId.HasValue).ToLookup(row => row.PlayerId.Value, row => row.Name);
        return Ok(new { players = players.Where(p => !rosterOnly || !seriesRoster.Contains(p.Id) &&
                !unavailable.Contains(p.Id) && (session.SeriesId.HasValue || !aliases.Contains(p.Id)))
            .OrderByDescending(p => seriesRoster.Contains(p.Id)).Select(p =>
            new { p.Id, p.FirstName, p.LastName, displayName = aliases[p.Id].FirstOrDefault(), alreadyAdded = unavailable.Contains(p.Id),
                isMale = string.Equals(p.Gender, "Male", StringComparison.OrdinalIgnoreCase) ? (bool?)true
                    : string.Equals(p.Gender, "Female", StringComparison.OrdinalIgnoreCase) ? false : null }) });
    }

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/reopen")]
    public Task<IActionResult> Reopen(Guid id, ReopenInput input) => WithSession(id, async (db, session) =>
    {
        if (!IsOwner(session) && !User.IsInRole("Admin")) return NotFound();
        if (session.SeriesId.HasValue)
        {
            if (session.State is SessionState.Published or SessionState.InProgress) return NoContent();
            if (!IsClosed(session.State)) return ConflictMessage("Only cancelled or completed occurrences can be reopened.");
            if (IsStaleOccurrence(session, input.AttendanceVersion)) return OccurrenceChanged();
            var resume = await HasRecordedPlay(db, id);
            RecordOccurrenceLifecycle(session);
            session.State = resume ? SessionState.InProgress : SessionState.Published;
            return NoContent();
        }
        if (session.State != SessionState.Cancelled) return ConflictMessage("Only cancelled sessions can be reopened.");
        var now = PickupEnvironment.UtcNow;
        if (input.StartNow || !string.IsNullOrWhiteSpace(input.Start))
        {
            var venue = await db.PickupVenues.FindAsync(session.VenueId);
            if (venue == null || !TryZone(venue.TimeZone, out var zone, out _))
                return Invalid("This session needs a valid venue time zone.");
            DateTimeOffset start;
            if (input.StartNow) start = now;
            else if (!TryLocalTime(input.Start, zone, out start) || start <= now)
                return Invalid("Choose a future start time or Start Now.");
            var duration = session.EndsUtc - session.StartsUtc;
            if (duration <= TimeSpan.Zero || duration > DateTimeOffset.MaxValue - start)
                return Invalid("The session duration cannot fit at that start time.");
            var lateJoining = session.DeadlineUtc > session.StartsUtc;
            session.StartsUtc = start;
            session.EndsUtc = start.Add(duration);
            session.DeadlineUtc = input.StartNow || lateJoining ? session.EndsUtc : start;
            session.LocalDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(start, zone).DateTime);
        }
        else if (session.EndsUtc <= now || (session.DeadlineUtc ?? session.StartsUtc) <= now)
            return Invalid("Update the start time or choose Start Now before reopening.");
        var conflict = await CheckActiveSlot(db, session.OrganizerId);
        if (conflict != null) return conflict;
        session.State = SessionState.Published;
        return NoContent();
    }, lockSeries: true, attendanceChangesOnly: true);

    private bool CanReopen(PickupSession session) => session != null &&
        (session.SeriesId.HasValue ? IsClosed(session.State) : session.State == SessionState.Cancelled) &&
        (IsOwner(session) || User.IsInRole("Admin"));

    [Authorize, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("sessions/{id:guid}/sign-in")]
    public async Task<IActionResult> SignInMode(Guid id)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (session == null || !CanManageSignIn(session)) return NotFound();
        var roster = await Roster(db, id);
        var inactive = await InactiveSignInPlayers(db, session, roster);
        var series = session.SeriesId.HasValue ? await db.PickupSeries.FindAsync(session.SeriesId.Value) : null;
        var membership = series == null ? null : await db.PickupSeriesPlayers.Where(row => row.SeriesId == series.Id)
            .ToDictionaryAsync(row => row.PlayerId, row => row.HiddenFromDefaultSignIn);
        var upcoming = series != null && session.LocalDate >= SeriesToday(series, PickupEnvironment.UtcNow);
        bool ManuallyHidden(RosterPlayer player) =>
            player.PlayerId is int playerId && membership?.GetValueOrDefault(playerId) == true;
        return Ok(new { session.Name, session.LocalDate, session.SeriesId, session.State, session.AttendanceVersion, session.CheckedInOnly,
            rosterVersion = series?.Version,
            session.StartsUtc, session.EndsUtc, session.Visibility,
            timeZone = Snapshot(session)?.TimeZone ?? await db.PickupVenues.Where(venue => venue.Id == session.VenueId)
                .Select(venue => venue.TimeZone).FirstOrDefaultAsync() ?? "America/Detroit",
            invitationOpen = session.Visibility != SessionVisibility.Private && await SessionSignupOpen(db, session),
            Locked = session.State is not (SessionState.Published or SessionState.InProgress),
            Requests = roster.Where(row => row.State == RegistrationState.PendingApproval).Select(row => new { row.Id, row.Name }),
            Players = roster.Where(row => row.State == RegistrationState.Confirmed &&
                (!upcoming || row.PlayerId is not int playerId || membership.ContainsKey(playerId) ||
                    row.Playing != false || row.SeriesRsvp || row.AttendanceTouched)).Select(row =>
                new { row.Id, row.Name, row.Gender, Present = Eligible(session, row),
                    ManuallyHidden = ManuallyHidden(row),
                    AutoInactive = row.PlayerId is int permanentId && inactive.Contains(permanentId),
                    HiddenByDefault = ManuallyHidden(row) || (row.PlayerId is int candidate && !row.AttendanceTouched && inactive.Contains(candidate)) }) });
    }

    public sealed record SignInChange(int Version, Guid? PlayerId, bool Present, bool? CheckedInOnly);

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}/sign-in")]
    public Task<IActionResult> ChangeSignIn(Guid id, SignInChange input) => Operate(id, async (db, session) =>
    {
        if (session.AttendanceVersion != input.Version) return ConflictMessage("Attendance changed. Review the current list and try again.");
        if (input.CheckedInOnly.HasValue)
        {
            if (input.PlayerId.HasValue || session.SeriesId.HasValue) return BadRequest();
            session.CheckedInOnly = input.CheckedInOnly.Value;
            return NoContent();
        }
        var player = await db.PickupRegistrations.SingleOrDefaultAsync(row => row.Id == input.PlayerId &&
            row.SessionId == id && row.State == RegistrationState.Confirmed);
        if (player == null) return NotFound();
        if (input.Present && !IsPlaying(session, player.Playing, player.SeriesRsvp))
        {
            if (await FindGuestConflict(db, session, player.Name, player.Id) is { } conflict) return conflict;
            if (session.SeriesId.HasValue && await IsFull(db, session)) return ConflictMessage("This session is full.");
        }
        player.Playing = input.Present;
        player.AttendanceTouched = true;
        return NoContent();
    }, allowSignInAdmin: true);

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/players")]
    public Task<IActionResult> AddPlayers(Guid id, PlayerInput input) => Operate(id, async (db, session) =>
    {
        if (input.AttendanceVersion.HasValue && input.AttendanceVersion != session.AttendanceVersion)
            return SignInChanged();
        var ids = input.PlayerIds ?? [];
        var guestName = NormalizeGuestName(input.GuestName ?? "");
        if (ids.Length > 80 || ids.Distinct().Count() != ids.Length || (ids.Length == 0 && string.IsNullOrEmpty(guestName)))
            return Invalid("Choose players or enter a walk-in guest name.");
        var known = await db.Players.Where(p => ids.Contains(p.Id)).ToListAsync();
        if (known.Count != ids.Length) return Invalid("One or more players no longer exist.");
        return await AddDatedPlayers(db, session, known, guestName: guestName);
    }, allowSignInAdmin: true);

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}/attendance")]
    public Task<IActionResult> Attendance(Guid id, AttendanceInput input) => Operate(id, async (db, session) =>
    {
        if (session.SeriesId.HasValue) return ConflictMessage("Save the dated attendance selection together.");
        if (input.CheckedInOnly.HasValue) session.CheckedInOnly = input.CheckedInOnly.Value;
        if (input.All || input.PlayerId.HasValue)
        {
            var players = await db.PickupRegistrations.Where(r => r.SessionId == id && r.State == RegistrationState.Confirmed &&
                (input.All || r.Id == input.PlayerId)).ToListAsync();
            if (!input.All && players.Count == 0) return NotFound();
            foreach (var player in players)
            {
                player.AttendanceTouched |= !input.All || player.Playing != input.Playing;
                player.Playing = input.Playing;
            }
        }
        return NoContent();
    });

    public sealed record DatedAttendance(int Version, Guid[] Present);

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}/dated-attendance")]
    public Task<IActionResult> SaveDatedAttendance(Guid id, DatedAttendance input) => Operate(id, async (db, session) =>
    {
        if (!session.SeriesId.HasValue) return NotFound();
        if (session.AttendanceVersion != input.Version) return ConflictMessage("Attendance changed. Reload before saving.");
        var players = await db.PickupRegistrations.Where(row => row.SessionId == id && row.State == RegistrationState.Confirmed).ToListAsync();
        var selected = input.Present?.ToHashSet();
        if (selected == null || !selected.IsSubsetOf(players.Select(row => row.Id)))
            return Invalid("Select confirmed players from this occurrence.");
        foreach (var player in players)
        {
            var present = selected.Contains(player.Id);
            player.AttendanceTouched |= present || IsPlaying(session, player.Playing, player.SeriesRsvp);
            player.Playing = present;
        }
        return NoContent();
    });

    [Authorize, HttpGet("sessions/{id:guid}/previous-attendance")]
    public async Task<IActionResult> PreviousAttendance(Guid id)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (session?.SeriesId == null || !IsOwner(session)) return NotFound();
        var previous = await db.PickupSessions.Where(row => row.SeriesId == session.SeriesId &&
            row.LocalDate < session.LocalDate && row.State == SessionState.Completed)
            .OrderByDescending(row => row.LocalDate).Select(row => (Guid?)row.Id).FirstOrDefaultAsync();
        return Ok(new { found = previous.HasValue, players = await db.PickupRegistrations.Where(current =>
            current.SessionId == id && current.State == RegistrationState.Confirmed && current.PlayerId.HasValue &&
            db.PickupRegistrations.Any(last => last.SessionId == previous && last.PlayerId == current.PlayerId &&
                (last.Playing ?? last.SeriesRsvp) && last.State == RegistrationState.Confirmed)).Select(row => row.Id).ToListAsync() });
    }

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/lifecycle")]
    public Task<IActionResult> Lifecycle(Guid id, LifecycleInput input) => WithSession(id, (db, session) =>
    {
        IActionResult Transition()
        {
            if (!IsOwner(session)) return NotFound();
            var target = input.Complete ? SessionState.Completed : SessionState.InProgress;
            if (session.SeriesId.HasValue && session.State == target) return NoContent();
            if (session.State is not (SessionState.Published or SessionState.InProgress))
                return ConflictMessage("This session is read only.");
            if (!input.Complete && session.State != SessionState.Published)
                return ConflictMessage("This session is already in progress.");
            if (IsStaleOccurrence(session, input.AttendanceVersion)) return OccurrenceChanged();
            RecordOccurrenceLifecycle(session);
            session.State = target;
            return NoContent();
        }
        return Task.FromResult(Transition());
    }, lockSeries: true, attendanceChangesOnly: true);

    [Authorize, SameOrigin, RequestSizeLimit(32768), HttpPost("sessions/{id:guid}/sets")]
    public Task<IActionResult> SaveSet(Guid id, SetInput input) => Operate(id, async (db, session) =>
    {
        if (input.RequestId is Guid request)
        {
            var saved = await db.PickupGameSets.AsNoTracking().FirstOrDefaultAsync(row => row.SessionId == id && row.RequestId == request);
            if (saved != null) return Ok(PresentGameSet(saved));
        }
        if (input.RequestId is null || input.RequestId == Guid.Empty || input.AttendanceVersion != session.AttendanceVersion)
            return ConflictMessage("Session attendance or results changed. Reload before saving this draw.");
        if (!ValidBoard(input.Teams, input.Byes) || input.GamesPerMatchup is < 1 or > 20 || input.Options == null)
            return Invalid("Check the teams and games per matchup.");
        var ids = input.Teams.SelectMany(t => t).Concat(input.Byes).ToHashSet();
        var roster = (await Roster(db, id)).Where(p => Eligible(session, p) &&
            (session.SeriesId == null || ids.Contains(p.Id))).ToDictionary(p => p.Id);
        if (roster.Count > ScrambleLimit) return ConflictMessage("Select at most 80 playing participants before saving teams.");
        if (!ids.SetEquals(roster.Keys)) return ConflictMessage("The playing roster changed. Generate teams again.");
        var option = input.Options;
        var expected = option.ConfigurationMode switch
        {
            "size" when option.TeamCount == null && option.MaxTeamSize is >= 1 and <= ScrambleLimit =>
                2 * (int)Math.Ceiling(roster.Count / (2.0 * option.MaxTeamSize.Value)),
            "count" when option.MaxTeamSize == null && option.TeamCount is >= 2 and <= ScrambleLimit => option.TeamCount.Value,
            _ => 0
        };
        if (expected < 2 || expected > roster.Count || expected % 2 != 0 || expected != input.Teams.Length ||
            input.Byes.Length != 0 || input.Teams.Any(team => team.Length < roster.Count / expected ||
                team.Length > (roster.Count + expected - 1) / expected || (option.MaxTeamSize is int cap && team.Length > cap)))
            return Invalid("Teams must match the selected size or team count and include all playing participants in complete matchups.");
        if (option.History is not ("none" or "minimize" or "strict")
            || option.Top == null || option.Low == null || !ids.IsSupersetOf(option.Top.Concat(option.Low))
            || option.Top.Intersect(option.Low).Any() || option.Top.Distinct().Count() != option.Top.Length
            || option.Low.Distinct().Count() != option.Low.Length)
            return Invalid("The scramble configuration does not match the selected players or teams.");
        Participant[] Map(Guid[] keys) => keys.Select(key =>
        {
            var row = roster[key];
            return new Participant(row.Id, row.PlayerId, row.Name, row.Gender);
        }).ToArray();
        var board = new GameBoard(input.Teams.Select(Map).ToArray(), Map(input.Byes), input.GamesPerMatchup, option);
        var prior = await db.PickupGameSets.Where(s => s.SessionId == id).MaxAsync(s => (int?)s.Number) ?? 0;
        var set = new PickupGameSet { Id = Guid.NewGuid(), SessionId = id, Number = prior + 1,
            CreatedUtc = DateTimeOffset.UtcNow, Version = 1, RequestId = input.RequestId, BoardJson = JsonSerializer.Serialize(board), ScoresJson = "[]" };
        db.PickupGameSets.Add(set);
        return Ok(PresentGameSet(set));
    }, allowSignInAdmin: true, lockSeries: true, attendanceChangesOnly: true);

    [Authorize, SameOrigin, RequestSizeLimit(32768), HttpPut("sessions/{id:guid}/sets/{setId:guid}/scores")]
    public Task<IActionResult> SaveScores(Guid id, Guid setId, ScoreInput input) => Operate(id, async (db, session) =>
    {
        var set = await ActiveGameSets(db).SingleOrDefaultAsync(s => s.Id == setId && s.SessionId == id);
        if (set == null) return NotFound();
        if (set.Version != input.Version) return ConflictMessage("This game set changed. Reload it before saving.");
        var board = Board(set);
        if (input.Scores == null || input.Scores.Length > board.Teams.Length / 2 * board.GamesPerMatchup ||
            input.Scores.Any(s => s == null || s.Matchup < 1 || s.Matchup > board.Teams.Length / 2 ||
                s.Game < 1 || s.Game > board.GamesPerMatchup || s.First < 0 || s.Second < 0) ||
            input.Scores.Select(s => (s.Matchup, s.Game)).Distinct().Count() != input.Scores.Length)
            return Invalid("Enter both non-negative whole-number scores for each recorded game.");
        var requested = input.Scores.Select(s => (s.Matchup, s.Game)).ToHashSet();
        if (Scores(set).Any(s => !requested.Contains((s.Matchup, s.Game))))
            return Invalid("Previously recorded games need both scores when correcting results.");
        var updated = JsonSerializer.Serialize(input.Scores);
        if (session.SeriesId.HasValue && updated == set.ScoresJson) return NoContent();
        if (session.SeriesId.HasValue && Scores(set).Length != 0 && LeagueAccess.TryGetAccountId(User, out var actor))
            db.PickupScoreRevisions.Add(new PickupScoreRevision { GameSetId = set.Id, Version = set.Version,
                ChangedBy = actor, ChangedUtc = DateTimeOffset.UtcNow, PriorScoresJson = set.ScoresJson });
        set.ScoresJson = updated;
        set.Version++;
        return NoContent();
    }, allowSignInAdmin: true);

    [Authorize, SameOrigin, RequestSizeLimit(32768), HttpPut("sessions/{id:guid}/sets/{setId:guid}/teams")]
    public Task<IActionResult> EditSet(Guid id, Guid setId, TeamInput input) => Operate(id, async (db, session) =>
    {
        var set = await ActiveGameSets(db).SingleOrDefaultAsync(s => s.Id == setId && s.SessionId == id);
        if (set == null) return NotFound();
        if (set.Version != input.Version) return ConflictMessage("This game set changed. Reload it before saving.");
        if (Scores(set).Length > 0) return ConflictMessage("Teams cannot be changed after scores have been recorded.");
        var board = Board(set);
        var players = board.Teams.SelectMany(t => t).ToDictionary(p => p.Id);
        if (!ValidBoard(input.Teams, []) || input.Teams.Length != board.Teams.Length ||
            !input.Teams.SelectMany(t => t).ToHashSet().SetEquals(players.Keys))
            return Invalid("Keep each original player on one team, with at least one player per team.");
        set.BoardJson = JsonSerializer.Serialize(board with { Teams = input.Teams.Select(t => t.Select(key => players[key]).ToArray()).ToArray() });
        set.Version++;
        return NoContent();
    });

    private Task<IActionResult> Operate(Guid id, Func<DataContext, PickupSession, Task<IActionResult>> action,
        bool allowSignInAdmin = false, bool lockSeries = false, bool attendanceChangesOnly = false) =>
        WithSession(id, (db, session) => !(allowSignInAdmin ? CanManageSignIn(session) : IsOwner(session)) ? Task.FromResult<IActionResult>(NotFound())
            : session.State is not (SessionState.Published or SessionState.InProgress)
                ? Task.FromResult(ConflictMessage("This session is read only.")) : action(db, session), lockSeries, attendanceChangesOnly);

    private static Task<List<RosterPlayer>> Roster(DataContext db, Guid id) =>
        db.PickupRegistrations.AsNoTracking().Where(r => r.SessionId == id).OrderBy(r => r.Name).ThenBy(r => r.Id)
            .Select(r => new RosterPlayer(r.Id, r.PlayerId, r.Name, r.State, r.Playing,
                db.Players.Where(p => p.Id == r.PlayerId).Select(p => p.Gender).FirstOrDefault(), r.SeriesRsvp, r.AttendanceTouched)).ToListAsync();

    private static bool Eligible(PickupSession session, RosterPlayer row) =>
        row.State == RegistrationState.Confirmed && IsPlaying(session, row.Playing, row.SeriesRsvp);

    private static bool IsPlaying(PickupSession session, bool? playing, bool seriesRsvp) =>
        playing ?? (seriesRsvp || !session.CheckedInOnly);

    private bool CanRead(PickupSession session, PickupRegistration mine) =>
        CanRead(session) || (session?.State != SessionState.Draft && mine?.State == RegistrationState.Confirmed);

    private static PickupRegistration NewPlayer(Guid session, string name, string key, int? playerId, int? accountId) =>
        new() { Id = Guid.NewGuid(), SessionId = session, Name = name, EmailKey = key, PlayerId = playerId, AccountId = accountId,
            State = RegistrationState.Confirmed, CreatedUtc = DateTimeOffset.UtcNow };

    private static bool ValidBoard(Guid[][] teams, Guid[] byes)
    {
        if (teams == null || byes == null || teams.Length is < 2 or > ScrambleLimit || teams.Length % 2 != 0 ||
            teams.Any(t => t == null || t.Length == 0 || t.Length > ScrambleLimit) || byes.Length > ScrambleLimit) return false;
        var ids = teams.SelectMany(t => t).Concat(byes).ToArray();
        return ids.Length <= ScrambleLimit && ids.Distinct().Count() == ids.Length;
    }

    private static GameBoard Board(PickupGameSet set) => JsonSerializer.Deserialize<GameBoard>(set.BoardJson);
    private static GameScore[] Scores(PickupGameSet set) => JsonSerializer.Deserialize<GameScore[]>(set.ScoresJson);

    public sealed record PlayerInput(int[] PlayerIds, [StringLength(100)] string GuestName, int? AttendanceVersion);
    public sealed record AttendanceInput(Guid? PlayerId, bool All, bool Playing, bool? CheckedInOnly);
    public sealed record LifecycleInput(bool Complete, int? AttendanceVersion = null);
    public sealed record ReopenInput(bool StartNow, string Start, int? AttendanceVersion = null);
    public sealed record GameOptions(int? TeamCount, int? MaxTeamSize, bool Balanced, string History, Guid[] Top, Guid[] Low, bool AllowMinimumRepeats, string ConfigurationMode = null);
    public sealed record SetInput(Guid[][] Teams, Guid[] Byes, int GamesPerMatchup, GameOptions Options, Guid? RequestId, int? AttendanceVersion);
    public sealed record TeamInput(int Version, Guid[][] Teams);
    public sealed record ScoreInput(int Version, GameScore[] Scores);
    public sealed record GameScore(int Matchup, int Game, int First, int Second);
    public sealed record Participant(Guid Id, int? PlayerId, string Name, string Gender);
    public sealed record RosterPlayer(Guid Id, int? PlayerId, string Name, RegistrationState State, bool? Playing, string Gender, bool SeriesRsvp, bool AttendanceTouched);
    public sealed record GameBoard(Participant[][] Teams, Participant[] Byes, int GamesPerMatchup, GameOptions Options, int?[] Courts = null);
}
