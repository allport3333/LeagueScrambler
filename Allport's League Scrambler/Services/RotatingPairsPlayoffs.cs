using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

namespace Allport_s_League_Scrambler.Services;

// Rules and seed order are frozen in the same audited revision as the ordinary scheduled courts.
public sealed record PlayoffRound(string Date, string[] Slots, int Byes, int Advance, int Wildcards);
public sealed record PlayoffFormat(string Division, int[] Seeds, PlayoffRound[] Rounds,
    string TieBreaker = "Organizer", string WildcardOrder = "Points", string ByeOrder = "Seed", bool Tiered = false);
public sealed record PlayoffFieldRuling(int[] Entrants, int[] Byes, int[] CalculatedEntrants, int[] CalculatedByes);
public sealed record PlayoffStandingsSnapshot(int Revision, string Fingerprint);
public sealed record PlayoffSeedPosition(string Division, int Rank, int Seed);
public sealed record PlayoffSeedChange(int Id, PlayoffSeedPosition Previous, PlayoffSeedPosition Current);
public sealed record PlayoffRedraw(int? PreviousRevision, int CurrentRevision, PlayoffSeedChange[] Changes, int Courts);
public sealed class PlayoffDivision
{
    public PlayoffFormat Format { get; set; }
    public int Generated { get; set; } = -1;
    public Dictionary<int, PlayoffFieldRuling> FieldRulings { get; set; } = [];
    public string GenerationIssue { get; set; }
    public int Published { get; set; } = -1;
    public Dictionary<int, int> SeasonRanks { get; set; } = [];
    public Dictionary<int, int> SeedPoints { get; set; } = [];
    public Dictionary<int, int> SeasonWins { get; set; }
    public int[] DefaultSeeds { get; set; }
    public Dictionary<int, int> ManualSeedPositions { get; set; }
    public bool? ManualField { get; set; }
    public Dictionary<string, int[]> Decisions { get; set; } = [];
}
public sealed record PlayoffPlace(int Id, int Points, int Wins, int Games, int? Rank = null, bool Tied = false, int Losses = 0);
public sealed record PlayoffTie(string Key, int[] Ids);
public sealed record PlayoffCourtResult(int Number, string Slot, PlayoffPlace[] Places, bool Complete, int? Tier);
public sealed record PlayoffResult(int Stage, int[] Entrants, int[] Byes, PlayoffCourtResult[] Courts,
    int[] Automatic, int[] Wildcards, int[] Eliminated, int[] Placements, PlayoffTie[] Ties, bool Ready);

public sealed partial class RotatingPairsSeason
{
    public Week PlayoffOwner(Week day) => day?.Bracket != null ? day :
        day?.PlayoffRoot == null ? null : Weeks.Find(w => w.Date == day.PlayoffRoot && w.Bracket != null);

    public bool PublishedCourt(Week week, Court court) => court.PlayoffStage is not int stage ||
        PlayoffOwner(week)?.Bracket.Any(d => d.Format.Division == court.Seats.FirstOrDefault()?.Division && d.Published >= stage) == true;

    public bool ReservedForPlayoffs(string date) => Weeks.Any(w => w.Bracket?.Any(d => d.Format.Rounds.Any(r => r.Date == date)) == true);

    public Standing[] PlayoffQualification(Week day) => Standings(day.Date);

    private Standing[] EligiblePlayoffPairs(Standing[] standings)
    {
        var active = Pairs.Where(p => p.Active).Select(p => p.Id).ToHashSet();
        return standings.Where(s => s.Division != "" && active.Contains(s.Id)).ToArray();
    }

