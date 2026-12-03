using Allport_s_League_Scrambler.Services;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;
using System.Text.Json;

internal static class PlayoffChecks
{
    static void Check(bool valid, string message)
    {
        if (!valid) throw new InvalidOperationException(message);
    }

    private static void VerifyOneNight(RotatingPairsSeason season, string date)
    {
        var day = season.Weeks.Single(w => w.Date == date);
        void Apply(PairsCommand command) => RotatingPairsOperations.Apply(season, command, []);
        Apply(new() { Action = "playoff-generate", Date = date });
        for (int stage = 0; stage < 3; stage++)
        {
            Apply(new() { Action = "playoff-publish", Date = date, PlayoffStage = stage });
            var courts = day.Courts.Where(c => c.PlayoffStage == stage).ToArray();
            foreach (var c in courts) season.ValidateBooking(day, c);
            var scores = courts.Select(c => new PairsCommand.CourtScore(c.Number, c.Slot, Enumerable.Range(0, 6)
                .Select(i => i % 2 == 0 ? new Game(21, 14) : new Game(15, 21)).ToArray())).ToArray();
            Apply(new() { Action = "scores", Date = date, Scores = scores, Step = 5 });
        }
        Apply(new() { Action = "complete", Date = date });
        Check(day.Status == "Complete" && day.Courts.Count == 14 && day.Bracket.All(d => season.PlayoffResults(day, d)[^1].Ready),
            "A three-stage playoff could not finish on one date.");
    }

    private static void VerifyTiedWildcard(RotatingPairsSeason season, string date)
    {
        var day = season.Weeks.Single(w => w.Date == date);
        var format = day.Bracket.Single(d => d.Format.Division == "Gold").Format with { TieBreaker = "Organizer" };
        season.ConfigurePlayoffs(day, [format]);
        var gold = day.Bracket.Single();
        void Apply(PairsCommand cmd) => RotatingPairsOperations.Apply(season, cmd, []);
        Apply(new() { Date = date, Action = "playoff-generate" });
        Apply(new() { Date = date, Action = "playoff-publish" });
        var even = Enumerable.Range(0, 6).Select(n => n % 2 == 0 ? new Game(21, 11) : new Game(11, 21)).ToArray();
        foreach (var court in day.Courts.ToArray())
        {
            Apply(new() { Date = date, Action = "scores", Scores = [new(court.Number, court.Slot, even)] });
            var tie = season.PlayoffResults(day, gold)[0].Ties.Single(t => t.Key.Contains("/court-"));
            // Each court's highest seed takes fourth in an authorized tie resolution.
            var order = tie.Ids.OrderByDescending(id => Array.IndexOf(format.Seeds, id)).ToArray();
            Apply(new() { Date = date, Action = "playoff-tie", Division = "Gold", Tie = tie.Key, Ids = order });
            Check(gold.Generated == 0, "A wildcard advanced before its comparison was resolved.");
        }
        var preliminary = season.PlayoffResults(day, gold)[0];
        var wildcard = preliminary.Ties.Single();
        Check(preliminary.Automatic.Length == 9, "Wrong automatic qualifier count.");
        Check(!preliminary.Ready && preliminary.Wildcards.Length == 0 && wildcard.Ids.Length == 3, "A tied wildcard was awarded without a decision.");
        var third = format.Seeds[2];
        var wildOrder = wildcard.Ids.OrderBy(id => id == third ? 0 : 1).ToArray();
        Apply(new() { Date = date, Action = "playoff-tie", Division = "Gold", Tie = wildcard.Key, Ids = wildOrder });
        var stages = season.PlayoffResults(day, gold);
        Check(stages[0].Wildcards.SequenceEqual([third]) && stages[0].Eliminated.Order().SequenceEqual(format.Seeds.Take(2).Order()) &&
            stages[1].Byes.SequenceEqual(format.Seeds.Skip(2).Take(2)) && gold.Generated == 1,
            "Eliminated top seeds received byes or the authorized wildcard failed to advance.");
    }

