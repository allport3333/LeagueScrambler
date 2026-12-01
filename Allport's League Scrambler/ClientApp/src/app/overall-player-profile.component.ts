import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, filter, forkJoin, from, map, merge, mergeMap, Observable, of, startWith, Subject, switchMap, tap, timeout } from 'rxjs';
import { AuthService } from './auth.service';
import { leagueFormatLabels, supportsFixedTeams, supportsKingQueen } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { StatisticsService } from './services/statistics.service';
import { PlayerService } from './services/player.service';
import { transformKingQueenStandings } from './league-standings/king-queen-standings';
import { compareTeamStandings, SavedTeamStanding } from './league-team-standings/team-standings-order';

type Source = 'identity' | 'events' | 'tournament' | 'legacyPickup' | 'archive' | 'pickup' | 'account';
type LoadState = 'loading' | 'ready' | 'error';
interface Finish {
    division: string;
    rank: number;
    fieldSize: number;
    score: number;
    total: number;
}
interface Performance {
    individual: Finish | null;
    teams: (SavedTeamStanding & {rank: number})[];
    failed: boolean;
}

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
    standingsSettings?: Record<string, string>;
    leagueStatus?: string;
    kingQueenFinal?: boolean;
    dateConflict?: boolean;
    recordedDate?: string | null;
    teamIds?: number[];
    hasFixedTeams?: boolean;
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
    imports: [MatButtonModule, RouterLink, NgTemplateOutlet],
    styleUrl: './historical-seasons.component.css',
    styles: [`
        .profile-navigation, .account-settings { display: flex; flex-wrap: wrap; justify-content: center; gap: .5rem; }
        .career-summary { display: flex; justify-content: center; gap: .6rem; flex-wrap: wrap; margin: .6rem auto; max-width: 74rem; }
        .career-summary p { flex: 0 1 9rem; margin: 0; padding: .55rem .45rem; font-size: .875rem; }
        .finish-seasons span { display: block; }
        .skeleton { background: var(--hub-section, #e5ecf3); display: block; border-radius: .25rem; margin: .55rem auto; }
        .skeleton.line { height: .9rem; width: 62%; }
        .skeleton.short { width: 38%; }
        .skeleton.name { height: 2.4rem; width: min(78%, 23rem); }
        .skeleton-card { pointer-events: none; min-height: 6.5rem; }
        @media (prefers-reduced-motion: no-preference) {
            .skeleton { animation: profile-pulse 1.5s ease-in-out infinite alternate; }
            @keyframes profile-pulse { to { opacity: .5; } }
        }
        .career-summary strong { display: block; font-size: 1.4rem; line-height: 1.15; }
        .load-status { margin: .4rem 0; }
        .season-card .result { border-top: 1px solid var(--hub-border, #ccd8e4); padding-top: .35rem; width: 100%; }
        .season-card h3 { font-size: 1.15rem; }
        .history-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 1rem; max-width: 74rem; margin: 0 auto; }
        .season-card { flex: 0 1 17rem; min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center; gap: .5rem; }
        .season-card h3, .season-card p { margin: 0; overflow-wrap: anywhere; }
        .season-card a { margin-top: auto; }
        h2 { text-align: center; }
        section + section { margin-top: 1.25rem; }
        @media (max-width: 580px) {
            .season-card { flex-basis: 100%; }
            .career-summary { gap: .75rem; }
            .career-summary p { flex-basis: calc(50% - .75rem); }
        }
    `],
    template: `
        <main class="history">
          <ng-template #historySkeleton>
            <div class="history-grid" aria-hidden="true">
              @for (placeholder of placeholders; track placeholder) {
                <div class="archive-card season-card skeleton-card">
                  <span class="skeleton line"></span><span class="skeleton line short"></span>
                  <span class="skeleton line"></span>
                </div>
              }
            </div>
          </ng-template>
          <header>
            <div class="profile-navigation"><a mat-button routerLink="/">Home</a><a mat-button routerLink="/past-leagues">Past Leagues</a></div>
            <p>Profile</p>
            @if (profile(); as player) {
              <h1>{{ player.firstName }} {{ player.lastName }}</h1>
              @if (player.gender) { <p>{{ player.gender }}</p> }
            } @else if (states.identity() === 'loading') {
              <span class="skeleton name" aria-hidden="true"></span>
              <span class="skeleton line short" aria-hidden="true"></span>
            }
          </header>
          @if (states.identity() === 'error' && !profile()) {
            <p role="alert">Unable to load this player profile.</p>
            <button mat-stroked-button (click)="retry('identity')">Retry Profile</button>
          } @else {
            @if (states.identity() === 'loading' && !profile()) { <p role="status">Loading profile&hellip;</p> }
            @if (metrics().length || careerPending()) {
              <section aria-labelledby="career-overview">
                <h2 id="career-overview">Career Overview</h2>
                <div class="career-summary">
                  @for (metric of metrics(); track metric.label) {
                    <p class="archive-card"><strong>{{ metric.value }}</strong>{{ metric.label }}
                      @if (metric.seasons?.length) {
                        <small class="finish-seasons">
                          @for (season of metric.seasons; track season) { <span>{{ season }}</span> }
                        </small>
                      }
                    </p>
                  }
                  @if (careerPending()) {
                    <p class="archive-card" aria-hidden="true"><span class="skeleton line short"></span><span class="skeleton line"></span></p>
                    @if (!metrics().length) {
                      <p class="archive-card" aria-hidden="true"><span class="skeleton line short"></span><span class="skeleton line"></span></p>
                    }
                  }
                </div>
                @if (careerPending()) { <p role="status">Loading career results&hellip;</p> }
                @else if (careerUnavailable()) { <p>Some career results are unavailable.</p> }
              </section>
            }
            @for (source of historySources; track source) {
              @if (states[source]() === 'loading') {
                <p class="load-status" role="status">Loading {{ sourceLabels[source] }}&hellip;</p>
                @if (showHistorySkeleton(source)) {
                  <ng-container [ngTemplateOutlet]="historySkeleton"></ng-container>
                }
              } @else if (states[source]() === 'error') {
                <div class="load-status" role="alert">
                  Could not load {{ sourceLabels[source] }}.
                  <button mat-button (click)="retry(source)">Retry {{ sourceLabels[source] }}</button>
                </div>
              }
            }
            @if (leagues().length || archive().length) {
            <section aria-labelledby="league-history">
              <h2 id="league-history">League History</h2>
              <div class="history-grid">
                @for (league of leagues(); track league.id) {
                  <article class="archive-card season-card">
                    <h3>{{ league.name }}</h3>
                    <p>{{ (league.leagueStatus ?? (league.isActive ? 'Current' : 'Ended')) + ' league' }} &middot; {{ league.isSub ? 'Substitute' : league.registered ? 'Roster member' : 'Recorded participant' }}</p>
                    <p>{{ formats[league.format] }}</p>
                    @if (!performance()[league.id] && (league.scoredRounds || league.teamIds?.length)) {
                      <span aria-hidden="true" class="skeleton line"></span>
                    }
                    @if (performance()[league.id]; as result) {
                      @if (standingsPending(league.id)) { <small>Updating standings&hellip;</small> }
                      @if (result.individual; as individual) {
                        <div class="result">
                          <p><strong>{{ individual.division }} Standings</strong></p>
                          <p>{{ league.kingQueenFinal || league.leagueStatus === 'Completed' ? 'Final rank' : league.isActive ? 'Current rank' : 'Recorded rank' }} {{ individual.rank }} of {{ individual.fieldSize }}</p>
                          <p>K/Q Score {{ individual.score }} &middot; Total {{ individual.total }}</p>
                        </div>
                      }
                      @for (team of result.teams; track team.teamId) {
                        <div class="result">
                          <p><strong>{{ team.teamName }}</strong> @if (team.division) { &middot; {{ team.division }} }</p>
                          <p>{{ league.leagueStatus === 'Completed' ? 'Final rank' : league.isActive ? 'Current rank' : 'Recorded rank' }} {{ team.rank }} &middot; {{ team.wins }} W / {{ team.losses }} L</p>
                        </div>
                      }
                      @if (result.failed) {
                        <p>Could not refresh standings.</p>
                        <button mat-button (click)="retry('events')">Retry league standings</button>
                      }
                      @if (league.scoredRounds) { <small>{{ league.scoredRounds }} scored K/Q rounds</small> }
                    }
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
            </section>
            }
            @if (tournaments().length) {
            <section aria-labelledby="tournament-history">
              <h2 id="tournament-history">Tournament History</h2>
              <div class="history-grid">
                @for (event of tournaments(); track event.id) {
                  <article class="archive-card season-card">
                    <h3>{{ event.name }}</h3>
                    <p>{{ event.assigned ? 'Recorded participant' : event.checkedIn ? 'Checked in' : 'Registered' }}</p>
                    @if (event.tournamentStatus) { <p>{{ event.tournamentStatus }}</p> }
                    @if (event.dateConflict) {
                      <small>Configured {{ event.date }} @if (event.recordedDate) { &middot; Saved draws {{ event.recordedDate }} }</small>
                    } @else if (event.date) { <p>{{ event.date }}</p> }
                    @if (!performance()[event.id] && (event.scoredRounds || event.teamIds?.length)) {
                      <span aria-hidden="true" class="skeleton line"></span>
                    }
                    @if (performance()[event.id]?.individual; as finish) {
                      <p class="result">{{ placementLabel(event) }}
                        <strong>{{ finish.rank }} of {{ finish.fieldSize }}</strong> &middot; {{ finish.division }}</p>
                      <p>{{ event.tournamentStatus === 'Completed' ? 'Final score' : 'Score' }} {{ finish.score }}</p>
                    } @else if (performance()[event.id]?.teams?.length) {
                      @for (team of performance()[event.id].teams; track team.teamId) {
                        <div class="result"><p><strong>{{ team.teamName }}</strong> @if (team.division) { &middot; {{ team.division }} }</p>
                          <p>{{ placementLabel(event) }} {{ team.rank }} &middot; {{ team.wins }} W / {{ team.losses }} L</p></div>
                      }
                    } @else if (event.tournamentStatus === 'Ended' || performance()[event.id]?.failed) {
                      <p>Placement unavailable</p>
                    }
                    @if (performance()[event.id] && standingsPending(event.id)) { <small>Updating standings&hellip;</small> }
                    @if (performance()[event.id]?.failed) {
                        <p>Could not refresh standings.</p>
                        <button mat-button (click)="retry('tournament')">Retry tournament standings</button>
                    }
                    @if (event.scoredRounds) { <small>{{ event.scoredRounds }} scored games</small> }
                    <a mat-stroked-button [routerLink]="['/profile', playerId(), 'event', event.id]">View Tournament Results</a>
                  </article>
                }
              </div>
            </section>
            }
            @if (legacyPickups().length || pickups().length) {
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
              </div>
            </section>
            }
            @if (historyComplete() && !leagues().length && !archive().length && !tournaments().length && !legacyPickups().length && !pickups().length) {
              <p>No activity history recorded.</p>
            }
            @if (states.account() === 'error') {
              <p role="alert">Could not verify account settings. <button mat-button (click)="retry('account')">Retry</button></p>
            }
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
    readonly states = {
        identity: signal<LoadState>('loading'), events: signal<LoadState>('loading'),
        tournament: signal<LoadState>('loading'), legacyPickup: signal<LoadState>('loading'),
        archive: signal<LoadState>('loading'), pickup: signal<LoadState>('loading'), account: signal<LoadState>('ready')
    };
    readonly placeholders = [1, 2];
    readonly historySources = ['events', 'archive', 'tournament', 'legacyPickup', 'pickup'] as const;
    readonly sourceLabels = {events: 'league history', archive: 'archived seasons', tournament: 'tournament history',
        legacyPickup: 'historical pickup', pickup: 'pickup sessions'};
    private readonly pendingStandings = signal(new Set<number>());
    readonly performance = signal<Record<number, Performance>>({});
    private readonly retries = new Subject<Source>();
    private readonly stats = inject(StatisticsService);
    private readonly players = inject(PlayerService);
    private readonly login = inject(LoginService);

    retry(source: Source) { this.retries.next(source); }

    standingsPending(id: number): boolean { return this.pendingStandings().has(id); }

    historyComplete() { return this.historySources.every(source => this.states[source]() === 'ready'); }

    showHistorySkeleton(source: typeof this.historySources[number]): boolean {
        if (source === 'events') return !this.leagues().length;
        if (source === 'tournament') return !this.tournaments().length;
        return (source === 'legacyPickup' || (source === 'pickup' && this.states.legacyPickup() !== 'loading')) &&
            !this.legacyPickups().length && !this.pickups().length;
    }

    private eligibleFinals() {
        return this.leagues().filter(league => !league.isActive &&
            (league.kingQueenFinal || league.leagueStatus === 'Completed') && supportsKingQueen(league.format) && league.scoredRounds > 0);
    }

    careerPending() {
        return this.historySources.some(source => this.states[source]() === 'loading') ||
            this.eligibleFinals().some(league => !this.performance()[league.id] || this.pendingStandings().has(league.id)) ||
            this.tournaments().some(event => event.tournamentStatus === 'Completed' && event.assigned && !this.performance()[event.id]);
    }

    careerUnavailable() {
        return this.historySources.some(source => this.states[source]() === 'error') ||
            this.eligibleFinals().some(league => this.performance()[league.id]?.failed);
    }

    metrics() {
        const cards: {label: string; value: string | number; seasons?: string[]}[] = [];
        const add = (label: string, value: number) => { if (value > 0) cards.push({label, value}); };
        if (this.states.events() === 'ready' && this.states.archive() === 'ready')
            add('League seasons', this.verifiedLeagueCount());
        if (this.states.tournament() === 'ready')
            add('Tournaments played', this.tournamentAppearances());
        if (this.states.legacyPickup() === 'ready' && this.states.pickup() === 'ready')
            add('Pickup sessions', this.pickups().length + this.legacyPickupDates());
        const best = this.bestKingQueenFinish();
        if (best) cards.push({label: 'Best K/Q Finish', value: best.rank, seasons: best.seasons});
        const verifiedTournaments = this.tournaments().filter(event => event.tournamentStatus === 'Completed' &&
            !event.dateConflict && !event.hasFixedTeams && event.assigned).map(event => this.performance()[event.id]);
        if (this.states.tournament() === 'ready' && verifiedTournaments.length && verifiedTournaments.every(result => result && !result.failed) &&
            !this.tournaments().some(event => this.pendingStandings().has(event.id) && event.tournamentStatus === 'Completed')) {
            const ranks = verifiedTournaments.flatMap(result => result.individual ? [result.individual.rank] : result.teams.map(team => team.rank));
            if (ranks.length) add('Best Tournament Finish', Math.min(...ranks));
            add('Tournament Championships', verifiedTournaments.filter(result =>
                result.individual?.rank === 1 || result.teams.some(team => team.rank === 1)).length);
        }
        if (this.states.pickup() === 'ready' && this.pickupScoreCount()) {
            add('Scored pickup games', this.pickupScoreCount());
            cards.push({label: 'Pickup wins / losses', value: this.pickupWins() + ' / ' + this.pickupLosses()});
        }
        return cards;
    }

    verifiedLeagueCount(): number {
        const keys = this.leagues().filter(league => league.participated).map(league => 'league:' + league.id);
        for (const finish of this.archive()) keys.push(finish.sourceLeagueId ? 'league:' + finish.sourceLeagueId : 'archive:' + finish.slug);
        return new Set(keys).size;
    }

    tournamentAppearances(): number { return this.tournaments().filter(event => event.assigned).length; }
    private bestKingQueenFinish() {
        if (this.states.events() !== 'ready' || this.states.archive() !== 'ready') return null;
        const finalized = this.eligibleFinals();
        if (finalized.some(league => !this.performance()[league.id] || this.pendingStandings().has(league.id) || this.performance()[league.id].failed)) return null;
        const places = [
            ...this.archive().map(finish => ({rank: finish.rank, season: finish.name})),
            ...finalized.flatMap(league => {
                const finish = this.performance()[league.id].individual;
                return finish ? [{rank: finish.rank, season: league.name}] : [];
            })
        ];
        if (!places.length) return null;
        const rank = Math.min(...places.map(place => place.rank));
        return {rank, seasons: [...new Set(places.filter(place => place.rank === rank).map(place => place.season))]};
    }

    placementLabel(event: Activity): string {
        if (event.tournamentStatus === 'Completed' && !event.dateConflict && !event.hasFixedTeams) return 'Final placement';
        if (event.tournamentStatus === 'In Progress' && !event.dateConflict) return 'Current placement';
        return 'Recorded placement';
    }
    pickupScoreCount(): number { return this.pickups().reduce((total, session) => total + session.scoredGames, 0); }
    pickupWins(): number { return this.pickups().reduce((total, session) => total + session.wins, 0); }
    pickupLosses(): number { return this.pickups().reduce((total, session) => total + session.losses, 0); }

    private load<T>(source: Source, request: () => Observable<T>, save: (value: T) => void) {
        return this.retries.pipe(filter(current => current === source), startWith(source), switchMap(() => {
            this.states[source].set('loading');
            return request().pipe(timeout(20000),
                tap(value => { save(value); this.states[source].set('ready'); }),
                catchError(() => { this.states[source].set('error'); return of(null); })
            );
        }));
    }

    private resultsFor(activity: Activity, id: number): Observable<Performance> {
        const tournament = activity.activityType === 2;
        const fixedTournament = tournament && (activity.hasFixedTeams || !!activity.teamIds?.length);
        const canRank = tournament
            ? !fixedTournament && activity.assigned && activity.scoredRounds > 0
            : supportsKingQueen(activity.format) && activity.scoredRounds > 0;
        const settings = activity.standingsSettings ?? {};
        const mode = settings['standingsType'] === 'matchup' ? 'matchup' : 'round';
        const individual = canRank ? (mode === 'matchup'
            ? this.players.getStandingsByLeagueMatchup(activity.name, true)
            : this.players.getStandingsByLeague(activity.name, true)).pipe(timeout(20000), mergeMap(result => {
                const rows = result.playerScores ?? [];
                const player = rows.find(row => row.playerId === id && row.scores.length);
                if (!player) return of(null);
                const number = (value: string, fallback: number) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
                const standings = transformKingQueenStandings(rows.filter(row => row.isMale === player.isMale &&
                    (!tournament || activity.tournamentStatus !== 'Ended' || row.scores.length > 0)), {
                    numberOfSubsAllowed: number(settings['numberOfSubsAllowed'], 100), dropLowestNumber: number(settings['dropLowest'], 0),
                    subScorePercent: number(settings['subScorePercent'], 100)
                }, mode, result.matchupWins);
                const place = standings.findIndex(row => row.playerId === id);
                return of({division: player.isMale ? 'King' : 'Queen', rank: place + 1, fieldSize: standings.length,
                    score: standings[place].totalScore, total: player.scores.reduce((sum, score) => sum + score.score, 0)});
        }), catchError(() => of(undefined))) : of(null);
        const teams = (fixedTournament ? activity.teamIds?.length === 1 : !tournament && supportsFixedTeams(activity.format) && activity.teamIds?.length)
            ? this.stats.getLeagueStandings(activity.id).pipe(timeout(20000), mergeMap((rows: SavedTeamStanding[]) => of(
                rows.filter(row => activity.teamIds.includes(row.teamId) && row.wins + row.losses > 0).map(row => ({
                    ...row, rank: rows.filter(candidate => candidate.division === row.division).sort(compareTeamStandings)
                        .findIndex(candidate => candidate.teamId === row.teamId) + 1
                }))
            )), catchError(() => of(undefined))) : of([]);
        return forkJoin({individual, teams}).pipe(mergeMap(result => of({
            individual: result.individual ?? null, teams: result.teams ?? [],
            failed: result.individual === undefined || result.teams === undefined
        })));
    }

    private resetHistory() {
        this.leagues.set([]);
        this.archive.set([]);
        this.tournaments.set([]);
        this.legacyPickups.set([]);
        this.pickups.set([]);
        this.legacyPickupDates.set(0);
        this.performance.set({});
        this.pendingStandings.set(new Set());
        this.historySources.forEach(source => this.states[source].set('loading'));
    }

    private loadStandings(requests: Observable<Activity[]>, id: number) {
        return requests.pipe(switchMap(activities => {
            this.pendingStandings.update(pending => new Set([...pending, ...activities.map(activity => activity.id)]));
            return from(activities).pipe(mergeMap(activity => this.resultsFor(activity, id).pipe(tap(result => {
                this.performance.update(records => {
                    const previous = records[activity.id];
                    return {...records, [activity.id]: result.failed && previous ? {
                        individual: result.individual ?? previous.individual,
                        teams: result.teams.length ? result.teams : previous.teams, failed: true
                    } : result};
                });
                this.pendingStandings.update(pending => {
                    const remaining = new Set(pending);
                    remaining.delete(activity.id);
                    return remaining;
                });
            })), 3));
        }));
    }

    constructor() {
        const route = inject(ActivatedRoute);
        const http = inject(HttpClient);
        const authentication = inject(AuthService).authenticationState$;

        authentication.pipe(switchMap(signedIn => {
            this.accountPlayerId.set(null);
            if (!signedIn) { this.states.account.set('ready'); return of(null); }
            return this.load('account', () => this.login.getUsersPlayer().pipe(catchError(error => {
                if (error.status === 404) return of(null);
                throw error;
            })), account => this.accountPlayerId.set(account?.playerId ?? null));
        }), takeUntilDestroyed()).subscribe();

        route.paramMap.pipe(map(params => Number(params.get('playerId'))), distinctUntilChanged(), switchMap(id => {
            this.playerId.set(id);
            this.profile.set(null);
            this.resetHistory();
            if (!Number.isSafeInteger(id) || id < 1) {
                this.states.identity.set('error');
                return of(null);
            }
            return merge(
                this.load('identity', () => this.stats.getPlayerProfile(id), player => this.profile.set(player)),
                authentication.pipe(switchMap(signedIn => {
                    this.resetHistory();
                    if (signedIn === null) return of(null);
                    const leagues = new Subject<Activity[]>();
                    const tournaments = new Subject<Activity[]>();
                    const activity = (category: number) => http.get<ActivityHistory>('/api/player-activity/' + id,
                        {params: {category}});
                    return merge(
                        this.loadStandings(leagues, id),
                        this.loadStandings(tournaments, id),
                        this.load('events', () => activity(1), history => {
                            const entries = history.activities.filter(event => event.activityType === 1);
                            this.leagues.set(entries);
                            leagues.next([...entries].sort((a, b) => Number(!!b.kingQueenFinal) - Number(!!a.kingQueenFinal)));
                        }),
                        this.load('tournament', () => activity(2), history => {
                            this.tournaments.set(history.activities.filter(event => event.activityType === 2));
                            tournaments.next(this.tournaments());
                        }),
                        this.load('legacyPickup', () => activity(3), history => {
                            this.legacyPickups.set(history.activities.filter(event => event.activityType === 3 && event.participated));
                            this.legacyPickupDates.set(history.legacyPickupDates);
                        }),
                        this.load('archive', () => http.get<ArchivedFinish[]>('/api/historical-seasons/players/' + id), archive => this.archive.set(archive)),
                        this.load('pickup', () => signedIn ? http.get<PickupHistory[]>('/api/pickup/players/' + id + '/history') : of([]),
                            pickups => this.pickups.set(pickups))
                    );
                }))
            );
        }), takeUntilDestroyed()).subscribe();
    }
}
