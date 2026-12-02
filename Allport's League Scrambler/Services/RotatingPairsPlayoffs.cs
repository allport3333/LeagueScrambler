using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

namespace Allport_s_League_Scrambler.Services;

// Rules and seed order are frozen in the same audited revision as the ordinary scheduled courts.
public sealed record PlayoffRound(string Date, string[] Slots, int Byes, int Advance, int Wildcards);
public sealed record PlayoffFormat(string Division, int[] Seeds, PlayoffRound[] Rounds,
    string TieBreaker = "Organizer", string WildcardOrder = "Points", string ByeOrder = "Seed");
public sealed record PlayoffFieldRuling(int[] Entrants, int[] Byes, int[] CalculatedEntrants, int[] CalculatedByes);
public sealed class PlayoffDivision
{
    public PlayoffFormat Format { get; set; }
    public int Generated { get; set; } = -1;
    public Dictionary<int, PlayoffFieldRuling> FieldRulings { get; set; } = [];
    public string GenerationIssue { get; set; }
    public int Published { get; set; } = -1;
    public Dictionary<int, int> SeasonRanks { get; set; } = [];
    public Dictionary<int, int> SeedPoints { get; set; } = [];
    public Dictionary<string, int[]> Decisions { get; set; } = [];
}
public sealed record PlayoffPlace(int Id, int Points, int Wins, int Games, int? Rank = null, bool Tied = false);
public sealed record PlayoffTie(string Key, int[] Ids);
public sealed record PlayoffCourtResult(int Number, string Slot, PlayoffPlace[] Places, bool Complete);
public sealed record PlayoffResult(int Stage, int[] Entrants, int[] Byes, PlayoffCourtResult[] Courts,
    int[] Automatic, int[] Wildcards, int[] Eliminated, int[] Placements, PlayoffTie[] Ties, bool Ready);

public sealed partial class RotatingPairsSeason
{
    public Week PlayoffOwner(Week day) => day?.Bracket != null ? day :
        day?.PlayoffRoot == null ? null : Weeks.Find(w => w.Date == day.PlayoffRoot && w.Bracket != null);

    public bool PublishedCourt(Week week, Court court) => court.PlayoffStage is not int stage ||
        PlayoffOwner(week)?.Bracket.Any(d => d.Format.Division == court.Seats.FirstOrDefault()?.Division && d.Published >= stage) == true;

    public bool ReservedForPlayoffs(string date) => Weeks.Any(w => w.Bracket?.Any(d => d.Format.Rounds.Any(r => r.Date == date)) == true);