    private static void VerifyTieredDefaults(RotatingPairsSeason season, string date)
    {
        var opening = season.Weeks.Single(w => w.Date == date);
        var history = JsonSerializer.Serialize(season.Weeks.Where(w => w != opening));
        var standings = JsonSerializer.Serialize(season.Standings());
        var formats = season.PlayoffDefaults(opening);
        var gold = formats.Single(f => f.Division == "Gold");
        var silver = formats.Single(f => f.Division == "Silver");
        Check(gold.Tiered && CourtCounts(gold).SequenceEqual([3, 3]) && gold.Rounds[0].Wildcards == 1, "Gold tier defaults.");
        Check(silver.Tiered && CourtCounts(silver).SequenceEqual([4, 4]) && silver.Rounds[0].Wildcards == 0, "Silver tier defaults.");
        Check(formats.All(f => f.Rounds[0].Advance == 1 && f.Rounds.All(r => r.Byes == 0) && f.TieBreaker == "Seed"), "Default qualification rules.");
        void Apply(PairsCommand cmd) => RotatingPairsOperations.Apply(season, cmd, []);
        Apply(new() { Action = "playoff-format", Date = date, Formats = formats });
        Apply(new() { Action = "playoff-publish", Date = date });
        PairsCommand.CourtScore[] Cards(Week week) => week.Courts.Select((c, i) => new PairsCommand.CourtScore(c.Number, c.Slot,
            new (int Left, int Right)[] { (21, i + 2), (21, i + 3), (21, i + 4), (i + 11, 21), (21, i + 7), (i + 8, 21) }
                .Select(g => i % 2 == 0 ? new Game(g.Left, g.Right) : new Game(g.Right, g.Left)).ToArray())).ToArray();
        var openingScores = Cards(opening);
        var incomplete = openingScores[0] with { Games = [.. openingScores[0].Games.Take(5), null] };
        Apply(new() { Action = "scores", Date = date, Scores = [incomplete] });
        Check(opening.Bracket.All(d => d.Generated == 0 && !season.PlayoffResults(opening, d)[0].Ready), "Generated a tier before the sixth game.");
        Apply(new() { Action = "scores", Date = date, Scores = openingScores });
        Check(opening.Bracket.All(d => d.Generated == 1), "All placement courts should be drafted on the last opening score.");
        var openingEvidence = JsonSerializer.Serialize(opening.Courts);
        Apply(new() { Action = "complete", Date = date });
        var finalDate = gold.Rounds[1].Date;
        var finals = season.Weeks.Single(w => w.Date == finalDate);
        Check(finals.Courts.Count == 7 && finals.Courts.SelectMany(c => c.Seats).Select(s => s.PairId).Distinct().Count() == 28, "Missing or duplicated placement pairs.");
        foreach (var week in new[] { opening, finals })
        {
            foreach (var court in week.Courts)
            {
                season.ValidateBooking(week, court);
                Check(court.Seats.Select(s => s.Division).Distinct().Count() == 1, "Mixed division courts.");
            }
            var shared = week.Courts.Where(c => c.Seats.Any(s => s.PairId is 1 or 13)).ToArray();
            Check(shared.Length == 2 && !season.Overlaps(week, shared[0].Slot, week, shared[1].Slot), "Shared player overlaps.");
        }
        foreach (var d in opening.Bracket)
        {
            var results = season.PlayoffResults(opening, d);
            var first = results[0];
            Check(first.Ready && first.Eliminated.Length == 0 && first.Automatic.Order().SequenceEqual(first.Courts.Select(c => c.Places[0].Id).Order()), "Opening court winners must qualify.");
            IEnumerable<PlayoffPlace> Rank(IEnumerable<PlayoffPlace> pairs) => pairs.OrderByDescending(p => p.Points).ThenByDescending(p => p.Wins).ThenBy(p => d.SeasonRanks[p.Id]);
            Check(first.Courts.All(c => c.Places.SequenceEqual(Rank(c.Places)) && c.Places.All(p => p.Games == 6)), "Incorrect opening rankings.");
            foreach (var court in first.Courts)
            {
                var saved = opening.Courts.Single(c => c.Slot == court.Slot && c.Number == court.Number);
                var ids = saved.Seats.Select(s => s.PairId).ToArray();
                foreach (var p in court.Places)
                {
                    var credits = saved.Games.Select((g, i) =>
                        p.Id == ids[0] || p.Id == ids[i / 2 + 1] ? (Points: g.Left, Opponent: g.Right) : (Points: g.Right, Opponent: g.Left));
                    Check(p.Points == credits.Sum(g => g.Points) && p.Wins == credits.Count(g => g.Points > g.Opponent),
                        "An opening rank uses incorrect game credits.");
                }
            }
            var runners = Rank(first.Courts.SelectMany(c => c.Places.Skip(1))).Select(p => p.Id).ToArray();
            var wildcards = runners.Take(d.Format.Rounds[0].Wildcards).ToArray();
            Check(first.Wildcards.SequenceEqual(wildcards), "The best eligible nonwinning pair should earn the wildcard.");
            var eligible = first.Automatic.Concat(wildcards).Concat(runners.Skip(wildcards.Length)).Chunk(4).ToArray();
            Check(results[1].Courts.Length == eligible.Length && results[1].Courts.All(c => c.Tier.HasValue &&
                c.Places.Select(p => p.Id).Order().SequenceEqual(eligible[c.Tier.Value - 1].Order())), "Wrong four-pair tier membership.");
        }
        var invalidEdit = JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season));
        var edits = invalidEdit.Weeks.Single(w => w.Date == finalDate).Courts.Where(c => c.Seats[0].Division == "Gold")
            .Select(c => new PairsCommand.DraftCourt(c.Number, c.Slot, c.Seats.Select(s => s.PairId).ToArray(), c.PlayoffTier)).ToArray();
        int a = Array.FindIndex(edits[0].Ids, id => id != 1), b = Array.FindIndex(edits[1].Ids, id => id != 1);
        (edits[0].Ids[a], edits[1].Ids[b]) = (edits[1].Ids[b], edits[0].Ids[a]);
        try
        {
            RotatingPairsOperations.Apply(invalidEdit, new() { Action = "playoff-edit", Date = finalDate, Division = "Gold", PlayoffStage = 1, Assignments = edits }, []);
            throw new InvalidOperationException("A manual edit moved a pair across placement tiers.");
        }
        catch (ArgumentException e) { Check(e.Message.Contains("four assigned pairs"), "Tier edit should identify the invalid assignment."); }
        Apply(new() { Action = "playoff-publish", Date = date, PlayoffStage = 1 });
        Apply(new() { Action = "scores", Date = finalDate, Scores = Cards(finals) });
        Apply(new() { Action = "complete", Date = finalDate });
        foreach (var d in opening.Bracket)
        {
            var final = season.PlayoffResults(opening, d)[1];
            Check(final.Ready && final.Placements.Length == d.Format.Seeds.Length &&
                final.Placements.SequenceEqual(final.Courts.SelectMany(c => c.Places.Select(p => p.Id))), "Final placement ranges do not follow tier results.");
            Check(season.PlayoffFinishes(final.Placements[^1]).Single().ToString().Contains($"place = {final.Placements.Length}"),
                "Placement-tier history did not record the division finish.");
        }
        Check(opening.Status == "Complete" && finals.Status == "Complete" && openingEvidence == JsonSerializer.Serialize(opening.Courts) &&
            standings == JsonSerializer.Serialize(season.Standings()) &&
            history == JsonSerializer.Serialize(season.Weeks.Where(w => w.Date != date && w.Date != finalDate)), "Playoffs changed recorded standings or score history.");
        var snapshot = JsonSerializer.Serialize(season);
        bool corrected = false;
        foreach (var scored in openingScores)
        {
            var revision = JsonSerializer.Deserialize<RotatingPairsSeason>(snapshot);
            var command = new PairsCommand { Action = "scores", Date = date, Scores = [scored with {
                Games = scored.Games.Select(g => new Game(g.Right, g.Left)).ToArray()
            }] };
            try { RotatingPairsOperations.Apply(revision, command, []); }
            catch (AdvancementChange e)
            {
                Check(!e.CanReset && e.CanKeep && e.Message.Contains("Places "), "A changed tier must protect scored courts and identify the placement ranges.");
                revision = JsonSerializer.Deserialize<RotatingPairsSeason>(snapshot);
                command.KeepPublishedPlayoffField = true;
                RotatingPairsOperations.Apply(revision, command, []);
                var retained = revision.Weeks.Single(w => w.Date == finalDate);
                Check(JsonSerializer.Serialize(retained.Courts) == JsonSerializer.Serialize(finals.Courts), "A tier correction rewrote published scores.");
                corrected = true;
                break;
            }
        }
        Check(corrected, "Expected a correction to reorder tiers while keeping the same overall field.");
    }

    private static void VerifyTierBoundaryTie(RotatingPairsSeason season, string date)
    {
        var day = season.Weeks.Single(w => w.Date == date);
        var silver = season.PlayoffDefaults(day).Single(f => f.Division == "Silver") with { TieBreaker = "Organizer" };
        void Apply(PairsCommand cmd) => RotatingPairsOperations.Apply(season, cmd, []);
        Apply(new() { Date = date, Action = "playoff-format", Formats = [silver] });
        Apply(new() { Date = date, Action = "playoff-publish" });
        var games = Enumerable.Range(0, 6).Select(i => i % 2 == 0 ? new Game(21, 11) : new Game(11, 21)).ToArray();
        Apply(new() { Date = date, Action = "scores", Scores = day.Courts.Select(c => new PairsCommand.CourtScore(c.Number, c.Slot, games)).ToArray() });
        var div = day.Bracket.Single();
        PlayoffResult Results() => season.PlayoffResults(day, div)[0];
        void Resolve(PlayoffTie tie, int[] ids) =>
            Apply(new() { Date = date, Action = "playoff-tie", Division = "Silver", Tie = tie.Key, Ids = ids });
        foreach (var tie in Results().Ties) Resolve(tie, tie.Ids);
        var boundary = Results().Ties.Single();
        Check(boundary.Ids.Length == 12 && !Results().Ready && div.Generated == 0,
            "A placement boundary tie must block automatic courts even when the championship has zero wildcards.");
        var order = boundary.Ids.Reverse().ToArray();
        Resolve(boundary, order);
        var tiers = season.PlayoffResults(day, div)[1].Courts;
        Check(div.Generated == 1 && Results().Wildcards.Length == 0 &&
            tiers.Skip(1).Select((court, i) => court.Places.Select(p => p.Id).Order().SequenceEqual(order.Skip(i * 4).Take(4).Order())).All(match => match),
            "The organizer decision did not determine the placement tiers.");
    }

    private static void VerifyDraftReplacement(RotatingPairsSeason season, string date)
    {
        var day = season.Weeks.Single(w => w.Date == date);
        day.Purpose = "Position";
        var old = season.Assignment(day, 1, "19:00", [1, 2, 3, 4]);
        old.Generated = false;
        day.Courts.Add(old);
        var formats = season.PlayoffDefaults(day);
        void Apply(string action) => RotatingPairsOperations.Apply(season,
            new() { Action = action, Date = date, Formats = action == "playoff-format" ? formats : null, SchedulingStep = 5 }, []);
        void Reject(string action, string detail)
        {
            var snapshot = JsonSerializer.Serialize(season);
            try { Apply(action); }
            catch (ArgumentException e)
            {
                Check(e.Message.Contains(detail) && snapshot == JsonSerializer.Serialize(season),
                    "A rejected playoff replacement failed to identify the conflict or changed the draft.");
                return;
            }
            throw new InvalidOperationException("Expected a playoff replacement rejection.");
        }
        day.Availability[2] = [];
        Reject("playoff-format", "No complete seeded arrangement");
        day.Availability.Clear();
        old.Games[0] = new(21, 17);
        Reject("playoff-format", "Court 1 at 19:00");
        old.Games[0] = null;
        day.PreviouslyPublished = true;
        Reject("playoff-format", "(published)");
        day.PreviouslyPublished = false;
        Apply("playoff-format");
        Check(day.Purpose == "Playoff" && day.SchedulingStep == 5 && day.Courts.Count == 7 &&
            day.Courts.All(c => c.PlayoffStage == 0 && c.Generated == true), "The old Position draft was not atomically replaced.");
        day.Courts[0].Generated = false;
        day.Availability[2] = [];
        Reject("playoff-generate", "No complete seeded arrangement");
        day.Availability.Clear();
        Apply("playoff-generate");
        Check(day.Courts.Count == 7 && day.Courts.All(c => c.Generated == true), "Regeneration retained or duplicated old draft courts.");
        day.Status = "Complete";
        Reject("playoff-generate", "(completed or recorded)");
    }

    private static void VerifyStandingsRedraw(RotatingPairsSeason season, string date)
    {
        var opening = season.Weeks.Single(w => w.Date == date);
        var regular = season.Weeks.Single(w => w.Purpose == "Split");
        foreach (int id in new[] { 10, 11, 12 })
            regular.OfficialPoints[id] = new(300 + id, "Fixture standings");
        regular.OfficialPoints[9] = new(115, "Fixture standings");
        var late = new Week { Date = "2026-12-02", Purpose = "Split", Status = "Published", Target = 21 };
        var outsideCutoff = new Week { Date = "2026-12-30", Purpose = "Split", Status = "Published", Target = 21 };
        season.Weeks.AddRange([late, outsideCutoff]);
        foreach (var week in new[] { late, outsideCutoff })
            week.Courts.Add(season.Assignment(week, 1, "19:00", [8, 5, 6, 7]));

        PlayoffRedraw Apply(PairsCommand command) => RotatingPairsOperations.Apply(season, command, []);
        var formats = season.PlayoffDefaults(opening).Select(f => f.Division == "Gold" ? f with { WildcardOrder = "Placement" } : f).ToArray();
        Apply(new() { Action = "playoff-format", Date = date, Revision = 3, Formats = formats });
        var oldCourts = opening.Courts.ToArray();
        var oldGold = opening.Bracket.Single(d => d.Format.Division == "Gold");
        Check(oldGold.SeasonRanks[8] == 5 && !season.PlayoffStandingsChanged(opening), "Unexpected original Gold seed.");
        var scores = new PairsCommand.CourtScore(1, "19:00", Enumerable.Repeat(new Game(21, 0), 6).ToArray());
        Apply(new() { Action = "scores", Date = outsideCutoff.Date, Scores = [scores] });
        Check(!season.PlayoffStandingsChanged(opening), "An out-of-cutoff score staled the playoff.");
        Apply(new() { Action = "scores", Date = late.Date, Scores = [scores] });
        Check(season.PlayoffStandingsChanged(opening) && oldGold.SeasonRanks[8] == 5, "Late regular results did not flag the saved draft.");
        var legacy = JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season));
        var legacyOpening = legacy.Weeks.Single(w => w.Date == date);
        legacyOpening.PlayoffStandings = null;
        Check(legacy.PlayoffStandingsChanged(legacyOpening), "An existing draft without revision metadata missed changed standings.");

        var redraw = new PairsCommand { Action = "playoff-sync", Date = date, Revision = 6 };
        void Reject(PairsCommand command, string reason)
        {
            var snapshot = JsonSerializer.Serialize(season);
            try { Apply(command); }
            catch (ArgumentException e) when (e.Message.Contains(reason))
            {
                Check(snapshot == JsonSerializer.Serialize(season), "Rejected redraw changed saved state.");
                return;
            }
            throw new InvalidOperationException("Expected rejection: " + reason);
        }
        Reject(new() { Action = "playoff-generate", Date = date }, "Standings have changed");
        Reject(new() { Action = "playoff-publish", Date = date }, "Standings have changed");
        opening.Availability[8] = [];
        Reject(redraw, "No complete seeded arrangement");
        opening.Availability.Clear();
        var before = JsonSerializer.Serialize(season.Weeks.Where(w => w != opening));
        var divisions = JsonSerializer.Serialize(season.Divisions);
        var summary = Apply(redraw);
        var newGold = opening.Bracket.Single(d => d.Format.Division == "Gold");
        var ranks = season.PlayoffQualification(opening).Where(s => s.Division == "Gold").ToArray();
        Check(summary.PreviousRevision == 3 && summary.CurrentRevision == 6 && summary.Courts == 7 &&
            summary.Changes.Any(c => c.Id == 8 && c.Previous.Rank == 5 && c.Current.Rank == 4), "Redraw summary missed the rank change.");
        Check(newGold.Format.Seeds.SequenceEqual(ranks.Select(s => s.Id)) &&
            ranks.All(s => newGold.SeasonRanks[s.Id] == s.DivisionRank && newGold.SeedPoints[s.Id] == s.Points) &&
            newGold.SeedPoints[8] == 234 && !season.PlayoffStandingsChanged(opening), "Refreshed ranks, points and seed order disagree.");
        Check(opening.Courts.Count == 7 && opening.Courts.SelectMany(c => c.Seats).Select(s => s.PairId).Distinct().Count() == 28 &&
            !opening.Courts.Intersect(oldCourts).Any() && divisions == JsonSerializer.Serialize(season.Divisions) &&
            before == JsonSerializer.Serialize(season.Weeks.Where(w => w != opening)), "Redraw affected history, divisions, or duplicate assignments.");
        Check((newGold.Format with { Seeds = oldGold.Format.Seeds }) == oldGold.Format, "Redraw reset the selected format.");
        Check(Apply(redraw) == null, "Unchanged standings triggered another synchronization.");
        var manualFormats = opening.Bracket.Select(d => d.Format).ToArray();
        var manualGold = manualFormats[0].Seeds.ToArray();
        (manualGold[0], manualGold[1]) = (manualGold[1], manualGold[0]);
        manualFormats[0] = manualFormats[0] with { Seeds = manualGold };
        Apply(new() { Action = "playoff-format", Date = date, Revision = 7, Formats = manualFormats });
        var manualCourts = opening.Courts.ToArray();
        regular.OfficialPoints[12] = regular.OfficialPoints[12] with { Points = 313 };
        var metrics = Apply(redraw);
        Check(metrics.Courts == 0 && opening.Courts.SequenceEqual(manualCourts) &&
            opening.Bracket[0].Format.Seeds.SequenceEqual(manualGold) &&
            opening.Bracket[0].ManualSeedPositions[manualGold[0]] == 0,
            "A metrics-only change disturbed manual seeds or assignments.");
        Apply(new() { Action = "playoff-publish", Date = date });
        regular.OfficialPoints[12] = regular.OfficialPoints[12] with { Points = 314 };
        Check(season.PlayoffStandingsChanged(opening) && !season.CanSynchronizePlayoff(opening) &&
            season.CanSynchronizePlayoff(opening, true), "Published seeding was not kept separate.");
        Reject(redraw, "(published)");
        var republish = new PairsCommand { Action = "playoff-republish", Date = date, Revision = 8 };
        Check(Apply(republish).Courts == 0 && opening.Status == "Published" &&
            opening.Bracket.All(d => d.Published == 0), "Republishing did not retain the published state.");
        opening.Courts[0].Games[0] = new(21, 16);
        Check(!season.PlayoffStandingsChanged(opening), "Playoff results entered the regular-season calculation.");
        Reject(redraw, "(saved scores)");
        Reject(republish, "Only an unscored published");
        opening.Status = "Complete";
        Reject(redraw, "(completed or recorded)");
    }

    internal static void Run()
    {
        var season = new RotatingPairsSeason { Settings = new(4, ["19:00", "20:30"], SessionMinutes: 90) };
        var split = new DivisionChange("2026-10-21", Enumerable.Range(1, 12).ToArray(), Enumerable.Range(13, 16).ToArray());
        season.Divisions.Add(split);
        var regular = new Week { Date = "2026-11-18", Status = "Recorded", Purpose = "Split", Target = 21 };
        var opening = new Week { Date = "2026-12-09", Purpose = "Playoff", Target = 21 };
        season.Weeks.AddRange([regular, opening]);
        for (int id = 1; id <= 28; id++)
        {
            season.Pairs.Add(new(id, id == 1 ? "Brett/Crissey" : id == 13 ? "Todd/Crissey" : "Pair " + id, id * 2, id == 13 ? 3 : id * 2 + 1, true));
            regular.OfficialPoints[id] = new(100 + id, "Fixture standings");
        }
        for (int i = 0; i < 7; i++) regular.Courts.Add(season.Assignment(regular, i % 4 + 1, i < 3 ? "19:00" : "20:30", Enumerable.Range(4 * i + 1, 4).ToArray()));
        var before = JsonSerializer.Serialize(season.Standings());
        var evidence = JsonSerializer.Serialize(regular);
        VerifyTieredDefaults(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        VerifyTierBoundaryTie(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        VerifyDraftReplacement(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        VerifyStandingsRedraw(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        // Explicit legacy formats still replay their existing advancement and correction rules.
        var formats = season.PlayoffDefaults(opening).Select(f =>
        {
            var calendar = f.Rounds;
            return new PlayoffFormat(f.Division, f.Seeds,
                [calendar[0] with { Advance = 3, Wildcards = 1 },
                 calendar[1] with { Byes = f.Division == "Gold" ? 2 : 1, Advance = 1 },
                 calendar[1] with { Date = "2026-12-23" }]);
        }).ToArray();
        var gold = formats.Single(f => f.Division == "Gold");
        var silver = formats.Single(f => f.Division == "Silver");
        Check(gold.Seeds[0] == 12 && silver.Seeds[0] == 28, "Playoff seeds must follow recorded season performance.");
        Check(CourtCounts(gold).SequenceEqual([3, 2, 1]) && gold.Rounds[1].Byes == 2 && gold.Rounds[0].Wildcards == 1, "Gold bracket arithmetic.");
        Check(CourtCounts(silver).SequenceEqual([4, 3, 1]) && silver.Rounds[1].Byes == 1 && silver.Rounds[0].Wildcards == 1, "Silver bracket arithmetic.");
        void Apply(PairsCommand cmd) => RotatingPairsOperations.Apply(season, cmd, []);
        void Reject(Action action, string detail)
        {
            try { action(); } catch (ArgumentException e) when (e.Message.Contains(detail, StringComparison.OrdinalIgnoreCase)) { return; }
            throw new InvalidOperationException("Expected playoff rejection: " + detail);
        }
        Reject(() => CourtCounts(gold with { Rounds = [gold.Rounds[0] with { Wildcards = 0 }, .. gold.Rounds.Skip(1)] }), "courts of four");
        var overlap = gold.Rounds.Select((r, i) => r with { Date = opening.Date, Slots = [i == 0 ? "19:00" : "19:30"] }).ToArray();
        Reject(() => season.ConfigurePlayoffs(opening, [gold with { Rounds = overlap }]), "before the preceding");
        var simultaneousFinals = formats.Select(f => f with { Rounds = f.Rounds.Select((r, i) => i == 2 ? r with { Slots = ["19:00"] } : r).ToArray() }).ToArray();
        Reject(() => season.ConfigurePlayoffs(opening, simultaneousFinals), "shared players");
        // On a single playoff date the same physical courts can serve consecutive stage windows.
        var sameDay = formats.Select(f => f with
        {
            Rounds = f.Rounds.Select((r, i) => r with
            {
                Date = opening.Date,
                Slots = i == 0 ? ["10:00", "11:30"] : i == 1 ? ["13:00", "14:30"] : ["16:00", "17:30"]
            }).ToArray()
        }).ToArray();
        season.ConfigurePlayoffs(opening, sameDay.Select(f => f with { TieBreaker = "Seed" }).ToArray());
        VerifyOneNight(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        VerifyTiedWildcard(JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season)), opening.Date);
        // An organizer may change the opening seed order while keeping regular-season rank as the bye rule.
        Array.Reverse(gold.Seeds);
        Apply(new() { Action = "playoff-format", Date = opening.Date, Formats = formats });
        void Stage(string action, int stage, string division = null) => Apply(new() { Action = action, Date = opening.Date, PlayoffStage = stage, Division = division });
        var random = new Random(213);
        Game[] Scores() => Enumerable.Range(0, 6).Select(_ => random.Next(2) == 0 ? new Game(21, random.Next(21)) : new Game(random.Next(21), 21)).ToArray();
        void Score(Week w, Court c, Game[] games) => Apply(new() { Action = "scores", Date = w.Date, Scores = [new(c.Number, c.Slot, games)] });
        void ResolveTies(PlayoffDivision d, int stage)
        {
            for (int n = 0; n < 30; n++)
            {
                var tie = season.PlayoffResults(opening, d).SelectMany(r => r.Ties).FirstOrDefault();
                if (tie == null) return;
                Apply(new() { Action = "playoff-tie", Date = opening.Date, Division = d.Format.Division, PlayoffStage = stage, Tie = tie.Key, Ids = tie.Ids.Reverse().ToArray() });
            }
            throw new InvalidOperationException("Unresolved playoff tie.");
        }
        string afterOpening = null;
        for (int stage = 0; stage < 3; stage++)
        {
            if (stage == 1) afterOpening = JsonSerializer.Serialize(season);
            if (stage == 0) Stage("playoff-generate", stage);
            else Check(opening.Bracket.All(d => d.Generated == stage), "Scoring did not automatically draft the next stage.");
            var week = season.Weeks.Single(w => w.Date == gold.Rounds[stage].Date);
            Check(week.Courts.Count == new[] { 7, 5, 2 }[stage], "Wrong stage court count.");
            foreach (var c in week.Courts)
            {
                season.ValidateBooking(week, c);
                Check(c.Seats.Length == 4 && c.Seats.Select(s => s.Division).Distinct().Count() == 1, "Mixed playoff divisions.");
                if (stage == 0)
                {
                    var f = formats.Single(f => f.Division == c.Seats[0].Division);
                    Check(c.Seats.Select(s => Array.IndexOf(f.Seeds, s.PairId) / (f.Seeds.Length / 4)).Distinct().Count() == 4, "Missing seed band.");
                    Check(c.Seats.Sum(s => Array.IndexOf(f.Seeds, s.PairId) + 1) == 2 * (f.Seeds.Length + 1), "An available balanced snake seed grouping was discarded.");
                }
            }
            Reject(() => Score(week, week.Courts[0], Scores()), "published");
            Stage("playoff-publish", stage);
            if (stage == 0)
            {
                var invalid = gold with { Rounds = gold.Rounds.Select((r, i) => i == 0 ? r with { Slots = ["21:30"] } : r).ToArray() };
                Reject(() => Apply(new() { Action = "playoff-rules", Date = opening.Date, Division = "Gold", Formats = [invalid] }), "Scored stages are protected");
                Apply(new() { Action = "playoff-rules", Date = opening.Date, Division = "Gold", Formats = [gold] });
            }
            if (stage < 2) Reject(() => Stage("playoff-generate", stage + 1), "preceding");
            var tied = Enumerable.Range(0, 6).Select(i => i % 2 == 0 ? new Game(21, 11) : new Game(11, 21)).ToArray();
            foreach (var c in week.Courts) Score(week, c, stage == 2 ? tied : Scores());
            foreach (var d in opening.Bracket)
            {
                if (stage == 2)
                {
                    var undecided = season.PlayoffResults(opening, d)[stage];
                    Check(undecided.Placements.Length == 0 && undecided.Ties.Length == 1, "A tied final declared a champion.");
                }
                ResolveTies(d, stage);
                var results = season.PlayoffResults(opening, d);
                Check(results[stage].Ready, "Completed stage did not resolve.");
                if (stage == 0)
                {
                    var result = results[0];
                    var fourth = result.Courts.Select(c => c.Places[3]).OrderByDescending(p => p.Points).ThenByDescending(p => p.Wins).First();
                    var wildcard = result.Courts.SelectMany(c => c.Places).Single(p => result.Wildcards.Contains(p.Id));
                    Check((wildcard.Points, wildcard.Wins) == (fourth.Points, fourth.Wins), "Wildcard ranking ignored actual results.");
                    var eligible = d.Format.Seeds.Except(result.Eliminated).ToArray();
                    Check(eligible.Length == (d.Format.Division == "Gold" ? 10 : 13) && results[1].Byes.SequenceEqual(eligible.OrderBy(id => d.SeasonRanks[id]).Take(d.Format.Rounds[1].Byes)), "Invalid bye recipients.");
                }
                if (stage == 2) Check(results[stage].Placements.Distinct().Count() == 4, "Missing championship placements.");
            }
        }
        var frozen = JsonSerializer.Serialize(season);
        // Exercise the same detached-revision semantics as the command endpoint.
        var review = JsonSerializer.Deserialize<RotatingPairsSeason>(frozen);
        var original = review.Weeks.First(w => w.Date == opening.Date).Courts[0];
        try
        {
            RotatingPairsOperations.Apply(review, new()
            {
                Action = "scores",
                Date = opening.Date,
                ResetPlayoffAdvancement = true,
                Scores = [new(original.Number, original.Slot, new Game[6])]
            }, []);
            throw new InvalidOperationException("A correction invalidated a scored downstream bracket.");
        }
        catch (AdvancementChange e) { Check(!e.CanReset, "Scored future stage offered for withdrawal."); }
        var bulk = JsonSerializer.Deserialize<RotatingPairsSeason>(afterOpening);
        var changed = bulk.Weeks.Single(w => w.Date == opening.Date).Courts.GroupBy(c => c.Seats[0].Division)
            .Select(group => new PairsCommand.CourtScore(group.First().Number, group.First().Slot, new Game[6])).ToArray();
        try
        {
            RotatingPairsOperations.Apply(bulk, new() { Action = "scores", Date = opening.Date, Scores = changed }, []);
            throw new InvalidOperationException("A bulk correction omitted the advancement preview.");
        }
        catch (AdvancementChange impact)
        {
            Check(impact.CanReset && impact.Message.Contains("Gold stage") && impact.Message.Contains("Silver stage"),
                "Bulk correction preview did not identify both affected divisions.");
        }
        var draft = JsonSerializer.Deserialize<RotatingPairsSeason>(afterOpening);
        RotatingPairsOperations.Apply(draft, new()
        {
            Action = "scores",
            Date = opening.Date,
            ResetPlayoffAdvancement = true,
            Scores = [new(original.Number, original.Slot, new Game[6])]
        }, []);
        var withdrawn = draft.Weeks.Single(w => w.Date == opening.Date).Bracket.Single(d => d.Format.Division == original.Seats[0].Division);
        Check(withdrawn.Generated == 0 && draft.Weeks.Where(w => w.PlayoffRoot != null).All(w => w.Courts.All(c => c.Seats[0].Division != withdrawn.Format.Division)),
            "Explicit correction did not withdraw only the affected unscored stage.");
        bool kept = false;
        for (int attempt = 0; attempt < 64 && !kept; attempt++)
        {
            var revised = Scores();
            var copy = JsonSerializer.Deserialize<RotatingPairsSeason>(frozen);
            var command = new PairsCommand { Action = "scores", Date = opening.Date, Scores = [new(original.Number, original.Slot, revised)] };
            try { RotatingPairsOperations.Apply(copy, command, []); }
            catch (AdvancementChange e) when (e.CanKeep)
            {
                copy = JsonSerializer.Deserialize<RotatingPairsSeason>(frozen);
                var future = JsonSerializer.Serialize(copy.Weeks.Where(w => w.PlayoffRoot != null).Select(w => w.Courts));
                command.KeepPublishedPlayoffField = true;
                RotatingPairsOperations.Apply(copy, command, []);
                Check(future == JsonSerializer.Serialize(copy.Weeks.Where(w => w.PlayoffRoot != null).Select(w => w.Courts)) &&
                    copy.Weeks.Single(w => w.Date == opening.Date).Bracket.Any(d => d.FieldRulings.Count > 0),
                    "An authorized field ruling changed a downstream scorecard.");
                kept = true;
            }
            catch (AdvancementChange) { /* A result with an unresolved tie cannot confirm a revised field. */ }
        }
        Check(kept, "Expected a correction with a preview and a retain-field ruling.");
        Check(before == JsonSerializer.Serialize(season.Standings()) && evidence == JsonSerializer.Serialize(regular), "Playoff scores changed regular-season history.");
        Check(season.PlayoffFinishes(gold.Seeds[0]).Count() == 1, "Playoff history is missing.");
        Console.WriteLine("Checked Fall-format tiered playoffs, 28 division placements, shared players and legacy bracket compatibility.");
    }
}
