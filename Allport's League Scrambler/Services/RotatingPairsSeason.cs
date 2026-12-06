using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    public sealed record Rules(int Courts = 4, string[] Slots = null, int SeedingWeeks = 4, int Target = 21,
        bool SignIn = false, bool Substitutes = false, string Starts = null, string Ends = null, string Guidelines = null, bool ReportAvailability = false, int? SessionMinutes = null);
    public sealed record Pair(int Id, string Name, int? First, int? Second, bool Active);
    internal int[] PlayerPairs(int[] players) => Pairs.Where(pair => pair.Active &&
        (pair.First.HasValue && players.Contains(pair.First.Value) || pair.Second.HasValue && players.Contains(pair.Second.Value)))
        .Select(pair => pair.Id).ToArray();
    public sealed record Credit([property: Newtonsoft.Json.JsonProperty(Required = Newtonsoft.Json.Required.Always)] int Points, bool? Won);
    public sealed record Game(int? Left, int? Right, string Kind = "Ordinary", Dictionary<int, Credit> Awards = null);
    public sealed record Seat(int PairId, int? First, int? Second, string Division, string Name);
    public sealed record SourceMembers(string FirstName, string SecondName, int? First, int? Second);
    public Dictionary<int, SourceMembers> ImportedRoster { get; set; } = [];
    public (int? First, int? Second) ScheduledMembers(Court court, Seat seat, bool includeAttendanceReview = true)
    {
        var source = court.SourceSheet != null ? ImportedRoster.GetValueOrDefault(seat.PairId) : null;
        int? Reviewed(string position)
        {
            var key = seat.PairId + "/" + position;
            return includeAttendanceReview && court.UnlinkedAttendance?.ContainsKey(key) == true
                ? court.AttendanceMembers?.GetValueOrDefault(key) : null;
        }
        return (seat.First ?? source?.First ?? Reviewed("first"), seat.Second ?? source?.Second ?? Reviewed("second"));
    }
    public sealed record Replacement(int Original, int? Player, int FromGame, int ThroughGame, string Reason, bool Split = false);
    public sealed class Court
    {
        public int Number { get; set; }
        public string Slot { get; set; }
        public Seat[] Seats { get; set; } = [];
        public int[] DraftPositions { get; set; }
        public Game[] Games { get; set; } = new Game[6];
        // No entry on an imported sheet means attendance was never verified.
        public Dictionary<int, int[]> MissedGames { get; set; } = [];
        // Imported sheets can have a named seat whose Player identity is still unresolved.
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string,int[]> UnlinkedAttendance { get; set; }
        // A scored seat without a saved Player ID can be identified when its attendance is reviewed.
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string,int> AttendanceMembers { get; set; }
        public List<Replacement> Replacements { get; set; } = [];
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public int? PlayoffStage { get; set; }
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public int? PlayoffTier { get; set; }
        public string SourceSheet { get; set; }
        public bool ScheduleColumn { get; set; }
        // Missing on older revisions. Only a proven automatic draft assignment may be regrouped.
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public bool? Generated { get; set; }
        public bool HasResults => Games.Any(g => g != null);
        public bool Protected => HasResults || MissedGames.Count > 0 || UnlinkedAttendance?.Count > 0 || Replacements.Count > 0 || SourceSheet != null;
    }
    public sealed record OutcomeTotal(int Wins, int Losses, string Source);
    public sealed record OfficialTotal(int Points, string Source, OutcomeTotal Outcomes = null);
    public sealed class Week
    {
        public string Date { get; set; }
        public string Purpose { get; set; }
        public string Status { get; set; } = "Draft";
        public int Step { get; set; } = 1;
        public int SchedulingStep { get; set; } = 1;
        // Older drafts recover their publication status from the immutable revision history.
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public bool? PreviouslyPublished { get; set; }
        public int Target { get; set; }
        public int? SessionMinutes { get; set; }
        public Dictionary<int, OfficialTotal> OfficialPoints { get; set; } = [];
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public PlayoffDivision[] Bracket { get; set; }
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string,int[]> PlayoffSeeds { get; set; }
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public PlayoffStandingsSnapshot PlayoffStandings { get; set; }
        [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        public string PlayoffRoot { get; set; }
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
    public string[] CompletedSeedingDates() => Weeks.Where(w => w.Purpose == "Seeding" &&
        (w.Status == "Complete" || HasRecordedWeekResults(w))).Select(w => w.Date).Distinct().Order().ToArray();

    private static bool HasRecordedWeekResults(Week week)
    {
        if (week.Status != "Recorded" || week.Courts.Count == 0) return false;
        var scheduled = new HashSet<int>();
        foreach (var court in week.Courts)
        {
            if (court.Seats.Length != 4 || !court.Seats.All(s => scheduled.Add(s.PairId))) return false;
            if (!string.IsNullOrWhiteSpace(court.SourceSheet) && court.Games is { Length: 6 } &&
                court.Games.All(RotatingPairsOperations.Complete)) continue;
            if (!court.Seats.All(s => week.OfficialPoints.TryGetValue(s.PairId, out var total) &&
                !string.IsNullOrWhiteSpace(total.Source))) return false;
        }
        return true;
    }

    public string Division(int pair, string date)
    {
        var change = Divisions.Where(d => string.CompareOrdinal(d.Effective, date) <= 0)
            .OrderByDescending(d => d.Effective).FirstOrDefault();
        bool gold = change?.Gold.Contains(pair) == true, silver = change?.Silver.Contains(pair) == true;
        return gold == silver ? "" : gold ? "Gold" : "Silver";
    }
    public bool DivisionCourts(string purpose, string date) => purpose is "Split" or "Position" ||
        purpose != "Interdivision" && Divisions.Any(d => string.CompareOrdinal(d.Effective,date) <= 0);

    internal void ValidateCourtDivision(string purpose, string date, int number, IEnumerable<int> ids)
    {
        if (!DivisionCourts(purpose,date)) return;
        var divisions = ids.Select(id => Division(id,date)).Distinct().ToArray();
        Require(!divisions.Contains(""), $"Court {number} has a pair without a confirmed division for {date}. Review division memberships.");
        Require(divisions.Length <= 1, $"Court {number} mixes Gold and Silver. Choose pairs from one division or select an Interdivision round.");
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
        double? Average, double? WinPercent, double? SessionAverage, int? Best, Performance[] History, int Rank = 0, string Tie = null, int? DivisionRank = null);
    public Standing[] Standings(string through = "9999-12-31", bool seeding = false)
    {
        var history = Pairs.ToDictionary(p => p.Id, p => new List<Performance>());
        foreach (var w in Weeks.Where(w => w.Purpose != "Playoff" && string.CompareOrdinal(w.Date, through) <= 0 && (!seeding || w.Purpose == "Seeding")).OrderBy(w => w.Date))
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
        var divisionRanks = new Dictionary<int, int>();
        foreach (var division in result.Where(row => row.Division != "").GroupBy(row => row.Division))
        {
            int place = 1;
            foreach (var tie in division.GroupBy(row => row.Rank))
            {
                foreach (var row in tie) divisionRanks[row.Id] = place;
                place += tie.Count();
            }
        }
        return result.Select(row => row with { DivisionRank = divisionRanks.TryGetValue(row.Id, out var place) ? place : null }).ToArray();
    }
    private static double? Ratio(int n, int d) => d == 0 ? null : (double)n / d;
    private bool ScheduledSlot(Week w,string slot) => Settings.Slots.Contains(slot) ||
        PlayoffOwner(w)?.Bracket.Any(d=>d.Format.Rounds.Any(r=>r.Date==w.Date && r.Slots.Contains(slot)))==true;
    public bool Available(Week w, Pair pair, string slot) => pair.Active && ScheduledSlot(w,slot) &&
        (!w.Availability.TryGetValue(pair.Id, out var available) || available.Contains(slot));
    private Pair SchedulingRoster(Pair pair)
    {
        if (pair.First.HasValue && pair.Second.HasValue || !ImportedRoster.TryGetValue(pair.Id,out var source)) return pair;
        return pair with {First=pair.First ?? source.First, Second=pair.Second ?? source.Second};
    }
    public bool FitsAvailability(Week w, Court court) => court.Seats.All(seat =>
        Pairs.Find(p => p.Id == seat.PairId) is { } pair && Available(w, pair, court.Slot));
    public Court Assignment(Week week, int number, string slot, int[] ids, int? playoffStage=null)
    {
        Require(number >= 1 && number <= Settings.Courts && ScheduledSlot(week,slot), "Choose a configured court and time.");
        Require(week.OpenCourts == null || !Settings.Slots.Contains(slot) && !week.OpenCourts.ContainsKey(slot) || week.OpenCourts.TryGetValue(slot, out var open) && open.Contains(number),
            "This court is unavailable at that time during the selected week.");
        Require(ids != null && ids.Length <= 4, "Choose up to four different pairs.");
        var positions = ids.Contains(0) ? ids.ToArray() : null;
        ids = ids.Where(id => id != 0).ToArray();
        Require(ids.Distinct().Count() == ids.Length, "A pair cannot fill two positions.");
        var seats = ids.Select(id =>
        {
            var pair = Pairs.Find(p => p.Id == id);
            Require(pair != null, "Choose an existing permanent pair.");
            Require(Available(week, pair, slot), $"{pair.Name} is unavailable at {slot}.");
            pair = SchedulingRoster(pair);
            var division=playoffStage.HasValue ? PlayoffOwner(week)?.Bracket.SingleOrDefault(d=>d.Format.Seeds.Contains(id))?.Format.Division : Division(id,week.Date);
            Require(!playoffStage.HasValue || division!=null,"The pair does not belong to this playoff field.");
            return new Seat(id, pair.First, pair.Second, division, pair.Name);
        }).ToArray();
        if (playoffStage.HasValue)
            Require(seats.Select(s => s.Division).Distinct().Count() <= 1, $"Court {number} mixes Gold and Silver.");
        else ValidateCourtDivision(week.Purpose, week.Date, number, ids);
        var court = new Court { Slot = slot, Number = number, Seats = seats, DraftPositions = positions, PlayoffStage = playoffStage };
        ValidateCourtPlayers(week, court);
        return court;
    }
    private void ValidateCourtPlayers(Week week, Court court)
    {
        var collision = PlayerBookings(court, includeReplacements:false).GroupBy(member => member.Id).FirstOrDefault(group => group.Count() > 1);
        if (collision != null)
            throw new PlayerBookingConflict(collision.Key,collision.First().Name,collision.Last().Name,week.Date,court.Slot,court.Number,court.Number,court.Slot);
    }
    public void ValidateBooking(Week week, Court court)
    {
        var other = week.Courts.Where(c => c.Number != court.Number || c.Slot != court.Slot);
        Require(!other.Where(c=>court.PlayoffStage==null || c.PlayoffStage==null || c.PlayoffStage==court.PlayoffStage ||
                Overlaps(week,court.Slot,week,c.Slot)).SelectMany(c => c.Seats).Select(s => s.PairId).Intersect(court.Seats.Select(s => s.PairId)).Any(), "A pair is already scheduled this week.");
        ValidateCourtPlayers(week, court);
        var booked = PlayerBookings(court).ToArray();
        foreach (var (date, concurrent) in OverlappingCourts(week, court.Slot))
        {
            if (date == week.Date && concurrent.Number == court.Number && concurrent.Slot == court.Slot) continue;
            Require(!court.Seats.Select(s=>s.PairId).Intersect(concurrent.Seats.Select(s=>s.PairId)).Any(),
                "A permanent pair is booked in overlapping sessions.");
            foreach (var previous in PlayerBookings(concurrent))
            {
                var match = booked.FirstOrDefault(entry => entry.Id == previous.Id);
                if (match.Name != null)
                    throw new PlayerBookingConflict(previous.Id, previous.Name, match.Name, date, concurrent.Slot, concurrent.Number, court.Number, court.Slot);
            }
            Require(court.ScheduleColumn || concurrent.ScheduleColumn || concurrent.Number != court.Number, $"Court {court.Number} has overlapping playing times.");
        }
    }
    public int Duration(Week week) => week.SessionMinutes ?? Settings.SessionMinutes ?? 90;
    public bool Overlaps(Week first, string slot, Week second, string otherSlot)
    {
        if (!DateTime.TryParseExact(first.Date + " " + slot, "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var a) ||
            !DateTime.TryParseExact(second.Date + " " + otherSlot, "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var b))
            return first.Date == second.Date;
        return a < b.AddMinutes(Duration(second)) && b < a.AddMinutes(Duration(first));
    }
    public IEnumerable<(string Date, Court Court)> OverlappingCourts(Week week, string slot) =>
        Weeks.Where(w => w.Date != week.Date && w.Status != "Cancelled").Append(week)
            .SelectMany(w => w.Courts.Where(c => Overlaps(week, slot, w, c.Slot)).Select(c => (w.Date, c)));
    private IEnumerable<(int Id, string Name)> PlayerBookings(Court court, bool includeReplacements=true)
    {
        foreach (var seat in court.Seats)
        {
            var m = ScheduledMembers(court, seat);
            if (!court.Protected && Pairs.Find(p=>p.Id==seat.PairId) is {} current)
            {
                var roster = SchedulingRoster(current);
                m = (roster.First,roster.Second);
            }
            foreach (int id in new[] {m.First, m.Second}.OfType<int>()) yield return (id, seat.Name);
            if (!includeReplacements) continue;
            foreach (var sub in court.Replacements.Where(r => r.Player.HasValue && (r.Original == m.First || r.Original == m.Second)))
                yield return (sub.Player.Value, seat.Name);
        }
    }
    public sealed class PlayerBookingConflict(int player, string existing, string proposed, string date, string slot, int court, int nextCourt, string nextSlot)
        : ArgumentException($"Player #{player} is already booked with {existing} on {date}, court {court} at {slot}. Cannot assign {proposed} to court {nextCourt} at {nextSlot}.")
    {
        public int PlayerId => player;
        public string Describe(string name) => $"{name} is already scheduled at {slot} with {existing} ({date}, court {court}). " +
            $"{proposed} on court {nextCourt} at {nextSlot} needs a nonoverlapping time.";
    }
    private List<Court> BuildCandidate(Week week, RotatingPairsEncounters history, Dictionary<int,int> ranks,
        Dictionary<int,int> tieOrder, string[] openSlots, HashSet<int> sharedMembers = null)
    {
        var planned = new Week { Date = week.Date, Purpose = week.Purpose, Availability = week.Availability, OpenCourts = week.OpenCourts, SessionMinutes = Duration(week), Courts = [.. week.Courts] };
        var added = new List<Court>();
        var roster = Pairs.Where(p=>p.Active).Select(SchedulingRoster).ToArray();
        bool separate = DivisionCourts(week.Purpose,week.Date);
        var slotCount = roster.ToDictionary(p => p.Id, p => openSlots.Count(t => Available(week, p, t)));
        foreach (var slot in openSlots)
            for (int n = 1; n <= Settings.Courts; n++)
            {
                if (week.OpenCourts != null && !(week.OpenCourts.GetValueOrDefault(slot)?.Contains(n) ?? false)) continue;
                if (roster.Length - planned.Courts.Sum(c => c.Seats.Length) < 4) return added;
                var overlapping = OverlappingCourts(planned, slot).Select(entry => entry.Court).ToArray();
                if (overlapping.Any(c => c.Number == n && (!c.ScheduleColumn || c.Slot == slot))) continue;
                var used = planned.Courts.SelectMany(c => c.Seats).Select(s => s.PairId).ToHashSet();
                var booked = overlapping.SelectMany(c=>PlayerBookings(c)).Select(member => (int?)member.Id).ToHashSet();
                var candidates = roster.Where(p => Available(week, p, slot) && !used.Contains(p.Id) && !booked.Contains(p.First) && !booked.Contains(p.Second));
                foreach (var division in candidates.GroupBy(p => separate ? Division(p.Id, week.Date) : "All")
                    .OrderByDescending(group => group.Count(p => slotCount[p.Id] == 1)))
                {
                    if (division.Key == "") continue;
                    var chosen = new List<Pair>();
                    while (chosen.Count < 4)
                    {
                        var next = division.Where(p => chosen.All(q => p.Id != q.Id &&
                            !(p.First.HasValue && (p.First == q.First || p.First == q.Second)) &&
                            !(p.Second.HasValue && (p.Second == q.First || p.Second == q.Second))))
                            .OrderBy(p => slotCount[p.Id])
                            .ThenByDescending(p => sharedMembers != null && (p.First is int first && sharedMembers.Contains(first) ||
                                p.Second is int second && sharedMembers.Contains(second)))
                            .ThenBy(p => week.Purpose == "Position" ? ranks[p.Id] : 0)
                            .ThenBy(p => chosen.Select(q => history.Count(p.Id,q.Id)).DefaultIfEmpty().Max())
                            .ThenBy(p => chosen.Sum(q => history.Count(p.Id,q.Id)))
                            .ThenBy(p => tieOrder[p.Id]).FirstOrDefault();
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
