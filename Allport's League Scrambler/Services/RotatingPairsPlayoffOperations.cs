using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    internal void ChangePlayoff(Week day, PairsCommand cmd)
    {
        Require(day != null, "Select an existing date for the playoff.");
        var owner = PlayoffOwner(day) ?? day;
        int stage = cmd.PlayoffStage;
        if (cmd.Action == "playoff-format")
        {
            Require(day == owner, "Configure the playoffs from the opening date.");
            RequireReplaceablePlayoffDraft(owner);
            var qualification = PlayoffQualification(owner);
            var previous = owner.Bracket;
            ReplacePlayoffDraft(owner, cmd, cmd.Formats, qualification);
            var eligible = EligiblePlayoffPairs(qualification);
            foreach (var division in owner.Bracket)
            {
                SaveSeedPreferences(division, eligible);
                var prior = previous?.SingleOrDefault(d => d.Format.Division == division.Format.Division);
                if (prior == null) continue;
                if (prior.Format.Seeds.ToHashSet().SetEquals(division.Format.Seeds) && prior.ManualField == true)
                    division.ManualField = true;
                if (prior.Format.Seeds.SequenceEqual(division.Format.Seeds) && prior.ManualSeedPositions != null)
                    division.ManualSeedPositions = prior.ManualSeedPositions;
            }
            return;
        }
        Require(day.Purpose == "Playoff", "Select a playoff date.");
        Require(owner.Bracket != null, "Save the playoff format and qualified pairs first.");
        var divisions = owner.Bracket.Where(d => cmd.Division == null || d.Format.Division == cmd.Division).ToArray();
        Require(divisions.Length > 0, "Choose a playoff division.");
        if (cmd.Action == "playoff-clear")
        {
            Require(cmd.Confirm && owner.PreviouslyPublished!=true && owner.Bracket.All(d => d.Published < 0) && owner.Courts.All(c => !c.Protected), "Only an unpublished, unscored playoff can be cleared.");
            owner.Courts.Clear(); owner.Bracket = null; owner.PlayoffStandings = null; owner.SchedulingStep = 2; return;
        }
        Require(divisions.All(d => stage >= 0 && stage < d.Format.Rounds.Length), "Choose a configured playoff stage.");
        if (cmd.Action == "playoff-generate")
        {
            if (stage == 0 && divisions.All(d => d.Published < 0) && owner.Status == "Draft" && owner.PreviouslyPublished != true)
            {
                RequireReplaceablePlayoffCourts(ProtectedPlayoffCourts(owner, owner.Courts, false));
                Require(!PlayoffStandingsChanged(owner), "Standings have changed since this playoff draft was generated. Refresh standings and redraw the opening courts.");
            }
            GeneratePlayoffs(owner, divisions, stage); return;
        }
        if (cmd.Action == "playoff-rules")
        {
            Require(divisions.Length == 1 && cmd.Formats is { Length: 1 }, "Select a single division to adjust.");
            var d = divisions[0]; var original = d.Format; var revised = cmd.Formats[0];
            Require(revised != null && revised.Division == original.Division && revised.Seeds != null && revised.Seeds.SequenceEqual(original.Seeds) &&
                revised.Rounds != null && revised.Rounds.Length > d.Generated, "Retain the qualified field and all existing stages.");
            if (d.Generated >= 0)
            {
                Require(revised.Tiered == original.Tiered && (!original.Tiered || revised.Rounds.Length == original.Rounds.Length) &&
                    revised.ByeOrder == original.ByeOrder && revised.TieBreaker == original.TieBreaker && revised.WildcardOrder == original.WildcardOrder,
                    "The saved format and ranking rules apply to all generated stages.");
                for (int i = 0; i <= d.Generated; i++)
                {
                    var a = original.Rounds[i]; var b = revised.Rounds[i];
                    Require(b != null && a.Date == b.Date && a.Byes == b.Byes && a.Advance == b.Advance && a.Wildcards == b.Wildcards &&
                        b.Slots != null && a.Slots.SequenceEqual(b.Slots), "Withdraw an unscored stage before changing its rules. Scored stages are protected.");
                }
            }
            ValidatePlayoffFormat(owner, owner.Bracket.Select(other => other == d ? revised : other.Format).ToArray());
            d.Format = revised; d.GenerationIssue = null; PruneEmptyPlayoffDates(owner); return;
        }
        if (cmd.Action == "playoff-times")
        {
            Require(divisions.Length == 1 && divisions[0].Generated < stage, "Change the time before generating that stage.");
            var d = divisions[0]; var formats = owner.Bracket.Select(b => b.Format).ToArray();
            var rounds = d.Format.Rounds.ToArray(); rounds[stage] = rounds[stage] with { Date = cmd.NewDate, Slots = cmd.StageSlots };
            var updated = d.Format with { Rounds = rounds }; formats[Array.IndexOf(owner.Bracket, d)] = updated;
            ValidatePlayoffFormat(owner, formats);
            d.Format = updated; d.GenerationIssue = null; PruneEmptyPlayoffDates(owner); return;
        }
        Require(divisions.All(d => d.Generated == stage), "Select the current generated stage.");
        if (cmd.Action == "playoff-publish")
        {
            Require(stage != 0 || owner.PreviouslyPublished == true || !PlayoffStandingsChanged(owner),
                "Standings have changed since this playoff draft was generated. Refresh standings before publishing the opening courts.");
            ValidatePlayoffFormat(owner, owner.Bracket.Select(d => d.Format).ToArray());
            foreach (var d in divisions)
            {
                Require(d.Published < stage, "This stage is already published.");
                ValidatePlayoffStage(owner, d, stage);
                var session = Weeks.Single(w => w.Date == d.Format.Rounds[stage].Date);
                session.Status = "Published"; session.PreviouslyPublished = true; d.Published = stage;
            }
            return;
        }
        Require(divisions.Length == 1, "Choose one division.");
        var div = divisions[0]; var round = div.Format.Rounds[stage];
        if (cmd.Action == "playoff-withdraw")
        {
            var date = Weeks.Single(w => w.Date == round.Date);
            var withdraw = date.Courts.Where(c => c.PlayoffStage == stage && c.Seats[0].Division == div.Format.Division).ToArray();
            Require(cmd.Confirm && withdraw.Length > 0 && withdraw.All(c => !c.Protected), "Only an explicitly selected unscored stage can be withdrawn.");
            date.Courts.RemoveAll(withdraw.Contains);
            div.Generated = stage - 1; div.Published = Math.Min(div.Published, stage - 1);
            if (date.Courts.Count == 0) date.Status = "Draft";
            return;
        }
        if (cmd.Action == "playoff-tie")
        {
            var decision = PlayoffResults(owner, div).SelectMany(s => s.Ties).FirstOrDefault(t => t.Key == cmd.Tie);
            Require(decision != null && cmd.Ids != null && decision.Ids.Order().SequenceEqual(cmd.Ids.Order()),
                "Select the authorized finishing order for all tied pairs.");
            div.Decisions[cmd.Tie] = cmd.Ids;
            AdvancePlayoffs(Weeks.Single(w => w.Date == round.Date)); return;
        }
        Require(cmd.Action == "playoff-edit" && cmd.Assignments != null, "Choose a playoff assignment to edit.");
        var week = Weeks.Single(w => w.Date == round.Date);
        var old = week.Courts.Where(c => c.PlayoffStage == stage && c.Seats[0].Division == div.Format.Division).ToArray();
        Require(cmd.Assignments.Length == old.Length && cmd.Assignments.All(a => a?.Ids?.Length == 4 && a.Ids.All(div.Format.Seeds.Contains) && round.Slots.Contains(a.Slot)),
            "Keep four qualified pairs on every court and choose a stage start time.");
        bool SameCourt(PairsCommand.DraftCourt a, Court c) => a.Number == c.Number && a.Slot == c.Slot && a.Tier == c.PlayoffTier &&
            a.Ids.SequenceEqual(c.Seats.Select(s => s.PairId));
        var retained = old.Where(c => cmd.Assignments.Any(a => SameCourt(a, c))).ToArray();
        Require(old.Except(retained).All(c => !c.Protected), "A scored or protected playoff court cannot be moved.");
        foreach (var c in old.Except(retained)) week.Courts.Remove(c);
        foreach (var edit in cmd.Assignments.Where(a => !retained.Any(c => SameCourt(a, c))))
        {
            Require(!week.Courts.Any(c => c.Number == edit.Number && c.Slot == edit.Slot), "This court and time are already assigned.");
            var court = Assignment(week, edit.Number, edit.Slot, edit.Ids, stage);
            court.PlayoffTier = edit.Tier;
            court.Generated = false;
            ValidateBooking(week, court); week.Courts.Add(court);
        }
        ValidatePlayoffStage(owner, div, stage);
    }

    public bool CanSynchronizePlayoff(Week owner, bool republish = false) =>
        owner?.Bracket is { Length: > 0 } &&
        owner.Bracket.All(d => republish ? d.Generated == 0 && d.Published == 0 : d.Generated <= 0 && d.Published < 0) &&
        (republish ? owner.Status == "Published" : owner.Status == "Draft" && owner.PreviouslyPublished != true) &&
        Weeks.Where(w => w == owner || w.PlayoffRoot == owner.Date).All(w =>
            w.OfficialPoints.Count == 0 && w.Status is not ("Complete" or "Recorded") &&
            w.Courts.All(c => w == owner && !c.Protected && (!republish || c.PlayoffStage == 0)));

    private static void SaveSeedPreferences(PlayoffDivision division, Standing[] eligible)
    {
        var seeds = division.Format.Seeds;
        var field = eligible.Where(s => s.Division == division.Format.Division).Select(s => s.Id).ToArray();
        division.DefaultSeeds = field.Where(seeds.Contains).ToArray();
        division.ManualSeedPositions = SeedPositions(seeds, division.DefaultSeeds);
        division.ManualField = !seeds.ToHashSet().SetEquals(field.Take(seeds.Length));
    }

    private static Dictionary<int, int> SeedPositions(int[] seeds, int[] defaults) => seeds
        .Select((id, index) => (id, index)).Where(row => Array.IndexOf(defaults, row.id) != row.index)
        .ToDictionary(row => row.id, row => row.index);

    internal PlayoffRedraw RefreshPlayoff(Week owner, PairsCommand cmd)
    {
        Require(owner?.Purpose == "Playoff" && owner.Bracket != null, "Select a configured playoff draft on its opening date.");
        bool republish = cmd.Action == "playoff-republish";
        if (republish)
            Require(CanSynchronizePlayoff(owner, true), "Only an unscored published opening round can be redrawn and republished.");
        else
            RequireReplaceablePlayoffDraft(owner);
        var standings = PlayoffQualification(owner);
        if (cmd.Action != "playoff-refresh" && !PlayoffStandingsChanged(owner, standings)) return null;
        var eligible = EligiblePlayoffPairs(standings);
        var preferences = new Dictionary<string, (int[] Defaults, Dictionary<int, int> Positions, bool ManualField)>();
        var formats = owner.Bracket.Select(d =>
        {
            var old = d.Format.Seeds;
            var field = eligible.Where(s => s.Division == d.Format.Division).Select(s => s.Id).ToArray();
            var baseline = d.DefaultSeeds ?? old.OrderBy(id => d.SeasonRanks.GetValueOrDefault(id)).ToArray();
            var pins = d.ManualSeedPositions ?? SeedPositions(old, baseline);
            // An older draft with no recoverable baseline may contain an intentionally selected field.
            var manualField = d.ManualField ?? true;
            Require(pins.Keys.All(field.Contains),
                $"{d.Format.Division} has an ineligible qualifier or manual seed. Review the qualified pairs and save a valid field.");
            var selected = manualField ? field.Where(old.Contains) :
                pins.Keys.Concat(field.Where(id => !pins.ContainsKey(id)).Take(old.Length - pins.Count));
            var defaults = field.Where(selected.ToHashSet().Contains).ToArray();
            Require(defaults.Length == old.Length && pins.Keys.All(defaults.Contains),
                $"{d.Format.Division} has an ineligible qualifier. Review the qualified pairs and save a valid field.");
            var remaining = new Queue<int>(defaults.Where(id => !pins.ContainsKey(id)));
            var pinned = pins.ToDictionary(p => p.Value, p => p.Key);
            var seeds = Enumerable.Range(0, old.Length).Select(i => pinned.TryGetValue(i, out int id) ? id : remaining.Dequeue()).ToArray();
            preferences.Add(d.Format.Division, (defaults, pins, manualField));
            return d.Format with { Seeds = seeds };
        }).ToArray();

        Dictionary<int, PlayoffSeedPosition> Positions() => owner.Bracket.SelectMany(d => d.Format.Seeds.Select(
            (id, i) => (Id: id, Position: new PlayoffSeedPosition(d.Format.Division, d.SeasonRanks.GetValueOrDefault(id, i + 1), i + 1))))
            .ToDictionary(row => row.Id, row => row.Position);
        var before = Positions();
        int? previous = owner.PlayoffStandings?.Revision;
        bool regenerate = cmd.Action == "playoff-refresh" || !owner.Bracket.Zip(formats)
            .All(row => row.First.Format.Seeds.SequenceEqual(row.Second.Seeds));
        if (regenerate)
            ReplacePlayoffDraft(owner, new PairsCommand { Revision = cmd.Revision }, formats, standings, republish);
        else
        {
            var rows = standings.ToDictionary(s => s.Id);
            foreach (var d in owner.Bracket) SaveSeedMetrics(d, rows);
            owner.PlayoffStandings = new(cmd.Revision, StandingsFingerprint(eligible));
        }
        foreach (var d in owner.Bracket)
            (d.DefaultSeeds, d.ManualSeedPositions, d.ManualField) = preferences[d.Format.Division];
        var after = Positions();
        var changes = before.Keys.Union(after.Keys).Select(id => new PlayoffSeedChange(id, before.GetValueOrDefault(id), after.GetValueOrDefault(id)))
            .Where(change => change.Previous != change.Current).ToArray();
        return new(previous, owner.PlayoffStandings.Revision, changes, regenerate ? owner.Courts.Count : 0);
    }

    private void RequireReplaceablePlayoffDraft(Week owner)
    {
        var dates = Weeks.Where(w => w == owner || w.PlayoffRoot == owner.Date);
        RequireReplaceablePlayoffCourts(dates.SelectMany(w => ProtectedPlayoffCourts(w, w.Courts,
            w.PreviouslyPublished == true || w.Status == "Published" ||
            owner.Bracket?.Any(d => d.Published >= 0 && d.Format.Rounds.Take(d.Published + 1).Any(r => r.Date == w.Date)) == true)));
        Require(owner.Status == "Draft" && owner.PreviouslyPublished != true && owner.OfficialPoints.Count == 0 &&
            (owner.Bracket == null || owner.Bracket.All(d => d.Published < 0 && d.Generated <= 0)),
            "Choose an unpublished opening draft without recorded results or later assignments.");
    }

    private void ReplacePlayoffDraft(Week owner, PairsCommand cmd, PlayoffFormat[] formats, Standing[] standings, bool republish = false)
    {
        var previous = (owner.Purpose, owner.OpenCourts, owner.Courts, owner.Bracket, owner.SessionMinutes,
            owner.PlayoffSeeds, owner.PlayoffStandings, owner.Availability, owner.Status, owner.PreviouslyPublished);
        try
        {
            owner.Purpose = "Playoff";
            if (cmd.OpenCourts != null) owner.OpenCourts = RotatingPairsOperations.ValidateOpenCourts(this, cmd.OpenCourts);
            if (cmd.Availability != null)
            {
                Require(cmd.Availability.All(a => Pairs.Any(p => p.Active && p.Id == a.Key) && a.Value != null &&
                    a.Value.All(t => Settings.Slots.Contains(t))), "Choose availability for active pairs and configured slots.");
                owner.Availability = owner.Availability.Concat(cmd.Availability)
                    .GroupBy(a => a.Key).ToDictionary(g => g.Key, g => g.Last().Value.Distinct().ToArray());
            }
            owner.Courts = [];
            owner.Bracket = null;
            if (republish) { owner.Status = "Draft"; owner.PreviouslyPublished = false; }
            ConfigurePlayoffs(owner, formats, standings);
            GeneratePlayoffs(owner, owner.Bracket, 0);
            if (republish)
            {
                foreach (var d in owner.Bracket) { ValidatePlayoffStage(owner, d, 0); d.Published = 0; }
                owner.Status = "Published"; owner.PreviouslyPublished = true;
            }
            owner.PlayoffSeeds = owner.Bracket.ToDictionary(d => d.Format.Division, d => d.Format.Seeds);
            owner.PlayoffStandings = new(cmd.Revision, StandingsFingerprint(EligiblePlayoffPairs(standings)));
        }
        catch
        {
            (owner.Purpose, owner.OpenCourts, owner.Courts, owner.Bracket, owner.SessionMinutes,
                owner.PlayoffSeeds, owner.PlayoffStandings, owner.Availability, owner.Status, owner.PreviouslyPublished) = previous;
            throw;
        }
    }

    private static IEnumerable<string> ProtectedPlayoffCourts(Week week, IEnumerable<Court> courts, bool published)
    {
        foreach (var court in courts.OrderBy(c => c.Slot).ThenBy(c => c.Number))
        {
            var reason = week.Status is "Complete" or "Recorded" ? "completed or recorded" :
                court.HasResults ? "saved scores" : published ? "published" : court.Protected ? "recorded participation or imported results" : null;
            if (reason == null) continue;
            var type = court.ScheduleColumn ? "Assignment" : "Court";
            var time = string.IsNullOrEmpty(court.Slot) ? "" : $" at {court.Slot}";
            yield return $"{type} {court.Number}{time} on {week.Date} ({reason})";
        }
    }

    private static void RequireReplaceablePlayoffCourts(IEnumerable<string> protectedCourts)
    {
        var courts = protectedCourts.ToArray();
        Require(courts.Length == 0, "The playoff draft cannot replace the following protected assignments. " + string.Join(". ", courts) + ".");
    }

    private void PruneEmptyPlayoffDates(Week owner)
    {
        foreach (var day in Weeks.Where(w => w.PlayoffRoot == owner.Date && w.Courts.Count == 0)) day.Status = "Draft";
        Weeks.RemoveAll(w => w.PlayoffRoot == owner.Date && w.Courts.Count == 0 && w.OfficialPoints.Count == 0 &&
            w.Availability.Count == 0 && w.OpenCourts == null && !owner.Bracket.Any(d => d.Format.Rounds.Any(r => r.Date == w.Date)));
    }

    public sealed class AdvancementChange(string message, bool canReset, bool canKeep = false) : ArgumentException(message)
    {
        public bool CanReset => canReset;
        public bool CanKeep => canKeep;
    }
    internal void CheckPlayoffCorrection(Week day, Dictionary<string, PlayoffResult[]> before, bool reset, bool keep)
    {
        var owner = PlayoffOwner(day);
        if (owner == null || before == null) return;
        Require(!reset || !keep, "Choose a single resolution for the affected playoff courts.");
        var impacts = new List<string>();
        bool mayWithdraw = true, mayKeep = true;
        foreach (var div in owner.Bracket)
        {
            var results = PlayoffResults(owner, div);
            for (int i = 1; i <= div.Generated; i++)
            {
                var result = results[i];
                var courts = results.Skip(i).SelectMany(stage => stage.Courts.Select(c =>
                    Weeks.Single(w => w.Date == div.Format.Rounds[stage.Stage].Date).Courts.Single(saved => saved.Number == c.Number && saved.Slot == c.Slot))).ToList();
                var existing = result.Courts.SelectMany(c => c.Places.Select(p => p.Id)).Order().ToArray();
                var eligible = result.Entrants.Except(result.Byes).Order().ToArray();
                var former = before[div.Format.Division][i];
                bool decided = results[i - 1].Ready && result.Ties.All(t => !t.Key.Contains("/byes/"));
                if (decided && existing.SequenceEqual(eligible) && former.Byes.Order().SequenceEqual(result.Byes.Order()) &&
                    PlayoffTiersMatch(div.Format, result)) continue;
                bool protectedCourt = courts.Any(c => c.Protected);
                string Names(IEnumerable<int> ids) => string.Join(", ", ids.Select(id => Pairs.Single(p => p.Id == id).Name));
                var message = $"{div.Format.Division} stage {i + 1} qualification changes. ";
                if (div.Format.Tiered && eligible.Length > 0)
                {
                    var changes = result.Entrants.Chunk(4).Select((ids, tier) => (ids, tier))
                        .Where(entry => !entry.ids.SequenceEqual(former.Entrants.Skip(entry.tier * 4).Take(4)));
                    message += string.Join(" ", changes.Select(entry => $"Places {entry.tier * 4 + 1}–{entry.tier * 4 + 4}: " +
                        $"{Names(former.Entrants.Skip(entry.tier * 4).Take(4))} → {Names(entry.ids)}.")) + " ";
                }
                else
                    message += $"Previously assigned: {Names(existing)}. " +
                        (eligible.Length > 0 ? "Revised field: " + Names(eligible) + ". " : "Qualification needs completed results or a tie decision. ");
                if (former.Byes.Length > 0 || result.Byes.Length > 0) message += "Prior byes: " + Names(former.Byes) + ". Revised byes: " + Names(result.Byes) + ". ";
                bool canKeep = decided && div.Published >= i;
                if (keep && canKeep)
                {
                    div.FieldRulings[i] = new(former.Entrants, former.Byes, result.Entrants, result.Byes);
                    results = PlayoffResults(owner, div);
                    continue;
                }
                if (protectedCourt || !reset)
                {
                    impacts.Add(message + (protectedCourt
                        ? " A downstream court has scores or attendance. Its saved results are protected."
                        : " Withdrawal will remove the affected unscored courts."));
                    mayWithdraw &= !protectedCourt;
                    mayKeep &= canKeep;
                    break;
                }
                foreach (var week in Weeks) week.Courts.RemoveAll(c => courts.Contains(c));
                foreach (var key in div.FieldRulings.Keys.Where(k => k >= i).ToArray()) div.FieldRulings.Remove(key);
                PruneEmptyPlayoffDates(owner);
                div.Generated = i - 1; div.Published = Math.Min(div.Published, i - 1);
                foreach (var key in div.Decisions.Keys.Where(k => int.Parse(k.Split('/')[0]) >= i).ToArray()) div.Decisions.Remove(key);
                break;
            }
        }
        if (impacts.Count > 0)
            throw new AdvancementChange(string.Join(" ", impacts), mayWithdraw, mayKeep);
    }
}
