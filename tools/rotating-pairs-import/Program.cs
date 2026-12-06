using System.Text.Json;
using Season = Allport_s_League_Scrambler.Services.RotatingPairsSeason;

if (args.FirstOrDefault() is "--court-attendance-preview" or "--court-attendance-apply")
{
    await CourtAttendanceReview.Run(args);
    return;
}

if (args.FirstOrDefault()?.StartsWith("--registration-", StringComparison.Ordinal) == true)
{
    await RegistrationReconciliation.Run(args);
    return;
}

if (args.Length != 1 && !(args.Length is 4 or 5 && args[1] == "--stage-development")) throw new ArgumentException("Pass the directory containing the source transcriptions.");
var directory = Path.GetFullPath(args[0]);
var json = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
T Read<T>(string file) => JsonSerializer.Deserialize<T>(File.ReadAllText(Path.Combine(directory, file)), json)
    ?? throw new InvalidDataException(file);
var pairs = Read<Pair[]>("official-pairs.json").ToDictionary(p => p.Key);
var sheets = Read<Sheet[]>("score-transcription.json").Concat(NovemberScorecards.Read(directory, pairs.Values)).ToArray();
var weeks = Read<CalendarWeek[]>("calendar.json").ToDictionary(w => w.Week);
var schedule = Read<Assignment[]>("published-assignments.json");
var seen = new HashSet<(string, int)>();
var bookings = new HashSet<(string, int)>();
var entrants = new HashSet<(string, int)>();
foreach (var row in schedule)
{
    if (!weeks.Values.Any(w => w.Date == row.Date) || row.Column <= 0 || row.Time != null && !TimeOnly.TryParseExact(row.Time, "HH:mm", out _)
        || row.PairOrder.Length != 4 || !row.PairOrder.All(pairs.ContainsKey) || string.IsNullOrWhiteSpace(row.Source)
        || !bookings.Add((row.Date, row.Column)) || row.PairOrder.Any(id => !entrants.Add((row.Date, id))))
        throw new InvalidDataException("Invalid or duplicated published assignment.");
}

