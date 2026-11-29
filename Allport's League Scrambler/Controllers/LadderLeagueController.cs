using System;
using System.Data;
using System.Collections.Generic;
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
    [Authorize]
    [Route("api/leagues/{leagueId:int}/ladder")]
    public sealed partial class LadderLeagueController : ControllerBase
    {
        public sealed record Rules(int Courts, int Target = 15, int Margin = 1, int Exchanges = 2,
            bool RestrictSubstitutes = true, bool RequireAttendance = false, bool AllowDeductions = false,
            bool? CreditSubstitutePoints = null, int PlayersPerCourt = 6, int GamesPerCourt = 0);
        public sealed record FirstWeek(DateOnly Date, Rules Rules);
        public sealed record VersionInput(Guid Version);
        public sealed record SlotInput(int PlayerId, int PlayingPlayerId, int Court, int Seat, int Deduction = 0, string Reason = null, bool SubPlaying = false, string SubstituteName = null);
        public sealed record Assignments(Guid Version, SlotInput[] Slots, bool ConfirmAttendance = false);
        public sealed record ResultInput(Guid Version, int? First, int? Second);
        public sealed record GameScoreInput(int Court, int Game, int? First, int? Second);
        public sealed record ScoreBatchInput(Guid Version, GameScoreInput[] Scores);
        public sealed record MovementInput(Guid Version, int[] Exchanges, System.Collections.Generic.Dictionary<int, int> TieRanks,
            string Reason, bool Confirmed = false, Dictionary<int, int> Overrides = null, LadderCompetition.Move[] ReviewedMoves = null,
            Dictionary<int, string> AutomaticReasons = null, Dictionary<int,int> StandingOverrides = null);
        public sealed record NextWeek(Guid Version, DateOnly Date, bool Reassign = false, Rules ReviewedRules = null);
        public sealed record CorrectionInput(Guid Version, int First, int Second, string Reason, bool Confirmed = false);
        internal const string RulesSetting = "ladderRules";

        public sealed record RuleChange(Rules Rules, bool ApplyPrepared = false, string Revision = null);
        private sealed record RuleImpact(Rules Current, Rules Proposed, int EffectiveWeek, int Capacity,
            int CapacityChange, bool Reassign, int GamesToReplace, int SlotsToReplace, int DeductionsToClear, string Revision);

        [HttpGet("setup")]
        public async Task<IActionResult> Setup(int leagueId)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            var latest = await LatestWeek(db, leagueId);
            var rules = await SetupRules(db, leagueId) ?? (latest == null ? null : ReadRules(latest));
            return Ok(new { rules = WithDefaults(rules ?? new Rules(4)), configured = rules != null,
                preparedWeek = latest?.FinalizedUtc == null ? latest?.WeekNumber : null,
                firstDate = latest == null ? await LadderCalendar.Next(db, leagueId) : null });
        }

        [HttpPost("setup/preview")]
        [SameOrigin]
        public Task<IActionResult> PreviewSetup(int leagueId, RuleChange input) => ChangeSetup(leagueId, input, false);

        [HttpPut("setup")]
        [SameOrigin]
        public Task<IActionResult> SaveSetup(int leagueId, RuleChange input) => ChangeSetup(leagueId, input, true);

        private async Task<IActionResult> ChangeSetup(int leagueId, RuleChange input, bool save)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.TryGetAccountId(User, out var actor) || !LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!ValidRules(input.Rules)) return Invalid("Choose 4, 6, or 8 players per court, a unique rotation length, and valid scoring and exchange settings.");
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            await Lock(db, leagueId);
            if (!await IsLadder(db, leagueId)) return NotFound();
            var latest = await LatestWeek(db, leagueId);
            var setting = await db.LeagueSettings.FirstOrDefaultAsync(s => s.LeagueId == leagueId && s.SettingName == RulesSetting);
            var current = WithDefaults(input.ApplyPrepared && latest != null ? ReadRules(latest) :
                setting != null ? JsonSerializer.Deserialize<Rules>(setting.SettingValue) :
                latest == null ? new Rules(4) : ReadRules(latest));
            var proposed = WithDefaults(input.Rules);
            var effectiveWeek = (latest?.WeekNumber ?? 0) + 1;
            var reassign = !SameStructure(input.ApplyPrepared || latest == null ? current : ReadRules(latest), proposed);
            int gamesToReplace = 0, slotsToReplace = 0, deductionsToClear = 0;
            if (input.ApplyPrepared)
            {
                if (latest == null || latest.FinalizedUtc != null) return Invalid("Only the latest prepared week can use this option.");
                if (await db.LadderGames.AnyAsync(g => g.WeekId == latest.Id && (g.FirstScore.HasValue || g.SecondScore.HasValue)))
                    return Conflict(new { message = "This week already has scores. Apply the rules to the next unprepared week." });
                effectiveWeek = latest.WeekNumber;
                if (reassign)
                    slotsToReplace = await db.LadderWeekSlots.CountAsync(s => s.WeekId == latest.Id);
                else if (!proposed.AllowDeductions)
                    deductionsToClear = await db.LadderWeekSlots.CountAsync(s => s.WeekId == latest.Id && s.Deduction != 0);
                if (reassign || current.GamesPerCourt != proposed.GamesPerCourt)
                    gamesToReplace = await db.LadderGames.CountAsync(g => g.WeekId == latest.Id);
            }
            var auditRevision = await db.Database.SqlQuery<int>($@"SELECT COALESCE(MAX(Id),0) AS [Value]
                FROM dbo.LadderRuleChange WHERE LeagueId={leagueId}").SingleAsync();
            var revision = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(
                JsonSerializer.Serialize(new { setting = setting?.SettingValue, latest = latest?.Version, auditRevision, proposed, input.ApplyPrepared }))));
            var capacity = proposed.Courts * proposed.PlayersPerCourt;
            var impact = new RuleImpact(current, proposed, effectiveWeek, capacity, capacity - current.Courts * current.PlayersPerCourt,
                reassign, gamesToReplace, slotsToReplace, deductionsToClear, revision);
            if (!save) return Ok(impact);
            if (input.Revision != revision) return Conflict(new { message = "Rules or week data changed. Review the latest impact before saving." });
            if (setting == null)
            {
                setting = new LeagueSettings { LeagueId = leagueId, SettingName = RulesSetting };
                db.LeagueSettings.Add(setting);
            }
            setting.SettingValue = JsonSerializer.Serialize(proposed);
            if (input.ApplyPrepared)
            {
                if (gamesToReplace > 0) await db.LadderGames.Where(g => g.WeekId == latest.Id).ExecuteDeleteAsync();
                if (slotsToReplace > 0) await db.LadderWeekSlots.Where(s => s.WeekId == latest.Id).ExecuteDeleteAsync();
                if (deductionsToClear > 0) await db.LadderWeekSlots.Where(s => s.WeekId == latest.Id)
                    .ExecuteUpdateAsync(change => change.SetProperty(s => s.Deduction, 0).SetProperty(s => s.DeductionReason, (string)null));
                if (reassign || gamesToReplace > 0)
                {
                    latest.AttendanceReviewedUtc = null;
                    latest.AttendanceReviewedBy = null;
                }
                latest.Rules = setting.SettingValue;
                latest.Version = Guid.NewGuid();
            }
            await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.LadderRuleChange(LeagueId,EffectiveWeek,ActorId,ChangedUtc,Impact)
                VALUES ({leagueId},{effectiveWeek},{actor},{DateTimeOffset.UtcNow},{JsonSerializer.Serialize(impact)})");
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return NoContent();
        }

        private static Task<LadderWeek> LatestWeek(DataContext db, int leagueId) => db.LadderWeeks
            .Where(w => w.LeagueId == leagueId).OrderByDescending(w => w.WeekNumber).FirstOrDefaultAsync();
        private static bool SameStructure(Rules first, Rules second) =>
            first.Courts == second.Courts && first.PlayersPerCourt == second.PlayersPerCourt;

        [HttpGet("roster")]
        public async Task<IActionResult> Roster(int leagueId, DateOnly? date)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            var players = await db.Players.Where(p => db.PlayersLeagues.Any(link => link.LeagueID == leagueId && link.PlayerID == p.Id))
                .OrderBy(p => p.LastName).ThenBy(p => p.FirstName)
                .Select(p => new { p.Id, p.FirstName, p.LastName }).ToArrayAsync();
            var start = date?.ToDateTime(TimeOnly.MinValue);
            var end = start?.AddDays(1);
            var attended = start.HasValue ? await db.PlayerSignIn.Where(row => row.LeagueId == leagueId &&
                row.DateTime >= start && row.DateTime < end).Select(row => row.PlayerId).Distinct().ToArrayAsync() : [];
            return Ok(new { players, attended });
        }

        private static bool ValidRules(Rules rules) => rules is { Courts: >= 1 and <= 20, Target: >= 1 and <= 99,
            Margin: >= 1 and <= 9, Exchanges: >= 0, GamesPerCourt: >= 0 } &&
            LadderCompetition.UniqueGames(rules.PlayersPerCourt) > 0 &&
            rules.GamesPerCourt <= LadderCompetition.UniqueGames(rules.PlayersPerCourt) &&
            rules.Exchanges <= (rules.Courts > 2 ? rules.PlayersPerCourt / 2 : rules.PlayersPerCourt);

        private static Rules WithDefaults(Rules rules)
        {
            var size = rules.PlayersPerCourt == 0 ? 6 : rules.PlayersPerCourt;
            return rules with { PlayersPerCourt = size, CreditSubstitutePoints = rules.CreditSubstitutePoints ?? true,
                GamesPerCourt = rules.GamesPerCourt == 0 ? LadderCompetition.UniqueGames(size) : rules.GamesPerCourt };
        }

        private static async Task<Rules> SetupRules(DataContext db, int leagueId)
        {
            var saved = await db.LeagueSettings.Where(s => s.LeagueId == leagueId && s.SettingName == RulesSetting)
                .Select(s => s.SettingValue).FirstOrDefaultAsync();
            return saved == null ? null : JsonSerializer.Deserialize<Rules>(saved);
        }

        [HttpGet]
        public async Task<IActionResult> List(int leagueId)
        {
            await using var db = new DataContext();
            if (!await CanView(db, leagueId)) return NotFound();
            return Ok(await db.LadderWeeks.Where(w => w.LeagueId == leagueId)
                .OrderByDescending(w => w.WeekNumber)
                .Select(w => new { w.Id, w.WeekNumber, w.GameDate, w.FinalizedUtc,
                    Status = w.FinalizedUtc != null ? "Finalized" : db.LadderGames.Any(g => g.WeekId == w.Id) ? "In Progress" : "Prepared" }).ToListAsync());
        }

        [HttpGet("{weekId:int}")]
        public async Task<IActionResult> Details(int leagueId, int weekId)
        {
            await using var db = new DataContext();
            if (!await CanView(db, leagueId)) return NotFound();
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.LeagueId == leagueId && w.Id == weekId);
            if (week == null) return NotFound();
            var slots = await Slots(db, weekId);
            var games = await Games(db, weekId);
            var rules = ReadRules(week);
            var canManage = LeagueAccess.CanManage(User, db, leagueId);
            var results = (canManage || week.FinalizedUtc.HasValue) && games.Length == rules.Courts * rules.GamesPerCourt && games.All(g => g.FirstScore.HasValue && g.SecondScore.HasValue)
                ? Results(slots, games, rules) : null;
            var ids = slots.SelectMany(slot => new[] {slot.PlayerId, slot.PlayingPlayerId}).Distinct().ToArray();
            var players = await db.Players.Where(p => ids.Contains(p.Id)).Select(p => new { p.Id, p.FirstName, p.LastName }).ToArrayAsync();
            var nextScheduledDate = canManage && week.FinalizedUtc != null ? await LadderCalendar.Next(db, leagueId, week.GameDate) : null;
            var nextRules = canManage ? WithDefaults(await SetupRules(db, leagueId) ?? rules) : null;
            return Ok(new {
                nextRules,
                standingOverrides = week.MovementDecision != null ? JsonSerializer.Deserialize<MovementInput>(week.MovementDecision)?.StandingOverrides : null,
                week = new { week.Id, week.WeekNumber, week.GameDate, week.FinalizedUtc,
                    Version = canManage ? (Guid?)week.Version : null,
                    AttendanceReviewedUtc = canManage ? week.AttendanceReviewedUtc : null },
                rules, players, results, nextScheduledDate,
                slots = slots.Select(slot => new { slot.PlayerId, slot.PlayingPlayerId, slot.Court, slot.Seat,
                    slot.SubPlaying, slot.SubstituteName, slot.Deduction, slot.NextCourt,
                    DeductionReason = canManage ? slot.DeductionReason : null }),
                games = games.Select(g => new { g.Court, g.Number, teams = JsonSerializer.Deserialize<LadderCompetition.Game>(g.TeamIds),
                    FirstScore = canManage || week.FinalizedUtc.HasValue ? g.FirstScore : null,
                    SecondScore = canManage || week.FinalizedUtc.HasValue ? g.SecondScore : null }),
                canManage });
        }

        [HttpGet("standings")]
        public async Task<IActionResult> Standings(int leagueId)
        {
            await using var db = new DataContext();
            if (!await CanView(db, leagueId)) return NotFound();
            var weeks = await db.LadderWeeks.Where(w => w.LeagueId == leagueId && w.FinalizedUtc != null)
                .OrderBy(w => w.WeekNumber).ToArrayAsync();
            var saved = await SavedResults(db, weeks);
            var history = saved.SelectMany(entry => {
                var (week, rules, slots, courts) = entry;
                var decision = week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision);
                return courts.SelectMany(court => court.Results.Select(result => new {
                    week.WeekNumber, week.GameDate, Court = court.Number,
                    NextCourt = slots.Single(s => s.PlayerId == result.PlayerId).NextCourt,
                    result.PlayerId, result.PlayingPlayerId, result.RawPoints, result.Deduction, result.AdjustedPoints,
                    result.UsedSubstitute,
                    SeasonPoints = LadderCompetition.SeasonCredit(result, rules.CreditSubstitutePoints != false),
                    MovementReason = result.UsedSubstitute && rules.RestrictSubstitutes ? "Substitute restriction" :
                        decision?.Overrides?.ContainsKey(result.PlayerId) == true || decision?.TieRanks?.ContainsKey(result.PlayerId) == true ||
                        decision?.Exchanges?.Any(exchange => exchange != rules.Exchanges) == true ? decision.Reason : decision?.AutomaticReasons?.GetValueOrDefault(result.PlayerId) ?? "Weekly court results"
                })); }).ToArray();
            var ids = history.Select(row => row.PlayerId).Distinct().ToArray();
            var names = await db.Players.Where(p => ids.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.FirstName + " " + p.LastName);
            var latestId = await db.LadderWeeks.Where(w => w.LeagueId == leagueId).OrderByDescending(w => w.WeekNumber)
                .Select(w => w.Id).FirstOrDefaultAsync();
            var currentCourts = latestId == 0 ? new System.Collections.Generic.Dictionary<int,int>() :
                (await Slots(db, latestId)).ToDictionary(slot => slot.PlayerId, slot => slot.Court);
            return Ok(history.GroupBy(row => row.PlayerId).Select(group => {
                int total = group.Sum(row => row.SeasonPoints);
                int subPoints = group.Where(row => row.UsedSubstitute).Sum(row => row.SeasonPoints);
                return new { PlayerId = group.Key, Name = names[group.Key], Total = total,
                    WeeksPlayed = group.Count(), CurrentCourt = currentCourts.TryGetValue(group.Key, out var court) ? court : group.Last().NextCourt,
                    LastScore = group.Last().AdjustedPoints,
                    Promotions = group.Count(row => row.NextCourt < row.Court), Relegations = group.Count(row => row.NextCourt > row.Court),
                    SubstitutePercent = total > 0 && subPoints >= 0 && subPoints <= total ? (decimal?)100m * subPoints / total : null,
                    History = group.ToArray() };
            }).OrderByDescending(row => row.Total).ThenBy(row => row.Name));
        }

        [HttpPost]
        [SameOrigin]
        public async Task<IActionResult> Create(int leagueId, FirstWeek input)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            var requestedRules = input.Rules == null ? null : WithDefaults(input.Rules);
            if (input.Date == default || (requestedRules != null && !ValidRules(requestedRules)))
                return Invalid("Enter a valid league date, court count, target, margin and movement count.");
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            await Lock(db, leagueId);
            if (!await IsLadder(db, leagueId)) return NotFound();
            if (await db.LadderWeeks.AnyAsync(week => week.LeagueId == leagueId))
                return Conflict(new { message = "Use the finalized week to prepare the next courts." });
            var scheduledDate = await LadderCalendar.Next(db, leagueId);
            if (scheduledDate == null || scheduledDate != input.Date)
                return Conflict(new { message = "Save the first Ladder night in Manage Schedule, then reload before preparing Week 1." });
            var zone = await db.EventFacilities.Where(e => e.LeagueId == leagueId).Select(e => e.Venue.TimeZone)
                .FirstOrDefaultAsync() ?? "America/Detroit";
            var week = new LadderWeek { LeagueId = leagueId, WeekNumber = 1, GameDate = input.Date,
                TimeZone = zone, Rules = JsonSerializer.Serialize(WithDefaults(await SetupRules(db, leagueId) ?? requestedRules ?? new Rules(4))),
                Version = Guid.NewGuid() };
            db.LadderWeeks.Add(week);
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Ok(new { week.Id, week.Version });
        }

        [HttpGet("calendar")]
        public async Task<IActionResult> Calendar(int leagueId)
        {
            await using var db = new DataContext();
            if (!await CanView(db, leagueId)) return NotFound();
            var weeks = await db.LadderWeeks.Where(week => week.LeagueId == leagueId).OrderBy(week => week.WeekNumber).ToArrayAsync();
            var days = await LadderCalendar.Read(db, leagueId);
            var byDate = weeks.ToDictionary(week => week.GameDate);
            var weekNumbers = 0;
            var firstRules = await SetupRules(db, leagueId) ?? (weeks.Length == 0 ? null : ReadRules(weeks[^1]));
            var ids = weeks.Select(week => week.Id).ToArray();
            var active = await db.LadderGames.Where(game => ids.Contains(game.WeekId)).Select(game => game.WeekId).Distinct().ToListAsync();
            string Status(LadderWeek week) => week.FinalizedUtc != null ? "Finalized" : active.Contains(week.Id) ? "In Progress" : "Prepared";
            var plannedDates = days.Select(day => day.Date).ToHashSet();
            var allDays = days.Concat(weeks.Where(week => !plannedDates.Contains(week.GameDate))
                .Select(week => new LadderCalendar.Occurrence(week.GameDate, false))).OrderBy(day => day.Date);
            var scheduled = allDays.Select(day =>
            {
                var saved = byDate.GetValueOrDefault(day.Date);
                if (saved != null) weekNumbers = Math.Max(weekNumbers,saved.WeekNumber);
                else if (!day.Canceled) weekNumbers++;
                return new { date = day.Date, weekNumber = saved?.WeekNumber ?? (day.Canceled ? (int?)null : weekNumbers),
                    weekId = (int?)saved?.Id, status = saved != null ? Status(saved) : day.Skipped ? "Skipped" : day.Canceled ? "Canceled" : "Scheduled",
                    courts = saved == null ? firstRules?.Courts : ReadRules(saved).Courts, unmatched = saved != null && !plannedDates.Contains(day.Date) };
            }).ToArray();
            return Ok(new { today = DateOnly.FromDateTime(await LeagueAttendanceAvailability.LocalNow(db, leagueId, DateTime.UtcNow)),
                entries = scheduled });
        }

        [HttpPut("{weekId:int}/assignments")]
        [SameOrigin]
        public Task<IActionResult> Assign(int leagueId, int weekId, Assignments input) =>
            Change(leagueId, weekId, input.Version, async (db, week, actor) =>
            {
                var rules = ReadRules(week);
                var slots = input.Slots ?? [];
                if (await db.LadderGames.AnyAsync(game => game.WeekId == weekId))
                    return Conflict(new { message = "Assignments and substitutes are protected after games are generated." });
                if (slots.Length != rules.Courts * rules.PlayersPerCourt || slots.Any(s => s.Court < 1 || s.Court > rules.Courts ||
                    s.Seat < 1 || s.Seat > rules.PlayersPerCourt || s.PlayerId <= 0 || s.PlayingPlayerId <= 0 ||
                    s.Deduction < 0 || (s.Deduction > 0 && (!rules.AllowDeductions || string.IsNullOrWhiteSpace(s.Reason))) ||
                    s.Reason?.Length > 500 || s.SubstituteName?.Trim().Length > 100) || slots.Select(s => s.PlayerId).Distinct().Count() != slots.Length ||
                    slots.Select(s => s.PlayingPlayerId).Distinct().Count() != slots.Length ||
                    slots.Select(s => (s.Court, s.Seat)).Distinct().Count() != slots.Length)
                    return Invalid("Fill each court with unique registered players and playing participants. Deductions require a reason.");
                var registered = slots.Select(s => s.PlayerId).ToArray();
                var existing = await db.LadderWeekSlots.AsNoTracking().Where(slot => slot.WeekId == weekId)
                    .ToDictionaryAsync(slot => slot.PlayerId);
                if (await db.PlayersLeagues.Where(p => p.LeagueID == leagueId && registered.Contains(p.PlayerID))
                    .Select(p => p.PlayerID).Distinct().CountAsync() != registered.Length)
                    return Invalid("All court positions must belong to registered players.");
                if (slots.Any(slot => slot.PlayingPlayerId != slot.PlayerId &&
                    (!existing.TryGetValue(slot.PlayerId, out var saved) || saved.PlayingPlayerId != slot.PlayingPlayerId)))
                    return Invalid("Use the substitute checkbox for new substitutions.");
                week.AttendanceReviewedUtc = input.ConfirmAttendance ? DateTimeOffset.UtcNow : null;
                week.AttendanceReviewedBy = input.ConfirmAttendance ? actor : null;

                await db.LadderWeekSlots.Where(s => s.WeekId == weekId).ExecuteDeleteAsync();
                db.LadderWeekSlots.AddRange(slots.Select(s => new LadderWeekSlot {
                    WeekId = weekId, PlayerId = s.PlayerId, PlayingPlayerId = s.PlayingPlayerId, Court = s.Court,
                    Seat = s.Seat, Deduction = s.Deduction, DeductionReason = s.Reason?.Trim(),
                    SubPlaying = s.SubPlaying, SubstituteName = s.SubPlaying && !string.IsNullOrWhiteSpace(s.SubstituteName) ? s.SubstituteName.Trim() : null
                }));
                return null;
            });

        public sealed record SubstituteInput(int PlayerId, bool SubPlaying, string SubstituteName);
        public sealed record SubstituteChanges(Guid Version, SubstituteInput[] Slots, bool ConfirmAttendance = false);

        [HttpPut("{weekId:int}/substitutes")]
        [SameOrigin]
        public Task<IActionResult> UpdateSubstitutes(int leagueId, int weekId, SubstituteChanges input) =>
            Change(leagueId, weekId, input.Version, async (db, week, actor) =>
            {
                if (await db.LadderGames.AnyAsync(game => game.WeekId == weekId && (game.FirstScore.HasValue || game.SecondScore.HasValue)))
                    return Conflict(new { message = "Substitute changes are locked once a game has been scored." });
                var slots = await Slots(db, weekId);
                var changes = input.Slots ?? [];
                var rules = ReadRules(week);
                if (slots.Length != rules.Courts * rules.PlayersPerCourt ||
                    changes.Select(change => change.PlayerId).Distinct().Count() != changes.Length ||
                    changes.Any(change => change.SubstituteName?.Trim().Length > 100 ||
                        !slots.Any(slot => slot.PlayerId == change.PlayerId && slot.PlayingPlayerId == slot.PlayerId)))
                    return Invalid("Substitute changes require saved court positions and names of up to 100 characters.");
                foreach (var change in changes)
                {
                    var slot = slots.Single(slot => slot.PlayerId == change.PlayerId);
                    slot.SubPlaying = change.SubPlaying;
                    slot.SubstituteName = change.SubPlaying && !string.IsNullOrWhiteSpace(change.SubstituteName)
                        ? change.SubstituteName.Trim() : null;
                }
                week.AttendanceReviewedUtc = input.ConfirmAttendance ? DateTimeOffset.UtcNow : null;
                week.AttendanceReviewedBy = input.ConfirmAttendance ? actor : null;
                return null;
            });

        [HttpPost("{weekId:int}/games")]
        [SameOrigin]
        public Task<IActionResult> Generate(int leagueId, int weekId, VersionInput input) =>
            Change(leagueId, weekId, input.Version, async (db, week, _) =>
            {
                if (await db.LadderGames.AnyAsync(game => game.WeekId == weekId))
                    return Conflict(new { message = "This week's games have already been generated." });
                var rules = ReadRules(week);
                var slots = await Slots(db, weekId);
                if (slots.Length != rules.Courts * rules.PlayersPerCourt) return Invalid("Finish court assignments before generating games.");
                if (week.AttendanceReviewedUtc == null)
                    return Invalid("Confirm attendance and substitutes before generating games.");
                foreach (var court in slots.GroupBy(slot => slot.Court))
                    db.LadderGames.AddRange(LadderCompetition.Generate(court.Select(slot => slot.PlayerId).ToArray(), rules.GamesPerCourt)
                        .Select((game, index) => new LadderGame {
                            WeekId = weekId, Court = court.Key, Number = index + 1, TeamIds = JsonSerializer.Serialize(game)
                        }));
                return null;
            });

        [HttpPut("{weekId:int}/games/{court:int}/{game:int}")]
        [SameOrigin]
        public Task<IActionResult> Score(int leagueId, int weekId, int court, int game, ResultInput input) =>
            Change(leagueId, weekId, input.Version, async (db, week, user) =>
            {
                var row = await db.LadderGames.FindAsync(weekId, court, game);
                if (row == null) return NotFound();
                var rules = ReadRules(week);
                if ((input.First == null) != (input.Second == null) ||
                    (input.First.HasValue && !IsValidScore(input.First.Value, input.Second.Value, rules)))
                    return Invalid("Enter both scores and follow the saved target and winning margin.");
                row.FirstScore = input.First;
                row.SecondScore = input.Second;
                row.RecordedBy = user;
                row.UpdatedUtc = DateTimeOffset.UtcNow;
                return null;
            });

        [HttpPut("{weekId:int}/scores")]
        [SameOrigin]
        public Task<IActionResult> ScoreBatch(int leagueId, int weekId, ScoreBatchInput input) =>
            Change(leagueId, weekId, input.Version, async (db, week, user) =>
            {
                var games = await db.LadderGames.Where(row => row.WeekId == weekId)
                    .ToDictionaryAsync(row => new ValueTuple<int, int>(row.Court, row.Number));
                if (input.Scores == null || input.Scores.Length == 0 || input.Scores.Length > games.Count)
                    return Invalid("Supply between one and the number of generated games.");
                if (input.Scores.Any(score => score == null))
                    return Invalid("Every score entry must identify a court and game.");
                if (input.Scores.Select(score => (score.Court, score.Game)).Distinct().Count() != input.Scores.Length)
                    return Invalid("Include each court and game only once.");

                var rules = ReadRules(week);
                var invalid = input.Scores.Where(score => !games.ContainsKey((score.Court, score.Game)) ||
                    score.First == null || score.Second == null || !IsValidScore(score.First.Value, score.Second.Value, rules))
                    .Select(score => $"Court {score.Court}, game {score.Game}").ToArray();
                if (invalid.Length > 0)
                    return Invalid("Check the game and final score for " + string.Join("; ", invalid) + ".");

                var recordedUtc = DateTimeOffset.UtcNow;
                foreach (var score in input.Scores)
                {
                    var row = games[(score.Court, score.Game)];
                    if (row.FirstScore == score.First && row.SecondScore == score.Second) continue;
                    row.FirstScore = score.First;
                    row.SecondScore = score.Second;
                    row.RecordedBy = user;
                    row.UpdatedUtc = recordedUtc;
                }
                return null;
            });

        private static bool IsValidScore(int first, int second, Rules rules) =>
            first <= 10000 && second <= 10000 &&
            LadderCompetition.IsFinalScore(new(first, second), rules.Target, rules.Margin);

        [HttpPost("{weekId:int}/movement")]
        [SameOrigin]
        public async Task<IActionResult> Preview(int leagueId, int weekId, MovementInput input)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Lock(db, leagueId);
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.Id == weekId && w.LeagueId == leagueId);
            if (week == null) return NotFound();
            if (week.Version != input.Version) return Stale();
            if (week.FinalizedUtc != null) return Conflict(new { message = "This week already has finalized movement." });
            var plan = await Movement(db, week, input);
            return plan.Error == null ? Ok(new { plan.Moves, plan.Results }) : Invalid(plan.Error);
        }

        [HttpPost("{weekId:int}/games/{court:int}/{game:int}/correction-preview")]
        [SameOrigin]
        public async Task<IActionResult> PreviewCorrection(int leagueId, int weekId, int court, int game, CorrectionInput input)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Lock(db, leagueId);
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.Id == weekId && w.LeagueId == leagueId);
            if (week == null) return NotFound();
            if (week.Version != input.Version) return Stale();
            var (error, impact, _) = await ReviewCorrection(db, week, court, game, input);
            await transaction.CommitAsync();
            return error ?? Ok(impact);
        }

        [HttpPost("{weekId:int}/games/{court:int}/{game:int}/correction")]
        [SameOrigin]
        public Task<IActionResult> CorrectScore(int leagueId, int weekId, int court, int game, CorrectionInput input) =>
            Change(leagueId, weekId, input.Version, async (db, week, user) =>
            {
                if (!input.Confirmed || string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 500)
                    return Invalid("Confirm the reviewed correction and record a reason.");
                var (error, impact, row) = await ReviewCorrection(db, week, court, game, input);
                if (error != null) return error;
                row.FirstScore = input.First;
                row.SecondScore = input.Second;
                row.RecordedBy = user;
                row.UpdatedUtc = DateTimeOffset.UtcNow;
                db.LadderScoreCorrections.Add(new LadderScoreCorrection {
                    WeekId = weekId, Court = court, GameNumber = game, ActorId = user,
                    CorrectedUtc = row.UpdatedUtc.Value, Reason = input.Reason.Trim(), Impact = JsonSerializer.Serialize(impact)
                });
                return null;
            }, allowFinalized: true);

        private async Task<(IActionResult Error, object Impact, LadderGame Game)> ReviewCorrection(
            DataContext db, LadderWeek week, int court, int game, CorrectionInput input)
        {
            if (week.FinalizedUtc == null) return (Invalid("Use ordinary score entry before finalization."), null, null);
            var rules = ReadRules(week);
            if (input.First > 10000 || input.Second > 10000 ||
                !LadderCompetition.IsFinalScore(new(input.First, input.Second), rules.Target, rules.Margin))
                return (Invalid("Follow the week's saved target and winning margin."), null, null);
            var games = await Games(db, week.Id);
            var row = games.SingleOrDefault(g => g.Court == court && g.Number == game);
            if (row == null) return (NotFound(), null, null);
            var original = new LadderCompetition.Score(row.FirstScore.Value, row.SecondScore.Value);
            var corrected = new LadderCompetition.Score(input.First, input.Second);
            if (original == corrected) return (Invalid("Enter a different score."), null, null);
            var slots = await Slots(db, week.Id);
            var before = Results(slots, games, rules).Single(c => c.Number == court).Results;
            row.FirstScore = corrected.First;
            row.SecondScore = corrected.Second;
            var after = Results(slots, games, rules).Single(c => c.Number == court).Results;
            var recalculated = await Movement(db, week, new MovementInput(week.Version,null,null,null));
            row.FirstScore = original.First;
            row.SecondScore = original.Second;
            var subsequentWeeks = await db.LadderWeeks.Where(w => w.LeagueId == week.LeagueId && w.WeekNumber > week.WeekNumber)
                .OrderBy(w => w.WeekNumber).Select(w => new { w.WeekNumber, w.GameDate, w.FinalizedUtc }).ToArrayAsync();
            var players = before.Select(previous => {
                var current = after.Single(p => p.PlayerId == previous.PlayerId);
                var slot = slots.Single(s => s.PlayerId == previous.PlayerId);
                return new { previous.PlayerId, OldNightTotal = previous.AdjustedPoints, NewNightTotal = current.AdjustedPoints,
                    SeasonTotalChange = previous.UsedSubstitute && rules.CreditSubstitutePoints == false ? 0 : current.AdjustedPoints - previous.AdjustedPoints,
                    OldScoreRank = 1 + before.Count(p => p.AdjustedPoints > previous.AdjustedPoints),
                    NewScoreRank = 1 + after.Count(p => p.AdjustedPoints > current.AdjustedPoints),
                    PublishedNextCourt = slot.NextCourt };
            }).ToArray();
            return (null, new { Original = original, Corrected = corrected, Players = players, SubsequentWeeks = subsequentWeeks,
                CalculatedMovement = recalculated.Moves, MovementException = recalculated.Error }, row);
        }

        [HttpPost("{weekId:int}/finalize")]
        [SameOrigin]
        public Task<IActionResult> FinalizeWeek(int leagueId, int weekId, MovementInput input) =>
            Change(leagueId, weekId, input.Version, async (db, week, user) =>
            {
                if (!input.Confirmed) return Invalid("Confirm the reviewed movement plan.");
                var plan = await Movement(db, week, input);
                if (plan.Error != null) return Invalid(plan.Error);
                if (input.ReviewedMoves != null && !plan.Moves.OrderBy(move => move.PlayerId)
                    .SequenceEqual(input.ReviewedMoves.OrderBy(move => move?.PlayerId)))
                    return Conflict(new { message = "The reviewed movement changed. Preview it again before finalizing." });
                var next = plan.Moves.ToDictionary(move => move.PlayerId, move => move.To);
                var slots = await Slots(db, weekId);
                foreach (var slot in slots) slot.NextCourt = next[slot.PlayerId];
                week.FinalizedUtc = DateTimeOffset.UtcNow;
                week.FinalizedBy = user;
                week.MovementDecision = JsonSerializer.Serialize(input with {
                    ReviewedMoves = null,
                    StandingOverrides = null,
                    AutomaticReasons = plan.Moves.Where(move => move.Reason != null).ToDictionary(move => move.PlayerId, move => move.Reason)
                });
                return null;
            });

        [HttpPost("{weekId:int}/next")]
        [SameOrigin]
        public Task<IActionResult> BuildNext(int leagueId, int weekId, NextWeek input) =>
            Change(leagueId, weekId, input.Version, async (db, week, _) =>
            {
                if (week.FinalizedUtc == null) return Invalid("Finalize the current week before publishing.");
                await db.Database.ExecuteSqlRawAsync(
                    "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000,'Schedule is busy. Retry.',1;",
                    "LeagueScrambler:MatchupScores:" + leagueId);
                if (await db.LadderWeeks.AnyAsync(w => w.LeagueId == leagueId && w.WeekNumber > week.WeekNumber))
                    return Conflict(new { message = "The next week's assignments already exist." });
                var scheduledDate = await LadderCalendar.Next(db, leagueId, week.GameDate);
                if (scheduledDate == null || scheduledDate != input.Date)
                    return Conflict(new { message = "The league schedule changed. Reload the week and review the upcoming date." });
                var slots = await Slots(db, weekId);
                if (slots.Any(slot => slot.NextCourt == null)) return Invalid("The movement plan is incomplete.");
                var previousRules = ReadRules(week);
                var nextRules = WithDefaults(await SetupRules(db, leagueId) ?? previousRules);
                if (input.ReviewedRules != null && WithDefaults(input.ReviewedRules) != nextRules)
                    return Conflict(new { message = "Next week’s rules changed. Reload this week and review the new configuration." });
                if (!SameStructure(previousRules, nextRules) && (!input.Reassign || input.ReviewedRules == null))
                    return Invalid("Review next week’s new court structure before preparing it for placement.");
                var next = new LadderWeek { LeagueId = leagueId, WeekNumber = week.WeekNumber + 1, GameDate = scheduledDate.Value,
                    TimeZone = week.TimeZone, Rules = JsonSerializer.Serialize(nextRules), Version = Guid.NewGuid() };
                db.LadderWeeks.Add(next);
                await db.SaveChangesAsync();
                if (SameStructure(previousRules, nextRules)) db.LadderWeekSlots.AddRange(slots.GroupBy(slot => slot.NextCourt.Value).SelectMany(group =>
                    group.OrderBy(slot => slot.Court).ThenBy(slot => slot.Seat).Select((slot, index) => new LadderWeekSlot {
                        WeekId = next.Id, Court = group.Key, Seat = index + 1, PlayerId = slot.PlayerId, PlayingPlayerId = slot.PlayerId
                    })));
                return null;
            }, allowFinalized: true);

        private async Task<IActionResult> Change(int leagueId, int weekId, Guid version,
            Func<DataContext, LadderWeek, int, Task<IActionResult>> change, bool allowFinalized = false)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.TryGetAccountId(User, out var user) || !LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Lock(db, leagueId);
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.Id == weekId && w.LeagueId == leagueId);
            if (week == null) return NotFound();
            if (week.Version != version) return Stale();
            if (!allowFinalized && week.FinalizedUtc != null)
                return Conflict(new { message = "Finalized weeks are protected from ordinary edits." });
            var error = await change(db, week, user);
            if (error != null) return error;
            week.Version = Guid.NewGuid();
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Ok(new { week.Version });
        }

        private static Task Lock(DataContext db, int leagueId) => db.Database.ExecuteSqlRawAsync(
            "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={0}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; IF @r<0 THROW 51000,'Ladder update is busy. Retry.',1;",
            "LeagueHub:Ladder:" + leagueId);
        private static Task<bool> IsLadder(DataContext db, int leagueId) =>
            db.Leagues.AnyAsync(l => l.ID == leagueId && l.EventTypeId == 1 && l.Format == LeagueFormat.IndividualLadder);
        private async Task<bool> CanView(DataContext db, int leagueId) => await IsLadder(db, leagueId) &&
            (LeagueAccess.CanManage(User, db, leagueId) || (LeagueAccess.TryGetAccountId(User, out var user) &&
                await db.UsersPlayer.AnyAsync(link => link.UserId == user && db.PlayersLeagues.Any(
                    entry => entry.LeagueID == leagueId && entry.PlayerID == link.PlayerId))));
        private static Rules ReadRules(LadderWeek week) => WithDefaults(JsonSerializer.Deserialize<Rules>(week.Rules));
        private static Task<LadderWeekSlot[]> Slots(DataContext db, int id) =>
            db.LadderWeekSlots.Where(s => s.WeekId == id).OrderBy(s => s.Court).ThenBy(s => s.Seat).ToArrayAsync();
        private static Task<LadderGame[]> Games(DataContext db, int id) =>
            db.LadderGames.Where(g => g.WeekId == id).OrderBy(g => g.Court).ThenBy(g => g.Number).ToArrayAsync();
        private static LadderCompetition.Court[] Results(LadderWeekSlot[] slots, LadderGame[] games, Rules rules) =>
            slots.GroupBy(slot => slot.Court).Select(court =>
            {
                var saved = games.Where(game => game.Court == court.Key).OrderBy(game => game.Number).ToArray();
                return new LadderCompetition.Court(court.Key, LadderCompetition.ScoreCourt(
                    court.Select(slot => new LadderCompetition.Slot(slot.PlayerId, slot.PlayingPlayerId, slot.Deduction, slot.SubPlaying)).ToArray(),
                    saved.Select(game => new LadderCompetition.Score(game.FirstScore.Value, game.SecondScore.Value)).ToArray(),
                    rules.Target, rules.Margin,
                    saved.Select(game => JsonSerializer.Deserialize<LadderCompetition.Game>(game.TeamIds)).ToArray(), rules.GamesPerCourt));
            }).ToArray();

        private sealed record SavedWeekResults(LadderWeek Week, Rules Rules, LadderWeekSlot[] Slots, LadderCompetition.Court[] Courts);

        private static async Task<SavedWeekResults[]> SavedResults(DataContext db, LadderWeek[] weeks)
        {
            if (weeks.Length == 0) return [];
            var ids = weeks.Select(week => week.Id).ToArray();
            var slots = (await db.LadderWeekSlots.Where(slot => ids.Contains(slot.WeekId)).ToArrayAsync()).ToLookup(slot => slot.WeekId);
            var games = (await db.LadderGames.Where(game => ids.Contains(game.WeekId)).ToArrayAsync()).ToLookup(game => game.WeekId);
            return weeks.Select(week =>
            {
                var roster = slots[week.Id].ToArray();
                var rules = ReadRules(week);
                return new SavedWeekResults(week, rules, roster, Results(roster, games[week.Id].ToArray(), rules));
            }).ToArray();
        }

        private static async Task<Dictionary<int,LadderCompetition.TieBreak>> WeekTieBreaks(
            DataContext db, LadderWeek week, LadderWeekSlot[] slots, LadderCompetition.Court[] results, Rules rules)
        {
            var priorWeeks = await db.LadderWeeks.Where(prior => prior.LeagueId == week.LeagueId &&
                prior.WeekNumber < week.WeekNumber && prior.FinalizedUtc != null).OrderBy(prior => prior.WeekNumber).ToArrayAsync();
            var priorResults = await SavedResults(db, priorWeeks);
            var history = priorResults.SelectMany(prior => prior.Courts.SelectMany(court => court.Results
                .Select(result => (Result: result, Credit: LadderCompetition.SeasonCredit(result, prior.Rules.CreditSubstitutePoints != false)))))
                .ToLookup(entry => entry.Result.PlayerId);
            var seats = slots.ToDictionary(slot => slot.PlayerId, slot => slot.Seat);
            return results.SelectMany(court => court.Results).ToDictionary(result => result.PlayerId, result =>
            {
                var playerHistory = history[result.PlayerId];
                return new LadderCompetition.TieBreak(
                    playerHistory.Sum(entry => entry.Credit) + LadderCompetition.SeasonCredit(result, rules.CreditSubstitutePoints != false),
                    playerHistory.Select(entry => (int?)entry.Result.AdjustedPoints).LastOrDefault(), seats[result.PlayerId]);
            });
        }

        private sealed record MovementPlan(string Error, LadderCompetition.Move[] Moves = null, LadderCompetition.Court[] Results = null);
        private static async Task<MovementPlan> Movement(DataContext db, LadderWeek week, MovementInput input)
        {
            var rules = ReadRules(week);
            var games = await Games(db, week.Id);
            if (games.Length != rules.Courts * rules.GamesPerCourt || games.Any(game => !game.FirstScore.HasValue || !game.SecondScore.HasValue))
                return new("Complete every game before reviewing movement.");
            if ((input.Exchanges != null || input.TieRanks != null || input.Overrides != null) &&
                (string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 500))
                return new("Record a reason when resolving ties or adjusting movement.");
            try
            {
                var slots = await Slots(db, week.Id);
                var results = Results(slots, games, rules);
                var tieBreaks = await WeekTieBreaks(db, week, slots, results, rules);
                var moves = LadderCompetition.PreviewMovement(results, rules.Exchanges, rules.RestrictSubstitutes,
                    input.Exchanges, input.TieRanks, tieBreaks);
                if (input.Overrides != null)
                {
                    var known = moves.Select(move => move.PlayerId).ToHashSet();
                    if (input.Overrides.Keys.Any(id => !known.Contains(id))) return new("Choose registered players from this week.");
                    moves = moves.Select(move => input.Overrides.TryGetValue(move.PlayerId, out var court) ?
                        move with { To = court, Reason = null } : move).ToArray();
                    var restricted = results.SelectMany(court => court.Results).Where(row => row.UsedSubstitute)
                        .Select(row => row.PlayerId).ToHashSet();
                    if (moves.Any(move => move.To < 1 || move.To > rules.Courts || Math.Abs(move.To - move.From) > 1 ||
                        (rules.RestrictSubstitutes && restricted.Contains(move.PlayerId) && move.To != move.From)) ||
                        Enumerable.Range(1, rules.Courts).Any(court => moves.Count(move => move.To == court) != rules.PlayersPerCourt))
                        return new("Adjustments must keep courts full, move only between adjacent courts, and respect substitute restrictions.");
                }
                return new(null, moves, results);
            }
            catch (ArgumentException error) { return new(error.Message); }
            catch (InvalidOperationException error) { return new(error.Message); }
        }
        private BadRequestObjectResult Invalid(string message) => BadRequest(new { message });
        private ConflictObjectResult Stale() => Conflict(new { message = "The week changed. Reload and try again." });
    }
}
