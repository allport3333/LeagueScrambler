export interface SavedTeamStanding {
    teamId: number;
    teamName: string;
    division: string;
    wins: number;
    losses: number;
    totalPoints: number;
}

export function compareTeamStandings(a: SavedTeamStanding, b: SavedTeamStanding): number {
    return b.wins - a.wins || b.totalPoints - a.totalPoints;
}