var staged = new Season
{
    Settings = new(Courts: 7, Slots: ["19:00", "20:30"], SeedingWeeks: 4, Target: 21,
        Starts: "2026-09-16", Ends: "2026-12-09"),
    Pairs = pairs.Values.OrderBy(p => p.Key).Select(p => new Season.Pair(p.Key, p.Label, null, null, true)).ToList(),
    Weeks = weeks.Values.OrderBy(w => w.Week).Select(w => new Season.Week
    {
        Date = w.Date, Purpose = w.Purpose, Target = 21, Step = w.Week <= 10 ? 5 : 1,
        Status = w.Week <= 10 ? "Recorded" : w.Week == 11 ? "Published" : "Draft"
    }).ToList()
};
var gold = pairs.Values.Where(p => p.Division == "Gold").Select(p => p.Key).Order().ToArray();
var silver = pairs.Values.Where(p => p.Division == "Silver").Select(p => p.Key).Order().ToArray();
if (gold.Length != 12 || silver.Length != 16) throw new InvalidDataException("Published division sizes disagree.");
staged.Divisions.Add(new(weeks[6].Date, gold, silver));
var reviewed = new HashSet<(string, int)>();
var reviews = new List<object>();
foreach (var sheet in sheets)
{
    if (sheet.Strip < 1 || string.IsNullOrWhiteSpace(sheet.Source) || !seen.Add((sheet.Source, sheet.Strip))
        || !weeks.ContainsKey(sheet.CandidateWeek) || sheet.Scores.Length != 6 || sheet.Scores.Any(s => s.Length != 2)
        || sheet.PairOrder.Any(id => !pairs.ContainsKey(id)))
        throw new InvalidDataException($"Invalid or duplicate source row {sheet.Source}/{sheet.Strip}");
    var rotations = Season.Rotations(sheet.PairOrder);
    var group = sheet.PairOrder.ToHashSet();
    var matches = schedule.Where(a => group.SetEquals(a.PairOrder)).ToArray();
    // Match across the entire season. A schedule column is not a physical court number.
    var match = matches.Length == 1 ? matches[0] : null;
    var supplemental = sheet.DeclaredColumn.HasValue;
    if (supplemental && match != null && (match.Date != NovemberScorecards.ScheduledDate || match.Column != sheet.DeclaredColumn ||
        match.Time != sheet.DeclaredTime))
        throw new InvalidDataException($"Scorecard row {sheet.Strip} conflicts with its unique published assignment.");
    var pairingStatus = match != null ? "Unique four-pair group"
        : matches.Length == 0 ? "No scheduled group" : "Multiple scheduled groups";
    var timeConflict = match?.Time != null && sheet.Time != null && match.Time != sheet.Time;
    var season = new Season();
    var scoringCourt = new Season.Court();
    // Transcription keys identify pairs here. No Player or attendance identities are resolved by this review.
    scoringCourt.Seats = sheet.PairOrder.Select(id => new Season.Seat(id, null, null, "", pairs[id].Label)).ToArray();
    season.Pairs = sheet.PairOrder.Select(id => new Season.Pair(id, pairs[id].Label, null, null, true)).ToList();
    season.Weeks.Add(new() { Date = match?.Date ?? weeks[sheet.CandidateWeek].Date, Courts = [scoringCourt] });
    var rawGames = new Season.Game[6];
    var submitted = match?.Scores;
    if (submitted != null && (submitted.Length != 6 || submitted.Any(g => g.Length != 2)))
        throw new InvalidDataException("The schedule transcription must contain six games with two score cells.");
    bool sameOrder = match != null && (supplemental || match.ScoreOrder.SequenceEqual(sheet.PairOrder));
    // Each source's first game means its own first rotation. Never move a score between rotations
    // based on the order of the independent schedule. Hold differing transcriptions for review.
    if (!sameOrder) submitted = null;
    var approved = new Season.Game?[6];
    var games = sheet.Scores.Select((photograph, index) =>
    {
        var cells = submitted?[index] ?? photograph;
        var rotation = rotations[index / 2];
        var game = new Season.Game(cells[0], cells[1]);
        rawGames[index] = game;
        var status = "Readable";
        try
        {
            Season.Validate(game, 21, sheet.PairOrder);
            if (cells.Any(v => !v.HasValue)) status = "Missing or uncertain cell";
            else
            {
                scoringCourt.Games[index] = game;
                if (sameOrder && cells.SequenceEqual(photograph)) approved[index] = game;
            }
        }
        catch (ArgumentException) { status = "Outside ordinary scoring rules"; }
        var result = Season.Credits(approved[index], rotation);
        return new { winningPairs = result.Where(x => x.Value.Won == true).Select(x => x.Key),
            losingPairs = result.Where(x => x.Value.Won == false).Select(x => x.Key), game = index + 1, rotation = index / 2 + 1, rotation.Left, rotation.Right,
            leftScore = cells[0], rightScore = cells[1], photoLeft = supplemental ? null : photograph[0], photoRight = supplemental ? null : photograph[1], status, verified = approved[index] != null };
    }).ToArray();
    var credits = season.Standings();
    scoringCourt.Games = approved;
    var verified = season.Standings().ToDictionary(row => row.Id);
    if (match != null && reviewed.Add((match.Date, match.Column)))
    {
        var week = staged.Weeks.Single(w => w.Date == match.Date);
        week.Courts.Add(new Season.Court
        {
            Number = match.Column, ScheduleColumn = true, Slot = match.Time ?? "",
            SourceSheet = sheet.Source + "/" + sheet.Strip + (supplemental ? " (printed " + sheet.PrintedDate + ")" : ""), Games = approved,
            Seats = sheet.PairOrder.Select(id => new Season.Seat(id, null, null, staged.Division(id, match.Date), pairs[id].Label)).ToArray()
        });
    }
    // Raw points are diagnostic only. Invalid game outcomes never count as verified wins.
    scoringCourt.Games = rawGames;
    var rawPoints = season.Standings().ToDictionary(s => s.Id, s => s.Points);
    reviews.Add(new { sheet.Source, sheet.Strip, sheet.CandidateWeek, sheet.PrintedDate, sheet.Time, sheet.CourtMark,
        sheet.PairOrder, sheet.Note, supplemental, pairingStatus, timeConflict, match, candidates = matches.Select(a => new { a.Date, a.Column }),
        proposedDateCorrection = match != null && sheet.PrintedDate != null && sheet.PrintedDate != match.Date,
        scoreOrderConflict = !sameOrder, orderDiffers = match != null && !match.PairOrder.SequenceEqual(sheet.PairOrder),
        games, credits = credits.Select(s => new { rawPoints = rawPoints[s.Id], s.Id, s.Points, s.Wins, s.Losses, s.Games, s.Average, stagedPoints = verified[s.Id].Points, stagedGames = verified[s.Id].Games, stagedWins = verified[s.Id].Wins, stagedLosses = verified[s.Id].Losses }) });
}
var output = Path.Combine(directory, "court-review.json");
File.WriteAllText(output, JsonSerializer.Serialize(reviews, json));
Console.WriteLine($"Reviewed {reviews.Count} court sheets using the Workspace scoring service. Output: {output}");

