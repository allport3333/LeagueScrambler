using System;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers;

[Authorize, ApiController, Route("api/leagues/{leagueId:int}/rotating-pairs")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class RotatingPairsController : ControllerBase
{
    public sealed record PlayerRow(int Id, string Name, bool Male);
    public sealed record RevisionRow(int Revision, string Action, string Reason, DateTime ChangedUtc, int ActorId);
    private static Task<PlayerRow[]> Roster(DataContext db, int leagueId) => db.Players.AsNoTracking()
        .Where(p => db.PlayersLeagues.Any(m => m.LeagueID == leagueId && m.PlayerID == p.Id))
        .OrderBy(p => p.LastName).ThenBy(p => p.FirstName).Select(p => new PlayerRow(p.Id, p.FirstName + " " + p.LastName, p.IsMale)).ToArrayAsync();
    internal static bool CanView(System.Security.Claims.ClaimsPrincipal user, DataContext db, int leagueId) =>
        LeagueAccess.CanManage(user, db, leagueId) || LeagueAccess.TryGetAccountId(user, out var actor) &&
            db.UsersPlayer.Any(u => u.UserId == actor && db.PlayersLeagues.Any(p => p.LeagueID == leagueId && p.PlayerID == u.PlayerId));
    [HttpGet]
    public async Task<IActionResult> ViewSeason(int leagueId, int? revision = null, int? playerId = null)
    {
        await using var db = new DataContext();
        if (!CanView(User, db, leagueId)) return Forbid();
        var league = await db.Leagues.AsNoTracking().SingleOrDefaultAsync(l => l.ID == leagueId && l.Format == LeagueFormat.RotatingPairs);
        if (league == null) return NotFound();
        bool manager = LeagueAccess.CanManage(User, db, leagueId);
        if (revision.HasValue && !manager) return Forbid();
        var (version, s) = await RotatingPairsStore.Read(db, leagueId, revision);
        if (revision.HasValue && revision != version) return NotFound();
        if (manager && !revision.HasValue)
            foreach (var draft in s.Weeks.Where(w => w.Status == "Draft" && w.Courts.Count > 0))
                await RotatingPairsStore.ResolveDraftOrigins(db, leagueId, version, draft);
        var linked = LeagueAccess.TryGetAccountId(User, out var viewer) ? await db.UsersPlayer.Where(x => x.UserId == viewer).Select(x => x.PlayerId).ToArrayAsync() : [];
        var ownPairs = s.PlayerPairs(linked);
        if (!manager)
        {
            foreach (var w in s.Weeks)
            {
                if (s.PlayoffOwner(w) is {} owner)
                    w.Courts.RemoveAll(c=>c.PlayoffStage is int stage && owner.Bracket.Single(d=>d.Format.Division==c.Seats[0].Division).Published<stage);
                if (w.Status == "Draft") w.Courts.RemoveAll(c => !c.HasResults);
                w.Availability = w.Availability.Where(a => ownPairs.Contains(a.Key)).ToDictionary();
                foreach (var c in w.Courts) c.Replacements = c.Replacements.Select(r => r with { Reason = null }).ToList();
            }
            foreach(var week in s.Weeks) {
                week.PlayoffSeeds=null;
                week.PlayoffStandings=null;
                if (week.Bracket==null)continue;
                week.Bracket=week.Bracket.Where(d=>d.Published>=0).ToArray();
                foreach(var division in week.Bracket) division.Generated=division.Published;
                if(week.Bracket.Length==0)week.Bracket=null;
            }
        }
        var audit = manager ? await db.Database.SqlQuery<RevisionRow>($@"SELECT Revision,Action,Reason,ChangedUtc,ActorId FROM dbo.RotatingPairsRevision
            WHERE LeagueId={leagueId} ORDER BY Revision DESC").ToArrayAsync() : [];
        var cards = s.Weeks.SelectMany(w => w.Courts.Where(c => c.Seats.Length == 4).Select(c => new
        {
            w.Date,
            c.Number,
            c.Slot,
            Rotations = RotatingPairsSeason.Rotations(c.Seats.Select(x => x.PairId).ToArray())
        })).ToArray();
        var playDay = await db.LeagueSettings.Where(v => v.LeagueId == leagueId && v.SettingName == "dayOfLeague")
            .OrderBy(v => v.LeagueSettingsId).Select(v => v.SettingValue).FirstOrDefaultAsync() ?? "Monday";
        var attendance = manager && s.Settings.SignIn && !revision.HasValue
            ? (await db.PlayerSignIn.AsNoTracking().Where(x => x.LeagueId == leagueId)
                .Select(x => new { Date = x.DateTime.Date, x.PlayerId }).Distinct().ToListAsync())
                .GroupBy(x => x.Date.ToString("yyyy-MM-dd")).ToDictionary(g => g.Key, g => g.Select(x => x.PlayerId).ToArray())
            : new();
        var calendar = RotatingPairsOperations.Calendar(s.Settings, playDay);
        var drafts = manager ? s.Weeks.Where(w=>w.Status=="Draft" && w.PlayoffRoot==null && w.Bracket==null).ToArray() : [];
        var playoffDrafts = manager ? s.Weeks.Where(w => w.Bracket != null).ToArray() : [];
        if (!revision.HasValue)
            foreach (var draft in playoffDrafts)
                await RotatingPairsStore.ResolveLegacyPlayoffStandings(db, leagueId, version, s, draft);
        var seedStandings = drafts.Concat(playoffDrafts).ToDictionary(w => w.Date, s.PlayoffQualification);
        return Ok(new
        {
            attendance,
            ownPairs,
            viewerId = viewer,
            playDay,
            calendar,
            nextCalendarWeek = calendar
                .FirstOrDefault(candidate => s.Weeks.All(week => string.CompareOrdinal(week.Date, candidate.Date) < 0)),
            league.LeagueName,
            league.IsActive,
            revision = version,
            canManage = manager && !revision.HasValue,
            playoffDefaults = drafts.ToDictionary(w=>w.Date,w=>s.PlayoffDefaults(w,seedStandings[w.Date])),
            playoffSeedStandings = seedStandings.ToDictionary(entry=>entry.Key,entry=>entry.Value.Select(p=>new { p.Id,p.Division,p.Points,p.Wins,p.DivisionRank })),
            stalePlayoffDrafts = playoffDrafts.Where(w => s.PlayoffStandingsChanged(w, seedStandings[w.Date])).Select(w => w.Date),
            synchronizablePlayoffs = playoffDrafts.Where(w => league.IsActive && s.CanSynchronizePlayoff(w)).Select(w => w.Date),
            republishablePlayoffs = playoffDrafts.Where(w => league.IsActive && s.CanSynchronizePlayoff(w, true)).Select(w => w.Date),
            playoffs = s.Weeks.Where(w=>w.Bracket!=null).ToDictionary(w=>w.Date,w=>w.Bracket.ToDictionary(d=>d.Format.Division,d=>s.PlayoffResults(w,d))),
            season = s,
            players = await Roster(db, leagueId),
            standings = s.Standings(),
            seeding = s.Standings(seeding: true),
            completedSeedingDates = s.CompletedSeedingDates(),
            cards,
            audit,
            played = playerId.HasValue ? (int?)RotatingPairsStore.Played(s, playerId.Value) : null
        });
    }
    [HttpGet("statistics")]
    public async Task<IActionResult> Statistics(int leagueId, int? pairId = null, int? playerId = null)
    {
        await using var db = new DataContext();
        if (!CanView(User, db, leagueId)) return Forbid();
        var league = await db.Leagues.AsNoTracking().Where(l => l.ID == leagueId && l.Format == LeagueFormat.RotatingPairs)
            .Select(l => new { l.LeagueName, l.IsActive }).SingleOrDefaultAsync();
        if (league == null) return NotFound();
        var (_, season) = await RotatingPairsStore.Read(db,leagueId);
        var memberships = playerId.HasValue ? season.Memberships(playerId.Value) : [];
        var selection = pairId ?? (memberships.Count == 1 ? memberships.Single() : (int?)null);
        var pair = season.Pairs.Find(p => p.Id == selection);
        if (pairId.HasValue && pair == null) return NotFound(new { code = "pairUnavailable" });
        var rows = season.Standings();
        var standing = pair == null ? null : rows.Single(s => s.Id == pair.Id);
        var source = pair == null ? null : season.ImportedRoster.GetValueOrDefault(pair.Id);
        var members = new[] { (Id:pair?.First, Source:source?.FirstName), (Id:pair?.Second, Source:source?.SecondName) };
        var ids = members.Select(m => m.Id).OfType<int>().ToArray();
        var names = await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id,p => p.FirstName+" "+p.LastName);
        var linked = pair != null && memberships.Contains(pair.Id);
        var attendance = linked ? season.PairAttendance(pair.Id, playerId.Value) : default;
        return Ok(new { league.LeagueName, league.IsActive, season.Settings.Starts, season.Settings.Ends,
            pairs = season.Pairs.OrderBy(p => p.Name).Select(p => new { p.Id,p.Name }), standing,
            standings = rows.GroupBy(s => s.Division).OrderBy(g => string.IsNullOrEmpty(g.Key)).ThenBy(g => g.Key)
                .Select(group => new { division = group.Key, rows = group.Select(s => new { s.Id, s.Name,
                    rank = s.History.Length > 0 ? s.DivisionRank ?? s.Rank : (int?)null, s.Points, s.Wins, s.Losses }) }),
            members = members.Select(m => new { m.Id, Name = m.Id is int id ? names.GetValueOrDefault(id) : m.Source }),
            playoffFinishes=pair==null ? [] : season.PlayoffFinishes(pair.Id).ToArray(),
            linked, attendanceKnown = attendance.Known, personalGames = attendance.Played,
            courts = standing == null ? [] : season.PairCourts(pair.Id,standing).ToArray() });
    }

    [HttpPost("encounters"), SameOrigin]
    public async Task<IActionResult> Encounters(int leagueId, RotatingPairsEncounters.Options options)
    {
        await using var db = new DataContext();
        if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
        var (revision, season) = await RotatingPairsStore.Read(db, leagueId);
        if (options.Revision != revision) return Conflict(new { message = "The schedule has changed. Reload the current week." });
        try {
            if(options.IncludeDraft) await RotatingPairsStore.ResolveDraftOrigins(db,leagueId,revision,season.Weeks.Find(w=>w.Date==options.Date));
            return Ok(RotatingPairsEncounters.Report(season, options));
        }
        catch (ArgumentException e) { return BadRequest(new { message = e.Message }); }
    }

    [HttpPost("schedule-preview"), SameOrigin]
    public async Task<IActionResult> PreviewSchedule(int leagueId, PairsCommand request)
    {
        await using var db = new DataContext();
        if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
        var (revision, season) = await RotatingPairsStore.Read(db, leagueId);
        if (request.Revision != revision) return Conflict(new { message = "The schedule changed. Reload the latest revision." });
        var week = season.Weeks.SingleOrDefault(w => w.Date == request.Date);
        if (week?.Status != "Draft") return BadRequest(new { message = "Select a draft week." });
        try
        {
            // The preview uses a deserialized snapshot and never appends a revision.
            RotatingPairsOperations.Apply(season, new PairsCommand { Action = "availability", Date = week.Date, Availability = request.Availability }, new());
            await RotatingPairsStore.ResolveDraftOrigins(db,leagueId,revision,week);
            var courts = season.Suggest(week);
            return Ok(new {
                available = season.Pairs.Count(p => season.Settings.Slots.Any(slot => season.Available(week, p, slot))),
                schedulable = courts.Where(c => c.Seats.Length == 4 && season.FitsAvailability(week,c)).Sum(c => c.Seats.Length)
            });
        }
        catch (RotatingPairsSeason.PlayerBookingConflict e)
        {
            var name = await db.Players.Where(p => p.Id == e.PlayerId).Select(p => p.FirstName + " " + p.LastName).FirstOrDefaultAsync();
            return BadRequest(new { message = e.Describe(name ?? $"Player #{e.PlayerId}") });
        }
        catch (ArgumentException e) { return BadRequest(new { message = e.Message }); }
    }

    [HttpGet("sign-in-enabled")]
    public async Task<IActionResult> SignInEnabled(int leagueId)
    {
        await using var db = new DataContext();
        if (!CanView(User, db, leagueId)) return Forbid();
        var (_, season) = await RotatingPairsStore.Read(db, leagueId);
        return Ok(season.Settings.SignIn);
    }
    [HttpGet("guidelines")]
    public async Task<IActionResult> Guidelines(int leagueId)
    {
        await using var db = new DataContext();
        if (!CanView(User, db, leagueId)) return Forbid();
        if (!await db.Leagues.AnyAsync(l => l.ID == leagueId && l.Format == LeagueFormat.RotatingPairs)) return NotFound();
        return File(typeof(RotatingPairsController).Assembly.GetManifestResourceStream("RotatingPairsGuidelines.pdf"), "application/pdf");
    }
    [HttpPost, SameOrigin]
    public async Task<IActionResult> Change(int leagueId, PairsCommand command)
    {
        await using var db = new DataContext();
        if (!LeagueAccess.TryGetAccountId(User, out int actor)) return Forbid();
        var manage = LeagueAccess.CanManage(User, db, leagueId);
        if (!manage && (command.Action != "availability" || !CanView(User, db, leagueId))) return Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        var resource = "LeagueScrambler:MatchupScores:" + leagueId;
        await db.Database.ExecuteSqlInterpolatedAsync($@"DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource={resource},
            @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; IF @result<0 THROW 51100,'League is busy.',1;");
        var league = await db.Leagues.SingleOrDefaultAsync(v => v.ID == leagueId && v.Format == LeagueFormat.RotatingPairs);
        if (league == null) return NotFound();
        if (!league.IsActive && command.Action != "scores") return Conflict(new { message = "Only audited score corrections are available for an ended season." });
        var (version, s) = await RotatingPairsStore.Read(db, leagueId);
        if (!manage)
        {
            var linked = await db.UsersPlayer.Where(x => x.UserId == actor).Select(x => x.PlayerId).ToArrayAsync();
            var own = s.Pairs.Where(p => p.Active && (p.First.HasValue && linked.Contains(p.First.Value) || p.Second.HasValue && linked.Contains(p.Second.Value))).Select(p => p.Id);
            if (command.PlayoffSeeds!=null || command.SchedulingStep.HasValue || !s.Settings.ReportAvailability || command.Availability is not { Count: > 0 } || command.Availability.Keys.Except(own).Any()) return Forbid();
        }
        if (version != command.Revision) return Conflict(new { message = "The league changed. Reload and review the latest revision." });
        var priorPair = command.Action == "pair" ? s.Pairs.Find(p => p.Id == command.Pair?.Id) : null;
        int? savedPairId = null;
        PlayoffRedraw redraw;
        try
        {
            bool needsRoster = command.Action is "pair" or "substitute" ||
                command.Action == "scores" && command.Scores?.Any(score => score.UnlinkedAttendance?.Count > 0) == true;
            var players = needsRoster ? (await Roster(db, leagueId)).ToDictionary(p => p.Id, p => p.Male) : new();
            if (command.Action is "suggest" or "capacity" or "playoff-format" or "playoff-refresh" or "playoff-sync")
                await RotatingPairsStore.ResolveDraftOrigins(db, leagueId, version, s.Weeks.Find(w => w.Date == command.Date));
            if (command.Action is "playoff-refresh" or "playoff-sync" or "playoff-republish" or "playoff-format" or "playoff-generate" or "playoff-publish")
                await RotatingPairsStore.ResolveLegacyPlayoffStandings(db, leagueId, version, s, s.PlayoffOwner(s.Weeks.Find(w => w.Date == command.Date)));
            redraw = RotatingPairsOperations.Apply(s, command, players);
            if (redraw == null && command.Action is "playoff-sync" or "playoff-republish")
                return Ok(new { revision = version });
            if (command.Action == "pair")
            {
                var savedPair = priorPair == null ? s.Pairs.Last() : s.Pairs.Single(p => p.Id == priorPair.Id);
                savedPairId = savedPair.Id;
                if (savedPair == priorPair) return Ok(new { revision = version, pairId = savedPairId });
            }
        }
        catch (RotatingPairsSeason.PlayerBookingConflict e)
        {
            var name = await db.Players.Where(p => p.Id == e.PlayerId).Select(p => p.FirstName + " " + p.LastName).FirstOrDefaultAsync();
            return BadRequest(new { message = e.Describe(name ?? $"Player #{e.PlayerId}") });
        }
        catch (RotatingPairsSeason.AdvancementChange e) { return Conflict(new { message=e.Message, playoffReset=e.CanReset, keepPlayoffField=e.CanKeep }); }
        catch (ArgumentException e) { return BadRequest(new { message = e.Message }); }
        if (command.Action == "settings" && command.PlayDay != null)
        {
            if (!Enum.GetNames<DayOfWeek>().Contains(command.PlayDay)) return BadRequest(new { message = "Choose a recurring play day." });
            var day = await db.LeagueSettings.FirstOrDefaultAsync(x => x.LeagueId == leagueId && x.SettingName == "dayOfLeague");
            if (day == null) { day = new LeagueSettings { LeagueId = leagueId, SettingName = "dayOfLeague" }; db.LeagueSettings.Add(day); }
            day.SettingValue = command.PlayDay;
            await db.SaveChangesAsync();
        }
        if (redraw != null)
        {
            var previous = redraw.PreviousRevision?.ToString() ?? "legacy draft";
            command.Reason = $"Standings {previous} → {redraw.CurrentRevision}. Regenerated {redraw.Courts} opening courts. Changed seed or qualification for {redraw.Changes.Length} pairs.";
        }
        await RotatingPairsStore.Append(db, leagueId, actor, version + 1, command, s);
        await tx.CommitAsync();
        return Ok(new { revision = version + 1, pairId = savedPairId, redraw });
    }
}
