export enum LeagueFormat {
    TeamPlayAndKingQueen = 0,
    TeamPlayOnly = 1,
    KingQueenOnly = 2,
    IndividualLadder = 3,
    Casual = 4,
    RotatingPairs = 5
}

export function supportsFixedTeams(format = LeagueFormat.TeamPlayAndKingQueen): boolean {
    return format === LeagueFormat.TeamPlayAndKingQueen || format === LeagueFormat.TeamPlayOnly;
}

export function supportsKingQueen(format = LeagueFormat.TeamPlayAndKingQueen): boolean {
    return format === LeagueFormat.TeamPlayAndKingQueen || format === LeagueFormat.KingQueenOnly;
}

export const leagueFormatLabels: Record<LeagueFormat, string> = {
    [LeagueFormat.TeamPlayAndKingQueen]: 'Team Play + King/Queen',
    [LeagueFormat.TeamPlayOnly]: 'Team Play Only',
    [LeagueFormat.KingQueenOnly]: 'King/Queen Only',
    [LeagueFormat.IndividualLadder]: 'Individual Ladder League',
    [LeagueFormat.RotatingPairs]: 'Rotating Pairs League',
    [LeagueFormat.Casual]: 'Casual League'
};

export const leagueFormatOptions = [
    { value: LeagueFormat.TeamPlayAndKingQueen, description: 'Permanent teams and individual King/Queen competition.', available: true },
    { value: LeagueFormat.TeamPlayOnly, description: 'Permanent teams, scheduled matchups, and team standings.', available: true },
    { value: LeagueFormat.KingQueenOnly, description: 'Individual standings from rotating King/Queen teams.', available: true },
    { value: LeagueFormat.IndividualLadder, description: 'Ranked courts with weekly promotion and relegation.', available: true },
    { value: LeagueFormat.RotatingPairs, description: 'Permanent pairs rotate partners across six games per court.', available: true },
    { value: LeagueFormat.Casual, description: 'Independent sessions with optional attendance.', available: false }
].map(option => ({ ...option, label: leagueFormatLabels[option.value] }));
