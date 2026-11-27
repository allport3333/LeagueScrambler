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
    Reject<InvalidOperationException>(() => PreviewMovement(courts));
    var moves = PreviewMovement(courts, manualRanks: Enumerable.Range(1, 24).ToDictionary(id => id));
    Require(moves.Where(m => assignments[m.From - 1].First() == m.PlayerId).All(m => m.To == m.From), "Substituted slot moved.");
    assignments = moves.GroupBy(m => m.To).OrderBy(g => g.Key)
        .Select(g => g.Select(m => m.PlayerId).ToArray()).ToArray();
    Require(assignments.Length == 4 && assignments.All(court => court.Length == 6), "Weekly capacity mismatch.");
}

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
Console.WriteLine("Checked five format IDs, 100 exhaustive court draws, scoring, movement, eight in-memory weeks, and casual rankings.");