    public PlayoffFormat[] PlayoffDefaults(Week day,Standing[] standings = null)
    {
        var ranked = (standings ?? Standings(day.Date)).Where(s => Pairs.Any(p => p.Active && p.Id == s.Id) && s.Division != "");
        var output = new List<PlayoffFormat>();
        foreach (var division in ranked.GroupBy(s => s.Division).OrderBy(g => g.Key))
        {
            var ids = day.PlayoffSeeds?.GetValueOrDefault(division.Key) ?? division.Select(s => s.Id).ToArray();

            int count = ids.Length, opening = count / 4;
            var rounds = new List<PlayoffRound>();
            void Add(int byes, int advance, int wildcards)
            {
                // Offer later dates so an opening-night session cannot overlap its own semifinal.
                var date = DateOnly.ParseExact(day.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture).AddDays(rounds.Count * 7);
                rounds.Add(new(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), Settings.Slots.ToArray(), byes, advance, wildcards));
            }
            if (count > 4)
            {
                // Choose a valid progression. Prefer three automatic qualifiers and a wildcard.
                var options = from a in Enumerable.Range(1, 3)
                              from wild in Enumerable.Range(0, opening + 1)
                              let qualified = opening * a + wild
                              where qualified >= 4 && qualified < count
                              from bye in Enumerable.Range(0, 4)
                              let semis = (qualified - bye) / 4
                              where qualified == 4 && bye == 0 || qualified > 4 && semis > 0 && (qualified - bye) % 4 == 0 && bye + semis == 4
                              orderby Math.Abs(a - 3), Math.Abs(wild - 1), bye
                              select (a, wild, qualified, bye);
                var choice = options.FirstOrDefault();
                Add(0, choice.a == 0 ? 1 : choice.a, choice.wild);
                if (choice.qualified > 4) Add(choice.bye, 1, 0);
            }
            Add(0, 0, 0);
            output.Add(new(division.Key, ids, rounds.ToArray()));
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
            PlayoffPlace[] Rank(IEnumerable<PlayoffPlace> rows, string context, int boundary, bool rankAll = false)
            {
                var sorted = new List<PlayoffPlace>();
                foreach (var group in rows.GroupBy(r => (r.Points, r.Wins)).OrderByDescending(g => g.Key.Points).ThenByDescending(g => g.Key.Wins))
                {
                    var ids = group.Select(x => x.Id).Order().ToArray();
                    var key = $"{stage}/{context}/{group.Key.Points}/{group.Key.Wins}/" + string.Join(",", ids);
                    bool decided = division.Decisions.TryGetValue(key, out var order) && order.Order().SequenceEqual(ids);
                    if (ids.Length > 1 && f.TieBreaker == "Organizer" && !decided &&
                        (rankAll || sorted.Count < boundary && sorted.Count + ids.Length > boundary)) ties.Add(new(key, ids));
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
                byeOrder = Rank(performances, "byes", rule.Byes).Select(p => p.Id);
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
                .OrderBy(c => c.Slot).ThenBy(c => c.Number))
            {
                var rotations = Rotations(court.Seats.Select(s => s.PairId).ToArray());
                var points = court.Games.SelectMany((g, i) => Credits(g, rotations[i / 2])).ToLookup(c => c.Key, c => c.Value);
                var rows = court.Seats.Select(s => new PlayoffPlace(s.PairId, points[s.PairId].Sum(c => c.Points),
                    points[s.PairId].Count(c => c.Won == true), points[s.PairId].Count(c => c.Won.HasValue))).ToArray();
                bool full = rows.All(r => r.Games == 6);
                var places = rows.All(p => p.Games == 0) ? rows : Rank(rows, $"court-{court.Number}-{court.Slot}", full ? rule.Advance : 0, full && (final || rule.Wildcards > 0 && f.WildcardOrder == "Placement"));
                courtResults.Add(new(court.Number, court.Slot, places, full));
                if (!full) continue;
                // A tie for the final automatic place or a wildcard does not reopen already earned places.
                automatic.AddRange(places.Take(rule.Advance)
                    .Where(p => !p.Tied || p.Rank + places.Count(other => other.Rank == p.Rank) - 1 <= rule.Advance)
                    .Select(p => p.Id));
                candidates.AddRange(places.Select((p, i) => (i, p)).Skip(rule.Advance));
            }
            bool complete = entrants.Length > 0 && division.Published >= stage && courtResults.Count == (entrants.Length - byes.Length) / 4 && courtResults.All(c => c.Complete);
            var wild = new List<int>();
            if (complete && !final && rule.Wildcards > 0 && ties.Count == 0)
            {
                foreach (var field in candidates.GroupBy(c => f.WildcardOrder == "Placement" ? c.Position : 0).OrderBy(g => g.Key))
                {
                    int remaining = rule.Wildcards - wild.Count;
                    if (remaining == 0) break;
                    wild.AddRange(Rank(field.Select(c => c.Pair), "wild-" + field.Key, remaining).Take(remaining).Select(p => p.Id));
                }
            }
            bool ready = complete && ties.Count == 0;
            var qualified = automatic.Concat(wild).Concat(byes).ToHashSet();
            var placements = final && ready ? courtResults.Single().Places.Select(p => p.Id).ToArray() : [];
            results.Add(new(stage, entrants, ties.Any(t => t.Key.Contains("/byes/")) ? [] : byes, courtResults.ToArray(), automatic.ToArray(),
                ties.Count == 0 ? wild.ToArray() : [], !final && ready ? entrants.Except(qualified).ToArray() : [], placements, ties.ToArray(), ready));
            entrants = ready ? f.Seeds.Where(qualified.Contains).ToArray() : [];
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
