using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Globalization;
using System.Linq;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;

namespace Allport_s_League_Scrambler.Pickup;

[ApiController, Route("api/pickup"), RequestSizeLimit(8192)]
public sealed partial class PickupController(TransactionalMail mail, ILogger<PickupController> logger) : ControllerBase
{
    private static readonly string[] Sports = ["Wallyball", "Volleyball", "Basketball", "Pickleball", "Soccer", "Other"];

    [HttpGet("catalog")]
    public IActionResult Catalog()
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (PickupEnvironment.DisposableTest) Response.Headers["X-Pickup-Test-Database"] = "LeagueScramblerPickupTest";
        return Ok(Sports);
    }

    [Authorize, HttpGet("venues")]
    public async Task<IActionResult> Venues(string q, bool directory)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        if (q?.Length > 140) return BadRequest();
        await using var db = new DataContext();
        var venues = directory ? Controllers.FacilitiesController.Directory(db) : AvailableVenues(db, account);
        var term = q?.Trim();
        if (!string.IsNullOrEmpty(term))
            venues = venues.Where(v => v.Name.Contains(term) || v.City.Contains(term) || v.PostalCode.StartsWith(term) ||
                db.FacilityProfiles.Any(p => p.VenueId == v.Id && p.AlternateName.Contains(term)) ||
                db.FacilityMerges.Any(m => m.TargetVenueId == v.Id &&
                    (m.SourceName.Contains(term) || m.SourceAlternateName.Contains(term))));
        var result = await venues.AsNoTracking().OrderByDescending(v => db.PickupSessions
            .Where(s => s.VenueId == v.Id && s.OrganizerId == account).Max(s => (DateTimeOffset?)s.StartsUtc))
            .ThenBy(v => v.Name).ThenBy(v => v.Id).Take(12).ToListAsync();
        return Ok(result.Select(PresentVenue));
    }

    [HttpGet("sessions")]
    public async Task<IActionResult> Discover(string sport, string location, DateOnly? date, bool available, string skill,
        int page = 0, int radius = 25, int days = 14, bool playing = false, double? latitude = null, double? longitude = null)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (page is < 0 or > 200 || radius is not (5 or 10 or 25 or 50) || days is not (14 or 30 or 60) ||
            location?.Length > 120 || skill?.Length > 40 || sport?.Length > 40 ||
            ((latitude.HasValue || longitude.HasValue) && !PickupLocations.ValidPoint(latitude, longitude))) return BadRequest();
        await using var db = new DataContext();
        var now = PickupEnvironment.UtcNow;
        var through = now.AddDays(days);
        var sessions = db.PickupSessions.AsNoTracking()
            .Where(s => s.Visibility == SessionVisibility.Public &&
                (s.State == SessionState.Published || s.State == SessionState.InProgress) && s.EndsUtc > now && s.StartsUtc < through);
        var publicSessions = sessions;
        if (!string.IsNullOrWhiteSpace(sport)) sessions = sessions.Where(s => s.Sport == sport);
        if (!string.IsNullOrWhiteSpace(skill)) sessions = sessions.Where(s => s.Skill == skill);
        if (playing) sessions = sessions.Where(s => s.State == SessionState.InProgress || s.SeriesId == null && s.StartsUtc <= now);
        if (date is { } day) sessions = sessions.Where(s => s.LocalDate <= day);
        var candidates = await sessions.Select(s => new {
            Session = s, s.Id, s.Name, s.Sport, s.Skill, s.StartsUtc, s.EndsUtc, s.Capacity, s.VenueId, s.LocalDate, s.SeriesDefaultsJson, s.SeriesId,
            venue = s.Venue.Name ?? "", City = s.Venue.City ?? "", Region = s.Venue.Region ?? "", PostalCode = s.Venue.PostalCode ?? "",
            Country = s.Venue.Country ?? "", TimeZone = s.Venue.TimeZone ?? "America/Detroit",
            s.Venue.Latitude, s.Venue.Longitude,
            approximateCoordinates = db.FacilityProfiles.Any(p => p.VenueId == s.VenueId && p.ApproximateCoordinates),
            confirmed = db.PickupRegistrations.Count(r => r.SessionId == s.Id && r.State == RegistrationState.Confirmed &&
                (s.SeriesId == null || (r.Playing ?? (r.SeriesRsvp || !s.CheckedInOnly))))
        }).ToListAsync();
        var seriesIds = candidates.Where(row => row.SeriesId.HasValue).Select(row => row.SeriesId.Value).Distinct().ToArray();
        var series = await db.PickupSeries.AsNoTracking().Where(row => seriesIds.Contains(row.Id)).ToDictionaryAsync(row => row.Id);
        var near = PickupLocations.Resolve(location, latitude.HasValue ? new PickupLocations.Point(latitude.Value, longitude.Value) : null);
        if (!near.Known && near.State.Length == 0 && !string.IsNullOrWhiteSpace(location))
        {
            var exact = location.Trim();
            var points = await publicSessions.Where(s => s.Venue.Name == exact && s.Venue.Latitude != null && s.Venue.Longitude != null)
                .Select(s => new { s.Venue.Latitude, s.Venue.Longitude, s.Venue.City, s.Venue.Region, s.Venue.PostalCode })
                .Distinct().Take(2).ToArrayAsync();
            if (points.Length == 1 && PickupLocations.ValidPoint(points[0].Latitude, points[0].Longitude))
            {
                var point = points[0];
                var place = PickupLocations.Resolve(string.IsNullOrWhiteSpace(point.PostalCode) ? point.City + ", " + point.Region : point.PostalCode, null);
                near = near with { Centers = [new PickupLocations.Point(point.Latitude.Value, point.Longitude.Value)], Localities = place.Localities };
            }
        }
        var catalogMatch = near.Known || near.Centers.Count != 0 || string.IsNullOrWhiteSpace(location);
        var matches = candidates.Select(s => new {
            row = s, match = PickupLocations.Find(near, s.City, s.Region, s.PostalCode, s.Country, s.venue,
                s.Latitude, s.Longitude, radius)
        }).Where(entry => entry.match != null).ToArray();
        if (!catalogMatch && matches.Length == 0)
        {
            // Recognize stored public facilities even if today's optional filters excluded their sessions.
            var publicVenues = await publicSessions
                .Select(s => new { s.Venue.Name, s.Venue.City, s.Venue.Region, s.Venue.PostalCode, s.Venue.Country })
                .Distinct().ToListAsync();
            if (!publicVenues.Any(v => PickupLocations.Find(near, v.City, v.Region, v.PostalCode, v.Country, v.Name,
                null, null, radius) != null))
                return BadRequest(new { field = "location", message = "Location not recognized. Try a city and state, ZIP code, or facility name." });
        }
        var result = matches.Where(entry => !date.HasValue || IncludesLocalDate(entry.row.StartsUtc, entry.row.EndsUtc, entry.row.TimeZone, date.Value))
            .Select(entry => {
                var row = entry.row;
                var state = row.Session.State;
                return new { s = row, entry.match, state,
                    rank = state == SessionState.InProgress && (row.SeriesId == null || row.StartsUtc <= now) ||
                        row.SeriesId == null && row.StartsUtc <= now ? 0
                        : row.StartsUtc <= now.AddHours(2) ? 1 : 2,
                    open = row.SeriesId is Guid id ? SeriesSignupOpen(series.GetValueOrDefault(id), row.Session) : RegistrationOpen(row.Session)
                };
            })
            .Where(entry => !playing || entry.rank == 0)
            .Where(entry => !available || (entry.open && (entry.s.Capacity == null || entry.s.confirmed < entry.s.Capacity)))
            .OrderBy(entry => entry.rank).ThenBy(entry => entry.match.MissingState)
            .ThenBy(entry => entry.rank == 0 ? entry.match.Miles ?? double.MaxValue : 0)
            .ThenBy(entry => entry.s.StartsUtc)
            .ThenBy(entry => entry.match.Miles ?? double.MaxValue).ThenBy(entry => entry.s.Id)
            .Skip(page * 12).Take(13).ToArray();
        return Ok(new {
            sessions = result.Take(12).Select(entry => {
                var label = PickupLocations.Display(entry.s.City, entry.s.Region, entry.s.PostalCode, entry.s.Country);
                return new {
                    entry.s.Id, entry.s.Name, entry.s.Sport, entry.s.Skill, entry.s.venue, entry.s.VenueId, entry.s.City, entry.s.Region,
                    entry.s.PostalCode, entry.s.TimeZone, entry.s.StartsUtc, entry.s.EndsUtc, entry.state, entry.s.Capacity, entry.s.SeriesId,
                    entry.s.LocalDate, hasStartTime = HasScheduledStart(entry.s.SeriesDefaultsJson),
                    seriesName = entry.s.SeriesId is Guid id ? series.GetValueOrDefault(id)?.Name : null,
                    entry.s.confirmed, registrationOpen = entry.open, timing = entry.rank, distanceMiles = entry.match.Miles,
                    approximateLocation = entry.match.Approximate || entry.s.approximateCoordinates, locationUnconfirmed = entry.match.MissingState,
                    displayCity = label.City, displayRegion = label.Region
                };
            }),
            hasMore = result.Length > 12,
            locationChoices = near.Choices
        });
    }

    private static object PresentVenue(PickupVenue venue)
    {
        var label = PickupLocations.Display(venue.City, venue.Region, venue.PostalCode, venue.Country);
        return new { venue.Id, venue.Name, venue.Address, venue.City, venue.Region, venue.PostalCode,
            venue.Country, venue.TimeZone, venue.Latitude, venue.Longitude, displayCity = label.City, displayRegion = label.Region };
    }

    private static bool IncludesLocalDate(DateTimeOffset start, DateTimeOffset end, string zoneId, DateOnly date)
    {
        if (!TryZone(zoneId, out var zone, out _)) return false;
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(start, zone).DateTime) <= date &&
            DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(end.AddTicks(-1), zone).DateTime) >= date;
    }

    [Authorize, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("mine")]
    public async Task<IActionResult> Mine()
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        return Ok(await Cards(db, db.PickupSessions.AsNoTracking().Include(s => s.Venue)
            .Where(s => s.OrganizerId == account || s.SeriesId.HasValue &&
                db.PickupSeriesManagers.Any(r => r.SeriesId == s.SeriesId && r.AccountId == account) ||
                db.PickupRegistrations.Any(r => r.SessionId == s.Id && r.AccountId == account &&
                    (s.SeriesId == null || r.Playing == true || r.SeriesRsvp || r.State != RegistrationState.Confirmed)))
            .OrderByDescending(s => s.StartsUtc).Take(100)));
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("sessions/{id:guid}")]
    public async Task<IActionResult> Get(Guid id)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().Include(s => s.Venue).SingleOrDefaultAsync(s => s.Id == id);
        if (session == null) return NotFound();
        var authenticated = User.Identity?.IsAuthenticated == true;
        var mine = authenticated ? await FindAccountRegistration(db, id) : null;
        var token = authenticated ? null : GuestCookie(id);
        var guest = await FindGuestRegistration(db, id, token);
        if (!CanRead(session, mine ?? guest) && !CanDelete(session)) return NotFound();
        var registrationOpen = await SessionSignupOpen(db, session);
        var guestRequestsOpen = registrationOpen && session.Visibility != SessionVisibility.Private;
        if (!authenticated && guestRequestsOpen && guest == null &&
            (token == null || await WalkInTokenUsed(db, id, token)))
            WriteGuestCookie(id, NewToken(), WalkInAccessExpires(session));
        LeagueAccess.TryGetAccountId(User, out var accountId);
        var player = await RegistrationPlayer(db, accountId);
        var playing = mine?.State == RegistrationState.Confirmed && IsPlaying(session, mine.Playing, mine.SeriesRsvp);
        var seriesMember = session.SeriesId is Guid seriesId && player != null && await IsSeriesMember(db, seriesId, player.Id);
        var owner = IsOwner(session);
        var registrations = owner ? await db.PickupRegistrations.AsNoTracking().Where(r => r.SessionId == id &&
            (r.State == RegistrationState.Confirmed || r.State == RegistrationState.PendingApproval || r.State == RegistrationState.Waitlisted))
            .Select(r => new { r.Id, r.Name, r.State }).ToListAsync() : null;
        var organizer = await db.Users.Where(u => u.UserId == session.OrganizerId)
            .Select(u => u.FirstName + " " + u.LastName).SingleAsync();
        var snapshot = Snapshot(session);
        var futureOccurrence = owner && session.SeriesId.HasValue && IsFutureOccurrence(session);
        var removalReason = futureOccurrence ? await RemovalBlock(db, session) : null;
        var earlyStart = owner && session.SeriesId.HasValue && session.State == SessionState.InProgress;
        var hasScores = earlyStart && await HasRecordedPlay(db, id);
        return Ok(new {
            session.Id, session.Name, session.Sport, session.SeriesId, hasStartTime = snapshot?.HasStartTime ?? true,
            Venue = session.Venue != null ? PresentVenue(session.Venue) : new { Name = "", TimeZone = snapshot?.TimeZone ?? "America/Detroit" },
            session.StartsUtc, session.EndsUtc, session.DeadlineUtc,
            directoryVisible = session.VenueId.HasValue && (await db.FacilityProfiles.AnyAsync(p => p.VenueId == session.VenueId) ||
                await db.PickupSessions.AnyAsync(s => s.VenueId == session.VenueId && s.Visibility == SessionVisibility.Public &&
                    (s.State == SessionState.Published || s.State == SessionState.InProgress) && s.EndsUtc > DateTimeOffset.UtcNow)),
            session.LocalDate, session.Description, session.Skill, session.Capacity, session.Visibility,
            session.State,
            session.ApprovalRequired, organizer, owner, canReopen = CanReopen(session), canDelete = CanDelete(session),
            canRemoveOccurrence = futureOccurrence && removalReason == null, occurrenceRemovalReason = removalReason,
            canReturnToOpen = earlyStart && !hasScores,
            returnToOpenReason = hasScores ? "This occurrence has recorded scores. Continue the session to work with its results." : null,
            organizerNotes = owner ? session.OrganizerNotes : null,
            confirmed = await Confirmed(db, session),
            registrationOpen,
            authenticated,
            guestRequestsOpen,
            guestRequest = guest == null ? null : new {
                state = PublicRegistrationState(guest.State),
                playing = guest.State == RegistrationState.ApprovedForPlayer
                    ? await PlayingRegistrations(db, id, session.CheckedInOnly).AnyAsync(row => row.PlayerId == guest.PlayerId)
                    : guest.State == RegistrationState.Confirmed && IsPlaying(session, guest.Playing, guest.SeriesRsvp),
                canCancel = (session.SeriesId.HasValue ? registrationOpen :
                    (session.State is SessionState.Published or SessionState.InProgress) && session.EndsUtc > PickupEnvironment.UtcNow) &&
                    (guest.State is RegistrationState.Confirmed or RegistrationState.PendingApproval or RegistrationState.Waitlisted or RegistrationState.Offered)
            },
            requestRequired = session.ApprovalRequired || (session.SeriesId.HasValue ? !seriesMember : !await HasLeagueMembership(db, player?.Id)),
            registration = mine == null ? (RegistrationState?)null : PublicRegistrationState(mine.State),
            playing,
            weeklyRegistered = playing && mine.SeriesRsvp,
            registrations
        });
    }

    [Authorize, SameOrigin, HttpPost("sessions")]
    public async Task<IActionResult> Create(SessionInput input)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        var conflict = await CheckActiveSlot(db, account);
        if (conflict != null) return conflict;
        var session = new PickupSession { Id = Guid.NewGuid(), OrganizerId = account, State = SessionState.Published };
        var error = await Apply(db, session, input);
        if (error != null) return Invalid(error);
        db.PickupSessions.Add(session);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return CreatedAtAction(nameof(Get), new { id = session.Id }, new { session.Id });
    }

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}")]
    public Task<IActionResult> Edit(Guid id, SessionInput input) => WithSession(id, async (db, session) =>
    {
        if (!IsOwner(session)) return NotFound();
        if (session.SeriesId.HasValue) return ConflictMessage("Use series settings to configure future occurrences.");
        if (session.State is not (SessionState.Published or SessionState.InProgress)) return ConflictMessage("This session can no longer be edited.");
        var confirmed = await Confirmed(db, id);
        if (input.Capacity is { } limit && limit < confirmed)
            return Invalid(new InputError("capacity", "The limit cannot be lower than the confirmed registrations."));
        var error = await Apply(db, session, input);
        if (error != null) return Invalid(error);
        await PromoteWaitlist(db, session, confirmed);
        return NoContent();
    });

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/cancel")]
    public Task<IActionResult> CancelSession(Guid id, int? attendanceVersion) => WithSession(id, (db, session) =>
    {
        if (!IsOwner(session)) return Task.FromResult<IActionResult>(NotFound());
        if (session.State == SessionState.Completed) return Task.FromResult<IActionResult>(ConflictMessage("Completed sessions are retained."));
        if (session.SeriesId.HasValue && session.State == SessionState.Cancelled) return Task.FromResult<IActionResult>(NoContent());
        if (IsStaleOccurrence(session, attendanceVersion)) return Task.FromResult(OccurrenceChanged());
        RecordOccurrenceLifecycle(session);
        session.State = SessionState.Cancelled;
        return Task.FromResult<IActionResult>(NoContent());
    }, lockSeries: true, attendanceChangesOnly: true);

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/join")]
    public Task<IActionResult> Join(Guid id, bool waitlist = false) => WithSession(id, async (db, session) =>
    {
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        var mine = await FindRegistration(db, id);
        if (!CanRead(session, mine)) return NotFound();
        if (mine?.State is RegistrationState.PendingApproval or RegistrationState.Waitlisted or RegistrationState.Offered ||
            mine?.State == RegistrationState.Confirmed && (!session.SeriesId.HasValue || IsPlaying(session, mine.Playing, mine.SeriesRsvp)))
            return Ok(new { registration = mine.State });
        if (mine?.State == RegistrationState.Declined) return ConflictMessage("This registration was declined.");

        var player = (await RegistrationPlayer(db, account))?.Id;
        if (session.SeriesId is Guid seriesId && player is int playerId && await IsSeriesMember(db, seriesId, playerId))
            return await ChangeSeriesRsvp(db, session, true, waitlist);

        var user = await db.Users.SingleOrDefaultAsync(u => u.UserId == account);
        if (user == null || string.IsNullOrWhiteSpace(user.Email)) return Unauthorized();
        var key = EmailKey(user.Email);
        var row = mine;
        var registrationId = row?.Id;
        if (await db.PickupRegistrations.AnyAsync(r => r.SessionId == id && r.EmailKey == key && r.Id != registrationId))
            return ConflictMessage("This session already has a guest request for this email. Use the guest verification link to manage it.");
        if (row != null && row.AccountId == null)
        {
            row.AccountId = account;
            row.EmailKey = key;
        }
        if (row == null && player.HasValue && await db.PickupRegistrations.AnyAsync(r => r.SessionId == id && r.PlayerId == player))
            return ConflictMessage("Ask the organizer to review your existing session registration.");
        if (await CannotJoin(db, session, waitlist) is { } blocked) return blocked;
        if (row == null)
        {
            row = new PickupRegistration { Id = Guid.NewGuid(), SessionId = id, AccountId = account, PlayerId = player,
                EmailKey = key, Name = (user.FirstName + " " + user.LastName).Trim(), CreatedUtc = DateTimeOffset.UtcNow };
            db.PickupRegistrations.Add(row);
        }
        row.State = await JoiningState(db, session, row);
        row.Playing = row.State == RegistrationState.Confirmed;
        return Ok(new { registration = row.State });
    }, lockSeries: true);

    [SameOrigin, EnableRateLimiting("pickup-walk-in"), HttpPost("sessions/{id:guid}/walk-in")]
    public Task<IActionResult> RequestWalkIn(Guid id, WalkInInput input) => WithSession(id, async (db, session) =>
    {
        if (User.Identity?.IsAuthenticated == true) return Invalid("Use your account to register while signed in.");
        if (session.Visibility == SessionVisibility.Private || !CanRead(session)) return NotFound();
        var name = NormalizeGuestName(input.Name);
        if (name.Length == 0 || name.Any(char.IsControl)) return Invalid("Enter your name.");
        var token = GuestCookie(id);
        if (token == null)
            return !await SessionSignupOpen(db, session) ? ConflictMessage("Registration is closed for this session.") :
                ConflictMessage("Could not remember your request on this device. Reload the game with cookies enabled.");

        // The cookie identifies the caller's own request. A matching name only blocks a new request.
        var row = await FindGuestRegistration(db, id, token);
        if (row != null) return Ok(new { registration = PublicRegistrationState(row.State) });
        if (await WalkInTokenUsed(db, id, token))
            return ConflictMessage("This device’s guest access expired. Reload the game and try again.");
        // WithSession holds the same dated-session lock used by roster changes and other requests.
        if (await GuestNameInUse(db, session, name)) return GuestNameConflict();
        if (await CannotJoin(db, session, input.Waitlist) is { } blocked) return blocked;
        row = NewPlayer(id, name, WalkInKey(token), null, null);
        row.AccessHash = Hash(token);
        row.AccessExpiresUtc = WalkInAccessExpires(session);
        row.State = await JoiningState(db, session, row);
        row.Playing = false;
        db.PickupRegistrations.Add(row);
        return Ok(new { registration = row.State });
    }, lockSeries: true, attendanceChangesOnly: true);

    [SameOrigin, EnableRateLimiting("pickup-walk-in"), HttpPost("sessions/{id:guid}/walk-in/new-visitor")]
    public Task<IActionResult> NewWalkInVisitor(Guid id) => WithSession(id, async (db, session) =>
    {
        if (User.Identity?.IsAuthenticated == true) return Invalid("Use your account to register while signed in.");
        if (session.Visibility == SessionVisibility.Private || !CanRead(session)) return NotFound();
        if (await CannotJoin(db, session, allowWaitlist: true) is { } blocked) return blocked;

        var guest = await FindGuestRegistration(db, id, GuestCookie(id));
        if (guest == null) return NoContent();
        if (guest.State is not (RegistrationState.Cancelled or RegistrationState.Declined))
            return ConflictMessage("This browser has a current request for this game.");

        // A shared device can start a separate request. Keep the original decision and reserved name.
        WriteGuestCookie(id, NewToken(), WalkInAccessExpires(session));
        return NoContent();
    }, lockSeries: true, attendanceChangesOnly: true);

    private static string NormalizeGuestName(string name) =>
        string.Join(" ", name.Split((char[])null, StringSplitOptions.RemoveEmptyEntries));

    private static async Task<bool> GuestNameInUse(DataContext db, PickupSession session, string name, bool includeRequests = true)
    {
        var candidates = await db.PickupRegistrations.AsNoTracking().Where(row => row.SessionId == session.Id &&
            (row.State == RegistrationState.Confirmed && (row.Playing ?? (row.SeriesRsvp || !session.CheckedInOnly)) ||
             includeRequests && (row.SeriesRsvp || row.State != RegistrationState.Confirmed || row.AccessHash != null ||
                 row.VerificationHash != null || row.VerifiedUtc.HasValue ||
                 (row.AccountId == null && row.PlayerId == null))))
            .Select(row => row.Name).ToListAsync();
        return candidates.Any(candidate => string.Equals(NormalizeGuestName(candidate), name, StringComparison.OrdinalIgnoreCase));
    }

    private IActionResult GuestNameConflict() => Conflict(new
    {
        code = "pickup-name-used",
        message = "That name has already been used for this game. Please see the organizer if you need help."
    });

    [SameOrigin, EnableRateLimiting("pickup-guest"), HttpPost("sessions/{id:guid}/guest")]
    public async Task<IActionResult> Guest(Guid id, GuestInput input, bool waitlist = false)
    {
        if (User.Identity?.IsAuthenticated == true) return Invalid("Use Join Session while signed in.");
        var addressText = input.Email.Trim();
        var name = NormalizeGuestName(input.Name);
        if (!MailAddress.TryCreate(addressText, out var address) || address.Address != addressText ||
            name.Length == 0 || name.Any(char.IsControl)) return Invalid("Enter your name and a valid email address.");
        string token = null;
        var result = await WithSession(id, async (db, session) =>
        {
            if (!CanRead(session)) return NotFound();
            var key = EmailKey(address.Address);
            var row = await db.PickupRegistrations.SingleOrDefaultAsync(r => r.SessionId == id && r.EmailKey == key);
            if (row?.AccountId != null) return Accepted();
            if (row == null)
            {
                var normalized = address.Address.ToUpperInvariant();
                if (await db.Users.AnyAsync(user => user.Email != null && user.Email.Trim().ToUpper() == normalized))
                    return Accepted();
                if (await GuestNameInUse(db, session, name)) return GuestNameConflict();
            }
            if (row?.VerifiedUtc == null && await CannotJoin(db, session, waitlist) is { } blocked) return blocked;
            var now = DateTimeOffset.UtcNow;
            if (row?.VerificationExpiresUtc > now.AddMinutes(19)) return Accepted();
            if (row == null)
            {
                row = new PickupRegistration { Id = Guid.NewGuid(), SessionId = id, EmailKey = key,
                    Name = name, State = RegistrationState.PendingVerification, CreatedUtc = now };
                db.PickupRegistrations.Add(row);
            }
            token = NewToken();
            row.VerificationHash = Hash(token);
            row.VerificationExpiresUtc = now.AddMinutes(20);
            return Accepted();
        }, lockSeries: true);
        if (token == null) return result;
        using var message = new MailMessage { Subject = "Verify your Pickup Games registration",
            Body = "Open this link within 20 minutes to verify your request:\r\n" + PickupEnvironment.Origin +
                   "/pickup/" + id + "#verify=" + token + (waitlist ? "&waitlist=1" : "") };
        message.To.Add(address);
        try { await mail.Send(message, "pickup-verification", id.ToString()); }
        catch (Exception error) when (error is SmtpException or InvalidOperationException or OperationCanceledException)
        { return StatusCode(503, new { message = "Verification email could not be prepared. Try again shortly." }); }
        return result;
    }

    [SameOrigin, EnableRateLimiting("pickup-guest"), HttpPost("sessions/{id:guid}/verify")]
    public async Task<IActionResult> Verify(Guid id, TokenInput input)
    {
        if (!ValidToken(input.Token)) return Invalid("This verification link is invalid or has expired.");
        string access = null;
        var result = await WithSession(id, async (db, session) =>
        {
            if (!CanRead(session)) return NotFound();
            var hash = Hash(input.Token);
            var now = DateTimeOffset.UtcNow;
            var row = await db.PickupRegistrations.SingleOrDefaultAsync(r => r.SessionId == id &&
                r.AccountId == null && r.VerificationHash == hash && r.VerificationExpiresUtc > now);
            if (row == null) return Invalid("This verification link expired or was already used. Request a new link if needed.");
            if (row.State is RegistrationState.PendingVerification or RegistrationState.Cancelled)
            {
                if (await CannotJoin(db, session, input.Waitlist) is { } blocked) return blocked;
                row.State = await JoiningState(db, session, row);
                if (row.State == RegistrationState.Confirmed) row.Playing = true;
            }
            row.VerifiedUtc ??= now;
            row.VerificationHash = null;
            row.VerificationExpiresUtc = null;
            access = NewToken();
            row.AccessHash = Hash(access);
            row.AccessExpiresUtc = now.AddDays(30);
            return Ok(new { registration = PublicRegistrationState(row.State) });
        }, lockSeries: true);
        if (access != null) WriteGuestCookie(id, access, DateTimeOffset.UtcNow.AddDays(30));
        return result;
    }

    [SameOrigin, HttpPost("sessions/{id:guid}/leave")]
    public Task<IActionResult> Leave(Guid id) => WithSession(id, async (db, session) =>
    {
        var row = await FindRegistration(db, id);
        if (session.SeriesId.HasValue && row?.SeriesRsvp == true) return await ChangeSeriesRsvp(db, session, false);
        if (!CanRead(session, row)) return NotFound();
        if (row == null) return NotFound();
        if (row.State == RegistrationState.ApprovedForPlayer)
            return ConflictMessage("Ask the organizer to change attendance for this approved player.");
        if (session.EndsUtc <= PickupEnvironment.UtcNow || session.State is SessionState.Completed or SessionState.Cancelled)
            return ConflictMessage("Past registrations are preserved.");
        var confirmed = row.State == RegistrationState.Confirmed && (!session.SeriesId.HasValue || IsPlaying(session, row.Playing, row.SeriesRsvp));
        if (row.State is RegistrationState.Confirmed or RegistrationState.PendingApproval or RegistrationState.Waitlisted or RegistrationState.Offered)
            row.State = RegistrationState.Cancelled;
        if (confirmed) await PromoteWaitlist(db, session, await Confirmed(db, session) - 1);
        return NoContent();
    }, lockSeries: true);

    private static IQueryable<PickupRegistration> CancelledGuestRequests(DataContext db, Guid id) =>
        db.PickupRegistrations.Where(row => row.SessionId == id && row.State == RegistrationState.Cancelled &&
            row.AccountId == null && row.PlayerId == null && (row.AccessHash != null || row.VerifiedUtc.HasValue));

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/registrations/{registration:guid}/restore")]
    public Task<IActionResult> RestoreGuestRequest(Guid id, Guid registration) => WithSession(id, async (db, session) =>
    {
        if (!CanManageSignIn(session)) return NotFound();
        var row = await CancelledGuestRequests(db, id).SingleOrDefaultAsync(row => row.Id == registration);
        if (row == null) return ConflictMessage("This request is no longer a cancelled guest request.");
        if (await CannotJoin(db, session, allowWaitlist: true) is { } blocked) return blocked;
        row.State = RegistrationState.PendingApproval;
        row.Playing = false;
        return NoContent();
    }, lockSeries: true, attendanceChangesOnly: true);

    [Authorize, SameOrigin, HttpPost("sessions/{id:guid}/registrations/{registration:guid}")]
    public async Task<IActionResult> Decide(Guid id, Guid registration, DecisionInput input)
    {
        var match = input.PlayerId.HasValue || input.Profile != null;
        if ((match && !input.Approve) || (input.PlayerId.HasValue && input.Profile != null))
            return Invalid("Choose one way to resolve the request.");
        PickupRegistration recorded = null;
        var result = await WithSession(id, async (db, session) =>
        {
            if (!CanManageSignIn(session)) return NotFound();
            var row = await db.PickupRegistrations.SingleOrDefaultAsync(r => r.SessionId == id && r.Id == registration);
            if (row == null) return NotFound();
            var decision = input.Approve ? RegistrationState.Confirmed : RegistrationState.Declined;
            if (!match && row.State == decision) return NoContent();
            if (row.State != RegistrationState.PendingApproval)
                return Conflict(new { message = "This request has already been updated.", state = PublicRegistrationState(row.State) });
            if (match)
            {
                var approval = await ApproveForPlayer(db, session, row, input);
                if (approval is OkObjectResult) recorded = row;
                return approval;
            }
            if (input.Approve && row.AccountId == null && row.PlayerId == null &&
                await GuestNameInUse(db, session, NormalizeGuestName(row.Name), includeRequests: false))
                return ConflictMessage("A player with that name is already on the playing roster.");
            if (input.Approve && await CannotJoin(db, session) is { } blocked) return blocked;
            row.State = decision;
            row.Playing = input.Approve;
            if (!input.Approve) await PromoteWaitlist(db, session, await Confirmed(db, session));
            recorded = row;
            return NoContent();
        }, lockSeries: true, attendanceChangesOnly: true);
        if (recorded != null)
        {
            LeagueAccess.TryGetAccountId(User, out var actor);
            logger.LogInformation("Pickup request {RequestId} for session {SessionId} resolved as {Decision} by {AccountId}, player {PlayerId}.",
                recorded.Id, recorded.SessionId, recorded.State, actor, recorded.PlayerId);
        }
        return result;
    }

    private async Task<IActionResult> WithSession(Guid id, Func<DataContext, PickupSession, Task<IActionResult>> work, bool lockSeries = false,
        bool attendanceChangesOnly = false)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        if (lockSeries)
        {
            var seriesId = await db.PickupSessions.Where(row => row.Id == id).Select(row => row.SeriesId).SingleOrDefaultAsync();
            if (seriesId.HasValue && !await AcquirePickupLock(db, "pickup-series:" + seriesId.Value))
                return ConflictMessage("The series is busy. Try again.");
        }
        if (!await AcquirePickupLock(db, "pickup-session:" + id))
            return ConflictMessage("The session is busy. Try again.");
        var session = await db.PickupSessions.SingleOrDefaultAsync(s => s.Id == id);
        if (session == null) return NotFound();
        var result = await work(db, session);
        if (result is StatusCodeResult { StatusCode: >= 400 } or ObjectResult { StatusCode: >= 400 }) return result;
        if (db.Entry(session).State != EntityState.Deleted)
        {
            if (session.SeriesId.HasValue && db.ChangeTracker.Entries<PickupRegistration>()
                .Any(entry => entry.Entity.SessionId == id && entry.State is EntityState.Added or EntityState.Modified))
                RecordOccurrenceAttendance(session);
            if (!attendanceChangesOnly || db.ChangeTracker.HasChanges()) session.AttendanceVersion++;
        }
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return result;
    }

    private static async Task<bool> AcquirePickupLock(DataContext db, string resource)
    {
        try
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
            DECLARE @result int;
            EXEC @result = sp_getapplock @Resource={resource}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=5000;
            IF @result < 0 THROW 51020, 'Pickup session lock unavailable', 1;
            """);
        }
        catch (SqlException error) when (error.Number is 51020 or 1205)
        { return false; }
        return true;
    }

    private async Task<IActionResult> CheckActiveSlot(DataContext db, int organizer)
    {
        // Serialize publishing across all sessions owned by this account.
        if (!await AcquirePickupLock(db, "pickup-organizer:" + organizer))
            return ConflictMessage("Pickup sessions are busy. Try again.");
        var activeSessionId = await db.PickupSessions
            .Where(s => s.OrganizerId == organizer && s.SeriesId == null && (s.State == SessionState.Published || s.State == SessionState.InProgress))
            .OrderByDescending(s => s.State == SessionState.InProgress).ThenBy(s => s.StartsUtc).ThenBy(s => s.Id)
            .Select(s => (Guid?)s.Id).FirstOrDefaultAsync();
        return activeSessionId == null ? null : Conflict(new {
            message = "You already have an active pickup session. Complete, cancel, or delete it before starting another.",
            activeSessionId
        });
    }

    private bool CanDelete(PickupSession session) => session.SeriesId == null && (IsOwner(session) || User.IsInRole("Admin"));

    public sealed record DeleteSessionInput(string Name);

    [Authorize, SameOrigin, HttpDelete("sessions/{id:guid}")]
    public async Task<IActionResult> DeleteSession(Guid id, [FromBody] DeleteSessionInput input)
    {
        try
        {
            return await WithSession(id, async (db, session) =>
            {
                if (!CanDelete(session)) return NotFound();
                if (session.SeriesId.HasValue) return ConflictMessage("Recurring occurrences are retained in the series history.");
                if (!string.Equals(input.Name, session.Name, StringComparison.Ordinal))
                    return ConflictMessage("The session name does not match. Reopen the confirmation and try again.");
                if (await db.PickupGameSets.AnyAsync(set => set.SessionId == id && !set.IsActive))
                    return ConflictMessage("This session has removed scrambles retained in its history. Cancel the session to preserve them.");

                await db.PickupGameSets.Where(s => s.SessionId == id).ExecuteDeleteAsync();
                await db.PickupRegistrations.Where(r => r.SessionId == id).ExecuteDeleteAsync();
                db.PickupSessions.Remove(session);
                return NoContent();
            });
        }
        catch (DbUpdateException error) when (error.InnerException is SqlException { Number: 547 })
        {
            return ConflictMessage("This pickup session has related records that prevent safe deletion.");
        }
        catch (SqlException error) when (error.Number == 547)
        {
            return ConflictMessage("This pickup session has related records that prevent safe deletion.");
        }
    }

    private bool IsOwner(PickupSession s)
    {
        if (s == null || !LeagueAccess.TryGetAccountId(User, out var account)) return false;
        if (account == s.OrganizerId) return true;
        if (s.SeriesId == null) return false;
        if (User.IsInRole("Admin")) return true;
        using var db = new DataContext();
        return db.PickupSeriesManagers.Any(row => row.SeriesId == s.SeriesId && row.AccountId == account);
    }
    private bool CanRead(PickupSession s) => s != null && (IsOwner(s) || CanReopen(s) ||
        (s.Visibility != SessionVisibility.Private && s.State != SessionState.Draft));

    private static async Task<List<object>> Cards(DataContext db, IQueryable<PickupSession> sessions)
    {
        var rows = await OccurrenceRows(db, sessions).Select(row => new { row.Session, row.Playing, row.GameSets,
            Confirmed = row.Session.SeriesId.HasValue ? row.Playing : db.PickupRegistrations.Count(r =>
                r.SessionId == row.Session.Id && r.State == RegistrationState.Confirmed) }).ToListAsync();
        var ids = rows.Where(row => row.Session.SeriesId.HasValue).Select(row => row.Session.SeriesId.Value).Distinct().ToArray();
        var series = await db.PickupSeries.AsNoTracking().Where(row => ids.Contains(row.Id)).ToDictionaryAsync(row => row.Id);
        return rows.Select(row =>
        {
            var s = row.Session;
            var recurring = s.SeriesId.HasValue ? series.GetValueOrDefault(s.SeriesId.Value) : null;
            return (object)new { s.Id, s.Name, s.Sport, s.StartsUtc, s.EndsUtc, s.Skill, s.LocalDate, s.SeriesId,
                venue = s.Venue?.Name, city = s.Venue?.City, region = s.Venue?.Region, venueId = s.VenueId,
                timeZone = s.Venue?.TimeZone ?? Snapshot(s)?.TimeZone, s.Capacity,
                s.State, row.Confirmed, row.Playing, seriesName = recurring?.Name,
                registrationOpen = s.SeriesId.HasValue ? SeriesSignupOpen(recurring, s) : RegistrationOpen(s),
                hasStartTime = HasScheduledStart(s.SeriesDefaultsJson)
            };
        }).ToList();
    }

    private Task<PickupRegistration> FindRegistration(DataContext db, Guid id) =>
        User.Identity?.IsAuthenticated == true ? FindAccountRegistration(db, id) : FindGuestRegistration(db, id, GuestCookie(id));

    private async Task<PickupRegistration> FindAccountRegistration(DataContext db, Guid id)
    {
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return null;
        var own = await db.PickupRegistrations.SingleOrDefaultAsync(r => r.SessionId == id && r.AccountId == account);
        if (own != null) return own;
        var player = await RegistrationPlayer(db, account);
        if (player == null || await db.UsersPlayer.AnyAsync(link => link.PlayerId == player.Id && link.UserId != account)) return null;
        var matches = await db.PickupRegistrations.Where(r => r.SessionId == id && r.PlayerId == player.Id && r.AccountId == null &&
            r.State != RegistrationState.ApprovedForPlayer).Take(2).ToArrayAsync();
        return matches.Length == 1 ? matches[0] : null;
    }

    private static async Task<PickupRegistration> FindGuestRegistration(DataContext db, Guid id, string token)
    {
        if (token == null) return null;
        var hash = Hash(token);
        var now = DateTimeOffset.UtcNow;
        return await db.PickupRegistrations.SingleOrDefaultAsync(r => r.SessionId == id && r.AccountId == null &&
            r.AccessHash == hash && r.AccessExpiresUtc > now);
    }

    private static string WalkInKey(string token) => Hash("pickup-walk-in:" + token);
    private static Task<bool> WalkInTokenUsed(DataContext db, Guid id, string token)
    {
        var key = WalkInKey(token);
        return db.PickupRegistrations.AnyAsync(row => row.SessionId == id && row.EmailKey == key);
    }

    private static Task<int> Confirmed(DataContext db, Guid id) => db.PickupRegistrations.CountAsync(r =>
        r.SessionId == id && r.State == RegistrationState.Confirmed);
    private static Task<int> Confirmed(DataContext db, PickupSession session) => !session.SeriesId.HasValue
        ? Confirmed(db, session.Id)
        : PlayingRegistrations(db, session.Id, session.CheckedInOnly).CountAsync();
    private static bool RegistrationOpen(PickupSession s) => (s.State is SessionState.Published or SessionState.InProgress) &&
        s.EndsUtc > PickupEnvironment.UtcNow && (s.DeadlineUtc ?? s.StartsUtc) > PickupEnvironment.UtcNow;
    private static async Task<bool> SessionSignupOpen(DataContext db, PickupSession session) =>
        session.SeriesId is Guid seriesId ? SeriesSignupOpen(await db.PickupSeries.FindAsync(seriesId), session) : RegistrationOpen(session);
    private async Task<IActionResult> CannotJoin(DataContext db, PickupSession s, bool allowWaitlist = false) =>
        !await SessionSignupOpen(db, s) ? ConflictMessage("Registration is closed for this session.") :
        !allowWaitlist && await IsFull(db, s) ? ConflictMessage("This session is full.") : null;

    private static async Task<bool> IsFull(DataContext db, PickupSession session) =>
        session.Capacity is { } limit && await Confirmed(db, session) >= limit;

    private static async Task<RegistrationState> JoiningState(DataContext db, PickupSession session, PickupRegistration row) =>
        await IsFull(db, session) ? RegistrationState.Waitlisted : await ActiveRegistration(db, session, row);

    private static async Task<bool> HasLeagueMembership(DataContext db, int? playerId) =>
        playerId.HasValue && await db.PlayersLeagues.AnyAsync(row => row.PlayerID == playerId);

    private static async Task<RegistrationState> ActiveRegistration(DataContext db, PickupSession session, PickupRegistration row) =>
        session.ApprovalRequired || (session.SeriesId.HasValue ? !row.SeriesRsvp : !await HasLeagueMembership(db, row.PlayerId))
            ? RegistrationState.PendingApproval : RegistrationState.Confirmed;

    private static async Task PromoteWaitlist(DataContext db, PickupSession session, int confirmed)
    {
        if (!await SessionSignupOpen(db, session)) return;
        var vacancies = session.Capacity is { } limit ? Math.Max(0, limit - confirmed) : int.MaxValue;
        if (vacancies == 0) return;
        var waiting = await db.PickupRegistrations.Where(row => row.SessionId == session.Id && row.State == RegistrationState.Waitlisted)
            .OrderBy(row => row.CreatedUtc).ThenBy(row => row.Id).Take(vacancies).ToListAsync();
        foreach (var row in waiting)
        {
            row.State = await ActiveRegistration(db, session, row);
            if (row.State == RegistrationState.Confirmed) row.Playing = true;
        }
    }
    private static string CookieName(Guid id) => "pickup-guest-" + id.ToString("N");
    private string GuestCookie(Guid id) =>
        Request.Cookies.TryGetValue(CookieName(id), out var token) && ValidToken(token) ? token : null;
    private void WriteGuestCookie(Guid id, string token, DateTimeOffset expires) =>
        Response.Cookies.Append(CookieName(id), token, new CookieOptions
        {
            HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Expires = expires,
            Path = "/api/pickup/sessions/" + id
        });
    private static DateTimeOffset WalkInAccessExpires(PickupSession session)
    {
        var minimum = DateTimeOffset.UtcNow.AddDays(30);
        return session.EndsUtc > minimum ? session.EndsUtc : minimum;
    }
    private static string NewToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    private static bool ValidToken(string token) => token?.Length == 64 && token.All(Uri.IsHexDigit);
    private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    private static string EmailKey(string value) => Hash(value.Trim().ToUpperInvariant());
    private IActionResult Invalid(string message) => BadRequest(new { message });
    private IActionResult ConflictMessage(string message) => Conflict(new { message });

    private sealed record InputError(string Field, string Message, FacilityIdentity.Conflict Match = null);

    private IActionResult Invalid(InputError error) =>
        error.Match == null ? BadRequest(new { error.Field, error.Message }) : Conflict(error.Match);

    private async Task<InputError> Apply(DataContext db, PickupSession s, SessionInput input)
    {
        if (!Sports.Contains(input.Sport)) return new("sport", "Choose a sport.");
        if (input.Capacity is < 2 || (input.Capacity is > 80 && input.Capacity != s.Capacity)) return new("capacity", "Maximum players must be between 2 and 80.");
        if (!Enum.IsDefined(input.Visibility)) return new("visibility", "Choose a visibility option.");

        PickupVenue venue;
        await FacilityIdentity.Lock(db);
        if (input.VenueId is { } venueId)
        {
            venue = await AvailableVenues(db, s.OrganizerId).SingleOrDefaultAsync(v => v.Id == venueId);
            if (venue == null) return new("venue", "That facility is unavailable. Select another facility.");
        }
        else
        {
            var name = input.Venue?.Trim();
            var city = input.City?.Trim() ?? "";
            var postalCode = input.PostalCode?.Trim() ?? "";
            if (string.IsNullOrEmpty(name)) return new("venue", "Select a facility or add a new one.");
            if (city.Length == 0 && postalCode.Length == 0) return new("location", "Enter a city or ZIP code.");
            if (!TryZone(input.TimeZone, out _, out var zoneId)) return new("timeZone", "Choose a valid time zone.");
            var address = input.Address?.Trim() ?? "";
            var region = input.Region?.Trim() ?? "";
            if (zoneId == "America/New_York" && (region.Equals("MI", StringComparison.OrdinalIgnoreCase) ||
                region.Equals("Michigan", StringComparison.OrdinalIgnoreCase))) zoneId = "America/Detroit";
            var country = string.IsNullOrWhiteSpace(input.Country) ? "US" : input.Country.Trim();
            var candidate = new FacilityIdentity.Candidate(name, address, city, region, postalCode, country);
            var matches = await FacilityIdentity.Find(db, candidate);
            venue = null;
            if (matches.Count != 0)
            {
                var options = await FacilityIdentity.Describe(db, matches, false, s.OrganizerId, false);
                // Existing API clients may submit identical facility details again. Only reuse a single visible
                // record when every supplied field matches. No identifying detail is changed.
                var exact = matches.Count == 1 ? matches[0].Venue : null;
                if (exact != null && exact.Name == name && exact.Address == address && exact.City == city &&
                    exact.Region == region && exact.PostalCode == postalCode && exact.Country == country &&
                    exact.TimeZone == zoneId && options.Matches.Any(option => option.Id == exact.Id))
                    venue = await db.PickupVenues.FindAsync(exact.Id);
                if (venue == null) return new("venue", options.Message, options);
            }
            venue ??= new PickupVenue { Name = name, Address = address, City = city, Region = region,
                PostalCode = postalCode, Country = country, TimeZone = zoneId, IdentityKey = FacilityIdentity.Key(candidate) };
        }

        if (!TryZone(venue.TimeZone, out var zone, out _)) return new("timeZone", "This facility needs a valid time zone.");
        var now = DateTimeOffset.UtcNow;
        DateTimeOffset start;
        if (input.StartNow && s.StartsUtc == default) start = now;
        else if (s.StartsUtc != default && TimeZoneInfo.ConvertTime(s.StartsUtc, zone).ToString("yyyy-MM-dd'T'HH:mm",
            CultureInfo.InvariantCulture) == input.Start) start = s.StartsUtc;
        else if (!TryLocalTime(input.Start, zone, out start) || start <= now)
            return new("start", "Choose an unambiguous future start time, or use Start Now.");

        DateTimeOffset end;
        if (input.DurationMinutes is null && !string.IsNullOrWhiteSpace(input.End))
        {
            if (!TryLocalTime(input.End, zone, out end) || end <= start)
                return new("duration", "End time must be after the start time.");
        }
        else
        {
            var minutes = input.DurationMinutes ?? 120;
            if (minutes < 1 || minutes > (DateTimeOffset.MaxValue - start).TotalMinutes)
                return new("duration", "Enter a positive duration that fits on the calendar.");
            end = start.AddMinutes(minutes);
        }
        if (end <= now) return new("duration", "End time must be in the future.");

        var deadline = (input.LateJoinUntilEnd ?? (s.StartsUtc == default || input.StartNow)) ? end : start;
        if (!string.IsNullOrWhiteSpace(input.Deadline) &&
            (!TryLocalTime(input.Deadline, zone, out deadline) || deadline > start))
            return new("deadline", "Choose a registration deadline no later than the start, or allow late joining.");

        s.Venue = venue;
        s.Name = string.IsNullOrWhiteSpace(input.Name) ? input.Sport + " Pickup" : input.Name.Trim();
        s.Sport = input.Sport;
        s.Description = input.Description?.Trim();
        s.Skill = input.Skill?.Trim();
        s.OrganizerNotes = input.OrganizerNotes?.Trim();
        s.StartsUtc = start;
        s.EndsUtc = end;
        s.DeadlineUtc = deadline;
        s.LocalDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(start, zone).DateTime);
        s.Capacity = input.Capacity;
        s.Visibility = input.Visibility;
        s.ApprovalRequired = input.ApprovalRequired;
        return null;
    }

    private static IQueryable<PickupVenue> AvailableVenues(DataContext db, int account) =>
        db.PickupVenues.Where(v => db.FacilityProfiles.Any(p => p.VenueId == v.Id) ||
            db.EventFacilities.Any(e => e.VenueId == v.Id && e.PublicListing) || db.PickupSessions.Any(s => s.VenueId == v.Id &&
            (s.OrganizerId == account || (s.Visibility == SessionVisibility.Public &&
                s.State != SessionState.Draft && s.State != SessionState.Cancelled))));

    private static bool TryZone(string value, out TimeZoneInfo zone, out string zoneId)
    {
        zoneId = TimeZoneInfo.TryConvertWindowsIdToIanaId(value, out var iana) ? iana : value;
        return TimeZoneInfo.TryFindSystemTimeZoneById(zoneId ?? "", out zone);
    }

    private static bool TryLocalTime(string value, TimeZoneInfo zone, out DateTimeOffset instant)
    {
        instant = default;
        if (!DateTime.TryParseExact(value, "yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var local) ||
            zone.IsInvalidTime(local) || zone.IsAmbiguousTime(local)) return false;
        instant = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, zone));
        return true;
    }

    public sealed record TokenInput([Required, StringLength(64)] string Token, bool Waitlist = false);
    public sealed record GuestInput([Required, StringLength(100)] string Name, [Required, EmailAddress, StringLength(254)] string Email);
    public sealed record WalkInInput([Required, StringLength(100)] string Name, bool Waitlist = false);
    public sealed record DecisionInput(bool Approve, int? PlayerId, RequestProfile Profile);
    public sealed record SessionInput(
        [StringLength(100)] string Name, [Required, StringLength(40)] string Sport,
        [StringLength(100)] string Venue, [StringLength(140)] string Address,
        [StringLength(80)] string City, [StringLength(50)] string Region,
        [StringLength(16)] string PostalCode, [StringLength(50)] string Country,
        [StringLength(80)] string TimeZone, [StringLength(16)] string Start,
        [StringLength(16)] string End, [StringLength(16)] string Deadline,
        [StringLength(1200)] string Description, [StringLength(40)] string Skill,
        [StringLength(700)] string OrganizerNotes, int? Capacity, SessionVisibility Visibility, bool ApprovalRequired,
        int? VenueId = null, int? DurationMinutes = null, bool StartNow = false, bool? LateJoinUntilEnd = null);
}
