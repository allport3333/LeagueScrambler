import { PageReadiness } from './page-readiness';
import { ChangeDetectionStrategy, Component, HostListener, inject, OnInit, ViewChild } from '@angular/core';
import { Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { injectConfirmation } from './confirmation-dialog';
import { PlayerService } from './services/player.service';
import { LeagueService } from './services/league.service';
import { NightScramblerSettings, ScramblerComponent } from './scrambler/scrambler.component';
import { onLeagueResume, protectPendingWork } from './pwa/pending-work.service';

interface KingQueenNight {
    date: string;
    version: string;
    step: number;
    configuration?: string;
    completedUtc?: string;
}
interface SavedNightScramble {
    scrambleNumber: number;
    expectedRounds: number;
    expectedGames: number;
    scoredGames: number;
    hasScores: boolean;
    playerIds: number[];
}

@Component({
    standalone: false,
    changeDetection: ChangeDetectionStrategy.Eager,
    selector: 'app-king-queen-night-wizard',
    templateUrl: './king-queen-night-wizard.component.html',
    styleUrl: './league-night-wizard.css'
})
export class KingQueenNightWizardComponent implements OnInit {
    private readonly http = inject(HttpClient);
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly route = inject(ActivatedRoute);
    private readonly players = inject(PlayerService);
    private readonly leagues = inject(LeagueService);
    private readonly confirm = injectConfirmation();
    readonly leagueId = Number(this.route.snapshot.paramMap.get('leagueId'));
    today = '';
    scheduledDates: string[] = [];
    attendanceReviewed = false;
    private afterDate = '';
    get eligibleDates() { return this.scheduledDates.filter(date => date >= this.today && date > this.afterDate &&
        !this.completedNights.some(night => night.date.slice(0,10) === date)); }
    private readonly api = '/api/leagues/' + this.leagueId + '/night-workflows/kq';
    readonly titles = ['Sign In', 'Team Configuration', 'Review Signed In Players', 'Top Player Balancing',
        'Select Players and Adjust Priorities', 'Scramble Options', 'Generate Teams and Watch the Draw', 'Manage Scores', 'Complete Night'];
    private nights: KingQueenNight[] = [];
    startingDate = '';
    showStartForm = false;
    sessionError = '';
    scheduleError = '';
    scheduleLoading = false;
    openingDate = '';
    startError = '';
    sessionLoading = true;
    reviewScrambleNumber?: number;
    get unfinishedNights() { return this.nights.filter(night => !night.completedUtc); }
    get completedNights() { return this.nights.filter(night => night.completedUtc); }
    get chosenNight() { return this.nights.find(night => night.date.slice(0, 10) === this.startingDate); }
    get scoredGames() { return this.scrambles.reduce((count, row) => count + row.scoredGames, 0); }
    get remainingGames() { return this.scrambles.reduce((count, row) => count + row.expectedGames - row.scoredGames, 0); }
    date = '';
    step = 1;
    busy = false;
    error = '';
    initialSettings?: NightScramblerSettings;
    scrambles: SavedNightScramble[] = [];
    notice = '';
    @ViewChild(ScramblerComponent) scrambler?: ScramblerComponent;

    constructor() {
        protectPendingWork(() => this.busy || !!this.scrambler?.nightPrioritiesBusy || this.dirty || !!this.scrambler?.scoreEditsPending);
        onLeagueResume(() => { if (this.date && !this.busy) void this.refreshScrambles(); });
    }
    get leagueName(): string { return this.leagues.leaguesAvailable.find(row => row.id === this.leagueId)?.leagueName ?? ''; }
    get saved(): KingQueenNight | undefined { return this.nights.find(row => row.date.slice(0,10) === this.date); }
    get drawContext() { return { url: this.api + '/' + this.date, version: this.saved?.version, completed: !!this.saved?.completedUtc }; }
    get dirty(): boolean {
        if (this.saved?.completedUtc || !this.scrambler?.nightInputsReady || !this.saved?.configuration) return false;
        const settings: NightScramblerSettings = JSON.parse(this.saved.configuration);
        if (!Array.isArray(settings.players)) return false;
        delete settings.attendanceReviewed;
        settings.topSource = settings.appliedTopSource ?? 'stored';
        settings.maximumCourts ??= null;
        settings.targetPlaying ??= null;
        settings.noByes ??= false;
        settings.participantsEstablished ??= settings.players.length > 0;
        settings.excludedFromDraw ??= [];
        return JSON.stringify(this.scrambler.captureNightSettings()) !== JSON.stringify(settings);
    }
    get completeScores(): boolean { return this.scrambles.length > 0 && this.scrambles.every(row => row.expectedGames > 0 && row.expectedGames === row.scoredGames); }
    get participants(): number { return new Set(this.scrambles.flatMap(row => row.playerIds)).size; }
    get steps() {
        const saved = this.saved;
        return this.titles.map((title, index) => ({
            title,
            available: saved?.completedUtc ? index >= 6 : index === 0 || !!saved && index + 1 <= Math.max(saved.step, this.step) &&
                (index < 7 || this.scrambles.length > 0),
            complete: this.initialSettings?.managedDirect && index < 7 ? false : index === 0 ? !!this.initialSettings?.attendanceReviewed : !!saved && (!!saved.completedUtc || (index < 6 && index + 1 < saved.step) ||
                index === 6 && this.scrambles.length > 0 || index === 7 && this.completeScores)
        }));
    }

    async ngOnInit(): Promise<void> {
        await Promise.all([this.loadSessions(), this.loadSchedule()]);
    }

    async loadSessions(): Promise<void> {
        this.sessionLoading = true;
        this.sessionError = '';
        try {
            await firstValueFrom(this.leagues.selectNavigationLeague(this.leagueId));
            this.nights = await firstValueFrom(this.http.get<KingQueenNight[]>(this.api));
            this.suggestStartingDate();
        } catch {
            this.sessionError = 'Could not load King Queen sessions.';
        } finally {
            this.sessionLoading = false;
        }
        const requested = this.route.snapshot.queryParamMap.get('date');
        if (!this.sessionError && requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) await this.selectNight(requested);
    }

    async loadSchedule(): Promise<void> {
        this.scheduleLoading = true;
        this.scheduleError = '';
        try {
            const calendar = await firstValueFrom(this.players.getLeagueAttendanceDates(this.leagueId));
            this.today = calendar.today;
            this.scheduledDates = calendar.dates;
            if (!this.startingDate) this.suggestStartingDate();
        } catch {
            this.scheduleError = 'Could not load the league schedule. Retry or enter a date manually.';
        } finally {
            this.scheduleLoading = false;
        }
    }

    revealStartForm(): void {
        this.showStartForm = true;
        this.startError = '';
        this.suggestStartingDate();
    }

    private async openNight(date: string): Promise<void> {
        if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) return;
        const scrambles = await this.readScrambles(date);
        this.date = date;
        this.reviewScrambleNumber = undefined;
        const [path, search] = this.location.path().split('?');
        const params = new URLSearchParams(search);
        const requestedDraw = params.get('date') === date ? Number(params.get('draw')) : undefined;
        if (scrambles.some(draw => draw.scrambleNumber === requestedDraw)) this.reviewScrambleNumber = requestedDraw;
        else params.delete('draw');
        params.set('date', date);
        this.location.replaceState(path, params.toString(), this.location.getState());
        this.scrambles = scrambles;
        this.initialSettings = this.saved?.configuration ? JSON.parse(this.saved.configuration) : undefined;
        this.attendanceReviewed = !!this.initialSettings?.attendanceReviewed;
        this.restoreAttendanceReturn();
        this.step = !this.saved?.completedUtc && params.get('attendance') === '1' ? 1 : this.saved?.completedUtc ? 9 : this.saved?.step ?? 1;
        if (params.has('attendance')) {
            params.delete('attendance');
            this.location.replaceState(path, params.toString(), this.location.getState());
        }
    }
    private get attendanceReturnKey(): string { return 'kq-attendance-return:' + this.leagueId + ':' + this.date; }

    rememberAttendanceReturn(): void {
        if (!this.scrambler?.nightInputsReady) return;
        try {
            sessionStorage.setItem(this.attendanceReturnKey, JSON.stringify({
                version: this.saved?.version ?? null, settings: {...this.scrambler.captureNightSettings(), attendanceReviewed: this.attendanceReviewed}
            }));
        } catch { /* Browser storage is optional. Saved progress is still available. */ }
    }

    private restoreAttendanceReturn(): void {
        try {
            const entry = JSON.parse(sessionStorage.getItem(this.attendanceReturnKey) ?? 'null');
            sessionStorage.removeItem(this.attendanceReturnKey);
            if (entry && entry.version === (this.saved?.version ?? null)) {
                this.attendanceReviewed = !!entry.settings.attendanceReviewed;
                this.initialSettings = {...entry.settings, attendanceReviewed: this.initialSettings?.attendanceReviewed};
            }
        } catch { /* Keep the saved settings if the draft is unavailable. */ }
    }

    async showNightPicker(nextNight = false): Promise<void> {
        if (!await this.canLeave()) return;
        this.afterDate = nextNight ? this.date : '';
        this.date = '';
        this.suggestStartingDate();
        this.showStartForm = nextNight;
        this.startError = '';
        this.error = '';
        this.location.replaceState(this.router.url.split('?')[0]);
    }

    private suggestStartingDate(): void {
        this.startingDate = this.eligibleDates[0] ?? '';
    }

    async startOrResume(): Promise<void> {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(this.startingDate) || this.busy) return;
        this.startError = '';
        this.busy = true;
        try {
            if (!this.chosenNight) {
                const saved = await firstValueFrom(this.http.put<KingQueenNight>(this.api + '/' + this.startingDate,
                    {version: null, step: 1, configuration: null, complete: false}));
                this.nights = [saved, ...this.nights];
            }
            await this.openNight(this.startingDate);
            this.error = '';
        } catch (error) {
            this.startError = error?.error?.message ?? 'Could not open this night. Verify the date and try again.';
        } finally {
            this.busy = false;
        }
    }

    private readonly pageReadiness = inject(PageReadiness);

    async selectNight(date: string): Promise<void> {
        if (!await this.canLeave() || this.busy) return;
        this.openingDate = date;
        await this.pageReadiness.rebuild(() => this.run(() => this.openNight(date), 'Could not open the selected night. Try again.'));
        this.openingDate = '';
    }
    @HostListener('window:beforeunload', ['$event'])
    warnOnRefresh(event: BeforeUnloadEvent): void {
        if (this.dirty || this.scrambler?.nightAttendanceEdit || this.scrambler?.scoreEditsPending || this.busy) {
            event.preventDefault();
            event.returnValue = '';
        }
    }

    async canLeave(): Promise<boolean> {
        if (this.busy || this.scrambler?.nightPrioritiesBusy || this.scrambler && !await this.scrambler.tryLeaveNight()) return false;
        return !this.dirty || this.confirm({title:'Leave with unsaved settings?', message:'The latest saved settings will be restored when you return.',
            action:'Leave workspace',tone:'danger'});
    }
    reviewScramble(number: number): void {
        this.rememberReviewedDraw(number);
        void this.move(7);
    }

    rememberReviewedDraw(number?: number): void {
        this.reviewScrambleNumber = number;
        const [path, search] = this.location.path().split('?');
        const params = new URLSearchParams(search);
        if (number == null) params.delete('draw');
        else params.set('draw', String(number));
        this.location.replaceState(path, params.toString(), this.location.getState());
    }

    async move(step: number): Promise<void> {
        if (this.steps[step - 1]?.available && !this.busy &&
            !this.scrambler?.generationBusy && !this.scrambler?.scoreSaveBusy && !this.scrambler?.nightPrioritiesBusy) {
            if (this.step === 7 && step === 8) {
                if (!this.scrambler?.savedNightDraw) return;
                this.rememberReviewedDraw(this.scrambler.savedNightDraw.scrambleNumber);
            }
            this.step = step;
        }
    }
    async save(destination?: "standings" | "home" | "summary", another = false): Promise<void> {
        const complete = !!destination;
        if (!this.date || this.busy || this.saved?.completedUtc || (this.step >= 2 && this.step <= 7 && !this.scrambler?.nightInputsReady)) return;
        if (this.scrambler?.nightPrioritiesBusy || this.scrambler?.scoreSaveBusy || this.step === 3 && !this.scrambler?.nightReviewReady) return;
        if (this.step === 2 && !this.scrambler?.hasNightCourtLimit) {
            this.error = 'Enter the number of available courts before continuing.';
            return;
        }
        if (this.step !== 5 && this.scrambler?.nightAttendanceEdit) {
            this.error = 'Save or review the pending attendance changes in Step 5.';
            return;
        }
        if (this.step === 5 && !this.scrambler?.canPrepareNightDraw()) {
            this.error = this.scrambler?.nightCapacityError || 'Select enough eligible players for at least two teams.';
            return;
        }
        if (this.step === 7 && !this.scrambler?.savedNightDraw) { this.error = 'Generate and save a draw before continuing.'; return; }
        await this.run(async () => {
            if (complete && (!this.completeScores || !await this.confirm({title:'Complete King Queen night?',
                message:'The saved scrambles and scores will remain in the league history.', action:'Complete Night'}))) return;
            if (this.step === 8) {
                if (this.scrambler?.scoreEditsPending && !await this.scrambler.saveKingQueenRoundScores()) {
                    this.error = this.scrambler.scoreEditorFeedback || 'Wait for the score editor to finish loading, then retry.';
                    return;
                }
                await this.loadScrambles();
                if (!another && !this.completeScores) {
                    this.error = 'Scores are missing for ' + this.scrambles.filter(row => row.scoredGames < row.expectedGames)
                        .map(row => 'Scramble ' + row.scrambleNumber).join(', ') + '. Complete the remaining rounds before continuing.';
                    return;
                }
            }
            if (this.step === 7) this.rememberReviewedDraw(this.scrambler.savedNightDraw.scrambleNumber);
            const next = another ? 2 : Math.min(this.step + 1, 9);
            const saved = await this.persistNightConfiguration(next, complete, another);
            if (another) {
                this.rememberReviewedDraw();
                this.scrambler?.startAnotherNightDraw();
            }
            this.step = saved.step;
            if (this.step === 2 && !another) void this.scrambler?.reviewNightAttendance(this.date);
        });
        if (destination && destination !== "summary" && this.saved?.completedUtc) await this.finishAt(destination);
    }
    async saveNightAttendance(): Promise<void> {
        if (this.busy || this.step !== 5 || !this.scrambler?.nightAttendanceEdit) return;
        await this.run(async () => {
            await this.persistNightConfiguration(this.saved?.step ?? this.step, false);
        });
    }

    readonly persistTopPlayers = async (): Promise<boolean> => {
        if (this.busy || this.step !== 4 || this.saved?.completedUtc || this.scrambler?.nightAttendanceEdit) return false;
        let saved = false;
        await this.run(async () => {
            await this.persistNightConfiguration(this.saved?.step ?? this.step, false);
            saved = true;
        });
        return saved;
    };

    private async persistNightConfiguration(step: number, complete: boolean, another = false): Promise<KingQueenNight> {
        const settings = this.scrambler?.nightInputsReady ? this.scrambler.captureNightSettings() : this.initialSettings;
        const attendance = this.step === 5 ? this.scrambler?.nightAttendanceEdit : undefined;
        const configuration = settings ? {...settings, attendanceReviewed: this.attendanceReviewed} : undefined;
        if (configuration && attendance) {
            const signedOut = new Set(attendance.signOut);
            configuration.reviewedAttendance = [...attendance.expected.filter(id => !signedOut.has(id)), ...attendance.signIn].sort((a,b) => a-b);
        }
        if (configuration && another) {
            configuration.participantsEstablished = false;
            configuration.reviewedAttendance = undefined;
            configuration.excludedFromDraw = [];
            configuration.additionalDrawAfter = this.scrambles.at(-1)?.scrambleNumber;
        }
        const saved = await firstValueFrom(this.http.put<KingQueenNight>(this.api + '/' + this.date,
            { version: this.saved?.version ?? null, step, configuration: configuration ? JSON.stringify(configuration) : null, complete, attendance }));
        this.initialSettings = configuration;
        this.nights = [saved, ...this.nights.filter(row => row.date.slice(0,10) !== this.date)];
        if (attendance) await this.scrambler?.confirmNightRosterSaved(configuration.reviewedAttendance);
        return saved;
    }

    private readScrambles(date: string): Promise<SavedNightScramble[]> {
        return firstValueFrom(this.http.get<SavedNightScramble[]>(this.api + '/' + date + '/scrambles'));
    }
    private async loadScrambles(): Promise<void> { this.scrambles = await this.readScrambles(this.date); }
    async drawSaved(version: string): Promise<void> {
        this.notice = '';
        if (version && this.saved) this.saved.version = version;
        await this.refreshScrambles();
        if (this.scrambler?.savedNightDraw) this.rememberReviewedDraw(this.scrambler.savedNightDraw.scrambleNumber);
    }

    async removeDraw(number: number): Promise<void> {
        const night = this.saved;
        if (this.busy || !night || night.completedUtc || this.step !== 8 ||
            this.scrambler?.removableNightDraw !== number || this.scrambler.scoreSaveBusy || this.scrambler.scoreSubBusy) return;
        await this.run(async () => {
            if (!await this.confirm({title: 'Remove Scramble ' + number + '?', tone: 'danger', action: 'Remove Scramble',
                message: 'The saved assignments will be archived. You’ll return to the draw step with this night’s roster and settings.' +
                    (this.scrambler?.scoreEditsPending ? ' Unsaved score entries will be discarded.' : '')})) return;
            const {night: updated, scrambles} = await firstValueFrom(this.http.delete<{night: KingQueenNight; scrambles: SavedNightScramble[]}>(
                this.drawContext.url + '/scrambles/' + number, {params: {version: night.version}}));
            this.nights = [updated, ...this.nights.filter(row => row.date.slice(0,10) !== this.date)];
            this.initialSettings = updated.configuration ? JSON.parse(updated.configuration) : undefined;
            this.scrambles = scrambles;
            this.rememberReviewedDraw();
            this.scrambler?.prepareNightRedraw(number, scrambles.at(-1)?.scrambleNumber);
            this.step = updated.step;
            this.notice = 'Scramble ' + number + ' removed. Generate a new draw when ready.';
        }, 'Could not remove this scramble. Reload the night and try again.');
    }
    async refreshScrambles(): Promise<void> {
        if (!this.busy) await this.run(() => this.loadScrambles());
    }
    finishAt(destination: 'standings' | 'home'): Promise<boolean> {
        return this.router.navigate([destination === 'standings' ? '/standings' : '/'], {queryParams: {leagueId: this.leagueId}});
    }
    private async run(work: () => Promise<void>, fallback = 'Could not save this King Queen night. Try again.'): Promise<void> {
        this.busy = true;
        this.error = '';
        try { await work(); }
        catch (error) { this.error = error?.error?.message ?? fallback; }
        finally { this.busy = false; }
    }
}
