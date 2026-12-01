import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';

interface Results {
    name: string;
    activityType?: number;
    date?: string;
    teams?: {dateOfTeam: string; scrambleNumber: number; players: string[]; scores: {roundId: number; roundScore: number; roundWon: boolean | null}[]}[];
    sets?: {number: number; bye: boolean; team: string[]; scores: {game: number; for: number; against: number}[]}[];
}

@Component({
    imports: [MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    styles: [`.results-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: .8rem; }
        .results-grid article { width: min(100%, 24rem); }
        ul { list-style: none; padding: 0; }`],
    template: `
        <main class="history">
          <header>
            <a mat-button [routerLink]="['/profile', playerId()]">Back to Profile</a>
            <h1>{{ result()?.name || 'Player Activity' }}</h1>
            @if (result(); as activity) {
              <p>{{ activity.activityType === 2 ? 'Tournament Results' : 'Pickup Results' }}</p>
              @if (activity.date) { <p>{{ activity.date }}</p> }
            }
          </header>
          @if (error()) { <p role="alert">These results are unavailable.</p> }
          @else if (!result()) { <p role="status">Loading results&hellip;</p> }
          @else {
            <div class="results-grid">
              @for (team of result().teams || []; track $index) {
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
              @for (set of result().sets || []; track set.number) {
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
              @if (!result().teams?.length && !result().sets?.length) { <p>No saved assignments or scores for this player.</p> }
            </div>
          }
        </main>
    `
})
export class PlayerActivityResultsComponent {
    readonly playerId = signal(0);
    readonly result = signal<Results | null>(null);
    readonly error = signal(false);

    constructor() {
        const http = inject(HttpClient);
        inject(ActivatedRoute).paramMap.pipe(switchMap(params => {
            const player = Number(params.get('playerId'));
            this.playerId.set(player);
            this.result.set(null);
            this.error.set(false);
            const session = params.get('sessionId');
            const url = session
                ? '/api/pickup/sessions/' + encodeURIComponent(session) + '/players/' + player + '/results'
                : '/api/player-activity/' + player + '/events/' + Number(params.get('eventId'));
            return http.get<Results>(url).pipe(catchError(() => { this.error.set(true); return of(null); }));
        }), takeUntilDestroyed()).subscribe(result => this.result.set(result));
    }
}