if (reviews.Count == 70 && reviewed.Count == 70)
{
    foreach (var assignment in schedule.Where(a => !reviewed.Contains((a.Date, a.Column))))
    {
        var week = staged.Weeks.Single(w => w.Date == assignment.Date);
        if (string.CompareOrdinal(week.Date, weeks[10].Date) <= 0) throw new InvalidDataException("Missing source court in the ten scored weeks.");
        week.Courts.Add(new Season.Court
        {
            Number = assignment.Column, Slot = assignment.Time ?? "", ScheduleColumn = true,
            Seats = assignment.PairOrder.Select(id => new Season.Seat(id, null, null, staged.Division(id, week.Date), pairs[id].Label)).ToArray()
        });
    }
    var details = staged.Standings();
    foreach (var week in weeks.Values.Where(w => w.Week <= 10))
    {
        var target = staged.Weeks.Single(w => w.Date == week.Date);
        foreach (var pair in pairs.Values)
        {
            var row = details.Single(d => d.Id == pair.Key).History.SingleOrDefault(h => h.Date == week.Date);
            var official = pair.WeeklyPoints[week.Week - 1];
            if (week.Week == 10 && (row?.Games != 6 || row.Points != official))
                throw new InvalidDataException($"November 18 detail for {pair.Label}: {row?.Points} points in {row?.Games} games, expected {official} in six.");
            if (row == null || row.Games != 6 || row.Points != official)
                target.OfficialPoints.Add(pair.Key, new(official, "RotatingPairsOfficialPoints.csv/week" + week.Week));
        }
    }
    HistoricalOutcomes.Reconcile(directory, staged, sheets, schedule, pairs, weeks, json);
    foreach (var row in staged.Standings())
    {
        var expected = pairs[row.Id].WeeklyPoints;
        if (row.Points != expected.Sum() || row.History.Length != 10 || !row.History.Select(h => h.Points).SequenceEqual(expected))
            throw new InvalidDataException("Weekly totals diverged from published points for " + row.Name);
    }
    File.WriteAllText(Path.Combine(directory, "development-season.json"), JsonSerializer.Serialize(staged));
    if (args.Length >= 4) await DevelopmentStage.Save(directory, staged, args[2], int.Parse(args[3]), args.ElementAtOrDefault(4));
}
else if (args.Length >= 4)
{
    throw new InvalidDataException("Every detailed source needs a unique, independently matched schedule assignment.");
}

record Sheet(string Source, int Strip, int CandidateWeek, string? PrintedDate, string? Time, int? CourtMark,
    int[] PairOrder, int?[][] Scores, string? Note, int? DeclaredColumn = null, string? DeclaredTime = null);
record Pair(int Key, string Label, string Division, int[] WeeklyPoints, Checkpoint[] Checkpoints);
record Checkpoint(int Week, int Points, int Wins, string Source);
record CalendarWeek(int Week, string Date, string Purpose);
record Assignment(string Source, string Date, string? Time, int Column, int[] PairOrder, int[] ScoreOrder, int?[][]? Scores);
