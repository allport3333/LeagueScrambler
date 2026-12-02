namespace Allport_s_League_Scrambler.Models
{
    // Stable persisted values. EventTypeId remains the league/tournament classification.
    public enum LeagueFormat : byte
    {
        TeamPlayAndKingQueen = 0,
        TeamPlayOnly = 1,
        KingQueenOnly = 2,
        IndividualLadder = 3,
        Casual = 4,
        RotatingPairs = 5
    }
}
