import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, of, switchMap } from 'rxjs';
import { AuthService } from './auth.service';
import { leagueFormatLabels } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { PlayerLeague, StatisticsService } from './services/statistics.service';

interface ArchivedFinish {
    slug: string;
    name: string;
    division: string;
    rank: number;
    score: number;
    total: number;
}

@Component({
    imports: [MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    styles: [`
        .profile-navigation, .account-settings { display: flex; flex-wrap: wrap; justify-content: center; gap: .5rem; }
        .career-summary { display: flex; justify-content: center; gap: 1rem 2rem; flex-wrap: wrap; margin: 1rem 0 2rem; }
        .career-summary p { margin: 0; text-align: center; }
        .career-summary strong { display: block; font-size: 1.5rem; }
        .history-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 1rem; max-width: 74rem; margin: 0 auto; }
        .season-card { flex: 0 1 17rem; min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center; gap: .5rem; }
        .season-card h3, .season-card p { margin: 0; overflow-wrap: anywhere; }
        .season-card a { margin-top: auto; }
        h2 { text-align: center; }
        @media (max-width: 580px) { .season-card { flex-basis: 100%; } }
    `],
    template: `
        <main class="history">
          <header>
            <div class="profile-navigation"><a mat-button routerLink="/">Home</a><a mat-button routerLink="/past-leagues">Past Leagues</a></div>
            <p>Profile</p>
            @if (profile(); as player) {
              <h1>{{ player.firstName }} {{ player.lastName }}</h1>
              @if (player.gender) { <p>{{ player.gender }}</p> }
            }
          </header>
          @if (error()) {
            <p role="alert">Unable to load this player profile.</p>
          } @else if (!profile()) {
            <p role="status">Loading profile&hellip;</p>
          } @else {
            <section aria-labelledby="career-overview">
              <h2 id="career-overview">Career Overview</h2>
              <div class="career-summary">
                <p><strong>{{ leagues().length }}</strong> League memberships</p>
                <p><strong>{{ archiveCount() }}</strong> Archived seasons</p>
              </div>
            </section>
            <section aria-labelledby="league-history">
              <h2 id="league-history">League History</h2>
              @if (historyError()) { <p role="alert">Some league history could not be loaded.</p> }
              <div class="history-grid">
                @for (league of leagues(); track league.id) {
                  <article class="archive-card season-card">
                    <h3>{{ league.leagueName }}</h3>
                    <p>{{ league.isActive ? 'Current league' : 'Past league' }} &middot; {{ league.isSub ? 'Substitute' : 'Roster member' }}</p>
                    <p>{{ formats[league.format] }}</p>
                    <a mat-stroked-button [routerLink]="['/player-stats-tabs', playerId()]" [queryParams]="{seasonLeague: league.id}">View Season Stats</a>
                  </article>
                }
                @for (finish of archive(); track finish.slug + ':' + finish.division) {
                  <article class="archive-card season-card">
                    <h3>{{ finish.name }}</h3>
                    <p>Historical archive &middot; {{ finish.division }} Standings</p>
                    <p>Rank {{ finish.rank }} &middot; K/Q Score {{ finish.score }} &middot; Total {{ finish.total }}</p>
                    <a mat-stroked-button [routerLink]="['/past-leagues/player', playerId()]" [queryParams]="{season: finish.slug}">View Season Stats</a>
                  </article>
                }
              </div>
              @if (!leagues().length && !archive().length && !historyError()) { <p>No league history is linked to this player.</p> }
            </section>
            @if (accountPlayerId() === playerId()) {
              <section aria-labelledby="account-settings">
                <h2 id="account-settings">Account Settings</h2>
                <div class="account-settings">
                  <a mat-stroked-button routerLink="/connected-accounts">Connected Accounts</a>
                  <a mat-stroked-button routerLink="/change-email">Change Email</a>
                </div>
              </section>
            }
          }
        </main>
    `
})
export class OverallPlayerProfileComponent {
    readonly formats = leagueFormatLabels;
    readonly playerId = signal(0);
    readonly profile = signal<{firstName: string; lastName: string; gender?: string} | null>(null);
    readonly leagues = signal<PlayerLeague[]>([]);
    readonly archive = signal<ArchivedFinish[]>([]);
    readonly accountPlayerId = signal<number | null>(null);
    readonly error = signal(false);
    readonly historyError = signal(false);

    archiveCount(): number {
        return new Set(this.archive().map(finish => finish.slug)).size;
    }

    constructor() {
        const route = inject(ActivatedRoute);
        const stats = inject(StatisticsService);
        const http = inject(HttpClient);
        const login = inject(LoginService);
        inject(AuthService).authenticationState$.pipe(switchMap(signedIn => signedIn
            ? login.getUsersPlayer().pipe(catchError(() => of(null))) : of(null)),
            takeUntilDestroyed()).subscribe(account => this.accountPlayerId.set(account?.playerId ?? null));

        route.paramMap.pipe(switchMap(params => {
            const id = Number(params.get('playerId'));
            this.playerId.set(id);
            this.profile.set(null);
            this.leagues.set([]);
            this.archive.set([]);
            this.error.set(false);
            this.historyError.set(false);
            if (!Number.isSafeInteger(id) || id < 1) {
                this.error.set(true);
                return of(null);
            }
            return forkJoin({
                profile: stats.getPlayerProfile(id),
                leagues: stats.getPlayerLeagues(id).pipe(catchError(() => { this.historyError.set(true); return of([]); })),
                archive: http.get<ArchivedFinish[]>('/api/historical-seasons/players/' + id)
                    .pipe(catchError(() => { this.historyError.set(true); return of([]); }))
            }).pipe(catchError(() => { this.error.set(true); return of(null); }));
        }), takeUntilDestroyed()).subscribe(data => {
            if (!data) return;
            this.profile.set(data.profile);
            this.leagues.set(data.leagues);
            this.archive.set(data.archive);
        });
    }
}
