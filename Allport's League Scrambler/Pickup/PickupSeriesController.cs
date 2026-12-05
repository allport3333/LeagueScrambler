using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Linq;
using System.Text.Json;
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
    public sealed record SeriesDefaults(string ConfigurationMode, int TeamCount, int MaxTeamSize, bool Balanced, string History, int Games);
    public sealed record SeriesInput([Required, StringLength(100)] string Name, [Required, StringLength(40)] string Sport,
        [StringLength(1200)] string Description, int? VenueId, [Required, StringLength(80)] string TimeZone, int Weekday, TimeOnly? StartTime,
        DateOnly? EndDate, int DurationMinutes, string Status, SeriesDefaults Defaults, int? Version, bool? RegistrationEnabled);
    public sealed record SeriesDate(DateOnly Date);
    private sealed record OccurrenceDefaults(SeriesDefaults Defaults, string TimeZone, bool HasStartTime,
        bool? AttendanceRecorded = null);
    private static OccurrenceDefaults Snapshot(PickupSession session) => Snapshot(session.SeriesDefaultsJson);
    private static OccurrenceDefaults Snapshot(string defaults) => defaults == null
        ? null : JsonSerializer.Deserialize<OccurrenceDefaults>(defaults);
    internal static bool HasScheduledStart(string defaults) => Snapshot(defaults)?.HasStartTime != false;
    public sealed record SeriesRosterInput(int Version, int[] PlayerIds);
    public sealed record SeriesPlayerName(int Version, [StringLength(100)] string DisplayName, bool? HiddenFromDefaultSignIn);
    public sealed record SeriesGuestInput(int Version, [Required, StringLength(45)] string FirstName,
        [Required, StringLength(45)] string LastName, string Gender);
    public sealed record SeriesManagerInput(int Version, [Required, StringLength(256)] string Email, bool Assigned);

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("series")]
    public async Task<IActionResult> SeriesIndex()
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        LeagueAccess.TryGetAccountId(User, out var account);
        var admin = User.IsInRole("Admin");
        var managers = db.PickupSeriesManagers.Where(row => row.AccountId == account).Select(row => row.SeriesId);
        var series = await db.PickupSeries.AsNoTracking().Where(row => row.Status == "Active" ||
            admin || row.OrganizerId == account || managers.Contains(row.Id)).OrderBy(row => row.Name).ToListAsync();
        var ids = series.Select(row => row.Id).ToArray();
        var now = PickupEnvironment.UtcNow;
        var cutoff = DateOnly.FromDateTime(now.UtcDateTime.AddDays(-1));
        var schedules = (await OccurrenceRows(db, db.PickupSessions.AsNoTracking().Where(row => row.SeriesId.HasValue &&
            ids.Contains(row.SeriesId.Value) && row.LocalDate >= cutoff &&
            (row.Visibility == SessionVisibility.Public || admin || row.OrganizerId == account || managers.Contains(row.SeriesId.Value) ||
             db.PickupRegistrations.Any(r => r.SessionId == row.Id && r.AccountId == account &&
                (r.SeriesRsvp || r.Playing == true)))))
            .ToListAsync()).ToLookup(row => row.Session.SeriesId);
        return Ok(series.Select(row =>
        {
            var dates = schedules[row.Id];
            var today = SeriesToday(row, now);
            var current = dates.Where(entry => entry.Session.LocalDate >= today && entry.Session.EndsUtc > now &&
                    entry.Session.State is SessionState.Published or SessionState.InProgress)
                .OrderByDescending(entry => entry.Session.LocalDate == today && entry.Session.State == SessionState.InProgress)
                .ThenBy(entry => entry.Session.LocalDate).FirstOrDefault();
            return new { row.Id, row.Name, row.Sport, row.Status, row.Weekday,
                NextDate = NextDate(row, dates.Where(entry => IsClosed(entry.Session.State)).Select(entry => entry.Session.LocalDate)),
                Current = current == null ? null : PresentOccurrence(row, current),
                Upcoming = dates.Where(entry => entry.Session.LocalDate >= today).OrderBy(entry => entry.Session.LocalDate)
                    .Take(4).Select(entry => PresentOccurrence(row, entry)) };
        }));
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("series/{id:guid}")]
    public async Task<IActionResult> SeriesDetails(Guid id)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var series = await db.PickupSeries.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (series == null) return NotFound();
        var manage = CanManageSeries(db, series);
        if (series.Status != "Active" && !manage) return NotFound();
        LeagueAccess.TryGetAccountId(User, out var viewer);
        var viewerPlayer = await RegistrationPlayer(db, viewer);
        var joined = viewerPlayer != null && await db.PickupSeriesPlayers.AnyAsync(row => row.SeriesId == id && row.PlayerId == viewerPlayer.Id);
        var venue = series.VenueId.HasValue ? await db.PickupVenues.FindAsync(series.VenueId.Value) : null;
        var schedule = db.PickupSessions.AsNoTracking().Where(row => row.SeriesId == id);
        var now = PickupEnvironment.UtcNow;
        var sessions = await OccurrenceRows(db, schedule.Where(row => manage ||
            row.Visibility == SessionVisibility.Public ||
            db.PickupRegistrations.Any(registration => registration.SessionId == row.Id &&
                registration.AccountId == viewer && registration.State == RegistrationState.Confirmed))
            .OrderBy(row => row.LocalDate)).ToListAsync();
        var cutoff = DateOnly.FromDateTime(now.UtcDateTime.AddDays(-1));
        var closedDates = await schedule.Where(row => row.LocalDate >= cutoff &&
            (row.State == SessionState.Completed || row.State == SessionState.Cancelled)).Select(row => row.LocalDate).ToArrayAsync();
        var roster = manage ? await (from member in db.PickupSeriesPlayers
                                    join player in db.Players on member.PlayerId equals player.Id
                                    where member.SeriesId == id
                                    orderby player.FirstName, player.LastName, player.Id
                                    select new { player.Id, player.FirstName, player.LastName, player.Gender, member.DisplayName,
                                        member.HiddenFromDefaultSignIn }).ToListAsync() : null;
        var today = SeriesToday(series, now);
        var activity = roster == null ? null : await LastPickupDates(db, roster.Select(player => player.Id).ToArray(), today);
        var legacyDates = manage && series.LegacyLeagueId is int legacyId ? await LegacyDates(db, legacyId) : null;
        var owner = CanEditSeriesManagers(series);
        var managerEmails = owner ? await (from member in db.PickupSeriesManagers
                                              join user in db.Users on member.AccountId equals user.UserId
                                              where member.SeriesId == id orderby user.Email select user.Email).ToListAsync() : null;
        var nextDate = NextDate(series, closedDates);
        var next = nextDate.HasValue ? await schedule.FirstOrDefaultAsync(row => row.LocalDate == nextDate) : null;
        var participation = next == null || viewerPlayer == null ? null : await db.PickupRegistrations.AsNoTracking()
            .Where(row => row.SessionId == next.Id && row.PlayerId == viewerPlayer.Id && row.State == RegistrationState.Confirmed)
            .Select(row => new { row.AccountId, row.SeriesRsvp, row.Playing }).FirstOrDefaultAsync();
        var registered = participation?.AccountId == viewer && participation.SeriesRsvp;
        var playing = participation != null && (participation.Playing ?? (registered || !next.CheckedInOnly));
        return Ok(new { series.Id, series.Name, series.Sport, series.Description, series.VenueId, series.TimeZone, series.Weekday,
            series.StartTime, series.EndDate, series.DurationMinutes, series.Status, NextDate = nextDate, series.RegistrationEnabled, Facility = venue?.Name,
            Joined = joined, HasLinkedPlayer = viewerPlayer != null, RegistrationOpen = nextDate.HasValue && series.RegistrationEnabled,
            Weekly = next == null ? null : new { next.Id, next.LocalDate, Registered = registered, Playing = playing,
                Open = SeriesSignupOpen(series, next) },
            Version = manage ? (int?)series.Version : null, Defaults = JsonSerializer.Deserialize<SeriesDefaults>(series.DefaultsJson),
            Manage = manage, EditManagers = owner, ManagerEmails = managerEmails,
            Today = today, UpcomingDates = ScheduledDates(series).Take(4),
            Sessions = sessions.Select(row => PresentOccurrence(series, row)),
            Roster = roster?.Select(player => {
                var lastPlayed = activity.GetValueOrDefault(player.Id);
                return new { player.Id, player.FirstName, player.LastName, player.Gender, player.DisplayName,
                    player.HiddenFromDefaultSignIn, lastPlayed, autoInactive = IsInactive(lastPlayed, today) };
            }), LegacyDates = legacyDates });
    }

    private static object PresentOccurrence(PickupSeries series, OccurrenceRow entry) => new
    {
        entry.Session.Id, entry.Session.LocalDate, entry.Session.State, entry.Session.AttendanceVersion,
        entry.Playing, entry.GameSets, RegistrationOpen = SeriesSignupOpen(series, entry.Session)
    };

    [Authorize, SameOrigin, HttpPost("series")]
    public async Task<IActionResult> CreateSeries(SeriesInput input)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        await using var db = new DataContext();
        var series = new PickupSeries { Id = Guid.NewGuid(), OrganizerId = account, Version = 1 };
        if (!await ApplySeries(db, series, input)) return Invalid("Check the series schedule, location and team defaults.");
        db.PickupSeries.Add(series);
        await db.SaveChangesAsync();
        return Ok(new { series.Id });
    }

    [Authorize, SameOrigin, HttpPut("series/{id:guid}")]
    public Task<IActionResult> UpdateSeries(Guid id, SeriesInput input) => WithSeries(id, input.Version, async (db, series) =>
        await ApplySeries(db, series, input) ? NoContent() : Invalid("Check the series schedule, location and team defaults."));

    [Authorize, HttpGet("series/{id:guid}/players")]
    public async Task<IActionResult> SeriesPlayerOptions(Guid id, string q)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var series = await db.PickupSeries.FindAsync(id);
        if (series == null || !CanManageSeries(db, series)) return NotFound();
        var term = q?.Trim() ?? "";
        if (term.Length is < 2 or > 100) return Ok(Array.Empty<object>());
        return Ok(await db.Players.AsNoTracking().Where(player => (player.FirstName + " " + player.LastName).Contains(term))
            .OrderBy(player => player.FirstName).ThenBy(player => player.LastName).ThenBy(player => player.Id).Take(50)
            .Select(player => new { player.Id, player.FirstName, player.LastName, player.Gender }).ToListAsync());
    }

    [Authorize, SameOrigin, HttpPut("series/{id:guid}/players")]
    public Task<IActionResult> SaveSeriesRoster(Guid id, SeriesRosterInput input) => WithSeries(id, input.Version, async (db, series) =>
    {
        var selected = input.PlayerIds?.ToHashSet();
        if (selected == null || selected.Count > 250 ||
            await db.Players.CountAsync(player => selected.Contains(player.Id)) != selected.Count)
            return Invalid("Select up to 250 existing players.");
        var roster = await db.PickupSeriesPlayers.Where(row => row.SeriesId == id).ToListAsync();
        db.PickupSeriesPlayers.RemoveRange(roster.Where(row => !selected.Contains(row.PlayerId)));
        db.PickupSeriesPlayers.AddRange(selected.Except(roster.Select(row => row.PlayerId))
            .Select(player => new PickupSeriesPlayer { SeriesId = id, PlayerId = player }));
        return NoContent();
    });

    [Authorize, SameOrigin, HttpPut("series/{id:guid}/players/{playerId:int}")]
    public Task<IActionResult> SaveSeriesPlayerName(Guid id, int playerId, SeriesPlayerName input) =>
        WithSeries(id, input.Version, async (db, series) =>
        {
            var member = await db.PickupSeriesPlayers.FindAsync(id, playerId);
            if (member == null) return NotFound();
            member.DisplayName = string.IsNullOrWhiteSpace(input.DisplayName) ? null : input.DisplayName.Trim();
            if (input.HiddenFromDefaultSignIn is bool hidden) member.HiddenFromDefaultSignIn = hidden;
            return NoContent();
        });

    [Authorize, SameOrigin, HttpPut("series/{id:guid}/players/{playerId:int}/visibility")]
    public Task<IActionResult> SetSeriesPlayerVisibility(Guid id, int playerId, SeriesVisibilityInput input) =>
        WithSeries(id, input.Version, async (db, series) =>
        {
            var member = await db.PickupSeriesPlayers.FindAsync(id, playerId);
            if (member == null) return NotFound();
            member.HiddenFromDefaultSignIn = input.Hidden;
            return NoContent();
        });

    [Authorize, HttpGet("series/{id:guid}/player-options")]
    public async Task<IActionResult> SeriesPlayerOptions(Guid id)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var series = await db.PickupSeries.FindAsync(id);
        if (series == null || !CanManageSeries(db, series)) return NotFound();
        var players = await db.Players.AsNoTracking().OrderBy(player => player.LastName).ThenBy(player => player.FirstName)
            .ThenBy(player => player.Id).Select(player => new { player.Id, player.FirstName, player.LastName, player.Gender,
                AlreadyAdded = db.PickupSeriesPlayers.Any(member => member.SeriesId == id && member.PlayerId == player.Id) }).ToListAsync();
        return Ok(new { players = players.Select(player => new { player.Id, player.FirstName, player.LastName, player.AlreadyAdded,
            IsMale = player.Gender == "Male" ? (bool?)true : player.Gender == "Female" ? false : null }) });
    }

    [Authorize, SameOrigin, HttpPost("series/{id:guid}/players/{playerId:int}")]
    public Task<IActionResult> AddSeriesMember(Guid id, int playerId, SeriesMemberVersion input) =>
        WithSeries(id, input.Version, async (db, series) =>
        {
            var player = await db.Players.FindAsync(playerId);
            if (player == null) return NotFound();
            if (await db.PickupSeriesPlayers.FindAsync(id, playerId) != null) return NoContent();
            if (await db.PickupSeriesPlayers.CountAsync(row => row.SeriesId == id) >= 250) return Invalid("The roster is full.");
            db.PickupSeriesPlayers.Add(new PickupSeriesPlayer { SeriesId = id, PlayerId = playerId });
            return await AddUpcomingCandidates(db, series, player);
        });

    [Authorize, SameOrigin, HttpDelete("series/{id:guid}/players/{playerId:int}")]
    public Task<IActionResult> RemoveSeriesMember(Guid id, int playerId, int version) =>
        WithSeries(id, version, async (db, series) =>
        {
            var member = await db.PickupSeriesPlayers.FindAsync(id, playerId);
            if (member == null) return NotFound();
            db.PickupSeriesPlayers.Remove(member);
            return NoContent();
        });

    private async Task<IActionResult> AddUpcomingCandidates(DataContext db, PickupSeries series, Player player)
    {
        var today = SeriesToday(series, PickupEnvironment.UtcNow);
        var dates = await db.PickupSessions.Where(row => row.SeriesId == series.Id && row.LocalDate >= today &&
            (row.State == SessionState.Published || row.State == SessionState.InProgress)).OrderBy(row => row.LocalDate).ToListAsync();
        foreach (var date in dates)
        {
            if (!await AcquirePickupLock(db, "pickup-session:" + date.Id)) return ConflictMessage("A dated session is busy. Try again.");
            await db.Entry(date).ReloadAsync();
            if ((date.State is SessionState.Published or SessionState.InProgress) && await SeedDatedCandidates(db, date, [player]))
            {
                RecordOccurrenceLifecycle(date);
                date.AttendanceVersion++;
            }
        }
        return NoContent();
    }

    public sealed record SeriesVisibilityInput(int Version, bool Hidden);
    public sealed record SeriesMemberVersion(int Version);

    [Authorize, SameOrigin, HttpPost("series/{id:guid}/guest")]
    public Task<IActionResult> CreateSeriesPlayer(Guid id, SeriesGuestInput input) => WithSeries(id, input.Version, async (db, series) =>
    {
        var first = input.FirstName.Trim();
        var last = input.LastName.Trim();
        if (first.Length == 0 || last.Length == 0 || input.Gender is not ("Male" or "Female" or "Unspecified"))
            return Invalid("Enter a first name, last name and gender selection.");
        if (await db.PickupSeriesPlayers.CountAsync(row => row.SeriesId == id) >= 250) return Invalid("The roster is full.");
        if (!await AcquirePickupLock(db, "pickup-player-name:" + first.ToUpperInvariant() + ":" + last.ToUpperInvariant()))
            return ConflictMessage("The player directory is busy. Retry.");
        if (await db.Players.AnyAsync(row => row.FirstName.Trim() == first && row.LastName.Trim() == last))
            return ConflictMessage("A matching name already exists. Search the player directory and verify the identity.");
        var player = new Player { FirstName = first, LastName = last, Gender = input.Gender, IsMale = input.Gender == "Male" };
        db.Players.Add(player);
        await db.SaveChangesAsync();
        db.PickupSeriesPlayers.Add(new PickupSeriesPlayer { SeriesId = id, PlayerId = player.Id });
        var seeded = await AddUpcomingCandidates(db, series, player);
        return seeded is NoContentResult ? Ok(new { player.Id }) : seeded;
    });

    [Authorize, SameOrigin, HttpPut("series/{id:guid}/managers")]
    public Task<IActionResult> ManageSeriesAccount(Guid id, SeriesManagerInput input) => WithSeries(id, input.Version, async (db, series) =>
    {
        if (!CanEditSeriesManagers(series)) return Forbid();
        var matches = await db.Users.Where(row => row.Email == input.Email.Trim()).Select(row => row.UserId).Take(2).ToArrayAsync();
        if (matches.Length != 1 || matches[0] == series.OrganizerId) return Invalid("Choose one existing account other than the organizer.");
        var link = await db.PickupSeriesManagers.FindAsync(id, matches[0]);
        if (input.Assigned && link == null) db.PickupSeriesManagers.Add(new PickupSeriesManager { SeriesId = id, AccountId = matches[0] });
        if (!input.Assigned && link != null) db.PickupSeriesManagers.Remove(link);
        return NoContent();
    });

    [Authorize, SameOrigin, HttpPost("series/{id:guid}/occurrences")]
    public Task<IActionResult> StartOccurrence(Guid id, SeriesDate input) => WithSeries(id, null, async (db, series) =>
    {
        var existing = await db.PickupSessions.AsNoTracking().FirstOrDefaultAsync(row => row.SeriesId == id && row.LocalDate == input.Date);
        if (existing != null) return Ok(new { existing.Id });
        if (series.Status != "Active") return ConflictMessage("Resume the series before opening an occurrence.");
        if (input.Date == default || input.Date == DateOnly.MaxValue || input.Date.DayOfWeek != (DayOfWeek)series.Weekday ||
            (series.EndDate is DateOnly end && input.Date > end))
            return Invalid("Choose a date on the series weekday within its schedule.");
        if (!TryZone(series.TimeZone, out var zone, out _)) return Invalid("Choose a valid series time zone.");
        var day = input.Date.ToDateTime(TimeOnly.MinValue);
        if (series.LegacyLeagueId is int legacy && (
            await db.KingQueenTeam.AnyAsync(row => row.LeagueID == legacy && row.ScrambleWithScoresToBeSaved &&
                row.DateOfTeam >= day && row.DateOfTeam < day.AddDays(1)) ||
            await db.Set<PlayerSignIn>().AnyAsync(row => row.LeagueId == legacy && row.DateTime >= day && row.DateTime < day.AddDays(1))))
            return ConflictMessage("This date is already in the archived Saturday Pickup history. Open it from Session History.");
        var local = input.Date.ToDateTime(series.StartTime ?? TimeOnly.MinValue);
        if (zone.IsInvalidTime(local) || zone.IsAmbiguousTime(local)) return Invalid("The start time is ambiguous or skipped on this date.");
        var start = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, zone));
        var session = new PickupSession { Id = Guid.NewGuid(), SeriesId = id, OrganizerId = series.OrganizerId,
            LocalDate = input.Date, Name = series.Name, Sport = series.Sport, Description = series.Description, VenueId = series.VenueId,
            StartsUtc = start, EndsUtc = series.StartTime.HasValue ? start.AddMinutes(series.DurationMinutes) :
                new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local.AddDays(1), zone)), CheckedInOnly = true,
            Visibility = SessionVisibility.Unlisted, State = SessionState.Published, SeriesDefaultsJson = JsonSerializer.Serialize(new OccurrenceDefaults(
                JsonSerializer.Deserialize<SeriesDefaults>(series.DefaultsJson), series.TimeZone, series.StartTime.HasValue, AttendanceRecorded: false)) };
        db.PickupSessions.Add(session);
        // Save the principal before inserting registrations under the same transaction.
        await db.SaveChangesAsync();
        var players = await (from member in db.PickupSeriesPlayers join p in db.Players on member.PlayerId equals p.Id
                             where member.SeriesId == id select new { p.Id, p.FirstName, p.LastName, member.DisplayName }).ToListAsync();
        var playerIds = players.Select(player => player.Id).ToArray();
        var accounts = (await db.UsersPlayer.Where(row => playerIds.Contains(row.PlayerId))
            .Join(db.Users, row => row.UserId, account => account.UserId, (row, account) => new { row.PlayerId, row.UserId, account.Email })
            .ToListAsync()).ToLookup(row => row.PlayerId);
        var usedAccounts = new HashSet<int>();
        foreach (var player in players)
        {
            var match = accounts[player.Id].Take(2).ToArray();
            var account = match.Length == 1 && usedAccounts.Add(match[0].UserId) ? match[0] : null;
            var registration = NewPlayer(session.Id, player.DisplayName ?? (player.FirstName + " " + player.LastName).Trim(),
                string.IsNullOrWhiteSpace(account?.Email) ? Hash(Guid.NewGuid().ToString()) : EmailKey(account.Email),
                player.Id, account?.UserId);
            registration.Playing = false;
            db.PickupRegistrations.Add(registration);
        }
        return Ok(new { session.Id });
    }, versionOnSuccess: false);

    [Authorize, HttpGet("series/{id:guid}/legacy/{date}")]
    public async Task<IActionResult> LegacyOccurrence(Guid id, DateOnly date)
    {
        if (!PickupEnvironment.Enabled || date == default) return NotFound();
        await using var db = new DataContext();
        var series = await db.PickupSeries.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (series?.LegacyLeagueId is not int league || !CanManageSeries(db, series)) return NotFound();
        var day = date.ToDateTime(TimeOnly.MinValue);
        var end = day.AddDays(1);
        var teams = await db.KingQueenTeam.AsNoTracking().Where(team => team.LeagueID == league &&
            team.ScrambleWithScoresToBeSaved && team.DateOfTeam >= day && team.DateOfTeam < end)
            .OrderBy(team => team.ScrambleNumber).ThenBy(team => team.Id)
            .Select(team => new { team.ScrambleNumber, team.Id,
                Players = team.KingQueenPlayers.Select(member => db.Players.Where(player => player.Id == member.PlayerId)
                    .Select(player => player.FirstName + " " + player.LastName).FirstOrDefault()),
                Scores = team.KingQueenRoundScores.OrderBy(score => score.RoundId).ThenBy(score => score.Id)
                    .Select(score => new { score.RoundId, score.RoundScore, score.RoundWon }) }).ToListAsync();
        var attendance = await db.Set<PlayerSignIn>().Where(row => row.LeagueId == league && row.DateTime >= day && row.DateTime < end)
            .Select(row => row.Player.FirstName + " " + row.Player.LastName).Distinct().OrderBy(name => name).ToListAsync();
        if (teams.Count == 0 && attendance.Count == 0) return NotFound();
        return Ok(new { series.Name, Date = date, Attendance = attendance,
            Draws = teams.GroupBy(team => team.ScrambleNumber).Select(group => new { Number = group.Key, Teams = group }) });
    }

    private sealed record LegacyDate(DateOnly Date, int Draws);
    private static async Task<LegacyDate[]> LegacyDates(DataContext db, int leagueId)
    {
        var draws = (await db.KingQueenTeam.AsNoTracking().Where(row => row.LeagueID == leagueId && row.ScrambleWithScoresToBeSaved)
            .Select(row => new { Date = row.DateOfTeam.Date, row.ScrambleNumber }).Distinct().ToListAsync()).ToLookup(row => row.Date);
        var attendance = await db.Set<PlayerSignIn>().Where(row => row.LeagueId == leagueId)
            .Select(row => row.DateTime.Date).Distinct().ToListAsync();
        return draws.Select(group => group.Key).Union(attendance).OrderDescending()
            .Select(date => new LegacyDate(DateOnly.FromDateTime(date), draws[date].Count())).ToArray();
    }

    private async Task<IActionResult> WithSeries(Guid id, int? revision,
        Func<DataContext, PickupSeries, Task<IActionResult>> work, bool versionOnSuccess = true)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        if (!await AcquirePickupLock(db, "pickup-series:" + id)) return ConflictMessage("The series is busy. Try again.");
        var series = await db.PickupSeries.FindAsync(id);
        if (series == null || !CanManageSeries(db, series)) return NotFound();
        if (versionOnSuccess && series.Version != revision) return ConflictMessage("The series changed. Reload before saving.");
        var result = await work(db, series);
        if (result is StatusCodeResult { StatusCode: >= 400 } or ObjectResult { StatusCode: >= 400 }) return result;
        if (versionOnSuccess) series.Version++;
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return result;
    }

    private bool CanEditSeriesManagers(PickupSeries series) =>
        LeagueAccess.TryGetAccountId(User, out var account) && (account == series.OrganizerId || User.IsInRole("Admin"));

    private bool CanManageSeries(DataContext db, PickupSeries series) => CanEditSeriesManagers(series) ||
        (LeagueAccess.TryGetAccountId(User, out var account) && db.PickupSeriesManagers.Any(row => row.SeriesId == series.Id && row.AccountId == account));

    private static async Task<bool> ApplySeries(DataContext db, PickupSeries series, SeriesInput input)
    {
        var options = input.Defaults;
        if (string.IsNullOrWhiteSpace(input.Name) || !Sports.Contains(input.Sport) ||
            input.Weekday is < 0 or > 6 || input.DurationMinutes is < 30 or > 720 ||
            input.Status is not ("Active" or "Paused" or "Archived") || options == null ||
            options.ConfigurationMode is not ("size" or "count") || options.TeamCount is < 2 or > 80 || options.TeamCount % 2 != 0 ||
            options.MaxTeamSize is < 1 or > 80 || options.Games is < 1 or > 20 || options.History is not ("none" or "minimize" or "strict"))
            return false;
        var venue = input.VenueId.HasValue ? await db.PickupVenues.FindAsync(input.VenueId.Value) : null;
        if (input.VenueId.HasValue && venue == null || !TryZone(venue?.TimeZone ?? input.TimeZone, out _, out var zoneId)) return false;
        series.Name = input.Name.Trim();
        series.Sport = input.Sport;
        series.Description = input.Description?.Trim();
        series.VenueId = input.VenueId;
        series.TimeZone = zoneId;
        series.Weekday = input.Weekday;
        series.StartTime = input.StartTime;
        series.EndDate = input.EndDate;
        series.DurationMinutes = input.DurationMinutes;
        series.Status = input.Status;
        if (input.RegistrationEnabled.HasValue) series.RegistrationEnabled = input.RegistrationEnabled.Value;
        series.DefaultsJson = JsonSerializer.Serialize(options);
        return true;
    }

    private static bool IsClosed(SessionState state) => state is SessionState.Completed or SessionState.Cancelled;

    private static DateOnly SeriesToday(PickupSeries series, DateTimeOffset now) =>
        DateOnly.FromDateTime((TryZone(series.TimeZone, out var zone, out _) ? TimeZoneInfo.ConvertTime(now, zone) : now).DateTime);

    private static IEnumerable<DateOnly> ScheduledDates(PickupSeries series)
    {
        if (series.Status != "Active" || !TryZone(series.TimeZone, out _, out _)) yield break;
        var today = SeriesToday(series, PickupEnvironment.UtcNow);
        var next = today.AddDays((series.Weekday - (int)today.DayOfWeek + 7) % 7);
        while (series.EndDate == null || next <= series.EndDate)
        {
            yield return next;
            next = next.AddDays(7);
        }
    }

    private static DateOnly? NextDate(PickupSeries series, IEnumerable<DateOnly> closedDates)
    {
        var closed = closedDates.ToHashSet();
        return ScheduledDates(series).Where(date => !closed.Contains(date)).Select(date => (DateOnly?)date).FirstOrDefault();
    }
}
