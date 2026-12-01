import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PerformanceMetricsComponent, PerformanceTrendComponent } from './player-performance-display';
import { PerformanceMetric, ratio, SeasonPerformance, seasonTotals, PlayerFinish } from './player-performance';

export interface CareerSeasonRow {
    leagueId?: number;
    slug?: string;
    name: string;
    firstDate?: string;
    final: boolean;
    rank?: number;
    officialScore?: number;
    averageScore: number | null;
    averageWins: number | null;
    winPercentage: number | null;
    matchups: number | null;
    weeklyAverage?: number | null;
    weeklyBest?: number | null;
    weeklyLowest?: number | null;
    weeklyTotal?: number | null;
}

@Component({
    selector: 'app-career-performance',
    imports: [DecimalPipe, RouterLink, PerformanceMetricsComponent, PerformanceTrendComponent],
    template: `
        <section aria-labelledby="career-performance">
          <h2 id="career-performance">Career Performance</h2>
          @if (kingQueen().length) {
            <h3>King/Queen career</h3>
            <app-performance-metrics [metrics]="kingQueen().slice(0, 4)"></app-performance-metrics>
            <details>
              <summary>King/Queen career totals</summary>
              <app-performance-metrics [metrics]="kingQueen().slice(4)" [secondary]="true"></app-performance-metrics>
              <p>Scored matchup and round averages use detailed league records. Imported weekly scores are shown in the season comparison.</p>
            </details>
          }
          @if (regular().length) {
            <details [open]="!kingQueen().length">
              <summary>Regular league career</summary>
              <app-performance-metrics [metrics]="regular()" [secondary]="true"></app-performance-metrics>
            </details>
          }
          @if (rows().length) {
            <details>
              <summary>Performance by season</summary>
              <p class="table-hint">Scroll sideways to compare all season statistics.</p>
              <div class="season-table" role="region" aria-label="Career season comparison" tabindex="0">
                <table>
                  <thead><tr><th scope="col">Season</th><th scope="col">K/Q rank</th><th scope="col">Official score</th>
                    <th scope="col">Avg matchup points</th><th scope="col">Avg round wins</th><th scope="col">Round win %</th><th scope="col">Matchups</th>
                    @if (hasWeekly()) { <th scope="col">Imported weekly scores</th> }</tr></thead>
                  <tbody>
                    @for (row of rows(); track row.slug ?? row.leagueId) {
                      <tr>
                        <th scope="row">
                          @if (row.slug) {
                            <a [routerLink]="['/past-leagues/player', playerId()]" [queryParams]="{season: row.slug}">{{ row.name }}</a>
                          } @else {
                            <a [routerLink]="['/player-stats-tabs', playerId()]" [queryParams]="{seasonLeague: row.leagueId, tab:'kq'}">{{ row.name }}</a>
                          }
                        </th>
                        <td>{{ row.rank ?? '—' }} @if (row.rank) { <small>{{ row.final ? 'Final' : 'Provisional' }}</small> }</td>
                        <td>{{ (row.officialScore | number:'1.0-2') ?? '—' }}</td>
                        <td>{{ (row.averageScore | number:'1.0-2') ?? '—' }}</td>
                        <td>{{ (row.averageWins | number:'1.0-2') ?? '—' }}</td>
                        <td>{{ (row.winPercentage | number:'1.0-2') ?? '—' }}</td>
                        <td>{{ row.matchups ?? '—' }}</td>
                        @if (hasWeekly()) {
                          <td>
                            @if (row.weeklyAverage != null) {
                              Avg {{ row.weeklyAverage | number:'1.0-2' }}<br>
                              Best {{ row.weeklyBest }} / Low {{ row.weeklyLowest }}<br>
                              Total {{ row.weeklyTotal }}
                            } @else { &mdash; }
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          }
          @if (scoreTrend().length >= 2 || winTrend().length >= 2) {
            <details>
              <summary>Career trends</summary>
              <div class="trends">
                @if (scoreTrend().length >= 2) {
                  <app-performance-trend title="Average matchup points by season" [points]="scoreTrend()"></app-performance-trend>
                }
                @if (winTrend().length >= 2) {
                  <app-performance-trend title="Round win percentage by season" suffix="%" [maximum]="100" [points]="winTrend()"></app-performance-trend>
                }
              </div>
            </details>
          }
        </section>
    `,
    styles: `
        section { margin: 1rem auto; max-width: 68rem; }
        h2 { margin: .65rem 0 .35rem; }
        h3 { margin: .35rem 0; font-size: 1.05rem; }
        details { border: 1px solid var(--hub-border, #ccd8e4); border-radius: .4rem; margin: .45rem auto; padding: .3rem .55rem; }
        summary { padding: .4rem; cursor: pointer; font-weight: 600; }
        p { margin: .35rem; font-size: .85rem; }
        .season-table { max-width: 100%; overflow: auto; }
        .table-hint { display: none; }
        table { width: 100%; min-width: 42rem; border-collapse: collapse; font-size: .86rem; }
        th, td { border: 1px solid var(--hub-border, #ccd8e4); padding: .35rem; }
        thead th { background: var(--hub-section, #e7eef6); }
        tbody th { text-align: start; }
        td small { display: block; }
        .trends { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .6rem; text-align: start; }
        @media (max-width: 760px) {
          .trends { grid-template-columns: 1fr; }
          .table-hint { display: block; }
        }
    `
})
export class CareerPerformanceComponent {
    readonly kingQueen = input.required<PerformanceMetric[]>();
    readonly regular = input.required<PerformanceMetric[]>();
    readonly rows = input.required<CareerSeasonRow[]>();
    readonly playerId = input.required<number>();
    readonly hasWeekly = computed(() => this.rows().some(row => row.weeklyAverage != null));
    private readonly chronological = computed(() => [...this.rows()].sort((a, b) =>
        (a.firstDate ?? '9999').localeCompare(b.firstDate ?? '9999') || a.name.localeCompare(b.name)));
    readonly scoreTrend = computed(() => this.chronological().filter(row => row.averageScore != null)
        .map(row => ({label: row.name, value: row.averageScore})));
    readonly winTrend = computed(() => this.chronological().filter(row => row.winPercentage != null)
        .map(row => ({label: row.name, value: row.winPercentage})));
}

