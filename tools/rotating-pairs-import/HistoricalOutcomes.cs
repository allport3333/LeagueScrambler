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

        var finalWeek = season.Weeks.Single(w => w.Date == calendar[10].Date);
        var finalCheckpoint = pairs.ToDictionary(x => x.Key, x => x.Value.Checkpoints.Single(c => c.Week == 10));
        if (finalWeek.OfficialPoints.Count != 0 || finalWeek.Courts.Count != 7)
            throw new InvalidDataException("November 18 must be backed entirely by seven detailed scorecards.");
        var checkpoints = new List<object>();
        foreach (var pair in pairs.Values)
        foreach (var checkpoint in pair.Checkpoints)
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
            var november = raw.History.Single(h => h.Date == finalWeek.Date);
            var wins = raw.Wins + extraWins;
            var losses = raw.Losses + extra - extraWins;
            var official = finalCheckpoint[r.Id];
            return new { pair = pair.Label, pair.Division, officialSeasonPoints = official.Points, calculatedSeasonPoints = r.Points,
                officialSeasonWins = official.Wins, scoredGameWins = raw.Wins, scoreSheetOutcomeOnlyWins = extraWins,
                verifiedGameWins = wins, reconstructedWinsPendingApproval = pendingWins[r.Id], aggregateWinsWithoutGameDetail = 0,
                remainingUnresolvedWins = official.Wins - wins - pendingWins[r.Id],
                verifiedLosses = losses, reconstructedLossesPendingApproval = pendingGames[r.Id] - pendingWins[r.Id], aggregateLosses = 0,
                verifiedScoredGames = raw.Games, outcomeOnlyGames = extra, totalGamesAccountedFor = raw.Games + extra,
                gamesIncludingPending = raw.Games + extra + pendingGames[r.Id],
                week10DetailedWins = november.Wins, week10DetailedLosses = november.Losses, averagePointsPerScoredGame = r.Average };
        });
        File.WriteAllText(Path.Combine(directory, "historical-outcomes.json"), JsonSerializer.Serialize(new { evidence, checkpoints, rows }, json));
    }
}
