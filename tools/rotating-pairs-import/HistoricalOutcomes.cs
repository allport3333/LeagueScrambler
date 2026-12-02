using System.Text.Json;
using Season = Allport_s_League_Scrambler.Services.RotatingPairsSeason;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

internal static class HistoricalOutcomes
{
    internal sealed record Evidence(int Week, string Date, int Column, int Game, string Sheet, int Strip,
        int?[] Transcript, int?[] Photo, string? SourceNote, string Classification, string Approval,
        int? ProposedLeft, int? ProposedRight, int[] LeftPairs, int[] RightPairs, int[]? OutcomeOnSheet,
        int Solutions, IReadOnlyDictionary<int, int> OfficialPointsStillToExplain);

    // Enumerate ordinary scores only for the unreadable games. All other raw scores stay fixed.
    // Each candidate must explain the published points of all four pairs simultaneously.
    internal static List<Game[]> Solutions(int target, int[] seats, Game?[] known, Dictionary<int, int> official)
    {
        var rotations = Rotations(seats);
        var remaining = new Dictionary<int, int>(official);
        var holes = Enumerable.Range(0, known.Length).Where(i => known[i] == null).ToArray();
        for (var i = 0; i < known.Length; ++i)
            foreach (var (id, credit) in Credits(known[i], rotations[i / 2])) remaining[id] -= credit.Points;
        var results = new List<Game[]>();
        if (holes.Length > 2) return results; // More unknowns require a separate review.
        var trial = new Game[holes.Length];
        void Search(int depth)
        {
            if (depth == holes.Length)
            {
                if (remaining.Values.All(p => p == 0)) results.Add(trial.ToArray());
                return;
            }
            foreach (var loser in Enumerable.Range(0, target))
            foreach (var game in new[] { new Game(target, loser), new Game(loser, target) })
            {
                Validate(game, target, seats);
                var credits = Credits(game, rotations[holes[depth] / 2]);
                if (credits.Any(c => remaining[c.Key] < c.Value.Points)) continue;
                foreach (var (id, credit) in credits) remaining[id] -= credit.Points;
                trial[depth] = game;
                Search(depth + 1);
                foreach (var (id, credit) in credits) remaining[id] += credit.Points;
            }
        }
        Search(0);
        return results;
    }

    // For two games per rotation a side that wins k times scores between k*target
    // and 2*target-(2-k). Every integer between those bounds is attainable.
    // Pair totals also fix the difference of the opposing sides' two-game sums.
    internal static bool FeasibleCourt(int[] ids, Dictionary<int, int> wins, Dictionary<int, int> points, int target)
    {
        var rotations = Rotations(ids);
        for (var one = 0; one <= 2; one++)
        for (var two = 0; two <= 2; two++)
        {
            int[] leftWins = [one, two, wins[ids[0]] - one - two];
            if (leftWins[2] is < 0 or > 2 || ids.Any(id => rotations.Select((r, i) =>
                r.Left.Contains(id) ? leftWins[i] : 2 - leftWins[i]).Sum() != wins[id])) continue;
            int minimum = 0, maximum = 0;
            bool valid = true;
            for (var i = 0; i < rotations.Length; i++)
            {
                var r = rotations[i];
                var difference = r.Left.Sum(id => points[id]) - r.Right.Sum(id => points[id]);
                if (difference % 2 != 0) { valid = false; break; }
                var k = leftWins[i];
                var low = Math.Max(k * target, (2-k) * target + difference / 2);
                var high = Math.Min(2 * target - (2-k), 2 * target - k + difference / 2);
                if (low > high) { valid = false; break; }
                minimum += low;
                maximum += high;
            }
            if (valid && points[ids[0]] >= minimum && points[ids[0]] <= maximum) return true;
        }
        return false;
    }

