using System.Collections.Generic;
using System.Linq;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services;

public static class HistoricalTournamentDrawOrder
{
    public static KingQueenTeam[] VerifiedSequence(IEnumerable<KingQueenTeam> draw)
    {
        // The legacy Scrambler saved each ordered team individually to allocate its ID,
        // then finalized the same rows. A gap can shift every subsequent matchup slot.
        var teams = draw.OrderBy(team => team.Id).ToArray();
        if (teams.Length < 2 || teams.Length % 2 != 0 || teams[0].Id <= 0 || teams[0].ScrambleNumber <= 0)
            return [];

        var first = teams[0];
        var players = new HashSet<int>();
        for (var index = 0; index < teams.Length; index++)
        {
            var team = teams[index];
            if (!team.ScrambleWithScoresToBeSaved || (long)team.Id != (long)first.Id + index ||
                team.LeagueID != first.LeagueID || team.ScrambleNumber != first.ScrambleNumber ||
                team.DateOfTeam == default || team.DateOfTeam.Date != first.DateOfTeam.Date ||
                (index > 0 && team.DateOfTeam < teams[index - 1].DateOfTeam) ||
                team.KingQueenPlayers == null ||
                team.KingQueenPlayers.Any(player => player.PlayerId <= 0 || !players.Add(player.PlayerId)))
                return [];
        }
        return teams;
    }
}
