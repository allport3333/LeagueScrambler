using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;

namespace Allport_s_League_Scrambler.Models;

// Ordered lists come from the generation that produced the proposal. The retained
// and demoted lists, in sequence, give V2's actual overflow priority order.
public sealed record KingQueenDrawPriorities(string Mode, string Source, int[] SelectedTop,
    int[] RetainedTop, int[] DemotedTop, int[] SelectedLow)
{
    public bool Valid(int[][] teams, int[] byes)
    {
        if (Mode is not ("balanced" or "random") || Source is not ("manual" or "stored" or "standings"
            or "stored with edits" or "standings with edits" or "unknown")
            || teams == null || teams.Length == 0 || teams.Any(t => t == null)) return false;
        var field = teams.SelectMany(t => t).ToHashSet();
        var participants = field.Concat(byes).ToHashSet();
        if (participants.Count > 400 || participants.Any(id=>id<=0)
            || participants.Count != teams.Sum(t=>t.Length) + byes.Length) return false;
        var lists = new[] { SelectedTop, RetainedTop, DemotedTop, SelectedLow };
        if (lists.Any(list => list == null || list.Length > 400 || list.Distinct().Count() != list.Length
            || list.Any(id => id <= 0 || !participants.Contains(id)))) return false;
        if (Mode == "random") return RetainedTop.Length == 0 && DemotedTop.Length == 0;
        var eligible = SelectedTop.Where(field.Contains).ToHashSet();
        var retained = RetainedTop.ToHashSet();
        return RetainedTop.Length == Math.Min(teams.Length, eligible.Count)
            && teams.All(team => team.Count(retained.Contains) <= 1)
            && !RetainedTop.Intersect(DemotedTop).Any()
            && eligible.SetEquals(RetainedTop.Concat(DemotedTop));
    }

    public void Record(DataContext db, int league, DateTime day, int number, IEnumerable<int> teamIds, int[][] members)
    {
        var seats = teamIds.Zip(members, (teamId, players) => new { teamId, players });
        db.Set<KingQueenPriorityHistory>().Add(new() {
            LeagueId = league, ScrambleNumber = number, Played = day.Date, Evidence = "Explicitly saved",
            Document = JsonSerializer.Serialize(new { version = 1, mode = Mode, source = Source,
                selectedTop = SelectedTop, retainedTop = RetainedTop, demotedTop = DemotedTop,
                selectedLow = SelectedLow, teams = seats })
        });
    }
}

public sealed class KingQueenPriorityHistory
{
    public int LeagueId { get; set; }
    public int ScrambleNumber { get; set; }
    public DateTime Played { get; set; }
    public string Evidence { get; set; }
    public string Document { get; set; }
}
