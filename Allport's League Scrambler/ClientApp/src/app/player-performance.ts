import { PlayerScoresResponse } from './data-models/playerScoresResponse';
import { rankKingQueenResults } from './tournament-results-standings';

export interface SeasonMatchup {
    scrambleNumber: number;
    date: string | null;
    points: number;
    wins: number;
    scoredRounds: number;
    completedRounds: number;
}

export interface KingQueenPerformance {
    matchups: SeasonMatchup[];
    points: number;
    wins: number;
    scoredRounds: number;
    completedRounds: number;
    nights: number;
}

export interface TeamPerformance {
    games: number;
    points: number;
    wins: number;
    losses: number;
    nights: number;
}

export interface SeasonPerformance {
    leagueId: number;
    kingQueen: KingQueenPerformance;
    team: TeamPerformance;
}

export interface PlayerFinish {
    rank: number;
    fieldSize: number;
    division: string;
    score: number;
    total: number;
    credited?: ReadonlyMap<number, number>;
    recorded?: ReadonlyMap<number, number>;
    tiedFirst?: boolean;
}

export interface PerformanceMetric { label: string; value: number | string | null; suffix?: string; detail?: string; }
export interface TrendPoint { label: string; value: number; detail?: string; }

export function playerFinish(result: PlayerScoresResponse, settings: Record<string, string>, playerId: number, recordedOnly = false): PlayerFinish | null {
    const player = result.playerScores?.find(row => row.playerId === playerId && row.scores.length);
    if (!player) return null;
    const standings = rankKingQueenResults(result, settings, player.isMale, recordedOnly);
    const ranking = standings.find(row => row.playerId === playerId);
    if (!ranking) return null;
    const credited = new Map<number, number>();
    const recorded = new Map<number, number>();
    // Use the saved scores from the official transform after substitute reductions
    // and before dropping scores. Placeholder zeroes have no saved-score flag.
    for (const score of ranking.scores) {
        if (score.hasSavedScore && score.scrambleNumber > 0)
            credited.set(score.scrambleNumber, (credited.get(score.scrambleNumber) ?? 0) + score.score);
    }
    for (const score of player.scores) {
        if (score.hasSavedScore && score.scrambleNumber > 0)
            recorded.set(score.scrambleNumber, (recorded.get(score.scrambleNumber) ?? 0) + score.score);
    }
    const second = standings[1];
    const tiedFirst = ranking.rank === 1 && !!second && ranking.totalScore === second.totalScore &&
        ranking.totalWins === second.totalWins && (settings['standingsType'] !== 'matchup' ||
            ranking.totalScoreBeforeReduction === second.totalScoreBeforeReduction);
    return { rank: ranking.rank, fieldSize: standings.length, division: player.isMale ? 'King' : 'Queen',
        score: ranking.totalScore, total: player.scores.reduce((sum, score) => sum + score.score, 0), credited, recorded, tiedFirst };
}

export function ratio(total: number, count: number): number | null { return count > 0 ? total / count : null; }

export function seasonTotals(season: KingQueenPerformance, finish: PlayerFinish | null, settings: Record<string, string>) {
    const factor = Number(settings['subScorePercent'] ?? 100);
    const scores = season.matchups.map(matchup => {
        const credited = finish?.credited?.get(matchup.scrambleNumber);
        const reconciled = finish?.recorded?.get(matchup.scrambleNumber) === matchup.points;
        return { ...matchup, credited: factor === 100 ? matchup.points : reconciled ? credited ?? null : null };
    });
    const completePoints = scores.every(matchup => matchup.credited != null);
    const points = completePoints ? scores.reduce((sum, matchup) => sum + matchup.credited, 0) : null;
    const dated = scores.filter(matchup => matchup.date);
    const datedWins = dated.reduce((sum, matchup) => sum + matchup.wins, 0);
    const datedPoints = completePoints ? dated.reduce((sum, matchup) => sum + matchup.credited, 0) : null;
    const best = completePoints ? scores.reduce((max, matchup) => !max || matchup.credited > max.credited ? matchup : max, null as typeof scores[number] | null) : null;
    const lowest = completePoints ? scores.reduce((min, matchup) => !min || matchup.credited < min.credited ? matchup : min, null as typeof scores[number] | null) : null;
    return { scores, points, datedWins, datedPoints, best, lowest, matchups: scores.length,
        averageScore: points === null ? null : ratio(points, scores.length),
        averageWins: ratio(season.wins, scores.length),
        winPercentage: ratio(season.wins * 100, season.completedRounds) };
}
