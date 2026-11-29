import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, EventEmitter, Inject, Input, OnInit, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { finalize } from 'rxjs';

interface Week { id: number; weekNumber: number; gameDate: string; finalizedUtc: string | null; }
interface Game { court: number; number: number; firstScore: number; secondScore: number; }
interface WeekDetails {
    week: { version: string };
    games: Game[];
    players: { id: number; firstName: string; lastName: string }[];
}
interface CorrectionImpact {
    players: {
        playerId: number;
        oldNightTotal: number;
        newNightTotal: number;
        seasonTotalChange: number;
        oldScoreRank: number;
        newScoreRank: number;
        publishedNextCourt: number;
    }[];
    calculatedMovement?: {playerId:number; from:number; to:number}[];
    movementException?: string;
    subsequentWeeks: Pick<Week, 'weekNumber' | 'gameDate' | 'finalizedUtc'>[];
}

@Component({
    selector: 'app-ladder-score-correction',
    imports: [FormsModule, MatButtonModule],
    templateUrl: './ladder-score-correction.component.html',
    styles: [`
        section { color: var(--hub-text, inherit); }
        .fields { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin: .75rem 0; }
        label { display: grid; gap: .25rem; min-width: 0; }
        input, select { color: inherit; background: var(--hub-surface, Canvas); border: 1px solid var(--hub-border, GrayText); border-radius: .35rem; padding: .4rem; max-width: 100%; }
        input[type=number] { width: 6rem; }
        input:focus-visible, select:focus-visible, button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
        .results { overflow-x: auto; }
        th, td { padding: .3rem .65rem; border-bottom: 1px solid var(--hub-border, GrayText); text-align: start; }
    `]
})
export class LadderScoreCorrectionComponent implements OnInit {
    @Input({ required: true }) leagueId!: number;
    @Input() initialWeekId?: number;
    @Output() corrected = new EventEmitter<void>();
    weeks: Week[] = [];
    selectedWeek: number | null = null;
    selectedGame: Game | null = null;
    details?: WeekDetails;
    first: number | null = null;
    second: number | null = null;
    reason = '';
    impact?: CorrectionImpact;
    busy = false;
    error = '';
    saved = false;

    constructor(private http: HttpClient, private destroy: DestroyRef, private changeDetector: ChangeDetectorRef,
        @Inject('BASE_URL') private baseUrl: string) {}

    private get api(): string { return this.baseUrl + 'api/leagues/' + this.leagueId + '/ladder'; }

    ngOnInit(): void {
        this.begin();
        this.http.get<Week[]>(this.api).pipe(takeUntilDestroyed(this.destroy), finalize(() => this.end()))
            .subscribe({ next: weeks => {
                this.weeks = weeks.filter(week => week.finalizedUtc && (!this.initialWeekId || week.id === this.initialWeekId));
                if (this.initialWeekId && this.weeks.some(week => week.id === this.initialWeekId)) {
                    this.selectedWeek = this.initialWeekId;
                    this.loadWeek();
                }
            }, error: err => this.fail(err) });
    }

    get dirty(): boolean {
        return !!this.selectedGame && (this.first !== this.selectedGame.firstScore ||
            this.second !== this.selectedGame.secondScore || !!this.reason);
    }

    loadWeek(): void {
        this.details = undefined;
        this.selectGame(null);
        if (!this.selectedWeek) return;
        this.begin();
        this.http.get<WeekDetails>(this.api + '/' + this.selectedWeek)
            .pipe(takeUntilDestroyed(this.destroy), finalize(() => this.end()))
            .subscribe({ next: week => this.details = week, error: err => this.fail(err) });
    }

    selectGame(game: Game | null): void {
        this.selectedGame = game;
        this.first = game?.firstScore ?? null;
        this.second = game?.secondScore ?? null;
        this.reason = '';
        this.impact = undefined;
        this.saved = false;
        this.error = '';
    }

    playerName(id: number): string {
        const player = this.details?.players.find(row => row.id === id);
        return player ? player.firstName + ' ' + player.lastName : 'Player ' + id;
    }

    calculatedCourt(review: CorrectionImpact, playerId: number): number | undefined {
        return review.calculatedMovement?.find(move=>move.playerId===playerId)?.to;
    }

    submit(confirmed: boolean): void {
        if (this.busy || !this.details || !this.selectedGame || this.first === null || this.second === null ||
            !this.reason.trim() || (confirmed && !this.impact)) return;
        this.begin();
        const game = this.selectedGame;
        const url = this.api + '/' + this.selectedWeek + '/games/' + game.court + '/' + game.number +
            (confirmed ? '/correction' : '/correction-preview');
        this.http.post<CorrectionImpact | { version: string }>(url, {
            version: this.details.week.version, first: this.first, second: this.second, reason: this.reason, confirmed
        }).pipe(takeUntilDestroyed(this.destroy), finalize(() => this.end())).subscribe({
            next: result => {
                if ('players' in result) { this.impact = result; return; }
                this.details!.week.version = result.version;
                game.firstScore = this.first!;
                game.secondScore = this.second!;
                this.selectGame(game);
                this.saved = true;
                this.corrected.emit();
            },
            error: err => { this.impact = undefined; this.fail(err); }
        });
    }

    private begin(): void { this.busy = true; this.error = ''; this.saved = false; }
    private end(): void { this.busy = false; this.changeDetector.markForCheck(); }
    private fail(error: { error?: { message?: string } }): void {
        this.error = error.error?.message || 'The request failed. Refresh the week and try again.';
    }
}
