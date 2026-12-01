import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, map, of, switchMap } from 'rxjs';
import { AuthService } from './auth.service';
import { StandingsImageData } from './league-standings/standings-image';
import { StandingsShareDialogComponent } from './league-standings/standings-share-dialog.component';

interface ArchiveIndex { slug: string; name: string; year: number; }
interface ArchivePlayer {
    division: 'King' | 'Queen'; name: string; rank: number; score: number; total: number;
    originalRank: number; originalScore: number; weeks: number[]; playerId?: number;
}
interface ArchiveTeam { division: string; name: string; rank: number; wins: number; losses: number; }
interface ArchiveSeason extends ArchiveIndex {
    source: string; association: string; originalRankNote?: string; scheduleTitle: string;
    weeks: number; countBest: number; players: ArchivePlayer[]; teams: ArchiveTeam[];
    fixtures: {week: number; date: string; matchups: [string, string][]}[];
    events: {name: string; date: string}[];
}
const views = [
    {key: 'king', label: 'King Standings'}, {key: 'queen', label: 'Queen Standings'},
    {key: 'teams', label: 'Team Standings'}, {key: 'schedule', label: 'Schedule'}
];

@Component({
    selector: 'app-historical-seasons',
    imports: [RouterLink, MatButtonModule],
    templateUrl: './historical-seasons.component.html',
    styleUrl: './historical-seasons.component.css'
})
export class HistoricalSeasonsComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly http = inject(HttpClient);
    private readonly dialog = inject(MatDialog);
    readonly managed = this.route.snapshot.data['managed'] === true;
    readonly seasons = signal<ArchiveIndex[]>([]);
    readonly season = signal<ArchiveSeason | null>(null);
    readonly error = signal('');
    readonly loaded = signal(false);
    readonly view = signal('king');
    readonly views = views;
    readonly teamColumns = ['Rank', 'Team Name', 'Wins', 'Losses'];

    constructor() {
        this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
            const requested = params.get('view');
            this.view.set(views.some(view => requested === view.key) ? requested : 'king');
        });
        inject(AuthService).authenticationState$.pipe(switchMap(signedIn => {
            this.season.set(null);
            this.seasons.set([]);
            this.loaded.set(false);
            this.error.set('');
            if (signedIn === null) return EMPTY;
            return this.http.get<ArchiveIndex[]>(this.managed ? '/api/historical-seasons/managed' : '/api/historical-seasons').pipe(
            switchMap(seasons => {
                this.seasons.set(seasons);
                return this.route.paramMap.pipe(
                    map(params => params.get('slug') || seasons[0]?.slug),
                    switchMap(slug => {
                        this.loaded.set(false);
                        this.error.set('');
                        this.season.set(null);
                        return slug
                            ? this.http.get<{season: ArchiveSeason}>('/api/historical-seasons/' + encodeURIComponent(slug)).pipe(
                                map(result => result.season),
                                catchError(() => { this.error.set('This historical season could not be loaded.'); return of(null); }))
                            : of(null);
                    }));
            }),
            catchError(() => { this.error.set('Historical seasons could not be loaded.'); return of(null); }));
        }), takeUntilDestroyed()
        ).subscribe(season => { this.season.set(season); this.loaded.set(true); });
    }

    chooseSeason(slug: string): void {
        void this.router.navigate(['/historical-seasons', slug], {queryParams: {view: this.view()}});
    }

    weeksFor(season: ArchiveSeason): number[] { return Array.from({length: season.weeks}, (_, index) => index + 1); }
    playersFor(season: ArchiveSeason): ArchivePlayer[] {
        return season.players.filter(row => row.division === (this.view() === 'queen' ? 'Queen' : 'King'));
    }
    teamsFor(season: ArchiveSeason): {name: string; teams: ArchiveTeam[]}[] {
        return [...new Set(season.teams.map(team => team.division))]
            .map(name => ({name, teams: season.teams.filter(team => team.division === name)}));
    }
    divisionBackground(division: string): string {
        return division === 'Gold' ? '#f4ebd5' : division === 'Silver' ? '#e4ebf3' : '#eef1f5';
    }

    share(season: ArchiveSeason): void {
        const teamView = this.view() === 'teams';
        const label = views.find(view => view.key === this.view()).label;
        const rows: StandingsImageData['rows'] = [];
        const groups: NonNullable<StandingsImageData['groups']> = [];
        const addRow = (values: (string | number)[]) => rows.push(values.map(value => ({text: String(value)})));
        if (teamView) {
            for (const group of this.teamsFor(season)) {
                groups.push({start: rows.length, label: group.name + ' Division', background: this.divisionBackground(group.name),
                    foreground: '#192e48'});
                for (const team of group.teams) addRow([team.rank, team.name, team.wins, team.losses]);
            }
        } else {
            for (const player of this.playersFor(season)) addRow([player.rank, player.name, player.score, ...player.weeks, player.total]);
        }
        const data: StandingsImageData = {
            title: season.name + ' ' + label, subtitle: 'Historical season',
            columns: teamView ? this.teamColumns : ['Rank', 'Name', 'K/Q Score', ...this.weeksFor(season).map(week => 'Week ' + week), 'Total'],
            rows, groups, rankedItemLabel: teamView ? 'teams' : 'players', highlightColumn: teamView ? undefined : 2
        };
        this.dialog.open(StandingsShareDialogComponent, {
            data, width: '98dvw', maxWidth: '98dvw', height: '94dvh', maxHeight: '94dvh', ariaLabel: 'Share Standings'
        });
    }
}