    internal static void Reconcile(string directory, Season season, Sheet[] sheets, Assignment[] assignments,
        Dictionary<int, global::Pair> pairs, Dictionary<int, CalendarWeek> calendar, JsonSerializerOptions json)
    {
        var detailed = season.Standings().ToDictionary(r => r.Id);
        var evidence = new List<Evidence>();
        var pendingWins = pairs.Keys.ToDictionary(id => id, _ => 0);
        var outcomeWins = new Dictionary<(int Week, int Id), int>();
        var outcomeGames = new Dictionary<(int Week, int Id), int>();
        var pendingGames = pairs.Keys.ToDictionary(id => id, _ => 0);
        foreach (var sheet in sheets)
        {
            var assignment = assignments.Single(a => a.PairOrder.ToHashSet().SetEquals(sheet.PairOrder));
            var week = calendar.Values.Single(w => w.Date == assignment.Date);
            var court = season.Weeks.Single(w => w.Date == week.Date).Courts.Single(c => c.Number == assignment.Column);
            var holes = Enumerable.Range(0, 6).Where(i => court.Games[i] == null).ToArray();
            if (holes.Length == 0) continue;
            if (!sheet.PairOrder.SequenceEqual(assignment.ScoreOrder) || assignment.Scores == null)
                throw new InvalidDataException("Score order or source unavailable for " + court.SourceSheet);
            var official = sheet.PairOrder.ToDictionary(id => id, id => pairs[id].WeeklyPoints[week.Week - 1]);
            var residual = official.ToDictionary(x => x.Key, x => x.Value -
                (detailed[x.Key].History.SingleOrDefault(h => h.Date == week.Date)?.GamePoints ?? 0));
            var target = season.Weeks.Single(w => w.Date == week.Date).Target;
            var solutions = Solutions(target, sheet.PairOrder, court.Games, official);
            var rotations = Rotations(sheet.PairOrder);
            foreach (var (index, hole) in holes.Select((index, hole) => (index, hole)))
            {
                var candidates = solutions.Select(s => s[hole]).Distinct().ToArray();
                var unique = candidates.Length == 1 ? candidates[0] : null;
                var photo = sheet.Scores[index];
                var raw = assignment.Scores[index];
                var rotation = rotations[index / 2];
                // A legible target on one side establishes the winner of an ordinary completed sheet game
                // even when two readings of the other side's losing score are possible.
                int[]? winners = photo[0] == target && raw[0] == target && photo[1] == null && raw[1] < target ? rotation.Left :
                    photo[1] == target && raw[1] == target && photo[0] == null && raw[0] < target ? rotation.Right : null;
                var proposed = Credits(unique, rotation);
                if (winners != null && proposed.Count > 0 && proposed.Any(x => winners.Contains(x.Key) != x.Value.Won))
                    throw new InvalidDataException("Photo outcome conflicts with official points.");
                foreach (var id in sheet.PairOrder)
                {
                    var key = (week.Week, id);
                    if (winners != null)
                    {
                        outcomeGames[key] = outcomeGames.GetValueOrDefault(key) + 1;
                        outcomeWins[key] = outcomeWins.GetValueOrDefault(key) + (winners.Contains(id) ? 1 : 0);
                    }
                    else if (unique != null)
                    {
                        pendingGames[id]++;
                        if (proposed[id].Won == true) pendingWins[id]++;
                    }
                }
                evidence.Add(new(week.Week, week.Date, court.Number, index + 1, sheet.Source, sheet.Strip,
                    raw, photo, sheet.Note, unique != null ? "Uniquely Reconstructed From Official Totals" : "Ambiguous, Needs Review",
                    "Pending organizer approval", unique?.Left, unique?.Right, rotation.Left, rotation.Right, winners,
                    solutions.Count, residual));
            }
        }
        foreach (var (key, additional) in outcomeGames)
        {
            var week = season.Weeks.Single(w => w.Date == calendar[key.Week].Date);
            var detail = detailed[key.Id].History.Single(h => h.Date == week.Date);
            if (detail.Games + additional != 6) continue;
            var reference = week.OfficialPoints[key.Id];
            var wins = detail.Wins + outcomeWins[key];
            week.OfficialPoints[key.Id] = reference with { Outcomes = new(wins, 6 - wins, "Score sheet " +
                week.Courts.Single(c => c.Seats.Any(s => s.PairId == key.Id)).SourceSheet + "; losing score under review") };
        }

        // Use the independently published Week 6 and Week 10 checkpoints. Try either winner for
        // every unresolved photographed outcome after Week 6, without using its proposed score.
        var finalWeek = season.Weeks.Single(w => w.Date == calendar[10].Date);
        var finalCheckpoint = pairs.ToDictionary(x => x.Key, x => x.Value.Checkpoints.Single(c => c.Week == 10));
        var earlier = pairs.ToDictionary(x => x.Key, x => x.Value.Checkpoints.Single(c => c.Week == 6));
        var tail = evidence.Where(g => g.Week > 6 && g.OutcomeOnSheet == null).ToArray();
        if (tail.Length > 12) throw new InvalidDataException("Too many open outcomes for bounded checkpoint verification.");
        int capacity = finalWeek.Courts.Count * 6 * 2;
        if (finalCheckpoint.Values.Sum(c => c.Wins) != capacity * 10 || earlier.Values.Sum(c => c.Wins) != capacity * 6 ||
            finalWeek.Courts.SelectMany(c => c.Seats).Select(s => s.PairId).Distinct().Count() != pairs.Count)
            throw new InvalidDataException("Full scheduled pair-level participation cannot be established from the win checkpoints.");
        var baseline = pairs.Keys.ToDictionary(id => id, id => finalCheckpoint[id].Wins - earlier[id].Wins -
            detailed[id].History.Where(h => string.CompareOrdinal(h.Date, calendar[6].Date) > 0).Sum(h => h.Wins) -
            outcomeWins.Where(x => x.Key.Id == id && x.Key.Week > 6).Sum(x => x.Value));
        var possibilities = pairs.Keys.ToDictionary(id => id, _ => new SortedSet<int>());
        var weekPoints = finalWeek.OfficialPoints.ToDictionary(x => x.Key, x => x.Value.Points);
        var feasible = 0;
        for (var mask = 0; mask < (1 << tail.Length); mask++)
        {
            var residual = new Dictionary<int, int>(baseline);
            for (var i = 0; i < tail.Length; ++i)
                foreach (var id in (mask & (1 << i)) != 0 ? tail[i].LeftPairs : tail[i].RightPairs) residual[id]--;
            // Test existence without materializing any Week 10 games or individual appearances.
            if (finalWeek.Courts.Any(c => !FeasibleCourt(c.Seats.Select(s => s.PairId).ToArray(),
                residual, weekPoints, finalWeek.Target))) continue;
            feasible++;
            foreach (var (id, wins) in residual) possibilities[id].Add(wins);
        }
        if (feasible == 0) throw new InvalidDataException("The Week 10 totals contradict the schedule or win checkpoints.");
        foreach (var (id, options) in possibilities.Where(x => x.Value.Count == 1))
        {
            var wins = options.Single();
            finalWeek.OfficialPoints[id] = finalWeek.OfficialPoints[id] with { Outcomes = new(wins, 6 - wins,
                $"Official wins {earlier[id].Source} through week 6 and {finalCheckpoint[id].Source} through week 10; photographed weeks 7–9 and published court capacities") };
        }
        var checkpoints = new List<object>();
        foreach (var pair in pairs.Values)
        foreach (var checkpoint in pair.Checkpoints.Where(c => c.Week <= 9))
        {
            var date = calendar[checkpoint.Week].Date;
            var verified = detailed[pair.Key].History.Where(h => string.CompareOrdinal(h.Date, date) <= 0).Sum(h => h.Wins);
            var pending = 0;
            foreach (var g in evidence.Where(g => g.Week <= checkpoint.Week))
            {
                if (g.OutcomeOnSheet != null) verified += g.OutcomeOnSheet.Contains(pair.Key) ? 1 : 0;
                else if (g.ProposedLeft.HasValue && g.ProposedRight.HasValue &&
                    Credits(new Game(g.ProposedLeft, g.ProposedRight), new Rotation(g.LeftPairs, g.RightPairs))
                    .GetValueOrDefault(pair.Key)?.Won == true) pending++;
            }
            checkpoints.Add(new { pair = pair.Label, checkpoint.Week, checkpoint.Source, official = checkpoint.Wins,
                verified, pending, differenceIncludingPending = verified + pending - checkpoint.Wins });
        }
        var rows = season.Standings().Select(r =>
        {
            var pair = pairs[r.Id];
            var raw = detailed[r.Id];
            var extra = outcomeGames.Where(x => x.Key.Id == r.Id).Sum(x => x.Value);
            var extraWins = outcomeWins.Where(x => x.Key.Id == r.Id).Sum(x => x.Value);
            var aggregate = finalWeek.OfficialPoints[r.Id].Outcomes;
            var wins = raw.Wins + extraWins;
            var losses = raw.Losses + extra - extraWins;
            var official = finalCheckpoint[r.Id];
            return new { pair = pair.Label, pair.Division, officialSeasonPoints = official.Points, calculatedSeasonPoints = r.Points,
                officialSeasonWins = official.Wins, scoredGameWins = raw.Wins, scoreSheetOutcomeOnlyWins = extraWins,
                verifiedGameWins = wins, reconstructedWinsPendingApproval = pendingWins[r.Id], aggregateWinsWithoutGameDetail = aggregate?.Wins,
                remainingUnresolvedWins = official.Wins - wins - pendingWins[r.Id] - (aggregate?.Wins ?? 0),
                verifiedLosses = losses, reconstructedLossesPendingApproval = pendingGames[r.Id] - pendingWins[r.Id], aggregateLosses = aggregate?.Losses,
                verifiedScoredGames = raw.Games, outcomeOnlyGames = extra, totalGamesAccountedFor = raw.Games + extra + (aggregate?.Wins + aggregate?.Losses ?? 0),
                gamesIncludingPending = raw.Games + extra + pendingGames[r.Id] + (aggregate?.Wins + aggregate?.Losses ?? 0),
                week10CandidateWins = possibilities[r.Id], officialThroughWeek6 = earlier[r.Id].Wins };
        });
        File.WriteAllText(Path.Combine(directory, "historical-outcomes.json"), JsonSerializer.Serialize(new { evidence, feasible, checkpoints, rows }, json));
    }
}
