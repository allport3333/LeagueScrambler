using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    private static DateTime StartsAt(string date, string slot) => DateTime.ParseExact(date + " " + slot, "yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
    private IEnumerable<(string Slot, int Number)> Openings(Week day, PlayoffRound round) =>
        round.Slots.SelectMany(slot => (day.OpenCourts != null && day.OpenCourts.TryGetValue(slot, out var allowed) ? allowed :
            day.OpenCourts != null && Settings.Slots.Contains(slot) ? [] : Enumerable.Range(1, Settings.Courts).ToArray()).Select(n => (slot, n)));

    public void ConfigurePlayoffs(Week owner, PlayoffFormat[] formats, Standing[] standings = null)
    {
        Require(owner?.Purpose == "Playoff" && owner.Status == "Draft" && owner.PreviouslyPublished != true &&
            owner.Courts.Count == 0 && owner.OfficialPoints.Count == 0 && (owner.Bracket == null || owner.Bracket.All(d => d.Generated < 0)),
            "Configure an unpublished playoff before assigning courts, or update it through the playoff draft.");
        owner.Bracket = ValidatePlayoffFormat(owner, formats, standings); owner.SessionMinutes ??= Duration(owner);
    }
    private PlayoffDivision[] ValidatePlayoffFormat(Week owner, PlayoffFormat[] formats, Standing[] qualification = null)
    {
        Require(formats is { Length: >= 1 and <= 2 } && formats.All(f => f != null && f.Division is "Gold" or "Silver") &&
            formats.Select(f => f.Division).Distinct().Count() == formats.Length, "Choose a separate format for each participating division.");
        var standings = (qualification ?? PlayoffQualification(owner)).ToDictionary(s => s.Id);
        var bracket = new List<PlayoffDivision>();
        foreach (var f in formats)
        {
            var counts = CourtCounts(f);
            var frozen=owner.Bracket?.SingleOrDefault(d=>d.Format.Division==f.Division && d.Published>=0);
            Require(f.Seeds.Distinct().Count() == f.Seeds.Length && (frozen!=null
                ? frozen.Format.Seeds.SequenceEqual(f.Seeds)
                : f.Seeds.All(id => Pairs.Any(p => p.Id == id && p.Active) && Division(id, owner.Date) == f.Division)),
                "Every qualified pair needs an active, confirmed membership in its playoff division.");
            DateTime? end = null;
            for (int i = 0; i < f.Rounds.Length; i++)
            {
                var r = f.Rounds[i];
                Require(DateOnly.TryParseExact(r.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) &&
                    (i != 0 || r.Date == owner.Date) && r.Slots is { Length: >= 1 and <= 24 } && r.Slots.Distinct().Count() == r.Slots.Length &&
                    r.Slots.All(t => TimeOnly.TryParseExact(t, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)),
                    "Enter an actual date and distinct 24-hour start times for each stage. Opening courts use the selected week.");
                Require(i != 0 || r.Byes == 0 || f.ByeOrder != "Points", "Opening-round byes require season seed priority.");
                Require(i == 0 || f.ByeOrder != "Points" || r.Byes == 0 || f.Rounds[i - 1].Byes == 0, "Use seed-based byes when qualifiers had byes in the preceding round.");
                Require(end == null || r.Slots.Min(slot => StartsAt(r.Date, slot)) >= end,
                    $"{f.Division} stage {i + 1} starts before the preceding sessions finish.");
                end = r.Slots.Max(slot => StartsAt(r.Date, slot)).AddMinutes(Duration(owner));
                var day = Weeks.Find(w => w.Date == r.Date);
                Require(day == null || day == owner || day.PlayoffRoot == owner.Date, "Another league week already occupies " + r.Date + ". Choose a different stage date.");
                Require(!Weeks.Any(w => w != owner && w.Bracket?.Any(b => b.Format.Rounds.Any(s => s.Date == r.Date)) == true), "Another playoff already reserves " + r.Date + ".");
            }
            var division = new PlayoffDivision { Format = f };
            SaveSeedMetrics(division, standings);
            bracket.Add(division);
        }
        // Reserve physical capacity for all future courts before allowing publication, even though the teams are unknown.
        var bookings = new List<(string Division, int Stage, DateTime Start, int Court)>();
        var shared = Pairs.Select(SchedulingRoster).SelectMany(p => new[] { p.First, p.Second }.OfType<int>().Select(player => (player, p.Id)))
            .GroupBy(v => v.player).Where(g => g.Select(v => v.Id).Distinct().Count() > 1).ToArray();
        var jobs = formats.SelectMany(f => CourtCounts(f).SelectMany((count, i) => Enumerable.Repeat((f.Division, Stage: i, Rule: f.Rounds[i]), count)))
            .OrderBy(job => job.Rule.Slots.Length).ThenBy(job => job.Rule.Date).ToArray();
        var needed = jobs.GroupBy(j => (j.Division, j.Stage)).ToDictionary(g => g.Key, g => g.Count());
        var known = owner.Bracket?.ToDictionary(d => d.Format.Division, d => PlayoffResults(owner, d));
        int budget = 60000;
        bool SharedPlayersFit()
        {
            foreach (var member in shared)
            {
                var windows = new List<DateTime[]>();
                foreach (var f in formats)
                {
                    var ids = member.Select(x => x.Id).Intersect(f.Seeds).ToArray();
                    if (ids.Length == 0) continue;
                    var results = known?.GetValueOrDefault(f.Division);
                    for (int stage = 0; stage < f.Rounds.Length; stage++)
                    {
                        if (bookings.Count(b => b.Division == f.Division && b.Stage == stage) < needed[(f.Division, stage)]) continue;
                        var round = f.Rounds[stage];
                        var stageResult = results?.ElementAtOrDefault(stage);
                        foreach (int id in ids)
                        {
                            if (stageResult?.Entrants.Length > 0 && (!stageResult.Entrants.Contains(id) || stageResult.Byes.Contains(id))) continue;
                            if (!f.Tiered && stage > 0 && stageResult?.Entrants.Length is null or 0 && id != ids[0]) continue;
                            var actual = stageResult?.Courts.SingleOrDefault(c => c.Places.Any(p => p.Id == id));
                            var week = Weeks.Find(w => w.Date == round.Date);
                            var allowed = week?.Availability.GetValueOrDefault(id);
                            windows.Add(actual != null ? [StartsAt(round.Date, actual.Slot)] : bookings
                                .Where(b => b.Division == f.Division && b.Stage == stage && (allowed == null || allowed.Any(t => StartsAt(round.Date, t) == b.Start)))
                                .Select(b => b.Start).Distinct().ToArray());
                        }
                    }
                }
                var ordered = windows.OrderBy(list => list.Length).ToArray();
                var occupied = new List<DateTime>();
                bool Fit(int index)
                {
                    if (--budget < 0) return false;
                    if (index == ordered.Length) return true;
                    foreach (var start in ordered[index])
                    {
                        if (occupied.Any(t => Math.Abs((start - t).TotalMinutes) < Duration(owner))) continue;
                        occupied.Add(start);
                        if (Fit(index + 1)) return true;
                        occupied.RemoveAt(occupied.Count - 1);
                    }
                    return false;
                }
                if (!Fit(0)) return false;
            }
            return true;
        }
        bool Reserve(int i)
        {
            if (i > 0 && (i == jobs.Length || jobs[i].Division != jobs[i - 1].Division || jobs[i].Stage != jobs[i - 1].Stage) && !SharedPlayersFit()) return false;
            if (i == jobs.Length) return true;
            var job = jobs[i]; var r = job.Rule; var day = Weeks.Find(w => w.Date == r.Date) ?? new Week { Date = r.Date, SessionMinutes = Duration(owner) };
            var savedCourts = day.Courts.Where(c => c.PlayoffStage == job.Stage && c.Seats[0].Division == job.Division).ToArray();
            foreach (var o in Openings(day, r).OrderBy(o => o.Slot).ThenBy(o => o.Number))
            {
                if (savedCourts.Length > 0 && !savedCourts.Any(c => c.Slot == o.Slot && c.Number == o.Number)) continue;
                if (--budget < 0) return false;
                var start = StartsAt(r.Date, o.Slot);
                // Courts in one stage are interchangeable in the capacity preview.
                if (i > 0 && jobs[i - 1].Division == job.Division && jobs[i - 1].Stage == job.Stage &&
                    (bookings[^1].Start > start || bookings[^1].Start == start && bookings[^1].Court >= o.Number)) continue;
                if (bookings.Any(v => v.Court == o.Number && Math.Abs((start - v.Start).TotalMinutes) < Duration(owner)) ||
                    OverlappingCourts(day, o.Slot).Any(v => v.Court.Number == o.Number && v.Court.PlayoffStage == null)) continue;
                bookings.Add((job.Division, job.Stage, start, o.Number));
                if (Reserve(i + 1)) return true;
                bookings.RemoveAt(bookings.Count - 1);
            }
            return false;
        }
        Require(Reserve(0), "A complete playoff schedule could not fit the court sessions and shared players. Add a nonoverlapping start time or move a stage.");
        return bracket.ToArray();
    }

    private static void SaveSeedMetrics(PlayoffDivision division, Dictionary<int, Standing> standings)
    {
        var ids = division.Format.Seeds;
        division.SeasonRanks = ids.ToDictionary(id => id, id => standings[id].DivisionRank ?? standings[id].Rank);
        division.SeedPoints = ids.ToDictionary(id => id, id => standings[id].Points);
        division.SeasonWins = ids.ToDictionary(id => id, id => standings[id].Wins);
    }

    internal void GeneratePlayoffs(Week owner, PlayoffDivision[] divisions, int stage)
    {
        var existing = divisions.Select(d =>
        {
            var day = Weeks.Find(w => w.Date == d.Format.Rounds[stage].Date);
            var courts = day?.Courts.Where(c => c.PlayoffStage == stage && c.Seats.FirstOrDefault()?.Division == d.Format.Division).ToArray() ?? [];
            return (Day: day, Courts: courts, Published: d.Published >= stage);
        }).ToArray();
        RequireReplaceablePlayoffCourts(existing.Where(entry => entry.Day != null)
            .SelectMany(entry => ProtectedPlayoffCourts(entry.Day, entry.Courts, entry.Published)));
        Require(existing.All(entry => entry.Day?.Status is null or "Draft" or "Published"),
            "Choose an open date to generate playoff courts.");

        var previousDate = divisions.Min(d => d.Format.Rounds[stage].Date);
        var history = RotatingPairsEncounters.From(Weeks.Where(w => string.CompareOrdinal(w.Date, previousDate) <= 0),
            (w, c) => PublishedCourt(w, c) && (w.Date != previousDate || c.PlayoffStage < stage));
        var jobs = new List<(PlayoffDivision Division, PlayoffRound Rule, int[][] Groups, bool FixedTiers)>();
        foreach (var d in divisions)
        {
            Require(stage >= 0 && stage < d.Format.Rounds.Length && d.Generated <= stage && d.Published < stage, "Only the next unpublished stage can be generated.");
            var results = PlayoffResults(owner, d);
            Require(stage == 0 || results[stage - 1].Ready && d.Published == stage - 1, "Finish the preceding courts and resolve qualification ties first.");
            Require(results[stage].Ties.Length == 0 || d.Generated == stage, "Resolve the bye decision before generating this stage.");
            var field = results[stage].Entrants.Except(results[stage].Byes).ToArray();
            Require(field.Length >= 4 && field.Length % 4 == 0, "The qualified field cannot fill four-pair courts.");
            bool fixedTiers = d.Format.Tiered && stage == d.Format.Rounds.Length - 1;
            var groups = field.Chunk(fixedTiers ? 4 : field.Length / 4).ToArray();
            foreach (var ids in fixedTiers ? groups : field.Length == 4 ? [field] : [])
            {
                var repeated = ids.Select(id => SchedulingRoster(Pairs.Single(p => p.Id == id)))
                    .SelectMany(p => new[] { p.First, p.Second }.OfType<int>().Select(member => (member, p.Name)))
                    .GroupBy(p => p.member).FirstOrDefault(group => group.Count() > 1);
                Require(repeated == null, "Pairs assigned to the same playoff court share a registered player: " + string.Join(" and ", repeated?.Select(p => p.Name) ?? []) +
                    ". Review the pair memberships or opening results.");
            }
            jobs.Add((d, d.Format.Rounds[stage], groups, fixedTiers));
        }
        var previousCourts = existing.Where(entry => entry.Day != null).Select(entry => entry.Day).Distinct()
            .ToDictionary(day => day, day => day.Courts);
        var newDays = new List<Week>();
        try
        {
            foreach (var group in existing.Where(entry => entry.Day != null).GroupBy(entry => entry.Day))
            {
                var superseded = group.SelectMany(entry => entry.Courts).ToHashSet();
                group.Key.Courts = group.Key.Courts.Where(c => !superseded.Contains(c)).ToList();
            }
            foreach (var job in jobs)
            {
                var day = Weeks.Find(w => w.Date == job.Rule.Date);
                if (day == null)
                {
                    day = new Week { Date = job.Rule.Date, Purpose = "Playoff", PlayoffRoot = owner.Date, Target = owner.Target, SessionMinutes = Duration(owner) };
                    newDays.Add(day);
                    Weeks.Add(day);
                }
                Require(day == owner || day.PlayoffRoot == owner.Date, "The selected date already has another schedule.");
            }
            var proposal = FindPlayoffCourts(jobs, history, stage);
            Require(proposal.Count != 0, "No complete seeded arrangement was found within the available times and courts. Review availability, shared players and stage times.");
            foreach (var entry in proposal) entry.Day.Courts.Add(entry.Court);
            foreach (var d in divisions) { d.Generated = stage; d.GenerationIssue = null; }
        }
        catch
        {
            foreach (var (day, courts) in previousCourts) day.Courts = courts;
            Weeks.RemoveAll(newDays.Contains);
            throw;
        }
    }

    private List<(Week Day, Court Court)> FindPlayoffCourts(
        List<(PlayoffDivision Division, PlayoffRound Rule, int[][] Groups, bool FixedTiers)> jobs,
        RotatingPairsEncounters history, int stage)
    {
        // Each court gets one pair from each seed band. Start with snake seeding and try
        // equivalent band permutations; evaluate complete arrangements before choosing one.
        var best = new List<(Week Day, Court Court)>(); var bestRating = (Spread: int.MaxValue, Deviation: long.MaxValue, Repeats: long.MaxValue);
        var seeds = jobs.SelectMany(j => j.Division.Format.Seeds.Select((id, i) => (id, seed: i + 1))).ToDictionary(p => p.id, p => p.seed);
        var random = new Random(4121);
        int attempts = jobs.All(j => j.FixedTiers) ? 1 : 192;
        for (int attempt = 0; attempt < attempts; attempt++)
        {
            var groups = new List<(Week Day, PlayoffRound Rule, int[] Ids, int? Tier)>();
            foreach (var job in jobs)
            {
                var day = Weeks.Single(w => w.Date == job.Rule.Date);
                if (job.FixedTiers)
                {
                    groups.AddRange(job.Groups.Select((ids, i) => (day, job.Rule, ids, (int?)(i + 1))));
                    continue;
                }
                int n = job.Groups[0].Length;
                var bands = job.Groups.Select((b, i) => attempt == 0 ? (i % 2 == 0 ? b : b.Reverse().ToArray()) :
                    i == 0 ? b : b.OrderBy(_ => random.Next()).ToArray()).ToArray();
                for (int c = 0; c < n; c++) groups.Add((day, job.Rule, bands.Select(b => b[c]).ToArray(), null));
            }
            var placed = new List<(Week Day, Court Court)>(); int budget = attempts == 1 ? 60000 : 1600;
            bool Place(int i)
            {
                if (i == groups.Count) return true;
                var group = groups[i];
                foreach (var (slot, n) in Openings(group.Day, group.Rule))
                {
                    if (--budget < 0) return false;
                    if (group.Day.Courts.Any(c => c.Number == n && c.Slot == slot)) continue;
                    Court court;
                    try
                    {
                        court = Assignment(group.Day, n, slot, group.Ids, stage);
                        court.PlayoffTier = group.Tier;
                        ValidateBooking(group.Day, court);
                    }
                    catch (ArgumentException) { continue; }
                    court.Generated = true;
                    group.Day.Courts.Add(court); placed.Add((group.Day, court));
                    if (Place(i + 1)) return true;
                    group.Day.Courts.Remove(court); placed.RemoveAt(placed.Count - 1);
                }
                return false;
            }
            if (!Place(0)) continue;
            long repeats = placed.Sum(p => RotatingPairsEncounters.Combinations(p.Court.Seats.Select(s => s.PairId))
                .Sum(ids => { long prior = history.Count(ids.First, ids.Second); return prior * prior; }));
            int spread = 0; long deviation = 0;
            foreach (var division in placed.GroupBy(p => p.Court.Seats[0].Division))
            {
                var strengths = division.Select(p => p.Court.Seats.Sum(s => seeds[s.PairId])).ToArray();
                spread = Math.Max(spread, strengths.Max() - strengths.Min());
                long total = strengths.Sum();
                deviation += strengths.Sum(v => { long diff = v * strengths.Length - total; return diff * diff; });
            }
            var rating = (spread, deviation, repeats);
            if (rating.CompareTo(bestRating) < 0) { bestRating = rating; best = placed.ToList(); }
            foreach (var entry in placed) entry.Day.Courts.Remove(entry.Court);
            if (bestRating == (0, 0L, 0L)) break;
        }
        return best;
    }

    internal void AdvancePlayoffs(Week day)
    {
        var owner = PlayoffOwner(day);
        if (owner == null) return;
        var ready = owner.Bracket.Where(division =>
        {
            int played = division.Published;
            if (played < 0 || division.Generated != played || played + 1 >= division.Format.Rounds.Length || division.Format.Rounds[played].Date != day.Date) return false;
            var results = PlayoffResults(owner, division);
            return results[played].Ready && results[played + 1].Ties.Length == 0;
        }).ToArray();
        bool TryGenerate(PlayoffDivision[] divisions, int stage)
        {
            try
            {
                GeneratePlayoffs(owner, divisions, stage);
                return true;
            }
            catch (ArgumentException e)
            {
                // Keep the verified scores. An organizer can change the next stage's times and retry.
                foreach (var division in divisions) division.GenerationIssue = e.Message;
                return false;
            }
        }
        foreach (var pending in ready.GroupBy(d => d.Published + 1))
            if (!TryGenerate(pending.ToArray(), pending.Key) && pending.Count() > 1)
                foreach (var division in pending) TryGenerate([division], pending.Key);
    }

    internal void ValidatePlayoffStage(Week owner, PlayoffDivision d, int stage)
    {
        var r = d.Format.Rounds[stage];
        var day = Weeks.Single(w => w.Date == r.Date);
        var result = PlayoffResults(owner, d)[stage];
        var courts = day.Courts.Where(c => c.PlayoffStage == stage && c.Seats[0].Division == d.Format.Division).ToArray();
        Require(courts.All(c => c.Seats.Length == 4 && r.Slots.Contains(c.Slot)) &&
            courts.SelectMany(c => c.Seats.Select(s => s.PairId)).Order().SequenceEqual(result.Entrants.Except(result.Byes).Order()),
            "These courts must contain each qualified non-bye pair exactly once.");
        Require(PlayoffTiersMatch(d.Format, result), "Every playoff tier must retain its four assigned pairs.");
        foreach (var c in courts)
        {
            var current = Assignment(day, c.Number, c.Slot, c.Seats.Select(s => s.PairId).ToArray(), stage);
            Require(current.Seats.SequenceEqual(c.Seats), "A pair membership changed. Review the playoff assignments.");
            ValidateBooking(day, c);
        }
    }

    private static bool PlayoffTiersMatch(PlayoffFormat format, PlayoffResult result)
    {
        if (!format.Tiered || result.Stage != format.Rounds.Length - 1) return result.Courts.All(c => c.Tier == null);
        var tiers = result.Entrants.Chunk(4).ToArray();
        return tiers.Length == result.Courts.Length && result.Courts.OrderBy(c => c.Tier).Select((court, i) =>
            court.Tier == i + 1 && court.Places.Select(p => p.Id).Order().SequenceEqual(tiers[i].Order())).All(match => match);
    }
}
