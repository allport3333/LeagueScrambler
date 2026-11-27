export enum LeagueFormat {
    TeamPlayAndKingQueen = 0,
    TeamPlayOnly = 1,
    KingQueenOnly = 2,
    IndividualLadder = 3,
    Casual = 4
}

export const leagueFormatLabels: Record<LeagueFormat, string> = {
    [LeagueFormat.TeamPlayAndKingQueen]: 'Team Play + King/Queen',
    [LeagueFormat.TeamPlayOnly]: 'Team Play Only',
    [LeagueFormat.KingQueenOnly]: 'King/Queen Only',
    [LeagueFormat.IndividualLadder]: 'Individual Ladder League',
    [LeagueFormat.Casual]: 'Casual League'
};
