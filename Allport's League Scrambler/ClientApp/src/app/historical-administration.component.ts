import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RedirectCommand, ResolveFn, Router, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';

export interface HistoricalTools {
    classifications: boolean;
    events: boolean;
    seasons: boolean;
    ratings?: boolean;
}

export const historicalAdministration = '/api/historical-administration';

export const resolveHistoricalTools: ResolveFn<HistoricalTools> = route => {
    const router = inject(Router);
    const denied = new RedirectCommand(router.parseUrl('/access-denied'));
    return inject(HttpClient).get<HistoricalTools>(historicalAdministration).pipe(
        map(tools => {
            const required = route.data['historicalTool'] as keyof HistoricalTools | undefined;
            const allowed = required ? tools[required] : Object.values(tools).some(Boolean);
            return allowed ? tools : denied;
        }),
        catchError(error => error.status === 401 || error.status === 403 ? of(denied) : Promise.reject(error))
    );
};

@Component({
    imports: [RouterLink],
    template: `
        <main>
          <h1>Administration</h1>
          <section aria-labelledby="historical-admin">
            <h2 id="historical-admin">Historical Data Administration</h2>
            <div class="tools">
              @for (tool of tools; track tool.route) {
                @if (access[tool.key]) {
                  <article>
                    <h3>{{ tool.name }}</h3>
                    <p>{{ tool.description }}</p>
                    <a class="btn btn-outline-secondary" [routerLink]="tool.route"
                       [attr.aria-label]="'Open ' + tool.name">Open</a>
                  </article>
                }
              }
            </div>
          </section>
        </main>
    `,
    styles: [`
        main { max-width: 72rem; margin: 1.75rem auto; text-align: center; }
        h2 { font-size: 1.25rem; margin: 1.25rem 0 .75rem; }
        h3 { font-size: 1.075rem; }
        .tools { display: flex; gap: 1rem; flex-wrap: wrap; justify-content: center; }
        article { flex: 1 1 16rem; max-width: 21rem; min-width: 0; padding: 1rem; display: flex;
            flex-direction: column; align-items: center; border: 1px solid var(--hub-border);
            background: var(--hub-surface); border-radius: .5rem; }
        article a { margin-top: auto; }
    `]
})
export class HistoricalAdministrationComponent {
    readonly access = inject(ActivatedRoute).snapshot.data['tools'] as HistoricalTools;
    readonly tools = [
        { key: 'ratings', name: 'Overall Wallyball Standings', route: '/overall-wallyball-standings',
            description: 'Compare current skill and career performance across verified Wallyball games.' },
        { key: 'classifications', name: 'Review Legacy Event Types', route: '/legacy-event-classification',
            description: 'Review and correct how older leagues, tournaments, and pickup events are classified.' },
        { key: 'events', name: 'Historical Event Review', route: '/historical-event-review',
            description: 'Inspect saved results and close past leagues and tournaments.' },
        { key: 'seasons', name: 'Historical Season Administration', route: '/historical-season-administration',
            description: 'Review imported seasons, archived results, and player identity links.' }
    ] as const;
}
