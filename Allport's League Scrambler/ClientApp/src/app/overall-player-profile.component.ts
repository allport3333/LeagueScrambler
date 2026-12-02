import { DecimalPipe } from '@angular/common';
import { PageReadiness } from './page-readiness';
import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, filter, forkJoin, from, map, merge, mergeMap, Observable, of, startWith, Subject, switchMap, tap, timeout } from 'rxjs';
import { AuthService } from './auth.service';
import { leagueFormatLabels, supportsFixedTeams, supportsKingQueen } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { StatisticsService } from './services/statistics.service';
import { PlayerService } from './services/player.service';
import { SavedTeamStanding } from './league-team-standings/team-standings-order';
import { rankSavedTeamDivision } from './tournament-results-standings';
import { careerMetrics, CareerPerformanceComponent, CareerSeasonRow } from './career-performance.component';
import { playerFinish, PlayerFinish, ratio, SeasonPerformance, seasonTotals } from './player-performance';

type Source = 'identity' | 'events' | 'tournament' | 'legacyPickup' | 'archive' | 'pickup' | 'account';
type LoadState = 'loading' | 'ready' | 'error';

interface Performance {
    individual: PlayerFinish | null;
    teams: (SavedTeamStanding & {rank: number; tied?: boolean})[];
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
    weeks?: number[];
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

interface PairsHistory { played: number; starts?: string; ends?: string; teams: {playoffFinishes?:{date:string;division:string;seed:number;place?:number}[];attendanceKnown: number; personalGames: number; partner?: string; id: number; name: string; division: string; divisionRank: number; rank: number; points: number; games: number; wins: number; losses: number; winPercent: number; average: number}[]; }
interface ActivityHistory { pairs?: Record<number, PairsHistory>; activities: Activity[]; legacyPickupDates: number; seasons?: SeasonPerformance[]; }

interface PickupHistory {
    id: string;
    seriesId?: string;
    name: string;
    date: string;
    sport: string;
    sets: number;
    byes: number;
    scoredGames: number;
    recordedPoints?: number;
    wins: number;
    losses: number;
}

@Component({
    imports: [DecimalPipe, CareerPerformanceComponent, MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    styles: [`
        .profile-navigation, .account-settings { display: flex; flex-wrap: wrap; justify-content: center; gap: .5rem; }
        .career-summary { display: flex; justify-content: center; gap: .6rem; flex-wrap: wrap; margin: .6rem auto; max-width: 74rem; }
        .career-summary p { flex: 0 1 9rem; margin: 0; padding: .55rem .45rem; font-size: .875rem; }
        .finish-seasons span { display: block; }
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
          } @else {
            @if (metrics().length || careerUnavailable()) {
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
                </div>
                @if (careerUnavailable()) { <p>Some career results are unavailable.</p> }
              </section>
            }
            @if (career().kingQueen.length || career().regular.length || careerRows().length) {
              <app-career-performance [playerId]="playerId()" [kingQueen]="career().kingQueen"
                [regular]="career().regular" [rows]="careerRows()"></app-career-performance>
            }
            @for (source of historySources; track source) {
              @if (states[source]() === 'error') {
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
                    @if (league.format === rotating) {
                      @if (pairsHistory()[league.id]; as result) {
                        @if(result.starts && result.ends){<p>{{result.starts}} – {{result.ends}}</p>}
                        @for (pair of result.teams; track pair.id) {
                          @if(pair.partner){<p>Permanent partner · {{pair.partner}}</p>}
                          <p><strong>{{pair.name}}</strong> · {{pair.division}} @if(pair.games){ · Rank {{pair.divisionRank ?? pair.rank}} }</p>
                          <p>{{pair.points}} pair points · {{pair.wins}} W / {{pair.losses}} L
                            @if(pair.winPercent != null){ · {{pair.winPercent | number:'1.0-1'}}% wins }
                            @if(pair.average != null){ · {{pair.average | number:'1.0-1'}} points per scored game }
                          </p>
                          <p>{{pair.games}} pair games recorded</p>
                          @for(f of pair.playoffFinishes;track f.date){<small>{{f.division}} playoffs · Seed {{f.seed}}@if(f.place){ · {{f.place===1?'Champion':'Place '+f.place}}}</small>}
                          @if (pair.attendanceKnown) {
                            <small>{{pair.personalGames}} personally verified games · attendance recorded for {{pair.attendanceKnown}} games</small>
                          } @else { <small>Personal attendance not recorded.</small> }
                          <div class="profile-navigation">
                            <a mat-stroked-button [routerLink]="['/rotating-pairs', league.id, 'stats']" [queryParams]="{player:playerId(),pairId:pair.id}">View League Stats</a>
                            <a mat-button [routerLink]="['/rotating-pairs', league.id, 'stats']" [queryParams]="{player:playerId(),pairId:pair.id,view:'games'}">View Games</a>
                          </div>
                        }
                        @if (!result.teams.length) {
                          <p>Permanent pair membership has not been linked.</p>
                          <div class="profile-navigation">
                            <a mat-stroked-button [routerLink]="['/rotating-pairs', league.id, 'stats']" [queryParams]="{player:playerId()}">View League Stats</a>
                            <a mat-button [routerLink]="['/rotating-pairs', league.id, 'stats']" [queryParams]="{player:playerId(),view:'games'}">Browse League Games</a>
                          </div>
                        }
                      }
                    } @else {
                      <a mat-stroked-button [routerLink]="['/player-stats-tabs', playerId()]" [queryParams]="{seasonLeague: league.id}">View Season Stats</a>
                    }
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
                    <p>{{ session.date }} &middot; {{ session.sport }} @if (session.seriesId) { &middot; Recurring Pickup }</p>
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
    readonly pairsHistory = signal<Record<number, PairsHistory>>({});
    readonly rotating = 5;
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
        archive: signal<LoadState>('loading'), pickup: signal<LoadState>('loading'), account: signal<LoadState>('loading')
    };
    readonly historySources = ['events', 'archive', 'tournament', 'legacyPickup', 'pickup'] as const;
    readonly sourceLabels = {events: 'league history', archive: 'archived seasons', tournament: 'tournament history',
        legacyPickup: 'historical pickup', pickup: 'pickup sessions'};
    private readonly pendingStandings = signal(new Set<number>());
    readonly performance = signal<Record<number, Performance>>({});
    private readonly seasons = signal<SeasonPerformance[]>([]);
    readonly career = computed(() => {
        const data = this.seasons().map(season => ({
            data: season,
            settings: this.leagues().find(league => league.id === season.leagueId)?.standingsSettings ?? {},
            finish: this.performance()[season.leagueId]?.individual ?? null
        }));
        const metrics = careerMetrics(data, this.bestKingQueenFinish()?.rank);
        const finalTeams = this.leagues().filter(league => league.leagueStatus === 'Completed')
            .flatMap(league => this.performance()[league.id]?.teams ?? []);
        if (metrics.regular.length && finalTeams.length) {
            metrics.regular.push({label: 'Best final team division rank', value: Math.min(...finalTeams.map(team => team.rank))});
            metrics.regular.push({label: 'Verified team division titles', value: finalTeams.filter(team => team.rank === 1 && !team.tied).length});
        }
        return metrics;
    });
    readonly careerRows = computed<CareerSeasonRow[]>(() => {
        const details = new Map(this.seasons().map(season => [season.leagueId, season.kingQueen]));
        const archives = this.archive();
        const rows = this.leagues().filter(league => details.get(league.id)?.matchups.length &&
            !archives.some(finish => finish.sourceLeagueId === league.id)).map(league => {
            const finish = this.performance()[league.id]?.individual ?? null;
            const totals = seasonTotals(details.get(league.id), finish, league.standingsSettings ?? {});
            return {leagueId: league.id, name: league.name, final: !!league.kingQueenFinal, rank: finish?.rank,
                firstDate: totals.scores.find(score => score.date)?.date ?? undefined,
                officialScore: finish?.score, averageScore: totals.averageScore, averageWins: totals.averageWins,
                winPercentage: totals.winPercentage, matchups: totals.matchups};
        });
        return [...rows, ...archives.map(finish => {
            const weeks = (finish.weeks ?? []).filter(score => typeof score === 'number' && Number.isFinite(score));
            return {slug: finish.slug, name: finish.name, final: true, rank: finish.rank, officialScore: finish.score,
                averageScore: null, averageWins: null, winPercentage: null, matchups: null,
                weeklyAverage: ratio(weeks.reduce((total, score) => total + score, 0), weeks.length),
                weeklyBest: weeks.length ? Math.max(...weeks) : null, weeklyLowest: weeks.length ? Math.min(...weeks) : null,
                weeklyTotal: weeks.length ? finish.total : null};
        })];
    });

    private readonly retries = new Subject<Source>();
    private readonly stats = inject(StatisticsService);
    private readonly players = inject(PlayerService);
    private readonly login = inject(LoginService);

    retry(source: Source) { this.retries.next(source); }

    standingsPending(id: number): boolean { return this.pendingStandings().has(id); }

    historyComplete() { return this.historySources.every(source => this.states[source]() === 'ready'); }

    private eligibleFinals() {
        return this.leagues().filter(league => !league.isActive &&
            (league.kingQueenFinal || league.leagueStatus === 'Completed') && supportsKingQueen(league.format) && league.scoredRounds > 0);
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
        const pairSeasons = this.leagues().filter(l => this.pairsHistory()[l.id]?.teams.length);
        add('Rotating Pairs roster seasons', pairSeasons.length);
        const placements = pairSeasons.filter(l => l.leagueStatus === 'Completed').flatMap(l =>
            this.pairsHistory()[l.id].teams.filter(t => t.games && t.divisionRank).map(t => t.divisionRank));
        if (placements.length) add('Best final Rotating Pairs division rank', Math.min(...placements));
        const best = this.bestKingQueenFinish();
        if (best) cards.push({label: 'Best K/Q Finish', value: best.rank, seasons: best.seasons});
        const verifiedTournaments = this.tournaments().filter(event => event.tournamentStatus === 'Completed' &&
            !event.dateConflict && !event.hasFixedTeams && event.assigned).map(event => this.performance()[event.id]);
        if (this.states.tournament() === 'ready' && verifiedTournaments.length && verifiedTournaments.every(result => result && !result.failed) &&
            !this.tournaments().some(event => this.pendingStandings().has(event.id) && event.tournamentStatus === 'Completed')) {
            const ranks = verifiedTournaments.flatMap(result => result.individual ? [result.individual.rank] : result.teams.map(team => team.rank));
            if (ranks.length) {
                add('Best Tournament Finish', Math.min(...ranks));
                if (ranks.length > 1) cards.push({label: 'Average final tournament placement',
                    value: (ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length).toFixed(2)});
            }
            add('Tournament Championships', verifiedTournaments.filter(result =>
                (result.individual?.rank === 1 && !result.individual.tiedFirst) || result.teams.some(team => team.rank === 1 && !team.tied)).length);
        }
        if (this.states.tournament() === 'ready') add('Recorded tournament round wins',
            this.tournaments().reduce((sum, event) => sum + event.roundWins, 0));
        if (this.states.pickup() === 'ready') add('Recorded pickup game sets', this.pickups().reduce((sum, session) => sum + session.sets, 0));
        if (this.states.pickup() === 'ready' && this.pickupScoreCount()) {
            add('Scored pickup games', this.pickupScoreCount());
            const scored = this.pickups().filter(session => session.scoredGames && session.recordedPoints != null);
            if (scored.length) cards.push({label: 'Average recorded pickup score',
                value: (scored.reduce((sum, session) => sum + session.recordedPoints, 0) /
                    scored.reduce((sum, session) => sum + session.scoredGames, 0)).toFixed(2)});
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
            : this.players.getStandingsByLeague(activity.name, true)).pipe(timeout(20000), map(result =>
                playerFinish(result, settings, id, tournament && activity.tournamentStatus === 'Ended')),
                catchError(() => of(undefined))) : of(null);
        const teams = (fixedTournament ? activity.teamIds?.length === 1 : !tournament && supportsFixedTeams(activity.format) && activity.teamIds?.length)
            ? this.stats.getLeagueStandings(activity.id).pipe(timeout(20000), mergeMap((rows: SavedTeamStanding[]) => of(
                rows.filter(row => activity.teamIds.includes(row.teamId) && row.wins + row.losses > 0).map(row => ({
                    ...row, rank: rankSavedTeamDivision(rows, row.division).find(candidate => candidate.teamId === row.teamId).rank,
                    tied: rows.some(candidate => candidate.teamId !== row.teamId && candidate.division === row.division &&
                        candidate.wins === row.wins && candidate.totalPoints === row.totalPoints)
                }))
            )), catchError(() => of(undefined))) : of([]);
        return forkJoin({individual, teams}).pipe(mergeMap(result => of({
            individual: result.individual ?? null, teams: result.teams ?? [],
            failed: result.individual === undefined || result.teams === undefined
        })));
    }

    private resetHistory() {
        this.pairsHistory.set({});
        this.leagues.set([]);
        this.archive.set([]);
        this.tournaments.set([]);
        this.legacyPickups.set([]);
        this.pickups.set([]);
        this.legacyPickupDates.set(0);
        this.performance.set({});
        this.seasons.set([]);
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
        const page = inject(PageReadiness);
        const initialLoad = signal<ReturnType<PageReadiness['trackRequest']>>(undefined);
        effect(() => {
            const load = initialLoad();
            if (!load) return;
            const states = Object.values(this.states).map(state => state());
            const rankings = Object.values(this.performance());
            if (states.includes('error') || rankings.some(result => result.failed)) {
                load.fail();
            } else if (states.includes('loading') || this.pendingStandings().size) {
                return;
            }
            load.done();
            initialLoad.set(undefined);
        });

        authentication.pipe(switchMap(signedIn => {
            this.accountPlayerId.set(null);
            if (signedIn !== true) {
                this.states.account.set(signedIn === null ? 'loading' : 'ready');
                return of(null);
            }
            return this.load('account', () => this.login.getUsersPlayer().pipe(catchError(error => {
                if (error.status === 404) return of(null);
                throw error;
            })), account => this.accountPlayerId.set(account?.playerId ?? null));
        }), takeUntilDestroyed()).subscribe();

        route.paramMap.pipe(map(params => Number(params.get('playerId'))), distinctUntilChanged(), switchMap(id => {
            untracked(() => initialLoad()?.done());
            initialLoad.set(page.trackRequest());
            this.playerId.set(id);
            this.profile.set(null);
            this.states.identity.set('loading');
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
                        {params: category === 1 ? {category, performance: true} : {category}});
                    return merge(
                        this.loadStandings(leagues, id),
                        this.loadStandings(tournaments, id),
                        this.load('events', () => activity(1), history => {
                            const entries = history.activities.filter(event => event.activityType === 1);
                            this.pairsHistory.set(history.pairs ?? {});
                            this.leagues.set(entries);
                            this.seasons.set(history.seasons ?? []);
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
                        this.load('archive', () => http.get<ArchivedFinish[]>('/api/historical-seasons/players/' + id, {params: {weekly: true}}), archive => this.archive.set(archive)),
                        this.load('pickup', () => signedIn ? http.get<PickupHistory[]>('/api/pickup/players/' + id + '/history') : of([]),
                            pickups => this.pickups.set(pickups))
                    );
                }))
            );
        }), takeUntilDestroyed()).subscribe();
    }
}
