import { HttpClient } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, interval, merge, of, startWith, Subject, switchMap, tap, timeout } from 'rxjs';
import { AuthService } from './auth.service';
import { Leagues } from './data-models/leagues.model';
import { eventDestination, isHistoricalEvent } from './event-selection';
import { LeagueService } from './services/league.service';

interface ImportedSeason {
    slug: string; name: string; year: number; firstDate?: string; lastDate?: string; hasPlayers: boolean; hasTeams: boolean;
}

@Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, DatePipe, RouterLink],
    template: `
      <section class="history">
        <h1>{{ !tournaments && authenticated ? 'My Past Leagues' : tournaments ? 'Past Tournaments' : 'Past Leagues' }}</h1>
        @if (!tournaments && authenticated === true) {
          <div class="filters league-filters"><label>Search past leagues <input type="search" [(ngModel)]="query"></label></div>
          <section aria-labelledby="imported-seasons">
            <h2 id="imported-seasons">Imported Seasons</h2>
            @if (archivesError()) {
              <p role="alert">Could not load imported seasons. <button type="button" (click)="load()">Retry</button></p>
            } @else if (archives() === null) {
              <p role="status">Loading imported seasons…</p>
            } @else {
              <ul class="archive-cards">
                @for (season of filteredArchives; track season.slug) {
                  <li>
                    <div><strong>{{ season.name }}</strong>
                      <p>Historical archive · {{ seasonType(season) }}</p>
                      @if (season.firstDate) {
                        <p>{{ season.firstDate + 'T12:00:00Z' | date:'mediumDate':'UTC' }}
                          @if (season.lastDate && season.lastDate !== season.firstDate) { – {{ season.lastDate + 'T12:00:00Z' | date:'mediumDate':'UTC' }} }
                        </p>
                      }
                    </div>
                    <a [routerLink]="['/historical-seasons', season.slug]" [attr.aria-label]="'Open ' + season.name">View season</a>
                  </li>
                } @empty { <li>No matching imported seasons.</li> }
              </ul>
            }
          </section>
          <h2>Completed and Inactive Leagues</h2>
        }
        @if (authenticated === false) {
          <p class="text-center"><a routerLink="/" [queryParams]="{toggleLoginForm: 'true'}">Sign in</a> to see your past events.</p>
          @if (!tournaments) { <p class="text-center"><a routerLink="/historical-seasons">Browse public historical standings</a></p> }
        } @else if (error) {
          <p role="alert">Could not load your events. <button type="button" (click)="load()">Retry</button></p>
        } @else if (loading) {
          <p role="status">Loading events&hellip;</p>
        } @else {
          <div class="filters">
            @if (tournaments) {
              <label>Search tournaments <input type="search" [(ngModel)]="query"></label>
              <label>Sort by <select [(ngModel)]="sort"><option value="newest">Newest date</option>
                <option value="oldest">Oldest date</option><option value="name">Name</option></select></label>
            }
          </div>
          <ul>
            @for (event of events; track event.id) {
              <li>
                <div><strong>{{ event.leagueName }}</strong><br>
                  <small>{{ event.isActive === false ? 'Inactive' : (tournaments ? 'Active' : 'Completed') }}
                    @if (tournaments) { &middot; {{ event.eventDate ? (event.eventDate | date:'mediumDate') : 'Undated' }} }
                    @else if (event.season) { &middot; {{ event.season }} }
                  </small>
                </div>
                <a [routerLink]="destination(event)" [attr.aria-label]="'Open ' + event.leagueName">Open</a>
              </li>
            } @empty { <li>No matching past events.</li> }
          </ul>
        }
      </section>
    `,
    styles: `
      .history { width: min(100% - 1rem, 52rem); margin: 1.5rem auto; }
      h1, h2 { text-align: center; }
      h2 { font-size: 1.15rem; margin-block: 1.1rem .65rem; }
      .archive-cards { display: grid; gap: .6rem; }
      .archive-cards li { border: 1px solid var(--hub-border, #718197); border-radius: .4rem; }
      .archive-cards p { margin: .15rem 0 0; }
      .archive-cards a { flex: none; }
      .league-filters { justify-content: center; }
      .filters { display: flex; flex-wrap: wrap; gap: .75rem; margin-block: .75rem; }
      label { display: grid; min-width: 0; }
      input, select { padding: .4rem; color: var(--hub-text, #263849); background: var(--hub-surface, #fff);
        border: 1px solid var(--hub-border, #718197); border-radius: .25rem; max-width: 100%; }
      ul { list-style: none; padding: 0; }
      li { display: flex; align-items: center; justify-content: space-between; gap: .75rem; overflow-wrap: anywhere;
        padding: .55rem .85rem; border: 1px solid var(--hub-border, #718197); background: var(--hub-surface, #fff); }
      li + li { border-top: 0; }
      a { color: var(--hub-link, #315e8a); }
    `
})
export class EventHistoryComponent {
    private readonly leagues = inject(LeagueService);
    private readonly router = inject(Router);
    private readonly destroy = inject(DestroyRef);
    readonly tournaments = inject(ActivatedRoute).snapshot.data['tournaments'] === true;
    readonly archives = signal<ImportedSeason[] | null>(null);
    readonly archivesError = signal(false);
    private available: Leagues[] = [];
    private now = new Date();
    query = '';
    sort = 'newest';
    loading = true;
    error = false;
    authenticated: boolean | null = null;
    private readonly retry = new Subject<void>();

