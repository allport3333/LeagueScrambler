import { DatePipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { KingQueenPerformance, PerformanceMetric, PlayerFinish, ratio, seasonTotals } from './player-performance';
import { PerformanceMetricsComponent, PerformanceTrendComponent } from './player-performance-display';

@Component({
    selector: 'app-king-queen-season-performance',
    imports: [PerformanceMetricsComponent, PerformanceTrendComponent, DatePipe],
    template: `
        <section aria-labelledby="season-performance">
          <h2 id="season-performance">Season performance</h2>
          @if (data().matchups.length) {
            <app-performance-metrics [metrics]="primary()"></app-performance-metrics>
            <details>
              <summary>Detailed performance statistics</summary>
              <app-performance-metrics [metrics]="secondary()" [secondary]="true"></app-performance-metrics>
              @if (totals().best?.date || totals().lowest?.date) {
                <p>Best matchup {{ totals().best?.date | date:'mediumDate' }} &middot; Lowest matchup {{ totals().lowest?.date | date:'mediumDate' }}</p>
              }
              <p>Credited points include substitute adjustments before drops. Win percentage uses recorded round outcomes.</p>
              @if (data().matchups.length > datedMatchups()) { <p>Night averages use matchups with a verified date.</p> }
            </details>
            <details open>
              <summary>Performance trends</summary>
              <div class="trends">
                <app-performance-trend [title]="totals().points === null ? 'Recorded matchup points' : 'Credited matchup points'"
                  [points]="points()" [reference]="totals().averageScore"></app-performance-trend>
                <div>
                  @if (data().nights > 0) {
                    <label>Round wins by
                      <select [value]="winsGrouping()" (change)="winsGrouping.set($any($event.target).value)">
                        <option value="matchup">Matchup</option><option value="night">League night</option>
                      </select>
                    </label>
                  }
                  <app-performance-trend title="Round wins" [points]="wins()"></app-performance-trend>
                </div>
              </div>
            </details>
          } @else { <p>No eligible scored matchups for this season.</p> }
        </section>
    `,
    styles: `
        section { text-align: center; margin: .35rem auto 1rem; }
        h2 { margin: .5rem 0; font-size: 1.3rem; }
        details { border: 1px solid var(--hub-border, #d8e0ed); border-radius: .4rem; margin: .5rem auto; padding: .2rem .55rem .45rem; }
        summary { padding: .4rem; cursor: pointer; font-weight: 600; }
        p { margin: .3rem 0; font-size: .85rem; }
        .trends { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .6rem; text-align: start; }
        label { display: flex; justify-content: center; gap: .4rem; align-items: center; margin-bottom: .25rem; font-size: .85rem; }
        @media (max-width: 760px) { .trends { grid-template-columns: 1fr; } }
    `
})
export class KingQueenSeasonPerformanceComponent {
    readonly data = input.required<KingQueenPerformance>();
    readonly finish = input<PlayerFinish | null>(null);
    readonly settings = input<Record<string, string>>({});
    readonly final = input(false);
    readonly winsGrouping = signal('matchup');
    readonly totals = computed(() => seasonTotals(this.data(), this.finish(), this.settings()));
    readonly datedMatchups = computed(() => this.data().matchups.filter(matchup => matchup.date).length);
    readonly points = computed(() => this.totals().scores.map((score, index) => ({
        label: score.date ? score.date + ' · ' + (index + 1) : 'Matchup ' + (index + 1),
        value: this.totals().points === null ? score.points : score.credited,
        detail: score.credited !== null && score.credited !== score.points ? score.points + ' recorded points before adjustment' : undefined
    })));
    readonly nights = computed(() => {
        const days = new Map<string, {points: number; wins: number}>();
        for (const score of this.totals().scores) {
            if (score.date) {
                const total = days.get(score.date) ?? {points: 0, wins: 0};
                days.set(score.date, {points: total.points + (score.credited ?? 0), wins: total.wins + score.wins});
            }
        }
        return days;
    });
    readonly wins = computed(() => this.winsGrouping() === 'night'
        ? [...this.nights()].map(([date, value]) => ({label: date, value: value.wins}))
        : this.totals().scores.map((score, index) => ({label: this.points()[index].label, value: score.wins})));
    readonly primary = computed<PerformanceMetric[]>(() => {
        const data = this.data(), totals = this.totals(), finish = this.finish();
        return [
            {label: this.final() ? 'Final season rank' : 'Provisional season rank',
                value: finish ? finish.rank + ' of ' + finish.fieldSize : null, detail: finish?.division},
            {label: 'Official K/Q score', value: finish?.score ?? null},
            {label: 'Average matchup points', value: totals.averageScore},
            {label: 'Average round wins per matchup', value: totals.averageWins},
            {label: 'Average round wins per night', value: ratio(totals.datedWins, data.nights)},
            {label: 'Round win percentage', value: totals.winPercentage, suffix: '%'}
        ];
    });
    readonly secondary = computed<PerformanceMetric[]>(() => {
        const data = this.data(), totals = this.totals(), bestNight = [...this.nights()].sort((a,b) => b[1].points-a[1].points)[0];
        const average = totals.averageScore;
        const consistency = average !== null && totals.matchups >= 3 ? [
            {label: 'Matchup score standard deviation', value: Math.sqrt(totals.scores.reduce((sum, matchup) =>
                sum + (matchup.credited - average) ** 2, 0) / totals.matchups)},
            {label: 'Matchups above average', value: ratio(totals.scores.filter(matchup => matchup.credited > average).length * 100,
                totals.matchups), suffix: '%'}
        ] : [];
        return [
            {label: 'Recorded points', value: data.points}, {label: 'Credited points before drops', value: totals.points},
            {label: 'Round wins', value: data.wins}, {label: 'Scored matchups', value: data.matchups.length},
            {label: 'Scored league nights', value: data.nights}, {label: 'Recorded rounds', value: data.scoredRounds},
            {label: 'Average recorded game score', value: ratio(data.points, data.scoredRounds)},
            {label: 'Best matchup points', value: totals.best?.credited ?? null}, {label: 'Lowest matchup points', value: totals.lowest?.credited ?? null},
            {label: 'Average points per scored night', value: totals.datedPoints === null ? null : ratio(totals.datedPoints, data.nights)},
            {label: 'Best scored night', value: totals.points !== null && bestNight ? bestNight[1].points : null,
                detail: totals.points !== null ? bestNight?.[0] : undefined}, ...consistency
        ];
    });
}
