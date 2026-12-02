using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed class RotatingPairsSeason
{
    public sealed record Rules(int Courts = 4, string[] Slots = null, int SeedingWeeks = 4, int Target = 21,
        bool SignIn = false, bool Substitutes = false, string Starts = null, string Ends = null, string Guidelines = null, bool ReportAvailability = false);
    public sealed record Pair(int Id, string Name, int? First, int? Second, bool Active);
    public sealed record Credit([property: Newtonsoft.Json.JsonProperty(Required = Newtonsoft.Json.Required.Always)] int Points, bool? Won);
    public sealed record Game(int? Left, int? Right, string Kind = "Ordinary", Dictionary<int, Credit> Awards = null);
    public sealed record Seat(int PairId, int? First, int? Second, string Division, string Name);
    public sealed record Replacement(int Original, int? Player, int FromGame, int ThroughGame, string Reason, bool Split = false);
    public sealed class Court
    {
        public int Number { get; set; }
        public string Slot { get; set; }
        public Seat[] Seats { get; set; } = [];
        public Game[] Games { get; set; } = new Game[6];
        public List<Replacement> Replacements { get; set; } = [];
        public string SourceSheet { get; set; }
        public bool ScheduleColumn { get; set; }
        public bool HasResults => Games.Any(g => g != null);
        public bool Protected => HasResults || Replacements.Count > 0 || SourceSheet != null;
    }
    public sealed record OutcomeTotal(int Wins, int Losses, string Source);
    public sealed record OfficialTotal(int Points, string Source, OutcomeTotal Outcomes = null);
    public sealed class Week
    {
        public string Date { get; set; }
        public string Purpose { get; set; }
        public string Status { get; set; } = "Draft";
        public int Step { get; set; } = 1;
        public int Target { get; set; }
        public Dictionary<int, OfficialTotal> OfficialPoints { get; set; } = [];
        public List<Court> Courts { get; set; } = [];
        public Dictionary<int, string[]> Availability { get; set; } = [];
        public Dictionary<string, int[]> OpenCourts { get; set; }
    }
    public sealed record DivisionChange(string Effective, int[] Gold, int[] Silver);
    public Rules Settings { get; set; } = new(Slots: ["19:00", "20:30"]);
    public Dictionary<int, int[]> FormerMembers { get; set; } = [];
    public List<Pair> Pairs { get; set; } = [];
    public List<Week> Weeks { get; set; } = [];
    public List<DivisionChange> Divisions { get; set; } = [];
    public Dictionary<string, int[]> RollOffs { get; set; } = [];
    public static readonly string[] Purposes = ["Seeding", "Position", "Split", "Interdivision", "Playoff"];
    public static void Require(bool valid, string message)
    {
        if (!valid) throw new ArgumentException(message);
    }
    public string Division(int pair, string date)
    {
        var change = Divisions.Where(d => string.CompareOrdinal(d.Effective, date) <= 0)
            .OrderByDescending(d => d.Effective).FirstOrDefault();
        return change?.Gold.Contains(pair) == true ? "Gold" : change?.Silver.Contains(pair) == true ? "Silver" : "";
    }
    public sealed record Rotation(int[] Left, int[] Right);
    public static Rotation[] Rotations(int[] ids)
    {
        Require(ids is { Length: 4 } && ids.Distinct().Count() == 4, "A court needs four different pairs.");
        return Enumerable.Range(1, 3).Select(i => new Rotation([ids[0], ids[i]], ids.Skip(1).Where(id => id != ids[i]).ToArray())).ToArray();
    }
    public static void Validate(Game game, int target, int[] ids)
    {
        if (game == null) return;
        Require(game.Kind is "Ordinary" or "Forfeit" or "Award", "Choose a supported result type.");
        Require(!(game.Left < 0 || game.Right < 0 || game.Left > target || game.Right > target), "Scores must be within the court scoring limit.");
        if (game.Kind == "Ordinary")
        {
            Require(game.Awards == null || game.Awards.Count == 0, "Use an awarded result for exceptional credits.");
            if (game.Left.HasValue && game.Right.HasValue)
                Require(Math.Max(game.Left.Value, game.Right.Value) == target && game.Left != game.Right, "One side must reach the target and win.");
        }
        else Require(game.Awards?.Count == 4 && ids.All(id => game.Awards.TryGetValue(id, out var c) && c is { Points: >= 0 } && c.Points <= target),
            "Record the authorized points and result for each of the four pairs.");
    }
    public static Dictionary<int, Credit> Credits(Game game, Rotation rotation)
    {
        if (game == null) return [];
        if (game.Kind != "Ordinary") return game.Awards;
        if (game.Left is not int left || game.Right is not int right) return [];
        return rotation.Left.Concat(rotation.Right).ToDictionary(id => id, id => rotation.Left.Contains(id)
            ? new Credit(left, left > right) : new Credit(right, right > left));
    }
    public sealed record Performance(string Date, int Court, string Slot, int Points, int Wins, int Losses, int Games, int GamePoints, string PointsSource, bool ScheduleColumn, string OutcomeSource = null);
    public sealed record Standing(int Id, string Name, string Division, int Points, int Wins, int Losses, int Games,
        double? Average, double? WinPercent, double? SessionAverage, int? Best, Performance[] History, int Rank = 0, string Tie = null);
    public Standing[] Standings(string through = "9999-12-31", bool seeding = false)
    {
        var history = Pairs.ToDictionary(p => p.Id, p => new List<Performance>());
        foreach (var w in Weeks.Where(w => string.CompareOrdinal(w.Date, through) <= 0 && (!seeding || w.Purpose == "Seeding")).OrderBy(w => w.Date))
        {
            foreach (var c in w.Courts.Where(c => c.Seats.Length == 4 && c.HasResults))
            {
                var rotations = Rotations(c.Seats.Select(s => s.PairId).ToArray());
                foreach (var group in c.Games.SelectMany((g, i) => Credits(g, rotations[i / 2])).GroupBy(x => x.Key))
                {
                    int detailed = group.Sum(x => x.Value.Points);
                    var reference = w.OfficialPoints.GetValueOrDefault(group.Key);
                    history[group.Key].Add(new(w.Date, c.Number, c.Slot, reference?.Points ?? detailed, reference?.Outcomes?.Wins ?? group.Count(x => x.Value.Won == true),
                        reference?.Outcomes?.Losses ?? group.Count(x => x.Value.Won == false), group.Count(), detailed, reference?.Source, c.ScheduleColumn, reference?.Outcomes?.Source));
                }
            }
            foreach (var (pairId, reference) in w.OfficialPoints)
            {
                if (history[pairId].Any(row => row.Date == w.Date)) continue;
                var court = w.Courts.Single(c => c.Seats.Any(seat => seat.PairId == pairId));
                history[pairId].Add(new(w.Date, court.Number, court.Slot, reference.Points, reference.Outcomes?.Wins ?? 0, reference.Outcomes?.Losses ?? 0,
                    0, 0, reference.Source, court.ScheduleColumn, reference.Outcomes?.Source));
            }
        }
        var rows = Pairs.Select(p =>
        {
            var entries = history[p.Id].ToArray();
            int points = entries.Sum(v => v.Points), wins = entries.Sum(v => v.Wins), losses = entries.Sum(v => v.Losses), games = entries.Sum(v => v.Games);
            return new Standing(p.Id, p.Name, Division(p.Id, through), points, wins, losses, games, Ratio(entries.Sum(v => v.GamePoints), games), Ratio(100 * wins, wins + losses),
                Ratio(points, entries.Length), entries.Max(v => (int?)v.Points), entries);
        }).OrderByDescending(r => r.Points).ThenByDescending(r => r.Wins).ThenBy(r => r.Id);
        var ranked = rows.ToArray();
        var incompleteWins = ranked.Where(r => r.History.Any(h => h.PointsSource != null && h.OutcomeSource == null && h.Games < 6)).Select(r => r.Points).ToHashSet();
        var result = new List<Standing>();
        foreach (var group in ranked.GroupBy(r => (r.Points, Wins: incompleteWins.Contains(r.Points) ? (int?)null : r.Wins)))
        {
            var key = group.Key.Points + "/" + group.Key.Wins + "/" + string.Join(",", group.Select(x => x.Id));
            var resolved = group.Key.Wins.HasValue ? RollOffs.GetValueOrDefault(key) : null;
            var rank = result.Count + 1;
            foreach (var row in group.OrderBy(r => resolved == null ? 0 : Array.IndexOf(resolved, r.Id)))
                result.Add(row with { Rank = resolved == null ? rank : result.Count + 1, Tie = group.Key.Wins.HasValue && group.Count() > 1 ? key : null });
        }
        return result.ToArray();
    }
    private static double? Ratio(int n, int d) => d == 0 ? null : (double)n / d;
    public bool Available(Week w, Pair pair, string slot) => pair.Active && pair.First.HasValue && pair.Second.HasValue &&
        (!w.Availability.TryGetValue(pair.Id, out var available) || available.Contains(slot));
    public Court Assignment(Week week, int number, string slot, int[] ids)
    {
        Require(number >= 1 && number <= Settings.Courts && Settings.Slots.Contains(slot), "Choose a configured court and time.");
        Require(week.OpenCourts == null || week.OpenCourts.TryGetValue(slot, out var open) && open.Contains(number),
            "This court is unavailable at that time during the selected week.");
        Require(ids != null && ids.Length <= 4 && ids.Distinct().Count() == ids.Length, "Choose up to four different pairs.");
        var seats = ids.Select(id =>
        {
            var pair = Pairs.Find(p => p.Id == id);
            Require(pair != null && Available(week, pair, slot), "A selected pair is unavailable.");
            return new Seat(id, pair.First, pair.Second, Division(id, week.Date), pair.Name);
        }).ToArray();
        Require(seats.SelectMany(s => new[] { s.First, s.Second }).Distinct().Count() == 2 * seats.Length, "A player cannot occupy two positions on the court.");
        Require(week.Purpose != "Split" || seats.All(s => s.Division != "") && seats.Select(s => s.Division).Distinct().Count() <= 1,
            "Split rounds require four pairs from the same confirmed division.");
        return new Court { Slot = slot, Number = number, Seats = seats };
    }
    public void ValidateBooking(Week week, Court court)
    {
        var other = week.Courts.Where(c => c.Number != court.Number || c.Slot != court.Slot).ToArray();
        Require(!other.SelectMany(c => c.Seats).Select(s => s.PairId).Intersect(court.Seats.Select(s => s.PairId)).Any(), "A pair is already scheduled this week.");
        var members = court.Seats.SelectMany(s => new[] { s.First, s.Second });
        Require(!other.Where(c => c.Slot == court.Slot).SelectMany(BookedPlayers).Intersect(members).Any(),
            "A player is already booked at this time.");
    }
    private static IEnumerable<int?> BookedPlayers(Court court) =>
        court.Seats.SelectMany(s => new[] { s.First, s.Second })
            .Concat(court.Replacements.Where(r => r.Player.HasValue).Select(r => r.Player)).Where(id => id.HasValue);
    public List<Court> Suggest(Week week)
    {
        var planned = new Week { Date = week.Date, Purpose = week.Purpose, Availability = week.Availability, OpenCourts = week.OpenCourts, Courts = [.. week.Courts] };
        var added = new List<Court>();
        var earlier = Weeks.Where(w => string.CompareOrdinal(w.Date, week.Date) < 0 && w.Status is "Published" or "Complete").SelectMany(w => w.Courts).ToArray();
        var ranks = Standings(week.Date).ToDictionary(r => r.Id, r => r.Rank);
        foreach (var slot in Settings.Slots)
            for (int n = 1; n <= Settings.Courts; n++)
            {
                if (week.OpenCourts != null && !(week.OpenCourts.GetValueOrDefault(slot)?.Contains(n) ?? false)) continue;
                if (planned.Courts.Any(c => c.Slot == slot && c.Number == n)) continue;
                var used = planned.Courts.SelectMany(c => c.Seats).Select(s => s.PairId).ToHashSet();
                var booked = planned.Courts.Where(c => c.Slot == slot).SelectMany(BookedPlayers).ToHashSet();
                var candidates = Pairs.Where(p => Available(week, p, slot) && !used.Contains(p.Id) && !booked.Contains(p.First) && !booked.Contains(p.Second));
                foreach (var division in candidates.GroupBy(p => week.Purpose == "Split" ? Division(p.Id, week.Date) : "All"))
                {
                    if (division.Key == "") continue;
                    var chosen = new List<Pair>();
                    while (chosen.Count < 4)
                    {
                        var next = division.Where(p => chosen.All(q => p.First != q.First && p.First != q.Second && p.Second != q.First && p.Second != q.Second))
                            .OrderBy(p => Settings.Slots.Count(t => Available(week, p, t)))
                            .ThenBy(p => week.Purpose == "Position" ? ranks[p.Id] : 0)
                            .ThenBy(p => earlier.Where(c => c.Seats.Any(s => s.PairId == p.Id)).Sum(c => 1 + c.Seats.Count(s => chosen.Any(q => q.Id == s.PairId))))
                            .ThenBy(p => p.Id).FirstOrDefault();
                        if (next == null) break;
                        chosen.Add(next);
                    }
                    if (chosen.Count < 4) continue;
                    var court = Assignment(week, n, slot, chosen.Select(p => p.Id).ToArray());
                    planned.Courts.Add(court);
                    added.Add(court);
                    break;
                }
            }
        return added;
    }
}
