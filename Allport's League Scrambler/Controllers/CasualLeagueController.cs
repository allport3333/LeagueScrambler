using System;
using System.Data;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers
{
    [ApiController]
    [Route("api/leagues/{leagueId:int}/casual")]
    [Authorize]
    public sealed class CasualLeagueController : ControllerBase
    {
        public sealed record SessionInput(string Name, DateOnly Date, TimeOnly Time, int Scoring,
            int[] Par, int MinimumParticipants, bool AllowGuests, int Sessions = 1);
        public sealed record ScheduleInput(Guid Version, DateOnly Date, TimeOnly Time);
        public sealed record StateInput(Guid Version, int State);
        public sealed record ParticipantInput(Guid Version, bool Present);
        public sealed record ScoreInput(Guid Version, int?[] Scores, string Reason);

        [HttpGet]
        [AllowAnonymous]
        public async Task<IActionResult> List(int leagueId)
        {
            await using var db = new DataContext();
            if (!await IsCasual(db, leagueId)) return NotFound();
            bool member = await CanViewLeague(db, leagueId);
            bool publiclyListed = !member && await IsPublic(db, leagueId);
            if (!member && !publiclyListed) return NotFound();
            var sessions = await db.CasualSessions.AsNoTracking().Where(row => row.LeagueId == leagueId &&
                (member || row.State == CasualSessionState.Published))
                .OrderByDescending(row => row.LocalDate).ThenByDescending(row => row.LocalTime).ThenByDescending(row => row.Id)
                .Select(row => new { row.Id, row.Name, row.LocalDate, row.LocalTime, row.TimeZone, row.State, row.Scoring })
                .ToListAsync();
            return Ok(sessions);
        }

        private const string SeasonStatistics = "casualSeasonStatistics";
        private const string MinimumSessions = "casualMinimumSessions";
        public sealed record StatisticsInput(bool Enabled, int MinimumSessions);

        [HttpPut("statistics")]
        [SameOrigin]
        public async Task<IActionResult> SetStatistics(int leagueId, StatisticsInput input)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsCasual(db, leagueId)) return NotFound();
            if (input.MinimumSessions is < 1 or > 100) return Invalid("Choose a minimum from 1 to 100 sessions.");
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            foreach (var (key, value) in new[] {
                (SeasonStatistics, input.Enabled ? "true" : "false"), (MinimumSessions, input.MinimumSessions.ToString())
            })
            {
                var setting = await db.LeagueSettings.FirstOrDefaultAsync(s => s.LeagueId == leagueId && s.SettingName == key);
                if (setting == null) db.LeagueSettings.Add(new LeagueSettings { LeagueId = leagueId, SettingName = key, SettingValue = value });
                else setting.SettingValue = value;
            }
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return NoContent();
        }

        [HttpGet("statistics")]
        [AllowAnonymous]
        public async Task<IActionResult> Statistics(int leagueId)
        {
            await using var db = new DataContext();
            if (!await IsCasual(db, leagueId) || !(await CanViewLeague(db, leagueId) || await IsPublic(db, leagueId)))
                return NotFound();
            var settings = await db.LeagueSettings.Where(s => s.LeagueId == leagueId &&
                (s.SettingName == SeasonStatistics || s.SettingName == MinimumSessions)).ToArrayAsync();
            if (!settings.Any(s => s.SettingName == SeasonStatistics && s.SettingValue == "true"))
                return Ok(new { enabled = false });
            var minimum = int.TryParse(settings.FirstOrDefault(s => s.SettingName == MinimumSessions)?.SettingValue, out var required)
                ? required : 1;
            var published = await db.CasualSessions.Where(row => row.LeagueId == leagueId && row.State == CasualSessionState.Published)
                .ToArrayAsync();
            var results = new System.Collections.Generic.List<CasualCompetition.Result>();
            foreach (var session in published)
            {
                var cards = await Cards(db, session);
                results.AddRange(CasualCompetition.Rank((CasualCompetition.Scoring)session.Scoring,
                    cards.Select(card => ToEntry(session, card)).ToArray(), Pars(session)));
            }
            var ids = results.Select(r => r.PlayerId).Distinct().ToArray();
            var names = await db.Players.Where(p => ids.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.FirstName + " " + p.LastName);
            return Ok(new { enabled = true, minimumSessions = minimum,
                players = results.Where(r => r.Place.HasValue).GroupBy(r => r.PlayerId).Select(group => new {
                    PlayerId = group.Key, Name = names[group.Key], Sessions = group.Count(),
                    Wins = group.Count(r => r.Place == 1), Qualified = group.Count() >= minimum,
                    AveragePlacement = group.Average(r => r.Place.Value),
                    WinPercentage = 100m * group.Count(r => r.Place == 1) / group.Count()
                }).OrderByDescending(row => row.Qualified).ThenBy(row => row.AveragePlacement).ThenBy(row => row.Name) });
        }

        [HttpGet("{sessionId:int}")]
        [AllowAnonymous]
        public async Task<IActionResult> Details(int leagueId, int sessionId)
        {
            await using var db = new DataContext();
            var session = await Find(db, leagueId, sessionId);
            if (session == null) return NotFound();
            bool member = await CanViewLeague(db, leagueId);
            if (!member && !(session.State == CasualSessionState.Published && await IsPublic(db, leagueId)))
            {
                if (session.State != CasualSessionState.Open || !session.AllowGuests ||
                    !LeagueAccess.TryGetAccountId(User, out var account) ||
                    !await db.UsersPlayer.AnyAsync(link => link.UserId == account)) return NotFound();
                return Ok(new { session.Id, session.Name, session.LocalDate, session.LocalTime, session.TimeZone, session.State, session.Version });
            }
            var players = await (from entry in db.CasualParticipants
                                join player in db.Players on entry.PlayerId equals player.Id
                                where entry.SessionId == sessionId
                                orderby player.FirstName, player.LastName, player.Id
                                select new { player.Id, player.FirstName, player.LastName }).ToArrayAsync();
            var cards = await Cards(db, session);
            return Ok(new { session, canManage = LeagueAccess.CanManage(User, db, leagueId), players,
                cards = cards.Select(card => new { card.PlayerId, card.Scores }),
                results = CasualCompetition.Rank((CasualCompetition.Scoring)session.Scoring,
                    cards.Select(card => ToEntry(session, card)).ToArray(), Pars(session)) });
        }

        [HttpPost]
        [SameOrigin]
        public async Task<IActionResult> Create(int leagueId, SessionInput input)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsCasual(db, leagueId)) return NotFound();
            var name = input.Name?.Trim();
            var par = input.Par ?? [];
            if (string.IsNullOrEmpty(name) || name.Length > 100 || input.Date == default || input.Date.Year > 9998 ||
                input.Scoring is < 0 or > 3 || input.MinimumParticipants is < 1 or > 100 || input.Sessions is < 1 or > 52 ||
                (input.Scoring == (int)CasualCompetition.Scoring.DiscGolf
                    ? par.Length is < 1 or > 36 || par.Any(value => value is < 1 or > 9)
                    : par.Length != 0))
                return Invalid("Check the session name, date, scoring rules and participant limits.");

            var zoneId = await db.EventFacilities.Where(row => row.LeagueId == leagueId)
                .Select(row => row.Venue.TimeZone).FirstOrDefaultAsync() ?? "America/Detroit";
            if (!TimeZoneInfo.TryFindSystemTimeZoneById(zoneId, out var zone))
                return Invalid("Choose a facility with a valid time zone.");
            var dates = Enumerable.Range(0, input.Sessions).Select(week => input.Date.AddDays(7 * week)).ToArray();
            if (dates.Any(date => zone.IsInvalidTime(date.ToDateTime(input.Time))))
                return Invalid("Choose a local time that exists on every session date.");
            var sessions = dates.Select(date => new CasualSession {
                LeagueId = leagueId, Name = name, LocalDate = date, LocalTime = input.Time, TimeZone = zone.Id,
                State = CasualSessionState.Draft, Scoring = (byte)input.Scoring, CoursePar = JsonSerializer.Serialize(par),
                MinimumParticipants = input.MinimumParticipants, AllowGuests = input.AllowGuests, Version = Guid.NewGuid()
            }).ToArray();
            db.CasualSessions.AddRange(sessions);
            await db.SaveChangesAsync();
            return Ok(sessions.Select(session => new { session.Id, session.LocalDate, session.LocalTime, session.Version }));
        }

        [HttpPut("{sessionId:int}/schedule")]
        [SameOrigin]
        public Task<IActionResult> Reschedule(int leagueId, int sessionId, ScheduleInput input) =>
            Change(leagueId, sessionId, input.Version, (db, session, user) =>
            {
                if (input.Date == default || !TimeZoneInfo.TryFindSystemTimeZoneById(session.TimeZone, out var zone) ||
                    zone.IsInvalidTime(input.Date.ToDateTime(input.Time)) || session.State is not (CasualSessionState.Draft or CasualSessionState.Open))
                    return Task.FromResult<IActionResult>(Invalid("Only an upcoming session with a valid local date and time can be rescheduled."));
                Audit(db, session, user, "Reschedule", new { session.LocalDate, session.LocalTime, input.Date, input.Time });
                session.LocalDate = input.Date;
                session.LocalTime = input.Time;
                return Task.FromResult<IActionResult>(null);
            });

        [HttpPut("{sessionId:int}/state")]
        [SameOrigin]
        public Task<IActionResult> SetState(int leagueId, int sessionId, StateInput input) =>
            Change(leagueId, sessionId, input.Version, async (db, session, user) =>
            {
                if (input.State is < 0 or > 5) return Invalid("Choose a valid session state.");
                var next = (CasualSessionState)input.State;
                bool allowed = (session.State, next) switch {
                    (CasualSessionState.Draft or CasualSessionState.Closed, CasualSessionState.Open) => true,
                    (CasualSessionState.Open, CasualSessionState.Closed) => true,
                    (CasualSessionState.Draft or CasualSessionState.Open or CasualSessionState.Closed, CasualSessionState.Cancelled) => true,
                    (CasualSessionState.Closed, CasualSessionState.Finalized) => true,
                    (CasualSessionState.Finalized, CasualSessionState.Published) => true,
                    _ => false
                };
                if (!allowed) return Invalid("This state change is unavailable for the session.");
                if (next == CasualSessionState.Finalized)
                {
                    var cards = await Cards(db, session);
                    if (cards.Length < session.MinimumParticipants || cards.Any(card => card.Scores.Contains(null)))
                        return Invalid("Complete all scorecards and meet the minimum participant count before finalizing.");
                }
                Audit(db, session, user, "State", new { From = session.State, To = next });
                session.State = next;
                return null;
            });

        [HttpPut("{sessionId:int}/participants/{playerId:int}")]
        [SameOrigin]
        public Task<IActionResult> SetParticipant(int leagueId, int sessionId, int playerId, ParticipantInput input) =>
            Change(leagueId, sessionId, input.Version, async (db, session, user) =>
            {
                bool manages = LeagueAccess.CanManage(User, db, leagueId);
                if (!manages && !await db.UsersPlayer.AnyAsync(link => link.UserId == user && link.PlayerId == playerId))
                    return Forbid();
                if (session.State != CasualSessionState.Open && (!manages ||
                    session.State is not (CasualSessionState.Draft or CasualSessionState.Closed)))
                    return Invalid("Participation changes are closed for this session.");
                var entry = await db.CasualParticipants.FindAsync(session.Id, playerId);
                if (input.Present && entry == null)
                {
                    if (!await db.Players.AnyAsync(player => player.Id == playerId) ||
                        (!session.AllowGuests && !await db.PlayersLeagues.AnyAsync(
                            member => member.LeagueID == leagueId && member.PlayerID == playerId)))
                        return Invalid("This player is not eligible for this session.");
                    db.CasualParticipants.Add(new CasualParticipant { SessionId = session.Id, PlayerId = playerId, JoinedUtc = DateTimeOffset.UtcNow });
                }
                else if (!input.Present && entry != null)
                {
                    if (await db.CasualScores.AnyAsync(score => score.SessionId == session.Id && score.PlayerId == playerId))
                        return Invalid("Clear this participant's scores before removing their entry.");
                    db.CasualParticipants.Remove(entry);
                }
                return null;
            }, adminOnly: false);

        [HttpPut("{sessionId:int}/scores/{playerId:int}")]
        [SameOrigin]
        public Task<IActionResult> SetScorecard(int leagueId, int sessionId, int playerId, ScoreInput input) =>
            Change(leagueId, sessionId, input.Version, async (db, session, user) =>
            {
                bool correction = session.State is CasualSessionState.Finalized or CasualSessionState.Published;
                var reason = input.Reason?.Trim();
                if (session.State is CasualSessionState.Draft or CasualSessionState.Cancelled ||
                    (correction && (string.IsNullOrEmpty(reason) || reason.Length > 500)))
                    return Invalid("Historical corrections require a reason of 500 characters or fewer.");
                if (!await db.CasualParticipants.AnyAsync(p => p.SessionId == sessionId && p.PlayerId == playerId))
                    return NotFound();
                var scores = input.Scores;
                int minimum = session.Scoring == (byte)CasualCompetition.Scoring.DiscGolf ? 1 : 0;
                if (scores == null || scores.Length != ScoreCount(session) || scores.Any(score =>
                    score is > 1000000 || score < minimum || (correction && score == null)))
                    return Invalid("Enter valid scores for every required field.");

                var previous = await db.CasualScores.Where(row => row.SessionId == session.Id && row.PlayerId == playerId).ToListAsync();
                if (correction) Audit(db, session, user, "Score correction",
                    new { playerId, reason, Before = previous.OrderBy(row => row.Position).Select(row => row.Value).ToArray(), After = scores });
                for (int i = 0; i < scores.Length; i++)
                {
                    var row = previous.SingleOrDefault(value => value.Position == i + 1);
                    if (scores[i] is int score)
                    {
                        if (row == null)
                        {
                            row = new CasualScore { SessionId = sessionId, PlayerId = playerId, Position = i + 1 };
                            db.CasualScores.Add(row);
                        }
                        row.Value = score;
                        row.RecordedBy = user;
                        row.UpdatedUtc = DateTimeOffset.UtcNow;
                    }
                    else if (row != null) db.CasualScores.Remove(row);
                }
                return null;
            });

        private async Task<IActionResult> Change(int leagueId, int sessionId, Guid version,
            Func<DataContext, CasualSession, int, Task<IActionResult>> change, bool adminOnly = true)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.TryGetAccountId(User, out var user) || (adminOnly && !LeagueAccess.CanManage(User, db, leagueId)))
                return Forbid();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await db.Database.ExecuteSqlRawAsync(
                "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000,'Session is busy. Retry.',1;",
                "LeagueHub:CasualSession:" + sessionId);
            var session = await Find(db, leagueId, sessionId);
            if (session == null) return NotFound();
            if (session.Version != version) return Conflict(new { message = "This session changed. Reload and try again." });
            var error = await change(db, session, user);
            if (error != null) return error;
            session.Version = Guid.NewGuid();
            try
            {
                await db.SaveChangesAsync();
                await transaction.CommitAsync();
            }
            catch (DbUpdateConcurrencyException)
            {
                return Conflict(new { message = "This session changed. Reload and try again." });
            }
            return Ok(new { session.Version });
        }

        private static async Task<CasualSession> Find(DataContext db, int leagueId, int sessionId) =>
            await IsCasual(db, leagueId)
                ? await db.CasualSessions.SingleOrDefaultAsync(session => session.LeagueId == leagueId && session.Id == sessionId)
                : null;

        private static Task<bool> IsCasual(DataContext db, int id) =>
            db.Leagues.AnyAsync(league => league.ID == id && league.EventTypeId == 1 && league.Format == LeagueFormat.Casual);

        private async Task<bool> CanViewLeague(DataContext db, int leagueId) =>
            LeagueAccess.CanManage(User, db, leagueId) || (LeagueAccess.TryGetAccountId(User, out var user) &&
                await db.UsersPlayer.AnyAsync(link => link.UserId == user && db.PlayersLeagues.Any(
                    member => member.LeagueID == leagueId && member.PlayerID == link.PlayerId)));

        private static Task<bool> IsPublic(DataContext db, int leagueId) => db.EventFacilities.AnyAsync(
            row => row.LeagueId == leagueId && row.PublicListing && row.League.IsActive);

        private sealed record Card(int PlayerId, int?[] Scores);
        private static async Task<Card[]> Cards(DataContext db, CasualSession session)
        {
            var participants = await db.CasualParticipants.Where(row => row.SessionId == session.Id)
                .Select(row => row.PlayerId).ToArrayAsync();
            var saved = (await db.CasualScores.Where(row => row.SessionId == session.Id).ToArrayAsync())
                .ToLookup(row => row.PlayerId);
            return participants.Select(id => new Card(id, Scorecard(id))).ToArray();

            int?[] Scorecard(int id)
            {
                var scores = new int?[ScoreCount(session)];
                foreach (var row in saved[id]) scores[row.Position - 1] = row.Value;
                return scores;
            }
        }

        private static int[] Pars(CasualSession session) => JsonSerializer.Deserialize<int[]>(session.CoursePar);
        private static int ScoreCount(CasualSession session) => (CasualCompetition.Scoring)session.Scoring switch {
            CasualCompetition.Scoring.DiscGolf => Pars(session).Length,
            CasualCompetition.Scoring.WinsAndLosses => 2,
            _ => 1
        };

        private static CasualCompetition.Entry ToEntry(CasualSession session, Card card) =>
            session.Scoring == (byte)CasualCompetition.Scoring.WinsAndLosses
                ? new(card.PlayerId, [card.Scores.Contains(null) ? null : card.Scores[0]], card.Scores[1] ?? 0)
                : new(card.PlayerId, card.Scores);

        private static void Audit(DataContext db, CasualSession session, int user, string action, object detail) =>
            db.CasualSessionAudits.Add(new CasualSessionAudit {
                SessionId = session.Id, UserId = user, Action = action, Detail = JsonSerializer.Serialize(detail), CreatedUtc = DateTimeOffset.UtcNow
            });

        private BadRequestObjectResult Invalid(string message) => BadRequest(new { message });
    }
}
