using System.Linq;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services
{
    public static class LeagueFormatPolicy
    {
        public static bool IsAvailable(LeagueFormat format) =>
            format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.TeamPlayOnly or LeagueFormat.KingQueenOnly or LeagueFormat.IndividualLadder or LeagueFormat.RotatingPairs;

        public static bool AllowsFixedTeams(LeagueFormat format) =>
            format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.TeamPlayOnly;

        public static bool AllowsFixedTeams(DataContext db, int leagueId) =>
            db.Leagues.Any(league => league.ID == leagueId &&
                (league.Format == LeagueFormat.TeamPlayAndKingQueen || league.Format == LeagueFormat.TeamPlayOnly));

        public static bool AllowsKingQueen(LeagueFormat format) =>
            format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.KingQueenOnly;

        public static bool AllowsKingQueen(DataContext db, int leagueId) =>
            db.Leagues.Any(league => league.ID == leagueId &&
                (league.Format == LeagueFormat.TeamPlayAndKingQueen || league.Format == LeagueFormat.KingQueenOnly));
    }
}