    private static string StandingsFingerprint(Standing[] standings) => Convert.ToHexString(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(standings.Select(s => new { s.Id, s.Division, s.DivisionRank, s.Points, s.Wins, s.Losses, s.Games, s.Tie }))));

    public bool PlayoffStandingsChanged(Week day, Standing[] standings = null)
    {
        var eligible = EligiblePlayoffPairs(standings ?? PlayoffQualification(day));
        if (day.PlayoffStandings != null)
            return day.PlayoffStandings.Fingerprint != StandingsFingerprint(eligible);
        return !MatchesSavedPlayoffField(day, eligible);
    }

    internal void RecoverPlayoffStandings(Week day, RotatingPairsSeason source, int revision)
    {
        var eligible = source.EligiblePlayoffPairs(source.PlayoffQualification(day));
        if (MatchesSavedPlayoffField(day, eligible))
        {
            day.PlayoffStandings = new(revision, StandingsFingerprint(eligible));
            foreach (var division in day.Bracket.Where(d => d.DefaultSeeds == null))
                SaveSeedPreferences(division, eligible);
        }
    }

    // A legacy draft without a recoverable audit revision still has saved ranks and points to compare.
    private static bool MatchesSavedPlayoffField(Week day, Standing[] eligible)
    {
        var current = eligible.ToDictionary(s => s.Id);
        return day.Bracket.All(d => d.Format.Seeds.All(id =>
            current.TryGetValue(id, out var row) && row.Division == d.Format.Division &&
            d.SeasonRanks.GetValueOrDefault(id) == (row.DivisionRank ?? row.Rank) &&
            d.SeedPoints.GetValueOrDefault(id) == row.Points));
    }

    public PlayoffFormat[] PlayoffDefaults(Week day,Standing[] standings = null)
    {
        var ranked = EligiblePlayoffPairs(standings ?? PlayoffQualification(day));
        var output = new List<PlayoffFormat>();
        foreach (var division in ranked.GroupBy(s => s.Division).OrderBy(g => g.Key))
        {
            var ids = day.PlayoffSeeds?.GetValueOrDefault(division.Key) ?? division.Select(s => s.Id).ToArray();

            var final = new PlayoffRound(day.Date, Settings.Slots.ToArray(), 0, 0, 0);
            PlayoffRound[] rounds = [final];
            if (ids.Length > 4)
            {
                var date = DateOnly.ParseExact(day.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture);
                string next;
                do
                {
                    date = date.AddDays(7);
                    next = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                }
                while (Weeks.Any(w => w.Date == next) || ReservedForPlayoffs(next));
                rounds = [final with { Advance = 1, Wildcards = Math.Max(0, 4 - ids.Length / 4) }, final with { Date = next }];
            }
            output.Add(new(division.Key, ids, rounds, TieBreaker: "Seed", Tiered: true));
        }
        return output.ToArray();
    }

    public static int[] CourtCounts(PlayoffFormat format)
    {
        Require(format?.Seeds is { Length: >= 4 } && format.Rounds is { Length: >= 1 and <= 8 },
            "Choose at least four qualified pairs and one to eight playoff stages per division.");
        Require(format.TieBreaker is "Organizer" or "Seed" && format.WildcardOrder is "Points" or "Placement" &&
            format.ByeOrder is "Seed" or "PlayoffSeed" or "Points", "Choose a supported playoff ranking rule.");
        int entrants = format.Seeds.Length;
        if (format.Tiered)
        {
            Require(entrants <= 16 && entrants % 4 == 0,
                $"{format.Division}: the tiered format needs 4, 8, 12 or 16 pairs to fill four-pair courts.");
            int courts = entrants / 4;
            Require(format.Rounds.Length == (courts == 1 ? 1 : 2) &&
                format.Rounds[^1] is { Byes: 0, Advance: 0, Wildcards: 0 } &&
                (courts == 1 || format.Rounds[0] is { Byes: 0, Advance: 1 } opening && opening.Wildcards == 4 - courts),
                $"{format.Division}: tiered playoffs advance each opening court winner and fill the remaining championship spots with wildcards.");
            return courts == 1 ? [1] : [courts, courts];
        }
        var counts = new List<int>();
        foreach (var r in format.Rounds)
        {
            Require(r != null && r.Byes >= 0 && r.Byes < entrants && (entrants - r.Byes) % 4 == 0,
                $"{format.Division}, stage {counts.Count + 1}: {entrants} qualifiers minus byes must fill courts of four.");
            int courts = (entrants - r.Byes) / 4;
            counts.Add(courts);
            bool final = counts.Count == format.Rounds.Length;
            Require(final ? entrants == 4 && r.Byes == 0 && r.Advance == 0 && r.Wildcards == 0 :
                r.Advance is >= 1 and <= 3 && r.Wildcards >= 0 && r.Wildcards <= courts * (4 - r.Advance) &&
                r.Byes + courts * r.Advance + r.Wildcards < entrants,
                final ? $"{format.Division} needs exactly four finalists on one championship court." :
                "Each qualifying stage must eliminate at least one pair and award only available wildcard positions.");
            entrants = r.Byes + courts * r.Advance + r.Wildcards;
        }
        return counts.ToArray();
    }

    public PlayoffResult[] PlayoffResults(Week owner, PlayoffDivision division)
    {
        var results = new List<PlayoffResult>();
        var f = division.Format;
        var seed = f.Seeds.Select((id, i) => (id, i)).ToDictionary(x => x.id, x => x.i);
        var seasonOrder = f.Seeds.OrderBy(id => division.SeasonRanks.GetValueOrDefault(id, seed[id] + 1))
            .ThenBy(id => seed[id]).Select((id, i) => (id, i)).ToDictionary(p => p.id, p => p.i);
        int[] entrants = f.Seeds;
        for (int stage = 0; stage < f.Rounds.Length; stage++)
        {
            var rule = f.Rounds[stage];
            bool final = stage == f.Rounds.Length - 1;
            var ties = new List<PlayoffTie>();
            var previous = results.LastOrDefault();
            var byeOrder = f.ByeOrder == "Seed" ? entrants.OrderBy(id => seasonOrder[id]).AsEnumerable() : entrants.AsEnumerable();
            PlayoffPlace[] Rank(IEnumerable<PlayoffPlace> rows, string context, Func<int, int, bool> crossesBoundary)
            {
                var sorted = new List<PlayoffPlace>();
                foreach (var group in rows.GroupBy(r => (r.Points, r.Wins)).OrderByDescending(g => g.Key.Points).ThenByDescending(g => g.Key.Wins))
                {
                    var ids = group.Select(x => x.Id).Order().ToArray();
                    var key = $"{stage}/{context}/{group.Key.Points}/{group.Key.Wins}/" + string.Join(",", ids);
                    bool decided = division.Decisions.TryGetValue(key, out var order) && order.Order().SequenceEqual(ids);
                    if (ids.Length > 1 && f.TieBreaker == "Organizer" && !decided &&
                        crossesBoundary(sorted.Count, sorted.Count + ids.Length)) ties.Add(new(key, ids));
                    int place = sorted.Count + 1;
                    bool shared = ids.Length > 1 && !decided && f.TieBreaker == "Organizer";
                    var ordered = group.OrderBy(r => decided ? Array.IndexOf(order, r.Id) : shared ? r.Id : seasonOrder[r.Id]);
                    sorted.AddRange(ordered.Select((r, i) => r with { Rank = shared ? place : place + i, Tied = shared }));
                }
                return sorted.ToArray();
            }
            if (rule.Byes > 0 && previous != null && f.ByeOrder == "Points" && entrants.Length > 0)
            {
                var performances = previous.Courts.SelectMany(c => c.Places).Where(p => entrants.Contains(p.Id)).ToArray();
                Require(performances.Length == entrants.Length, "Points-based byes need a completed previous court for each eligible pair. Use season seeds after a bye.");
                byeOrder = Rank(performances, "byes", (start, end) => start < rule.Byes && end > rule.Byes).Select(p => p.Id);
            }
            var byes = byeOrder.Take(rule.Byes).ToArray();
            if (division.FieldRulings.TryGetValue(stage, out var ruling) && ruling.CalculatedEntrants.SequenceEqual(entrants) &&
                ruling.CalculatedByes.SequenceEqual(byes) && ties.Count == 0)
            {
                entrants = ruling.Entrants;
                byes = ruling.Byes;
            }
            var courtResults = new List<PlayoffCourtResult>();
            var automatic = new List<int>(); var candidates = new List<(int Position, PlayoffPlace Pair)>();
            var day = Weeks.Find(w => w.Date == rule.Date);
            foreach (var court in (day?.Courts ?? []).Where(c => c.PlayoffStage == stage && c.Seats.FirstOrDefault()?.Division == f.Division)
                .OrderBy(c => c.PlayoffTier).ThenBy(c => c.Slot).ThenBy(c => c.Number))
            {
                var rotations = Rotations(court.Seats.Select(s => s.PairId).ToArray());
                var points = court.Games.SelectMany((g, i) => Credits(g, rotations[i / 2])).ToLookup(c => c.Key, c => c.Value);
                var rows = court.Seats.Select(s => new PlayoffPlace(s.PairId, points[s.PairId].Sum(c => c.Points),
                    points[s.PairId].Count(c => c.Won == true), points[s.PairId].Count(c => f.Tiered || c.Won.HasValue),
                    Losses: points[s.PairId].Count(c => c.Won == false))).ToArray();
                bool full = rows.All(r => r.Games == 6);
                var places = rows.All(p => p.Games == 0) && !full ? rows : Rank(rows, $"court-{court.Number}-{court.Slot}",
                    (start, end) => full && (final || f.WildcardOrder == "Placement" && (f.Tiered || rule.Wildcards > 0) ||
                        start < rule.Advance && end > rule.Advance));
                courtResults.Add(new(court.Number, court.Slot, places, full, court.PlayoffTier));
                if (!full) continue;
                // A tie for the final automatic place or a wildcard does not reopen already earned places.
                automatic.AddRange(places.Take(rule.Advance)
                    .Where(p => !p.Tied || p.Rank + places.Count(other => other.Rank == p.Rank) - 1 <= rule.Advance)
                    .Select(p => p.Id));
                candidates.AddRange(places.Select((p, i) => (i, p)).Skip(rule.Advance));
            }
            bool complete = entrants.Length > 0 && division.Published >= stage && courtResults.Count == (entrants.Length - byes.Length) / 4 && courtResults.All(c => c.Complete);
            var wild = new List<int>();
            var placementField = new List<int>();
            if (complete && !final && (f.Tiered || rule.Wildcards > 0) && ties.Count == 0)
            {
                foreach (var field in candidates.GroupBy(c => f.WildcardOrder == "Placement" ? c.Position : 0).OrderBy(g => g.Key))
                {
                    int remaining = rule.Wildcards - wild.Count;
                    if (remaining == 0 && !f.Tiered) break;
                    var ranked = Rank(field.Select(c => c.Pair), "wild-" + field.Key, (start, end) =>
                    {
                        if (start < remaining && end > remaining) return true;
                        if (!f.Tiered) return false;
                        int first = placementField.Count + Math.Max(0, start - remaining);
                        int last = placementField.Count + Math.Max(0, end - remaining);
                        return first / 4 != (last - 1) / 4 && last > first;
                    });
                    wild.AddRange(ranked.Take(remaining).Select(p => p.Id));
                    if (f.Tiered) placementField.AddRange(ranked.Skip(remaining).Select(p => p.Id));
                }
            }
            bool ready = complete && ties.Count == 0;
            var qualified = automatic.Concat(wild).Concat(byes).ToHashSet();
            var placements = final && ready ? courtResults.SelectMany(c => c.Places.Select(p => p.Id)).ToArray() : [];
            results.Add(new(stage, entrants, ties.Any(t => t.Key.Contains("/byes/")) ? [] : byes, courtResults.ToArray(), automatic.ToArray(),
                ties.Count == 0 ? wild.ToArray() : [], !f.Tiered && !final && ready ? entrants.Except(qualified).ToArray() : [], placements, ties.ToArray(), ready));
            // Keep the tiers in placement order and use the approved seed order within each court.
            entrants = !ready ? [] : f.Tiered
                ? automatic.Concat(wild).Concat(placementField).Chunk(4).SelectMany(tier => tier.OrderBy(id => seed[id])).ToArray()
                : f.Seeds.Where(qualified.Contains).ToArray();
        }
        return results.ToArray();
    }

    public IEnumerable<object> PlayoffFinishes(int pairId) =>
        Weeks.Where(w => w.Bracket != null).SelectMany(w => w.Bracket.Where(d => d.Published >= 0 && d.Format.Seeds.Contains(pairId)).Select(d =>
        {
            var finish = Array.IndexOf(PlayoffResults(w, d)[^1].Placements, pairId);
            return (object)new { w.Date, d.Format.Division, seed = Array.IndexOf(d.Format.Seeds, pairId) + 1, place = finish < 0 ? (int?)null : finish + 1 };
        }));
}
