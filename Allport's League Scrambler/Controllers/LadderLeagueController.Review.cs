using System;
using System.Collections.Generic;
using System.Data;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers
{
    public sealed partial class LadderLeagueController
    {
        public sealed record WeekReview(Guid Version, string Kind, string Reason, bool Confirmed = false, int PlayerId = 0,
            int OtherPlayerId = 0, int Deduction = 0, bool SubPlaying = false, string SubstituteName = null, int ReverseId = 0, string PreviewToken = null);
        private sealed record ReviewSlot(int PlayerId, int Court, int Seat, int? NextCourt, int Deduction, string DeductionReason,
            bool SubPlaying, string SubstituteName);
        private sealed record ReviewGame(int Court, int Number, string TeamIds);
        private sealed record ReviewState(ReviewSlot[] Slots, string Movement, ReviewGame[] Games = null);
        private sealed record ReviewEntry(int Id, int ActorId, DateTimeOffset RecordedUtc, string Reason, string Kind,
            string BeforeState, string AfterState, Guid AppliedVersion, int? ReversesId);

        [HttpGet("{weekId:int}/review-standings")]
        public async Task<IActionResult> WeekReviewStandings(int leagueId, int weekId)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Lock(db, leagueId);
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.Id == weekId && w.LeagueId == leagueId);
            if (week == null) return NotFound();
            var plan = await Movement(db,week,new MovementInput(week.Version,null,null,null));
            var games = await Games(db,weekId);
            var rules = ReadRules(week);
            if (games.Length != rules.Courts * rules.GamesPerCourt || games.Any(game => !game.FirstScore.HasValue || !game.SecondScore.HasValue))
                return Ok(new { courts = Array.Empty<object>(), explanation = "Complete score entry to see weekly rankings." });
            var slots = await Slots(db,weekId);
            var courts = Results(slots,games,rules);
            var tie = await WeekTieBreaks(db,week,slots,courts,rules);
            var saved = week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision);
            var calculatedMoves = plan.Moves?.ToDictionary(move=>move.PlayerId);
            var positions = slots.ToDictionary(slot=>slot.PlayerId);
            return Ok(new {
                courts = courts.Select(court => {
                    var ordered = court.Results.OrderByDescending(row=>row.AdjustedPoints)
                        .ThenByDescending(row=>tie[row.PlayerId].SeasonPoints)
                        .ThenByDescending(row=>tie[row.PlayerId].PreviousNight).ThenBy(row=>tie[row.PlayerId].Seat)
                        .ToArray();
                    var overrides = saved?.StandingOverrides ?? [];
                    var fixedRanks = ordered.Where(row=>overrides.ContainsKey(row.PlayerId)).Select(row=>overrides[row.PlayerId]).ToHashSet();
                    var available = new Queue<int>(Enumerable.Range(1,ordered.Length).Where(rank=>!fixedRanks.Contains(rank)));
                    return new { court.Number, rows = ordered.Select((row,index) => new {
                        row.PlayerId, row.AdjustedPoints, CalculatedRank = index+1,
                        Rank = overrides.TryGetValue(row.PlayerId,out var rank) ? rank : available.Dequeue(),
                        RankOverridden = overrides.ContainsKey(row.PlayerId),
                        CalculatedCourt = calculatedMoves?.GetValueOrDefault(row.PlayerId)?.To,
                        RecordedCourt = positions[row.PlayerId].NextCourt,
                        MovementOverridden = saved?.Overrides?.ContainsKey(row.PlayerId) == true
                    }).ToArray().OrderBy(row=>row.Rank) };
                }).ToArray(), explanation = plan.Error
            });
        }

        [HttpGet("{weekId:int}/review-history")]
        public async Task<IActionResult> WeekReviewHistory(int leagueId, int weekId)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId) || !await db.LadderWeeks.AnyAsync(w => w.Id == weekId && w.LeagueId == leagueId))
                return NotFound();
            var entries = await ReviewEntries(db, weekId).ToArrayAsync();
            var scores = await db.LadderScoreCorrections.Where(entry => entry.WeekId == weekId)
                .OrderByDescending(entry => entry.Id).ToArrayAsync();
            return Ok(new { entries, scores });
        }

        [HttpPost("{weekId:int}/review-preview")]
        [SameOrigin]
        public Task<IActionResult> PreviewWeekReview(int leagueId, int weekId, WeekReview input) =>
            RunWeekReview(leagueId, weekId, input, false);

        [HttpPut("{weekId:int}/review")]
        [SameOrigin]
        public Task<IActionResult> ApplyWeekReview(int leagueId, int weekId, WeekReview input) =>
            RunWeekReview(leagueId, weekId, input, true);

        private static IQueryable<ReviewEntry> ReviewEntries(DataContext db, int weekId) => db.Database.SqlQuery<ReviewEntry>(
            $@"SELECT Id,ActorId,RecordedUtc,Reason,Kind,BeforeState,AfterState,AppliedVersion,ReversesId
               FROM dbo.LadderWeekReview WHERE WeekId={weekId}").OrderByDescending(entry => entry.Id);

        private async Task<IActionResult> RunWeekReview(int leagueId, int weekId, WeekReview input, bool save)
        {
            await using var db = new DataContext();
            if (!LeagueAccess.TryGetAccountId(User, out var user) || !LeagueAccess.CanManage(User, db, leagueId)) return Forbid();
            if (!await IsLadder(db, leagueId)) return NotFound();
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Lock(db, leagueId);
            var week = await db.LadderWeeks.SingleOrDefaultAsync(w => w.LeagueId == leagueId && w.Id == weekId);
            if (week == null) return NotFound();
            if (week.Version != input.Version) return Stale();
            if (input.Reason?.Length > 500 || save && !input.Confirmed)
                return Invalid("Confirm the preview before applying. Optional notes are limited to 500 characters.");
            var slots = await Slots(db, weekId);
            var games = await Games(db, weekId);
            var rules = ReadRules(week);
            var scored = games.Any(game => game.FirstScore.HasValue || game.SecondScore.HasValue);
            bool complete = games.Length == rules.Courts * rules.GamesPerCourt && games.All(game => game.FirstScore.HasValue && game.SecondScore.HasValue);
            var beforeTotals = complete ? Results(slots, games, rules).SelectMany(c => c.Results).ToDictionary(r => r.PlayerId) : null;
            var state = new ReviewState(slots.Select(s => new ReviewSlot(s.PlayerId, s.Court, s.Seat, s.NextCourt,
                s.Deduction, s.DeductionReason, s.SubPlaying, s.SubstituteName)).ToArray(), week.MovementDecision,
                !scored && games.Length > 0 ? games.Select(g=>new ReviewGame(g.Court,g.Number,g.TeamIds)).ToArray() : null);
            var after = state with { Slots = state.Slots.ToArray() };
            var selected = Array.FindIndex(after.Slots, s => s.PlayerId == input.PlayerId);
            var other = Array.FindIndex(after.Slots, s => s.PlayerId == input.OtherPlayerId);
            var downstream = await db.LadderWeeks.Where(w => w.LeagueId == leagueId && w.WeekNumber > week.WeekNumber)
                .OrderBy(w => w.WeekNumber).Select(w => new { w.WeekNumber, w.GameDate, w.FinalizedUtc,
                    HasGames = db.LadderGames.Any(g => g.WeekId == w.Id),
                    HasScores = db.LadderGames.Any(g => g.WeekId == w.Id && g.FirstScore.HasValue) }).ToArrayAsync();
            var kind = input.Kind;
            int? reversal = null;
            if (kind == "reverse")
            {
                var entry = await ReviewEntries(db, weekId).FirstOrDefaultAsync();
                if (entry == null || entry.Id != input.ReverseId || entry.AppliedVersion != week.Version)
                    return Conflict(new { message = "Later activity changed this week. Review and correct it manually." });
                after = JsonSerializer.Deserialize<ReviewState>(entry.BeforeState);
                kind = after.Slots.Any(slot => state.Slots.Any(old => old.PlayerId == slot.PlayerId && (old.Court != slot.Court || old.Seat != slot.Seat))) ? "placement" : "reversal";
                reversal = entry.Id;
            }
            else if (kind == "placement" && selected >= 0 && other >= 0 && other != selected)
            {
                if (scored || week.FinalizedUtc != null)
                    return Conflict(new { message = "Scored matchups protect these positions. Correct the score or movement instead." });
                var a = after.Slots[selected];
                var b = after.Slots[other];
                after.Slots[selected] = a with { Court = b.Court, Seat = b.Seat };
                after.Slots[other] = b with { Court = a.Court, Seat = a.Seat };
                if (after.Games != null && a.Court != b.Court)
                {
                    var redraw = new[] {a.Court,b.Court}.ToDictionary(court => court,court => LadderCompetition.Generate(
                        after.Slots.Where(slot=>slot.Court==court).Select(slot=>slot.PlayerId).ToArray(), rules.GamesPerCourt));
                    after = after with { Games = after.Games.Select(game=>redraw.TryGetValue(game.Court,out var draw) ?
                        game with { TeamIds = JsonSerializer.Serialize(draw[game.Number-1]) } : game).ToArray() };
                }
            }
            else if (kind == "participation" && selected >= 0)
            {
                var slot = slots[selected];
                if (slot.PlayingPlayerId != slot.PlayerId && input.SubPlaying != slot.SubPlaying)
                    return Invalid("This historic position uses a linked playing participant. The original participant identity is protected.");
                if (week.FinalizedUtc != null && rules.RestrictSubstitutes && input.SubPlaying && slot.NextCourt != slot.Court)
                    return Conflict(new { message = "This player has recorded movement. Review the movement before marking a substitute." });
                if (input.Deduction < 0 || input.Deduction > 10000 || (input.Deduction > 0 && !rules.AllowDeductions) ||
                    input.SubstituteName?.Trim().Length > 100)
                    return Invalid("Check this week’s deduction rules and use a substitute name of up to 100 characters.");
                after.Slots[selected] = after.Slots[selected] with {
                    Deduction = input.Deduction, DeductionReason = input.Deduction == 0 ? null : (input.Reason?.Trim() ?? string.Empty),
                    SubPlaying = input.SubPlaying, SubstituteName = input.SubPlaying && !string.IsNullOrWhiteSpace(input.SubstituteName)
                        ? input.SubstituteName.Trim() : null };
            }
            else if (kind == "standing" && selected >= 0 && other >= 0 && selected != other &&
                week.FinalizedUtc != null && complete && slots[selected].Court == slots[other].Court)
            {
                var decision = (week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision)) ?? new MovementInput(week.Version,null,null,null);
                var ranks = new Dictionary<int,int>(decision.StandingOverrides ?? []);
                var courts = Results(slots, games, rules);
                var rankings = await WeekTieBreaks(db, week, slots, courts, rules);
                var ordered = slots.Where(slot => slot.Court == slots[selected].Court)
                    .OrderByDescending(slot => beforeTotals[slot.PlayerId].AdjustedPoints)
                    .ThenByDescending(slot => rankings[slot.PlayerId].SeasonPoints)
                    .ThenByDescending(slot => rankings[slot.PlayerId].PreviousNight)
                    .ThenBy(slot => slot.Seat)
                    .Select((slot,index) => (slot.PlayerId, Rank:index+1)).ToDictionary(row => row.PlayerId,row => row.Rank);
                var assigned = ranks.Where(row => ordered.ContainsKey(row.Key)).Select(row => row.Value).ToHashSet();
                var available = new Queue<int>(Enumerable.Range(1,ordered.Count).Where(rank => !assigned.Contains(rank)));
                var effective = ordered.Keys.ToDictionary(id => id, id => ranks.TryGetValue(id, out var position) ? position : available.Dequeue());
                var a = input.PlayerId;
                var b = input.OtherPlayerId;
                (ranks[a], ranks[b]) = (effective[b], effective[a]);
                after = after with { Movement = JsonSerializer.Serialize(decision with { StandingOverrides = ranks }) };
            }
            else if (kind == "restore-movement" && week.FinalizedUtc != null && complete)
            {
                var calculated = await Movement(db, week, new MovementInput(week.Version,null,null,null));
                if (calculated.Error != null) return Invalid(calculated.Error);
                var byPlayer = calculated.Moves.ToDictionary(move=>move.PlayerId);
                var previous = week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision);
                var decision = new MovementInput(week.Version,null,null,(input.Reason?.Trim() ?? string.Empty),true,
                    AutomaticReasons: calculated.Moves.Where(move=>move.Reason!=null).ToDictionary(move=>move.PlayerId,move=>move.Reason),
                    StandingOverrides: previous?.StandingOverrides);
                after = new ReviewState(after.Slots.Select(slot=>slot with { NextCourt=byPlayer[slot.PlayerId].To }).ToArray(),
                    JsonSerializer.Serialize(decision));
            }
            else if (kind == "restore-standing" && selected >= 0 && week.FinalizedUtc != null && complete)
            {
                var decision = week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision);
                if (decision?.StandingOverrides == null) return Invalid("There are no standing overrides on this court.");
                var courtIds = slots.Where(slot=>slot.Court==slots[selected].Court).Select(slot=>slot.PlayerId).ToHashSet();
                var remaining = decision.StandingOverrides.Where(row=>!courtIds.Contains(row.Key)).ToDictionary(row=>row.Key,row=>row.Value);
                if (remaining.Count == decision.StandingOverrides.Count) return Invalid("There are no standing overrides on this court.");
                after = after with { Movement=JsonSerializer.Serialize(decision with {StandingOverrides=remaining}) };
            }
            else if (kind == "movement" && selected >= 0 && other >= 0 && selected != other && week.FinalizedUtc != null && complete)
            {
                if (slots[selected].NextCourt == slots[other].NextCourt) return Invalid("Select players with different next courts.");
                var a = after.Slots[selected];
                var b = after.Slots[other];
                after.Slots[selected] = a with { NextCourt = b.NextCourt };
                after.Slots[other] = b with { NextCourt = a.NextCourt };
                var decision = (week.MovementDecision == null ? null : JsonSerializer.Deserialize<MovementInput>(week.MovementDecision)) ?? new MovementInput(week.Version,null,null,null);
                var overrides = new Dictionary<int,int>(decision.Overrides ?? []);
                overrides[a.PlayerId] = b.NextCourt.Value;
                overrides[b.PlayerId] = a.NextCourt.Value;
                after = after with { Movement = JsonSerializer.Serialize(decision with { Overrides = overrides, Reason = (input.Reason?.Trim() ?? string.Empty) }) };
            }
            else return Invalid("Choose a supported correction and the applicable player positions.");

            if (JsonSerializer.Serialize(state) == JsonSerializer.Serialize(after)) return Invalid("No changes to review.");
            if (kind == "placement" && (scored || week.FinalizedUtc != null))
                return Conflict(new { message = "Matchups now protect these positions." });
            if (kind == "movement" && after.Slots.Any(s => s.NextCourt == null || Math.Abs(s.NextCourt.Value-s.Court) > 1 ||
                (rules.RestrictSubstitutes && (s.SubPlaying || slots.Single(row => row.PlayerId == s.PlayerId).PlayingPlayerId != s.PlayerId) &&
                 s.Court != s.NextCourt)))
                return Invalid("The exchange must respect adjacent courts and substitute restrictions.");

            foreach (var slot in slots)
            {
                var values = after.Slots.Single(s => s.PlayerId == slot.PlayerId);
                slot.Court = values.Court; slot.Seat = values.Seat; slot.NextCourt = values.NextCourt;
                slot.Deduction = values.Deduction; slot.DeductionReason = values.DeductionReason;
                slot.SubPlaying = values.SubPlaying; slot.SubstituteName = values.SubstituteName;
            }
            var afterTotals = complete ? Results(slots, games, rules).SelectMany(c => c.Results).ToDictionary(r => r.PlayerId) : null;
            var differences = after.Slots.Where(s => s != state.Slots.Single(old => old.PlayerId == s.PlayerId)).Select(s => new {
                Before = state.Slots.Single(old => old.PlayerId == s.PlayerId), After = s,
                BeforeNight = beforeTotals?.GetValueOrDefault(s.PlayerId)?.AdjustedPoints,
                AfterNight = afterTotals?.GetValueOrDefault(s.PlayerId)?.AdjustedPoints,
                SeasonChange = week.FinalizedUtc == null || !complete ? (int?)null : LadderCompetition.SeasonCredit(afterTotals[s.PlayerId], rules.CreditSubstitutePoints != false) -
                    LadderCompetition.SeasonCredit(beforeTotals[s.PlayerId], rules.CreditSubstitutePoints != false)
            }).ToArray();
            var standingOverrides = kind == "standing" ? JsonSerializer.Deserialize<MovementInput>(after.Movement)?.StandingOverrides : null;
            var token = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(
                JsonSerializer.Serialize(new { week.Version, kind, after, downstream, input.Reason, reversal }))));
            var regeneratedCourts = (after.Games ?? []).Where(game =>
                state.Games?.Any(old=>old.Court==game.Court && old.Number==game.Number && old.TeamIds!=game.TeamIds) == true)
                .Select(game=>game.Court).Distinct().ToArray();
            if (!save) return Ok(new { differences, downstream, standingOverrides, regeneratedCourts, finalized = week.FinalizedUtc != null, previewToken = token });
            if (token != input.PreviewToken) return Conflict(new { message = "The correction or its dependencies changed. Review a fresh preview." });
            if (kind == "placement")
            {
                await db.LadderWeekSlots.Where(s => s.WeekId == weekId).ExecuteDeleteAsync();
                foreach (var slot in slots) db.Entry(slot).State = EntityState.Added;
                if (after.Games != null) foreach (var game in games)
                    game.TeamIds = after.Games.Single(savedGame=>savedGame.Court==game.Court && savedGame.Number==game.Number).TeamIds;
            }
            if (week.FinalizedUtc == null && !scored)
            {
                week.AttendanceReviewedUtc = games.Length == 0 ? null : DateTimeOffset.UtcNow;
                week.AttendanceReviewedBy = games.Length == 0 ? null : user;
            }
            week.MovementDecision = after.Movement;
            week.Version = Guid.NewGuid();
            await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.LadderWeekReview
                (WeekId,ActorId,RecordedUtc,Reason,Kind,BeforeState,AfterState,AppliedVersion,ReversesId)
                VALUES ({weekId},{user},{DateTimeOffset.UtcNow},{(input.Reason?.Trim() ?? string.Empty)},{(reversal.HasValue ? "reversal" : kind)},
                    {JsonSerializer.Serialize(state)},{JsonSerializer.Serialize(after)},{week.Version},{reversal})");
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Ok(new { week.Version, differences, downstream });
        }
    }
}
