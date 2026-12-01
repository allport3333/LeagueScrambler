import { PlayerScoresResponse, PlayerScoreGroup } from './data-models/playerScoresResponse';
import { transformKingQueenStandings } from './league-standings/king-queen-standings';
import { compareTeamStandings, SavedTeamStanding } from './league-team-standings/team-standings-order';

export type RankedTournamentPlayer = PlayerScoreGroup & {
    rank: number;
    totalWins: number;
    totalScoreBeforeReduction: number;
};

export function rankKingQueenResults(
    result: PlayerScoresResponse, settings: Record<string, string>, isMale: boolean, recordedOnly: boolean
): RankedTournamentPlayer[] {
    const number = (value: string, fallback: number) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
    const mode = settings['standingsType'] === 'matchup' ? 'matchup' : 'round';
    const rows = (result.playerScores ?? []).filter(row => row.isMale === isMale && (!recordedOnly || row.scores.length > 0));
    return transformKingQueenStandings(rows, {
        numberOfSubsAllowed: number(settings['numberOfSubsAllowed'], 100),
        dropLowestNumber: number(settings['dropLowest'], 0),
        subScorePercent: number(settings['subScorePercent'], 100)
    }, mode, result.matchupWins).map((row, index) => ({ ...row, rank: index + 1 }) as RankedTournamentPlayer);
}

export function rankSavedTeamDivision(rows: SavedTeamStanding[], division: string) {
    return rows.filter(row => row.division === division).sort(compareTeamStandings)
        .map((row, index) => ({ ...row, rank: index + 1 }));
}
