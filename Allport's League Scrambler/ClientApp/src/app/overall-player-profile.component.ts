import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, forkJoin, of, switchMap } from 'rxjs';
import { AuthService } from './auth.service';
import { leagueFormatLabels } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { StatisticsService } from './services/statistics.service';

interface ArchivedFinish {
    slug: string;
    name: string;
    sourceLeagueId?: number;
    division: string;
    rank: number;
    score: number;
    total: number;
}

interface Activity {
    id: number;
    name: string;
    activityType: number;
    isActive: boolean;
    format: number;
    isSub: boolean;
    registered: boolean;
    legacy: boolean;
    participated: boolean;
    assigned: boolean;
    checkedIn: boolean;
    date: string | null;
    scrambles: number;
    scoredRounds: number;
    roundWins: number;
    tournamentStatus: string | null;
}

interface ActivityHistory { activities: Activity[]; legacyPickupDates: number; }

interface PickupHistory {
    id: string;
    name: string;
    date: string;
    sport: string;
    sets: number;
    byes: number;
    scoredGames: number;
    wins: number;
    losses: number;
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
        section + section { margin-top: 1.5rem; }
        @media (max-width: 580px) {
            .season-card { flex-basis: 100%; }
            .career-summary { gap: .75rem; }
            .career-summary p { flex: 0 1 calc(50% - .75rem); font-size: .9rem; }
        }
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
              <p>Detailed statistics are unavailable for some past events.</p>
              <div class="career-summary">
                <p><strong>{{ verifiedLeagueCount() }}</strong> Recorded league seasons</p>
                <p><strong>{{ tournamentAppearances() }}</strong> Recorded tournament appearances</p>
                <p><strong>{{ pickups().length + legacyPickupDates() }}</strong> Pickup sessions</p>
              </div>
            </section>
            @if (archive().length || recordedLeagueRounds() || pickupScoreCount()) {
              <div class="career-summary">
                @if (archive().length) {
                  <p><strong>{{ bestArchivedFinish() }}</strong> Best archived K/Q rank</p>
                }
                @if (recordedLeagueRounds()) {
                  <p><strong>{{ recordedLeagueRounds() }}</strong> Recorded league K/Q rounds</p>
                  <p><strong>{{ recordedLeagueWins() }}</strong> Recorded league K/Q round wins</p>
                }
                @if (pickupScoreCount()) {
                  <p><strong>{{ pickupScoreCount() }}</strong> Scored pickup games</p>
                  <p><strong>{{ pickupWins() }} / {{ pickupLosses() }}</strong> Pickup wins / losses</p>
                }
              </div>
            }
            <section aria-labelledby="league-history">
              <h2 id="league-history">League History</h2>
              @if (historyError()) { <p role="alert">Some league history could not be loaded.</p> }
              <div class="history-grid">
                @for (league of leagues(); track league.id) {
                  <article class="archive-card season-card">
                    <h3>{{ league.name }}</h3>
                    <p>{{ league.isActive ? 'Current league' : 'Past league' }} &middot; {{ league.isSub ? 'Substitute' : league.registered ? 'Roster member' : 'Recorded participant' }}</p>
                    <p>{{ formats[league.format] }}</p>
                    @if (league.scoredRounds) { <p>{{ league.scoredRounds }} scored K/Q rounds</p> }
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
            <section aria-labelledby="tournament-history">
              <h2 id="tournament-history">Tournament History</h2>
              <div class="history-grid">
                @for (event of tournaments(); track event.id) {
                  <article class="archive-card season-card">
                    <h3>{{ event.name }}</h3>
                    <p>{{ event.assigned ? 'Recorded participant' : event.checkedIn ? 'Checked in' : 'Registered' }}</p>
                    @if (event.tournamentStatus) { <p>{{ event.tournamentStatus }}</p> }
                    @if (event.date) { <p>{{ event.date }}</p> }
                    @if (event.scoredRounds) { <p>{{ event.scoredRounds }} scored games</p> }
                    <a mat-stroked-button [routerLink]="['/profile', playerId(), 'event', event.id]">View Tournament Results</a>
                  </article>
                } @empty {
                  @if (!historyError()) { <p>No tournament history recorded.</p> }
                }
              </div>
            </section>
            <section aria-labelledby="pickup-history">
              <h2 id="pickup-history">Pickup History</h2>
              <div class="history-grid">
                @for (event of legacyPickups(); track event.id) {
                  <article class="archive-card season-card">
                    <h3>{{ event.name }}</h3>
                    <p>{{ event.assigned ? 'Recorded participant' : event.checkedIn ? 'Checked in' : 'Roster member' }}</p>
                    @if (event.scrambles) { <p>{{ event.scrambles }} saved draws</p> }
                    <a mat-stroked-button [routerLink]="['/profile', playerId(), 'event', event.id]">View Pickup Session</a>
                  </article>
                }
                @for (session of pickups(); track session.id) {
                  <article class="archive-card season-card">
                    <h3>{{ session.name }}</h3>
                    <p>{{ session.date }} &middot; {{ session.sport }}</p>
                    @if (session.sets) { <p>{{ session.sets }} saved game sets @if (session.byes) { &middot; {{ session.byes }} byes }</p> }
                    @if (session.scoredGames) { <p>{{ session.scoredGames }} scored games</p> }
                    <a mat-stroked-button [routerLink]="['/profile', playerId(), 'pickup', session.id]">View Pickup Session</a>
                  </article>
                }
                @if (!legacyPickups().length && !pickups().length && !historyError()) { <p>No pickup sessions recorded.</p> }
              </div>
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
    readonly leagues = signal<Activity[]>([]);
    readonly tournaments = signal<Activity[]>([]);
    readonly legacyPickups = signal<Activity[]>([]);
    readonly pickups = signal<PickupHistory[]>([]);
    readonly legacyPickupDates = signal(0);
    readonly archive = signal<ArchivedFinish[]>([]);
    readonly accountPlayerId = signal<number | null>(null);
    readonly error = signal(false);
    readonly historyError = signal(false);

    verifiedLeagueCount(): number {
        const keys = this.leagues().filter(league => league.participated).map(league => 'league:' + league.id);
        for (const finish of this.archive()) keys.push(finish.sourceLeagueId ? 'league:' + finish.sourceLeagueId : 'archive:' + finish.slug);
        return new Set(keys).size;
    }

    tournamentAppearances(): number { return this.tournaments().filter(event => event.assigned).length; }
    bestArchivedFinish(): number { return Math.min(...this.archive().map(finish => finish.rank)); }
    recordedLeagueRounds(): number { return this.leagues().reduce((total, league) => total + league.scoredRounds, 0); }
    recordedLeagueWins(): number { return this.leagues().reduce((total, league) => total + league.roundWins, 0); }
    pickupScoreCount(): number { return this.pickups().reduce((total, session) => total + session.scoredGames, 0); }
    pickupWins(): number { return this.pickups().reduce((total, session) => total + session.wins, 0); }
    pickupLosses(): number { return this.pickups().reduce((total, session) => total + session.losses, 0); }

    constructor() {
        const route = inject(ActivatedRoute);
        const stats = inject(StatisticsService);
        const http = inject(HttpClient);
        const login = inject(LoginService);
        const authentication = inject(AuthService).authenticationState$;
        authentication.pipe(switchMap(signedIn => signedIn
            ? login.getUsersPlayer().pipe(catchError(() => of(null))) : of(null)),
            takeUntilDestroyed()).subscribe(account => this.accountPlayerId.set(account?.playerId ?? null));

        combineLatest([route.paramMap, authentication]).pipe(switchMap(([params, signedIn]) => {
            const id = Number(params.get('playerId'));
            this.playerId.set(id);
            this.profile.set(null);
            this.leagues.set([]);
            this.archive.set([]);
            this.tournaments.set([]);
            this.legacyPickups.set([]);
            this.pickups.set([]);
            this.legacyPickupDates.set(0);
            this.error.set(false);
            this.historyError.set(false);
            if (!Number.isSafeInteger(id) || id < 1) {
                this.error.set(true);
                return of(null);
            }
            if (signedIn === null) return of(null);
            return forkJoin({
                profile: stats.getPlayerProfile(id),
                history: http.get<ActivityHistory>('/api/player-activity/' + id)
                    .pipe(catchError(() => { this.historyError.set(true); return of({activities: [], legacyPickupDates: 0}); })),
                pickups: signedIn ? http.get<PickupHistory[]>('/api/pickup/players/' + id + '/history')
                    .pipe(catchError(() => { this.historyError.set(true); return of([]); })) : of([]),
                archive: http.get<ArchivedFinish[]>('/api/historical-seasons/players/' + id)
                    .pipe(catchError(() => { this.historyError.set(true); return of([]); }))
            }).pipe(catchError(() => { this.error.set(true); return of(null); }));
        }), takeUntilDestroyed()).subscribe(data => {
            if (!data) return;
            this.profile.set(data.profile);
            this.leagues.set(data.history.activities.filter(event => event.activityType === 1));
            this.tournaments.set(data.history.activities.filter(event => event.activityType === 2));
            this.legacyPickups.set(data.history.activities.filter(event => event.activityType === 3 && event.participated));
            this.legacyPickupDates.set(data.history.legacyPickupDates);
            this.pickups.set(data.pickups);
            this.archive.set(data.archive);
        });
    }
}
