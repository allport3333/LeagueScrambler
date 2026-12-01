import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { PerformanceMetric, TrendPoint } from './player-performance';

@Component({
    selector: 'app-performance-metrics',
    imports: [DecimalPipe],
    template: `
        <dl class="metrics" [class.secondary]="secondary()" [class.balanced]="balanced()">
          @for (metric of metrics(); track metric.label) {
            <div>
              <dt>{{ metric.label }}</dt>
              <dd>{{ metric.value === null ? '&mdash;' : numeric(metric.value) ? (metric.value | number:'1.0-2') : metric.value }}{{ metric.value !== null ? metric.suffix : '' }}</dd>
              @if (metric.detail) { <dd class="detail">{{ metric.detail }}</dd> }
            </div>
          }
        </dl>
    `,
    styles: `
        .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
          gap: .5rem; margin: .65rem auto; max-width: 68rem; text-align: center; }
        .metrics > div { display: flex; flex-direction: column; gap: .25rem; justify-content: center;
          border: 1px solid var(--hub-border, #d8e0ed); border-radius: .4rem; padding: .55rem .4rem;
          background: var(--hub-section, #f5f8fc); min-width: 0; }
        dt { font-size: .825rem; font-weight: 500; }
        dd { margin: 0; font-size: 1.45rem; font-weight: 700; overflow-wrap: anywhere; }
        .detail { font-size: .78rem; font-weight: 400; color: var(--hub-muted, #596575); }
        .secondary > div { padding: .35rem; background: transparent; }
        .secondary dd:not(.detail) { font-size: 1.05rem; }
        .balanced { display: flex; flex-wrap: wrap; justify-content: center; max-width: 52rem; }
        .balanced > div { flex: 0 0 9.5rem; box-sizing: border-box; }
        @media (max-width: 540px) {
            .metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
            .balanced > div { flex-basis: calc((100% - .5rem) / 2); }
        }
    `
})
export class PerformanceMetricsComponent {
    readonly metrics = input.required<PerformanceMetric[]>();
    readonly secondary = input(false);
    readonly balanced = input(false);
    numeric(value: number | string): value is number { return typeof value === 'number'; }
}

@Component({
    selector: 'app-performance-trend',
    imports: [DecimalPipe],
    template: `
        <figure>
          <figcaption>{{ title() }}</figcaption>
          @if (reference() !== null) { <p class="reference">Average {{ reference() | number:'1.0-2' }}{{ suffix() }}</p> }
          <ul>
            @for (point of points(); track $index) {
              <li>
                <span class="label">{{ point.label }}</span>
                <span class="bar" aria-hidden="true">
                  <span class="fill" [style.width.%]="percent(point.value)"></span>
                  @if (reference() !== null) { <span class="marker" [style.left.%]="percent(reference())"></span> }
                </span>
                <strong>{{ point.value | number:'1.0-2' }}{{ suffix() }}</strong>
                @if (point.detail) { <small>{{ point.detail }}</small> }
              </li>
            }
          </ul>
        </figure>
    `,
    styles: `
        figure { margin: 0; padding: .6rem .75rem; border: 1px solid var(--hub-border, #d8e0ed);
          border-radius: .4rem; background: var(--hub-surface, #fff); }
        figcaption { text-align: center; font-weight: 700; }
        .reference { text-align: center; margin: 0; font-size: .8rem; }
        ul { padding: 0; margin: .45rem 0 0; list-style: none; max-height: 15rem; overflow: auto; }
        li { display: grid; grid-template-columns: minmax(4.5rem, 1.4fr) minmax(2rem, 2fr) auto;
          align-items: center; gap: .2rem .45rem; margin: .2rem 0; font-size: .82rem; }
        .label { overflow-wrap: anywhere; }
        .bar { position: relative; height: .65rem; border-radius: .2rem; background: var(--hub-section, #e7eef6); }
        .fill { display: block; height: 100%; border-radius: inherit; background: var(--hub-link, #284f8e); }
        .marker { position: absolute; inset-block: -.1rem; border-left: 2px solid var(--hub-heading, #192e48); }
        small { grid-column: 1 / -1; color: var(--hub-muted, #596575); }
    `
})
export class PerformanceTrendComponent {
    readonly title = input.required<string>();
    readonly points = input.required<TrendPoint[]>();
    readonly reference = input<number | null>(null);
    readonly maximum = input<number>();
    readonly suffix = input('');
    private readonly extent = computed(() => this.maximum() ?? Math.max(1, ...this.points().map(point => point.value)));
    percent(value: number) { return Math.min(100, Math.max(0, value / this.extent() * 100)); }
}