    constructor() {
        const http = inject(HttpClient);
        inject(AuthService).authenticationState$.pipe(switchMap(authenticated => {
            this.authenticated = authenticated;
            this.available = [];
            this.archives.set(null);
            this.error = false;
            this.archivesError.set(false);
            this.loading = authenticated !== false;
            if (!authenticated) return of(null);
            return this.retry.pipe(startWith(undefined), switchMap(() => {
                this.error = false;
                this.archivesError.set(false);
                this.loading = true;
                const actual = this.tournaments ? this.leagues.getLeagues()
                    : http.get<Leagues[]>('/api/player-activity/mine/past-leagues');
                const events = actual.pipe(timeout(20000), tap(rows => {
                    this.available = rows;
                    this.loading = false;
                }), catchError(() => { this.error = true; this.loading = false; return of(null); }));
                return this.tournaments ? events : merge(events,
                    http.get<ImportedSeason[]>('/api/historical-seasons/mine').pipe(timeout(20000),
                        tap(seasons => this.archives.set(seasons)),
                        catchError(() => { this.archivesError.set(true); return of(null); })));
            }));
        }), takeUntilDestroyed(this.destroy)).subscribe();
        interval(60000).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => { this.now = new Date(); });
    }

    load(): void { this.retry.next(); }

    get filteredArchives(): ImportedSeason[] {
        const query = this.query.trim().toLocaleLowerCase();
        return (this.archives() ?? []).filter(season => season.name.toLocaleLowerCase().includes(query));
    }

    seasonType(season: ImportedSeason): string {
        if (season.hasPlayers && season.hasTeams) return 'King & Queen and team standings';
        return season.hasPlayers ? 'King & Queen standings' : season.hasTeams ? 'Team standings' : 'Season records';
    }

    get events(): Leagues[] {
        const query = this.query.trim().toLocaleLowerCase();
        return this.available.filter(event => (this.tournaments ? event.eventTypeId === 2 : event.eventTypeId !== 2)
            && isHistoricalEvent(event, this.now) && event.leagueName.toLocaleLowerCase().includes(query))
            .sort((a, b) => {
                if (this.tournaments && this.sort !== 'name') {
                    if (!!a.eventDate !== !!b.eventDate) return a.eventDate ? -1 : 1;
                    if (a.eventDate && b.eventDate) {
                        const order = a.eventDate.localeCompare(b.eventDate);
                        if (order) return this.sort === 'oldest' ? order : -order;
                    }
                }
                return a.leagueName.localeCompare(b.leagueName);
            });
    }

    destination(event: Leagues) { return eventDestination(this.router, event); }
}
