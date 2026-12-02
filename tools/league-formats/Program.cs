using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using static Allport_s_League_Scrambler.Services.LadderCompetition;

static void Require(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
static void Reject<T>(Action work) where T : Exception
{
    try { work(); }
    catch (T) { return; }
    throw new Exception($"Expected {typeof(T).Name}.");
}

Require(new LeagueType().Format == LeagueFormat.TeamPlayAndKingQueen, "Legacy default changed.");
Require((int)LeagueFormat.Casual == 4, "Casual is the fifth format.");
Require((int)LeagueFormat.RotatingPairs == 5, "Rotating Pairs must retain its saved format ID.");
RotatingPairsChecks.Run();
SharedPlayerSchedulingChecks.Run();
EncounterChecks.Run();
PlayoffChecks.Run();
if (args is ["--fall-encounters", var reportDirectory]) await EncounterChecks.VerifyFall(reportDirectory);
var random = new Random(217);
for (var trial = 0; trial < 100; trial++)
{
    var ids = Enumerable.Range(1, 1000).OrderBy(_ => random.Next()).Take(6).ToArray();
    var games = Generate(ids);
    Require(games.Length == 10, "Expected ten games.");
    Require(games.All(game => game.First.Length == 3 && game.Second.Length == 3 &&
        game.First.Concat(game.Second).Order().SequenceEqual(ids.Order())), "Invalid partition.");
    Require(games.Select(game => string.Join(",", game.First)).Distinct().Count() == 10, "Duplicate partition.");
    Require(games.Select(game => string.Join(",", game.First)).SequenceEqual(
        Generate(ids.Reverse().ToArray()).Select(game => string.Join(",", game.First))), "Draw depends on input order.");
    foreach (var player in ids)
    {
        var teammates = games.Select(game => (game.First.Contains(player) ? game.First : game.Second)
            .Where(id => id != player).Order().ToArray()).ToArray();
        Require(teammates.Select(pair => string.Join(",", pair)).Distinct().Count() == 10, "Repeated teammate pair.");
        foreach (var other in ids.Where(id => id != player))
        {
            var together = teammates.Count(pair => pair.Contains(other));
            Require(together == 4 && teammates.Length - together == 6, "Pairing frequency is incorrect.");
        }
    }
}
foreach (var size in new[] {4, 6, 8})
{
    var roster = Enumerable.Range(1,size).ToArray();
    var full = Generate(roster);
    Require(full.Length == UniqueGames(size), "Wrong complete rotation length.");
    for (var count = 1; count <= full.Length; count++)
    {
        var draw = Generate(roster,count);
        Require(draw.Length == count && draw.All(game => game.First.Length == size/2 &&
            game.Second.Length == size/2 && game.First.Concat(game.Second).Order().SequenceEqual(roster)), "Invalid or incomplete court partition.");
        Require(draw.Select(game => string.Join(",",game.First)).Distinct().Count() == count, "Repeated court partition.");
        Require(draw.Select(game => string.Join(",",game.First)).SequenceEqual(Generate(roster.Reverse().ToArray(),count)
            .Select(game => string.Join(",",game.First))), "Short rotation changed with roster input order.");
        int[] Exposure(Game[] games) => roster.SelectMany((id,i) => roster.Skip(i+1).Select(other =>
            games.Count(game => game.First.Contains(id) == game.First.Contains(other)))).ToArray();
        int Variance(int[] exposure) => exposure.Sum(value => value*value);
        Require(Variance(Exposure(draw)) <= Variance(Exposure(full.Take(count).ToArray())), "Rotation is less balanced than naive enumeration.");
        if (count == full.Length) Require(Exposure(draw).Distinct().Count() == 1, "Complete rotation has unequal pairs.");
        var results = ScoreCourt(roster.Select(id => new Slot(id,id)).ToArray(),
            Enumerable.Repeat(new Score(15,11),count).ToArray(), savedGames:draw, gameCount:count);
        Require(results.Sum(row => row.RawPoints) == count*(size/2)*(15+11), "Nonstandard scoring lost points.");
    }
    Reject<ArgumentException>(() => Generate(roster,full.Length+1));
}
Reject<ArgumentException>(() => Generate([1, 2, 3, 4, 5, 5]));
Require(IsFinalScore(new Score(15, 0), 15, 1) && IsFinalScore(new Score(18, 16), 15, 2)
    && !IsFinalScore(new Score(15, 14), 15, 2) && !IsFinalScore(new Score(25, 0), 15, 1), "Scoring boundaries failed.");
var scores = Enumerable.Repeat(new Score(15, 11), 10).ToArray();
var slots = Enumerable.Range(1, 6).Select(id => new Slot(id, id == 1 ? 50 : id, id == 1 ? 3 : 0)).ToArray();
var scored = ScoreCourt(slots, scores);
Require(scored[0] is { RawPoints: 150, AdjustedPoints: 147, UsedSubstitute: true, Wins: 10 }, "Attribution failed.");
Require(scored[1] is { RawPoints: 126, Wins: 4 }, "Team scores were not attributed.");
var persisted = Generate(slots.Select(slot => slot.RegisteredPlayerId).ToArray())
    .Select(game => new Game(game.Second, game.First)).ToArray();
Require(ScoreCourt(slots, scores, savedGames:persisted)[0].RawPoints == 110,
    "Historical scores must use saved teams and sides.");
Reject<ArgumentException>(() => ScoreCourt(slots, scores.Take(9).ToArray()));
Reject<ArgumentException>(() => ScoreCourt(slots, scores.Select((score, i) => i == 3 ? null : score).ToArray()));

for (int courtCount = 1; courtCount <= 5; courtCount++)
for (int exchanges = 1; exchanges <= 2; exchanges++)
{
    var courts = Enumerable.Range(1, courtCount).Select(number => new Court(number,
        Enumerable.Range((number - 1) * 6 + 1, 6).Select(id => new Result(id, id, id, 0, 0)).ToArray())).ToArray();
    var moves = PreviewMovement(courts, exchanges);
    Require(moves.Select(m => m.PlayerId).Distinct().Count() == courtCount * 6, "Player was lost or duplicated.");
    Require(moves.All(m => m.To >= 1 && m.To <= courtCount && Math.Abs(m.To - m.From) <= 1), "Invalid move.");
    Require(moves.GroupBy(m => m.To).All(g => g.Count() == 6), "Capacity was not preserved.");
    Require(moves.Count(m => m.To < m.From) == (courtCount - 1) * exchanges, "Wrong exchange count.");
}

var assignments = Enumerable.Range(1, 24).Chunk(6).ToArray();
for (int week = 1; week <= 8; week++)
{
    var courts = assignments.Select((ids, index) => new Court(index + 1, ScoreCourt(ids.Select((id, slot) =>
        new Slot(id, slot == 0 ? 100 + index : id)).ToArray(), scores))).ToArray();
    var moves = PreviewMovement(courts);
    Require(moves.Where(m => assignments[m.From - 1].First() == m.PlayerId).All(m => m.To == m.From), "Substituted slot moved.");
    assignments = moves.GroupBy(m => m.To).OrderBy(g => g.Key)
        .Select(g => g.Select(m => m.PlayerId).ToArray()).ToArray();
    Require(assignments.Length == 4 && assignments.All(court => court.Length == 6), "Weekly capacity mismatch.");
}

// The primary metric wins even if season standings rank these players in reverse.
var nightlyCourts = Enumerable.Range(1, 4).Select(court => new Court(court,
    Enumerable.Range(1, 6).Select(seat => new Result((court - 1) * 6 + seat, (court - 1) * 6 + seat,
        150 - seat * 10, 0, 0)).ToArray())).ToArray();
var season = Enumerable.Range(1, 24).ToDictionary(id => id, id => new TieBreak(id * 100, null, (id - 1) % 6 + 1));
Require(PreviewMovement(nightlyCourts, tieBreaks:season).Where(move => move.From == 2).Select(move => move.To)
    .SequenceEqual([1,1,2,2,3,3]), "Season points overrode Night Total.");
var flatSeason = season.ToDictionary(entry => entry.Key, entry => entry.Value with { SeasonPoints = 100 });
Require(PreviewMovement(nightlyCourts, tieBreaks:flatSeason).All(move => move.Reason == null), "Distinct nightly results reported a tie.");
var nightTie = new[] { 140,130,130,110,110,90 };
nightlyCourts[1] = new Court(2, nightlyCourts[1].Results.Select((result,index) => result with { RawPoints = nightTie[index] }).ToArray());
flatSeason[9] = flatSeason[9] with { PreviousNight = 120 };
flatSeason[8] = flatSeason[8] with { PreviousNight = 100 };
var tied = PreviewMovement(nightlyCourts, tieBreaks:flatSeason);
Require(tied.Single(move => move.PlayerId == 9) is { To: 1, Reason: "Night Total tied at 130. Previous finalized Night Total used as tiebreaker." },
    "Previous finalized night did not break a promotion tie.");
Require(tied.Single(move => move.PlayerId == 11) is { To: 3, Reason: "Night Total tied at 110. Saved court placement order used as tiebreaker." },
    "Saved placement order did not resolve a relegation tie.");
var restricted = nightlyCourts[1].Results.Select((result,index) => index == 0 || index == 5 ?
    result with { PlayingPlayerId = 100 + index } : result).ToArray();
nightlyCourts[1] = new Court(2, restricted);
tied = PreviewMovement(nightlyCourts, tieBreaks:flatSeason);
Require(tied.Where(move => move.PlayerId is 7 or 12).All(move => move.To == 2 && move.Reason == "Substitute restriction"),
    "Restricted highest or lowest player changed court.");
var metadataSubstitute = nightlyCourts[1].Results.Select((result,index) => index == 0
    ? result with { PlayingPlayerId = result.PlayerId, SubPlaying = true }
    : result with { PlayingPlayerId = result.PlayerId }).ToArray();
nightlyCourts[1] = new Court(2, metadataSubstitute);
Require(PreviewMovement(nightlyCourts, tieBreaks:flatSeason).Single(move => move.PlayerId == 7)
    is { To: 2, Reason: "Substitute restriction" }, "A checkbox substitute moved when restricted.");
Require(PreviewMovement(nightlyCourts, restrictSubstitutes:false, tieBreaks:flatSeason).Single(move => move.PlayerId == 7).To == 1,
    "A checkbox substitute was unable to move when unrestricted.");
nightlyCourts[1] = new Court(2, restricted.Select((result,index) => index == 1 ? result with { PlayingPlayerId = 120 } : result).ToArray());
Reject<InvalidOperationException>(() => PreviewMovement(nightlyCourts, tieBreaks:flatSeason));

var par = Enumerable.Repeat(3, 18).ToArray();
var golf = CasualCompetition.Rank(CasualCompetition.Scoring.DiscGolf, [
    new(101, [..Enumerable.Repeat<int?>(3, 17), 1]),
    new(102, [..Enumerable.Repeat<int?>(3, 17), 3]),
    new(103, [..Enumerable.Repeat<int?>(3, 17), 1]),
    new(104, [..Enumerable.Repeat<int?>(3, 17), null])
], par);
Require(golf.Select(r => r.Place).SequenceEqual(new int?[] {1, 1, 3, null}), "Shared placement or incomplete score failed.");
Require(golf[0].RelativeToPar == -2 && golf[0].Total == 52 && golf[3].Total == null, "Disc golf strokes/par mismatch.");
var scoresOnly = new CasualCompetition.Entry[] { new(1, [0]), new(2, [5]) };
Require(CasualCompetition.Rank(CasualCompetition.Scoring.Lowest, scoresOnly)[0].PlayerId == 1 &&
    CasualCompetition.Rank(CasualCompetition.Scoring.Highest, scoresOnly)[0].PlayerId == 2, "Score direction or valid zero failed.");
Require(CasualCompetition.Rank(CasualCompetition.Scoring.WinsAndLosses, [new(1, [3], 2), new(2, [3], 0)])[0].PlayerId == 2,
    "Wins and losses rank failed.");
Reject<ArgumentException>(() => CasualCompetition.Rank(CasualCompetition.Scoring.DiscGolf, scoresOnly, [3, 3]));
Console.WriteLine("Checked league format IDs, 100 exhaustive court draws, scoring, movement, eight in-memory weeks, and casual rankings.");
