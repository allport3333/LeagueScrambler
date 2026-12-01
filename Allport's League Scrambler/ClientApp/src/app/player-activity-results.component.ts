import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, finalize, of, startWith, Subject, switchMap, timeout } from 'rxjs';
import { PageLoadingComponent } from './page-loading.component';
import { backgroundPageRequest, PageReadiness } from './page-readiness';
import { TournamentResults, TournamentResultsComponent } from './tournament-results.component';

interface PickupResults {
    name: string;
    activityType?: number;
    date?: string;
    teams?: {dateOfTeam: string; scrambleNumber: number; players: string[]; scores: {roundId: number; roundScore: number; roundWon: boolean | null}[]}[];
    sets?: {number: number; bye: boolean; team: string[]; scores: {game: number; for: number; against: number}[]}[];
}

@Component({
    imports: [MatButtonModule, RouterLink, PageLoadingComponent, TournamentResultsComponent],
    styleUrl: './historical-seasons.component.css',
    styles: [`.results-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: .8rem; }
        .results-grid article { width: min(100%, 24rem); }
        ul { list-style: none; padding: 0; }`],
    template: `
        <main class="history">
          @if (error()) {
            <header>
              <a mat-button [routerLink]="['/profile', playerId()]">Back to Profile</a>
              <p role="alert">These results are unavailable.</p>
              <button mat-stroked-button type="button" (click)="retry.next()">Retry</button>
            </header>
          } @else if (!result()) {
            <app-page-loading label="Loading results"></app-page-loading>
          } @else {
            <a mat-button [routerLink]="['/profile', playerId()]">Back to Profile</a>
            @if (tournament(); as event) {
              <app-tournament-results [data]="event" [playerId]="playerId()"></app-tournament-results>
            } @else if (pickup(); as activity) {
              <header>
                <h1>{{ activity.name }}</h1>
                <p>Pickup Results</p>
                @if (activity.date) { <p>{{ activity.date }}</p> }
              </header>
              <div class="results-grid">
                @for (team of activity.teams || []; track $index) {
                  <article class="archive-card">
                    <h2>Draw {{ team.scrambleNumber }}</h2>
                    <p>{{ team.dateOfTeam.slice(0, 10) }}</p>
                    <p>{{ team.players.join(', ') }}</p>
                    <ul aria-label="Recorded team scores">
                      @for (score of team.scores; track $index) {
                        <li>Game {{ score.roundId }} &middot; Team score {{ score.roundScore }}</li>
                      } @empty { <li>No scores recorded.</li> }
                    </ul>
                  </article>
                }
                @for (set of activity.sets || []; track set.number) {
                  <article class="archive-card">
                    <h2>Game Set {{ set.number }}</h2>
                    @if (set.bye) { <p>Bye</p> }
                    @else {
                      <p>{{ set.team.join(', ') }}</p>
                      <ul aria-label="Recorded matchup scores">
                        @for (score of set.scores; track score.game) {
                          <li>Game {{ score.game }} &middot; {{ score.for }} to {{ score.against }}</li>
                        } @empty { <li>No scores recorded.</li> }
                      </ul>
                    }
                  </article>
                }
                @if (!activity.teams?.length && !activity.sets?.length) { <p>No saved assignments or scores for this player.</p> }
              </div>
            }
          }
        </main>
    `
})
export class PlayerActivityResultsComponent {
    readonly playerId = signal(0);
    readonly result = signal<PickupResults | TournamentResults | null>(null);
    readonly tournament = computed(() => {
        const result = this.result();
        return result?.activityType === 2 && 'drawHistory' in result ? result : null;
    });
    readonly pickup = computed(() => {
        const result = this.result();
        return result && !('drawHistory' in result) ? result : null;
    });
    readonly retry = new Subject<void>();
    readonly error = signal(false);

    constructor() {
        const http = inject(HttpClient);
        const page = inject(PageReadiness);
        inject(ActivatedRoute).paramMap.pipe(switchMap(params => this.retry.pipe(startWith(undefined), switchMap(() => {
            const player = Number(params.get('playerId'));
            this.playerId.set(player);
            this.result.set(null);
            this.error.set(false);
            const session = params.get('sessionId');
            const url = session
                ? '/api/pickup/sessions/' + encodeURIComponent(session) + '/players/' + player + '/results'
                : '/api/player-activity/' + player + '/events/' + Number(params.get('eventId'));
            const release = page.hold();
            return http.get<PickupResults | TournamentResults>(url, {context: backgroundPageRequest()}).pipe(
                timeout(35000),
                catchError(() => { this.error.set(true); return of(null); }),
                finalize(() => release?.())
            );
        }))), takeUntilDestroyed()).subscribe(result => this.result.set(result));
    }
}
