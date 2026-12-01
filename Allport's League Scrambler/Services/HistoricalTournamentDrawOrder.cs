using System.Collections.Generic;
using System.Linq;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services;

public static class HistoricalTournamentDrawOrder
{
    public static KingQueenTeam[] VerifiedSequence(IEnumerable<KingQueenTeam> draw, IReadOnlySet<int> otherDrawIds = null)
    {
        // The legacy Scrambler saved each ordered team individually to allocate its ID,
        // then finalized the same rows. The identity is shared across draws and events.
        var teams = draw.OrderBy(team => team.Id).ToArray();
        if (teams.Length == 0 || teams[0].Id <= 0 || teams[0].ScrambleNumber <= 0)
            return [];

        var first = teams[0];
        if (teams.Any(team => team.LeagueID != first.LeagueID || team.ScrambleNumber != first.ScrambleNumber ||
            team.DateOfTeam == default || team.DateOfTeam.Date != first.DateOfTeam.Date) ||
            teams.Zip(teams.Skip(1)).Any(pair => pair.First.Id == pair.Second.Id || pair.First.DateOfTeam > pair.Second.DateOfTeam))
            return [];

        for (var index = 1; index < teams.Length; index++)
        {
            for (var id = teams[index - 1].Id + 1; id < teams[index].Id; id++)
            {
                // A row assigned to another draw cannot occupy a slot in this draw.
                // An unexplained gap leaves the remaining slot numbers uncertain.
                if (otherDrawIds?.Contains(id) != true) return teams[..(index - index % 2)];
            }
        }
        return teams;
    }
}
