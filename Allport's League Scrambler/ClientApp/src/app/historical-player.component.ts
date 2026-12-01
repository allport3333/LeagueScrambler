import { AuthService } from './auth.service';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, EMPTY, of, switchMap } from 'rxjs';

interface HistoricalPlayerSeason {
    slug: string;
    seasonName: string;
    result: {name: string; division: string; rank: number; score: number; total: number; weeks: number[]};
}

@Component({
    imports: [MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    template: `
        <main class="history">
          <header>
            <a mat-button routerLink="/past-leagues">Back to Past Leagues</a>
            <h1>{{ results()?.[0]?.result?.name || 'Historical Player' }}</h1>
            <p>Season Stats</p>
            @if (results()?.length) {
              <a mat-stroked-button [routerLink]="['/profile', playerId]">View Player Profile</a>
            }
          </header>
          @if (error()) {
            <p role="alert">Could not load historical results.</p>
          } @else if (!results()) {
            <p role="status">Loading historical results…</p>
          } @else {
            @for (entry of results(); track entry.slug + entry.result.division) {
              <section class="archive-card historical-player-season">
                <h2>{{ entry.seasonName }}</h2>
                <p>{{ entry.result.division }} Standings</p>
                <p>Rank <strong>{{ entry.result.rank }}</strong> · K/Q Score <strong>{{ entry.result.score }}</strong>
                  · Total <strong>{{ entry.result.total }}</strong></p>
                <div class="archive-scroll" role="region" aria-label="Historical weekly scores" tabindex="0">
                  <table>
                    <thead><tr>@for (score of entry.result.weeks; track $index) { <th scope="col">Week {{ $index + 1 }}</th> }</tr></thead>
                    <tbody><tr>@for (score of entry.result.weeks; track $index) { <td>{{ score }}</td> }</tr></tbody>
                  </table>
                </div>
                <a mat-stroked-button class="archive-share" [routerLink]="['/historical-seasons', entry.slug]"
                   [queryParams]="{view: entry.result.division.toLowerCase()}">View Season Standings</a>
              </section>
            } @empty { <p>No historical results are linked to this player.</p> }
          }
        </main>
    `
})
export class HistoricalPlayerComponent {
    readonly results = signal<HistoricalPlayerSeason[] | null>(null);
    readonly error = signal(false);
    playerId: number;

    constructor() {
        const route = inject(ActivatedRoute);
        const http = inject(HttpClient);
        combineLatest([route.paramMap, route.queryParamMap, inject(AuthService).authenticationState$]).pipe(switchMap(([params, , signedIn]) => {
            this.playerId = Number(params.get('playerId'));
            this.error.set(false);
            this.results.set(null);
            if (signedIn === null) return EMPTY;
            return Number.isSafeInteger(this.playerId) && this.playerId > 0
                ? http.get<HistoricalPlayerSeason[]>('/api/historical-seasons/players/' + this.playerId + '/results')
                    .pipe(catchError(() => { this.error.set(true); return of([]); }))
                : of([]);
        }), takeUntilDestroyed()).subscribe(results => {
            const requested = route.snapshot.queryParamMap.get('season');
            this.results.set(requested ? results.filter(entry => entry.slug === requested) : results);
        });
    }
}