export function careerMetrics(seasons: {
    data: SeasonPerformance; settings: Record<string, string>; finish: PlayerFinish | null;
}[], bestFinish?: number) {
    const kq = seasons.filter(season => season.data.kingQueen.matchups.length);
    const regular = seasons.filter(season => season.data.team.games > 0);
    const totals = kq.map(season => ({ data: season.data.kingQueen,
        totals: seasonTotals(season.data.kingQueen, season.finish, season.settings) }));
    const credited = totals.filter(season => season.totals.points !== null);
    const sum = <T,>(rows: T[], field: (item: T) => number) => rows.reduce((total, row) => total + field(row), 0);
    const points = sum(credited, row => row.totals.points);
    const matchups = sum(totals, row => row.totals.matchups);
    const wins = sum(kq, row => row.data.kingQueen.wins);
    const nights = sum(kq, row => row.data.kingQueen.nights);
    const teamGames = sum(regular, row => row.data.team.games);
    const teamWins = sum(regular, row => row.data.team.wins);
    const teamPoints = sum(regular, row => row.data.team.points);
    return {
        kingQueen: (kq.length ? [
            {label: 'Career average matchup points', value: ratio(points, sum(credited, row => row.totals.matchups))},
            {label: 'Average round wins per matchup', value: ratio(wins, matchups)},
            {label: 'Average round wins per night', value: ratio(sum(totals, row => row.totals.datedWins), nights)},
            {label: 'Career round win percentage', value: ratio(wins * 100, sum(kq, row => row.data.kingQueen.completedRounds)), suffix: '%'},
            {label: 'Verified round wins', value: wins}, {label: 'Scored matchups', value: matchups},
            {label: 'Scored league nights', value: nights},
            {label: 'Best final K/Q rank', value: bestFinish ?? null},
            {label: 'Best matchup points', value: credited.length ? Math.max(...credited.map(row => row.totals.best.credited)) : null},
            {label: 'Eligible credited points', value: credited.length ? points : null}
        ] : []) as PerformanceMetric[],
        regular: (regular.length ? [
            {label: 'Scored seasons', value: regular.length}, {label: 'Verified games', value: teamGames},
            {label: 'Wins', value: teamWins}, {label: 'Losses', value: sum(regular, row => row.data.team.losses)},
            {label: 'Career win percentage', value: ratio(teamWins * 100, teamGames), suffix: '%'},
            {label: 'Average wins per scored night', value: ratio(teamWins, sum(regular, row => row.data.team.nights))},
            {label: 'Average points per game', value: ratio(teamPoints, teamGames)},
            {label: 'Average points per scored season', value: ratio(teamPoints, regular.length)}
        ] : []) as PerformanceMetric[]
    };
}
