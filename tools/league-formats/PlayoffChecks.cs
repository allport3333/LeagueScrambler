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
        var formats = season.PlayoffDefaults(opening);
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
        Console.WriteLine("Checked 28 qualifiers, seeded opening courts, shared players, both wildcards, eligible byes, protected advancement and two championships.");
    }
}
