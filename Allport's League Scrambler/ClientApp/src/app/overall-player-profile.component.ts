import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, filter, forkJoin, from, merge, mergeMap, Observable, of, startWith, Subject, switchMap, tap } from 'rxjs';
import { AuthService } from './auth.service';
import { leagueFormatLabels, supportsFixedTeams, supportsKingQueen } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { StatisticsService } from './services/statistics.service';
import { PlayerService } from './services/player.service';
import { transformKingQueenStandings } from './league-standings/king-queen-standings';
import { compareTeamStandings, SavedTeamStanding } from './league-team-standings/team-standings-order';

type Source = 'identity' | 'events' | 'archive' | 'pickup';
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
    teamIds?: number[];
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
        .career-summary { display: flex; justify-content: center; gap: .6rem; flex-wrap: wrap; margin: .6rem auto; max-width: 74rem; }
        .career-summary p { flex: 0 1 9rem; margin: 0; padding: .55rem .45rem; font-size: .875rem; }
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
          <header>
            <div class="profile-navigation"><a mat-button routerLink="/">Home</a><a mat-button routerLink="/past-leagues">Past Leagues</a></div>
            <p>Profile</p>
            @if (profile(); as player) {
              <h1>{{ player.firstName }} {{ player.lastName }}</h1>
              @if (player.gender) { <p>{{ player.gender }}</p> }
            }
          </header>
          @if (states.identity() === 'error' && !profile()) {
            <p role="alert">Unable to load this player profile.</p>
            <button mat-stroked-button (click)="retry('identity')">Retry Profile</button>
          } @else if (!profile()) {
            <p role="status">Loading profile&hellip;</p>
          } @else {
            @if (metrics().length) {
              <section aria-labelledby="career-overview">
                <h2 id="career-overview">Career Overview</h2>
                <div class="career-summary">
                  @for (metric of metrics(); track metric.label) {
                    <p class="archive-card"><strong>{{ metric.value }}</strong>{{ metric.label }}</p>
                  }
                </div>
              </section>
            }
            @for (source of historySources; track source) {
              @if (states[source]() === 'loading') {
                <p class="load-status" role="status">Loading {{ sourceLabels[source] }}&hellip;</p>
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
                    <p>{{ league.isActive ? 'Current league' : 'Past league' }} &middot; {{ league.isSub ? 'Substitute' : league.registered ? 'Roster member' : 'Recorded participant' }}</p>
                    <p>{{ formats[league.format] }}</p>
                    @if (performance()[league.id]; as result) {
                      @if (result.individual; as individual) {
                        <div class="result">
                          <p><strong>{{ individual.division }} Standings</strong></p>
                          <p>{{ league.isActive ? 'Current rank' : 'Final rank' }} {{ individual.rank }} of {{ individual.fieldSize }}</p>
                          <p>K/Q Score {{ individual.score }} &middot; Total {{ individual.total }}</p>
                        </div>
                      }
                      @for (team of result.teams; track team.teamId) {
                        <div class="result">
                          <p><strong>{{ team.teamName }}</strong> @if (team.division) { &middot; {{ team.division }} }</p>
                          <p>{{ league.isActive ? 'Current rank' : 'Final rank' }} {{ team.rank }} &middot; {{ team.wins }} W / {{ team.losses }} L</p>
                        </div>
                      }
                      @if (result.failed) { <p>Some standings are unavailable.</p> }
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
                    @if (event.date) { <p>{{ event.date }}</p> }
                    @if (performance()[event.id]?.individual; as finish) {
                      <p class="result">{{ event.tournamentStatus === 'Completed' ? 'Final placement' : 'Provisional placement' }}
                        <strong>{{ finish.rank }} of {{ finish.fieldSize }}</strong> &middot; {{ finish.division }}</p>
                      <p>{{ event.tournamentStatus === 'Completed' ? 'Final score' : 'Score' }} {{ finish.score }}</p>
                    } @else if (event.tournamentStatus === 'Ended') {
                      <p>Final placement unavailable</p>
                    } @else if (performance()[event.id]?.failed) {
                      <p>Standings are unavailable.</p>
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
        archive: signal<LoadState>('loading'), pickup: signal<LoadState>('loading')
    };
    readonly historySources = ['events', 'archive', 'pickup'] as const;
    readonly sourceLabels = {events: 'league and event history', archive: 'archived seasons', pickup: 'pickup sessions'};
    readonly performance = signal<Record<number, Performance>>({});
    private readonly retries = new Subject<Source>();
    private readonly stats = inject(StatisticsService);
    private readonly players = inject(PlayerService);
    private readonly login = inject(LoginService);

    retry(source: Source) { this.retries.next(source); }

    historyComplete() { return this.historySources.every(source => this.states[source]() === 'ready'); }

    metrics() {
        const cards: {label: string; value: string | number}[] = [];
        const add = (label: string, value: number) => { if (value > 0) cards.push({label, value}); };
        if (this.states.events() === 'ready' && this.states.archive() === 'ready')
            add('League seasons', this.verifiedLeagueCount());
        if (this.states.events() === 'ready')
            add('Tournaments played', this.tournamentAppearances());
        if (this.states.events() === 'ready' && this.states.pickup() === 'ready')
            add('Pickup sessions', this.pickups().length + this.legacyPickupDates());
        if (this.archive().length) add('Best archived K/Q rank', this.bestArchivedFinish());
        if (this.states.events() === 'ready') {
            add('Scored league K/Q rounds', this.recordedLeagueRounds());
            add('Recorded league K/Q wins', this.recordedLeagueWins());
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
    bestArchivedFinish(): number { return Math.min(...this.archive().map(finish => finish.rank)); }
    recordedLeagueRounds(): number { return this.leagues().reduce((total, league) => total + league.scoredRounds, 0); }
    recordedLeagueWins(): number { return this.leagues().reduce((total, league) => total + league.roundWins, 0); }
    pickupScoreCount(): number { return this.pickups().reduce((total, session) => total + session.scoredGames, 0); }
    pickupWins(): number { return this.pickups().reduce((total, session) => total + session.wins, 0); }
    pickupLosses(): number { return this.pickups().reduce((total, session) => total + session.losses, 0); }

    private load<T>(source: Source, request: () => Observable<T>, save: (value: T) => void) {
        return this.retries.pipe(filter(current => current === source), startWith(source), switchMap(() => {
            this.states[source].set('loading');
            return request().pipe(
                tap(value => { save(value); this.states[source].set('ready'); }),
                catchError(() => { this.states[source].set('error'); return of(null); })
            );
        }));
    }

    private resultsFor(activity: Activity, id: number): Observable<Performance> {
        const tournament = activity.activityType === 2;
        const canRank = tournament
            ? !activity.legacy && activity.assigned && activity.scoredRounds > 0 &&
              (activity.tournamentStatus === 'Completed' || activity.tournamentStatus === 'In Progress')
            : supportsKingQueen(activity.format) && activity.scoredRounds > 0;
        const individual = canRank ? forkJoin({
            subs: this.login.getSettingValue('numberOfSubsAllowed', activity.id),
            drop: this.login.getSettingValue('dropLowest', activity.id),
            percent: this.login.getSettingValue('subScorePercent', activity.id),
            mode: this.login.getSettingValue('standingsType', activity.id)
        }).pipe(switchMap(settings => {
            const mode = settings.mode === 'matchup' ? 'matchup' : 'round';
            const request = mode === 'matchup' ? this.players.getStandingsByLeagueMatchup(activity.name)
                : this.players.getStandingsByLeague(activity.name);
            return request.pipe(mergeMap(result => {
                const rows = result.playerScores ?? [];
                const player = rows.find(row => row.playerId === id && row.scores.length);
                if (!player) return of(null);
                const number = (value: string, fallback: number) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
                const standings = transformKingQueenStandings(rows.filter(row => row.isMale === player.isMale), {
                    numberOfSubsAllowed: number(settings.subs, 100), dropLowestNumber: number(settings.drop, 0),
                    subScorePercent: number(settings.percent, 100)
                }, mode, result.matchupWins);
                const place = standings.findIndex(row => row.playerId === id);
                return of({division: player.isMale ? 'King' : 'Queen', rank: place + 1, fieldSize: standings.length,
                    score: standings[place].totalScore, total: player.scores.reduce((sum, score) => sum + score.score, 0)});
            }));
        }), catchError(() => of(undefined))) : of(null);
        const teams = !tournament && supportsFixedTeams(activity.format) && activity.teamIds?.length
            ? this.stats.getLeagueStandings(activity.id).pipe(mergeMap((rows: SavedTeamStanding[]) => of(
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

    constructor() {
        const route = inject(ActivatedRoute);
        const http = inject(HttpClient);
        const authentication = inject(AuthService).authenticationState$;
        authentication.pipe(switchMap(signedIn => signedIn
            ? this.login.getUsersPlayer().pipe(catchError(() => of(null))) : of(null)),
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
            this.performance.set({});
            if (!Number.isSafeInteger(id) || id < 1) {
                this.states.identity.set('error');
                return of(null);
            }
            if (signedIn === null) return of(null);

            const events = new Subject<Activity[]>();
            return merge(
                events.pipe(switchMap(activities => from(activities).pipe(mergeMap(activity =>
                    this.resultsFor(activity, id).pipe(tap(result => {
                        this.performance.update(records => ({...records, [activity.id]: result}));
                    })), 3)))),
                this.load('identity', () => this.stats.getPlayerProfile(id), player => this.profile.set(player)),
                this.load('events', () => http.get<ActivityHistory>('/api/player-activity/' + id), history => {
                    this.leagues.set(history.activities.filter(event => event.activityType === 1));
                    this.tournaments.set(history.activities.filter(event => event.activityType === 2));
                    this.legacyPickups.set(history.activities.filter(event => event.activityType === 3 && event.participated));
                    this.legacyPickupDates.set(history.legacyPickupDates);
                    events.next([...this.leagues(), ...this.tournaments()]);
                }),
                this.load('archive', () => http.get<ArchivedFinish[]>('/api/historical-seasons/players/' + id), archive => this.archive.set(archive)),
                this.load('pickup', () => signedIn ? http.get<PickupHistory[]>('/api/pickup/players/' + id + '/history') : of([]),
                    pickups => this.pickups.set(pickups))
            );
        }), takeUntilDestroyed()).subscribe();
    }
}
