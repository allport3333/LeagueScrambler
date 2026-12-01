import { describe, expect, it } from 'vitest';
import { careerMetrics } from './career-performance.component';
import { KingQueenPerformance, playerFinish, seasonTotals } from './player-performance';
import { PlayerScoresResponse } from './data-models/playerScoresResponse';

function season(points: number[], wins: number[], rounds: number[], dates: (string | null)[]): KingQueenPerformance {
    return {
        matchups: points.map((score, index) => ({scrambleNumber: index + 1, date: dates[index], points: score,
            wins: wins[index], completedRounds: rounds[index], scoredRounds: rounds[index]})),
        points: points.reduce((a, b) => a + b, 0), wins: wins.reduce((a, b) => a + b, 0),
        scoredRounds: rounds.reduce((a, b) => a + b, 0), completedRounds: rounds.reduce((a, b) => a + b, 0),
        nights: new Set(dates.filter(Boolean)).size
    };
}

describe('Player performance', () => {
    it('reuses the standings adjustment without removing dropped points from the performance average', () => {
        const response = {playerScores: [{playerId: 1, isMale: true, scores: [
            {score: 80, hasSavedScore: true, scrambleNumber: 1, isSubScore: false},
            {score: 51, hasSavedScore: true, scrambleNumber: 2, isSubScore: true},
            {score: 0, hasSavedScore: true, scrambleNumber: 3, isSubScore: false},
            {score: 0, hasSavedScore: false, scrambleNumber: 4, isSubScore: false}
        ]}]} as unknown as PlayerScoresResponse;
        const options = {standingsType: 'matchup', subScorePercent: '50', numberOfSubsAllowed: '0', dropLowest: '3'};
        const finish = playerFinish(response, options, 1);
        expect(finish.score).toBe(80);
        const totals = seasonTotals(season([80, 51, 0], [3, 2, 0], [4, 3, 1], ['2025-02-02','2025-02-02','2025-02-09']),
            finish, options);
        expect(totals.points).toBe(105.5);
        expect(totals.averageScore).toBe(105.5 / 3);
        expect(totals.averageWins).toBe(5 / 3);
        expect(totals.winPercentage).toBe(62.5);
        expect(totals.lowest.credited).toBe(0);
        expect(totals.best.credited).toBe(80);
        expect(totals.datedWins).toBe(5);
    });

    it('weights career statistics by games, rounds, matchups and dated nights across seasons', () => {
        const first = season([100], [1], [1], ['2025-02-02']);
        const second = season([20, 30, 40], [0, 2, 1], [1, 4, 4], ['2025-09-07','2025-09-07',null]);
        const metrics = careerMetrics([
            {data: {leagueId: 1, kingQueen: first, team: {games: 1, wins: 1, points: 15, losses: 0, nights: 1}}, settings: {}, finish: null},
            {data: {leagueId: 2, kingQueen: second, team: {games: 3, wins: 1, points: 24, losses: 2, nights: 1}}, settings: {}, finish: null}
        ], 2);
        expect(metrics.kingQueen.slice(0, 4).map(metric => metric.value)).toEqual([47.5, 1, 1.5, 40]);
        expect(metrics.regular.find(metric => metric.label === 'Career win percentage').value).toBe(50);
        expect(metrics.regular.find(metric => metric.label === 'Average points per game').value).toBe(9.75);
    });

    it('keeps adjustment-dependent metrics unavailable when recorded points do not reconcile', () => {
        const totals = seasonTotals(season([20], [0], [0], [null]), null, {subScorePercent: '50'});
        expect(totals.averageScore).toBeNull();
        expect(totals.winPercentage).toBeNull();
        expect(totals.averageWins).toBe(0);
    });

    it('ignores unscored seasons and retains the full denominator across a long career', () => {
        const seasons = Array.from({length: 80}, (_, leagueId) => ({
            data: {leagueId, kingQueen: leagueId % 2 ? season([0, 70], [0, 2], [2, 3], ['2025-01-01', '2025-01-01'])
                : season([], [], [], []), team: {games: 0, wins: 0, points: 0, losses: 0, nights: 0}},
            settings: {}, finish: null
        }));
        const metrics = careerMetrics(seasons);
        expect(metrics.kingQueen[0].value).toBe(35);
        expect(metrics.kingQueen.find(metric => metric.label === 'Scored matchups').value).toBe(80);
        expect(metrics.kingQueen.find(metric => metric.label === 'Average round wins per night').value).toBe(2);
        expect(metrics.regular).toEqual([]);
    });
});
