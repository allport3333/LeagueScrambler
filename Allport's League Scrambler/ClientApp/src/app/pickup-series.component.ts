import { AsyncPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, TemplateRef, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, from } from 'rxjs';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ExistingPlayerBrowserComponent, PickupBrowserPlayer, PickupPlayerBrowser } from './league-management/existing-player-browser.component';
import { AuthService } from './auth.service';
import { injectConfirmation } from './confirmation-dialog';
import { protectPendingWork } from './pwa/pending-work.service';
import { easternTimeZone, parseWallTime, wallTime } from './league-time';
import { pickupSessionAction, pickupState } from './pickup-session-state';

export const pickupWeekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
interface Occurrence {id: string; localDate: string; state: number; gameSets: number; playing: number; registrationOpen: boolean; attendanceVersion: number;}
export interface PickupSeriesCard { id: string; name: string; sport: string; weekday: number; status: string; nextDate?: string; current?: Occurrence; upcoming?: Occurrence[]; }
interface Player {id: number; firstName: string; lastName: string; gender: string; displayName?: string; hiddenFromDefaultSignIn: boolean; autoInactive: boolean; lastPlayed?: string;}
interface Facility {id: number; name: string; city: string; region: string;}
interface SeriesSettings {
    name: string; sport: string; description: string; venueId: number | null; timeZone: string;
    weekday: number; startTime: string | null; endDate: string | null; durationMinutes: number; status: string;
    registrationEnabled: boolean;
    defaults: {configurationMode: 'size' | 'count'; teamCount: number; maxTeamSize: number; balanced: boolean; history: string; games: number;};
}
interface SeriesDetails extends SeriesSettings {
    id: string; nextDate?: string; manage: boolean; version: number; editManagers: boolean; managerEmails?: string[];
    joined: boolean; hasLinkedPlayer: boolean; registrationOpen: boolean; facility?: string;
    weekly?: {id: string; localDate: string; registered: boolean; playing: boolean; open: boolean};
    today: string; upcomingDates: string[];
    sessions: Occurrence[];
    roster?: Player[]; legacyDates?: {date: string; draws: number}[];
}
interface LegacyDay {
    date: string; attendance: string[];
    draws: {number: number; teams: {id: number; players: string[]; scores: {roundId: number; roundScore: number; roundWon: boolean | null}[]}[]}[];
}

@Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, RouterLink, DatePipe, AsyncPipe, MatDialogModule],
    templateUrl: './pickup-series.component.html',
    styleUrls: ['./pickup.component.css', './pickup-series.component.css']
})
export class PickupSeriesComponent {
    private readonly http = inject(HttpClient);
    private readonly router = inject(Router);
    private readonly destroy = inject(DestroyRef);
    readonly signedIn = inject(AuthService).authenticationState$;
    readonly weekdays = pickupWeekdays;
    readonly stateLabel = pickupState;
    readonly sessionAction = pickupSessionAction;
    private readonly route = inject(ActivatedRoute);
    readonly id = this.route.snapshot.paramMap.get('seriesId');
    readonly endpoint = '/api/pickup/series' + (this.id ? '/' + this.id : '');
    details?: SeriesDetails;
    sports: string[] = [];
    section = this.id ? '' : 'settings';
    selectedDate = '';
    error = '';
    notice = '';
    rosterNeedsRefresh = false;
    busy = false;
    pendingRegistration?: 'join-series' | 'leave-series' | 'join-week' | 'cancel-week';
    private readonly confirm = injectConfirmation();
    private readonly dialogs = inject(MatDialog);
    @ViewChild('rosterEditor') private rosterEditor: TemplateRef<unknown>;
    @ViewChild('createRosterPlayer') private createRosterPlayer: TemplateRef<unknown>;
    private rosterDialog?: MatDialogRef<unknown>;
    rosterQuery = '';
    visibilityFilter = 'all';
    settingsDirty = false;
    guest = {firstName: '', lastName: '', gender: 'Unspecified'};
    manager = '';
    editingPlayer?: Player;
    displayName = '';
    editHidden = false;
    editChangesVisibility = false;
    dialogError = '';
    facilityQuery = '';
    facilities: Facility[] = [];
    legacy?: LegacyDay;
    form: SeriesSettings = { name: '', sport: 'Wallyball', description: '', venueId: null,
        timeZone: easternTimeZone, weekday: 6, startTime: null, endDate: null,
        durationMinutes: 120, status: 'Active', registrationEnabled: true,
        defaults: {configurationMode: 'size', teamCount: 2, maxTeamSize: 4, balanced: true, history: 'none', games: 1} };

    constructor() {
        protectPendingWork(() => this.settingsDirty || this.busy);
        if (this.id) void this.load(true);
        void firstValueFrom(this.http.get<string[]>('/api/pickup/catalog')).then(sports => this.sports = sports,
            error => this.error = this.message(error));
    }

    get nextDate(): string | undefined { return this.details?.nextDate; }

    get hasWeeklyAccess(): boolean {
        const item = this.details;
        return !!item?.weekly && item.sessions.some(session => session.id === item.weekly.id);
    }

    get historySessions(): SeriesDetails['sessions'] {
        const item = this.details;
        if (!item) return [];
        const weekly = item.weekly;
        if (item.manage) return item.sessions.filter(session => session.localDate < item.today);
        return weekly ? item.sessions.filter(session => session.id !== weekly.id) : item.sessions;
    }

    get upcoming(): {date: string; session?: Occurrence}[] {
        const item = this.details;
        if (!item) return [];
        const dated = new Map(item.sessions.filter(session => session.localDate >= item.today)
            .map(session => [session.localDate, session]));
        const dates = new Set([...item.upcomingDates, ...dated.keys()]);
        const chosen = this.route.snapshot.queryParamMap.get('date');
        if (chosen && /^\d{4}-\d{2}-\d{2}$/.test(chosen) && chosen >= item.today &&
            (!item.endDate || chosen <= item.endDate) && new Date(chosen + 'T12:00:00Z').getUTCDay() === item.weekday) dates.add(chosen);
        return [...dates].sort().map(date => ({date, session: dated.get(date)}));
    }

    retry(): void {
        this.error = '';
        void this.load(true);
    }
    async canLeave(): Promise<boolean> {
        if (this.busy) return false;
        if (!this.settingsDirty) return true;
        return this.confirm({title: 'Discard Unsaved Changes?', message: 'Your Pickup series changes have not been saved.',
            action: 'Discard Changes', dismiss: 'Keep Editing'});
    }

    async changeSection(section: string): Promise<void> {
        if (!await this.canLeave()) return;
        this.settingsDirty = false;
        this.resetDrafts();
        this.section = this.section === section ? '' : section;
        this.error = this.notice = '';
    }

    private resetDrafts(): void {
        if (!this.details) return;
        this.form = {...this.details, startTime: wallTime(this.details.startTime) || null, defaults: {...this.details.defaults}};
    }

    private async load(initial = false): Promise<boolean> {
        try {
            const details = await firstValueFrom(this.http.get<SeriesDetails>(this.endpoint));
            if (this.destroy.destroyed) return false;
            this.details = details;
            this.rosterNeedsRefresh = false;
            this.resetDrafts();
            if (initial) this.selectedDate = this.route.snapshot.queryParamMap.get('date') ?? this.nextDate ?? '';
            return true;
        } catch (error) { this.error = this.message(error); return false; }
    }

    private message(error: {error?: {message?: string}; status?: number}): string {
        return error?.error?.message || (error?.status === 404 ? 'This Pickup series is unavailable.' : 'The request failed. Try again.');
    }

    private async action(work: () => Promise<void>, pending?: PickupSeriesComponent['pendingRegistration']): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.pendingRegistration = pending;
        this.error = this.notice = '';
        try { await work(); }
        catch (error) { if (!this.destroy.destroyed) this.error = this.message(error); }
        finally { this.busy = false; this.pendingRegistration = undefined; }
    }

    save(): void {
        const enteredTime = this.form.startTime?.trim();
        const startTime = parseWallTime(enteredTime);
        if (enteredTime && !startTime) {
            this.error = 'Enter a start time such as 7:00 PM.';
            this.notice = '';
            return;
        }
        void this.action(async () => {
            const form = {...this.form, endDate: this.form.endDate || null,
                startTime: startTime ? startTime + ':00' : null,
                version: this.details?.version};
            if (!this.id) {
                const created = await firstValueFrom(this.http.post<{id: string}>(this.endpoint, form));
                this.settingsDirty = this.busy = false;
                await this.router.navigate(['/pickup/series', created.id]);
                return;
            }
            await firstValueFrom(this.http.put(this.endpoint, form));
            this.settingsDirty = false;
            await this.load();
            this.selectedDate = this.nextDate ?? '';
            this.notice = 'Series settings saved.';
        });
    }

    setMembership(joined: boolean): void {
        void this.action(async () => {
            const weekly = this.details.weekly;
            const state = await firstValueFrom(this.http.put<{joined: boolean; occurrenceId?: string; playing?: boolean}>(
                this.endpoint + '/membership', {joined, occurrenceId: joined && weekly?.open ? weekly.id : null}));
            if (this.destroy.destroyed) return;
            this.details.joined = state.joined;
            if (weekly && state.occurrenceId === weekly.id) weekly.registered = weekly.playing = state.playing;
            await this.load();
            this.notice = state.joined ? 'You joined ' + this.details.name + '.' : 'You left ' + this.details.name + '.';
        }, joined ? 'join-series' : 'leave-series');
    }

    setWeeklyRegistration(registered: boolean): void {
        const weekly = this.details.weekly;
        if (!weekly) return;
        void this.action(async () => {
            await firstValueFrom(this.http.post('/api/pickup/sessions/' + weekly.id + (registered ? '/join' : '/leave'), {}));
            if (this.destroy.destroyed) return;
            weekly.registered = weekly.playing = registered;
            await this.load();
            this.notice = registered ? 'Your signup is saved.' : 'Your weekly signup was cancelled.';
        }, registered ? 'join-week' : 'cancel-week');
    }

    async start(date: string): Promise<void> {
        if (!date || !await this.canLeave()) return;
        void this.action(async () => {
            const session = this.details.sessions.find(row => row.localDate === date) ??
                await firstValueFrom(this.http.post<{id: string}>(this.endpoint + '/occurrences', {date}));
            if (this.destroy.destroyed) return;
            this.settingsDirty = this.busy = false;
            await this.router.navigate(['/pickup', session.id]);
        });
    }

    async reopen(session: Occurrence): Promise<void> {
        if (!await this.canLeave()) return;
        void this.action(async () => {
            await firstValueFrom(this.http.post('/api/pickup/sessions/' + session.id + '/reopen',
                {attendanceVersion: session.attendanceVersion}));
            if (this.destroy.destroyed) return;
            this.settingsDirty = this.busy = false;
            await this.router.navigate(['/pickup', session.id]);
        });
    }

    get visibleCount(): number {
        return (this.details?.roster ?? []).filter(player => !this.isHidden(player)).length;
    }

    get filteredRoster(): Player[] {
        const terms = this.rosterQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
        return (this.details?.roster ?? []).filter(player => {
            const names = [player.firstName, player.lastName, player.displayName].join(' ').toLocaleLowerCase();
            return terms.every(term => names.includes(term)) &&
                (this.visibilityFilter === 'all' || (this.visibilityFilter === 'hidden') === this.isHidden(player));
        });
    }

    playerName(player: Player): string { return player.firstName + ' ' + player.lastName; }

    isHidden(player: Player): boolean { return player.hiddenFromDefaultSignIn || player.autoInactive; }

    editPlayer(player: Player): void {
        if (this.busy || this.rosterDialog) return;
        this.editingPlayer = player;
        this.displayName = player.displayName ?? '';
        this.editHidden = player.hiddenFromDefaultSignIn;
        this.editChangesVisibility = false;
        this.openRosterDialog(this.rosterEditor, 'Edit Pickup Roster Member');
    }

    newRosterPlayer(): void {
        if (this.busy || this.rosterDialog) return;
        this.editingPlayer = undefined;
        this.guest = {firstName: '', lastName: '', gender: 'Unspecified'};
        this.openRosterDialog(this.createRosterPlayer, 'Create Player');
    }

    private openRosterDialog(template: TemplateRef<unknown>, label: string): void {
        this.dialogError = '';
        const dialog = this.dialogs.open(template, {ariaLabel: label, width: '30rem', maxWidth: 'calc(100vw - 24px)'});
        this.rosterDialog = dialog;
        dialog.afterClosed().subscribe(() => { if (this.rosterDialog === dialog) this.rosterDialog = undefined; });
    }

    private async saveRosterChange(write: () => Promise<unknown>, notice: string, dialog = false): Promise<void> {
        if (this.busy || this.rosterNeedsRefresh) return;
        this.busy = true;
        this.error = this.notice = this.dialogError = '';
        if (dialog && this.rosterDialog) this.rosterDialog.disableClose = true;
        try {
            await write();
            if (this.destroy.destroyed) return;
            await this.reloadSavedRoster();
            this.notice = notice;
            if (dialog) this.rosterDialog?.close();
        } catch (error) {
            if (this.destroy.destroyed) return;
            if (error.status === 409) {
                await this.load();
                if (dialog && this.editingPlayer) {
                    const current = this.details.roster?.find(player => player.id === this.editingPlayer.id);
                    if (current) {
                        this.editingPlayer = current;
                        if (!this.editChangesVisibility) this.editHidden = current.hiddenFromDefaultSignIn;
                    }
                }
            }
            const message = this.message(error);
            if (dialog) this.dialogError = message;
            else this.error = message;
        } finally {
            if (dialog && this.rosterDialog) this.rosterDialog.disableClose = false;
            this.busy = false;
        }
    }

    private async reloadSavedRoster(): Promise<void> {
        this.rosterNeedsRefresh = !await this.load();
        if (this.rosterNeedsRefresh && !this.destroy.destroyed) this.error = '';
    }

    async refreshRoster(): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try { await this.reloadSavedRoster(); }
        finally { this.busy = false; }
    }

    savePlayer(): void {
        const player = this.editingPlayer;
        if (!player) return;
        void this.saveRosterChange(() => firstValueFrom(this.http.put(this.endpoint + '/players/' + player.id,
            {version: this.details.version, displayName: this.displayName,
                hiddenFromDefaultSignIn: this.editChangesVisibility ? this.editHidden : undefined})),
        'Roster member updated.', true);
    }

    setVisibility(player: Player): void {
        const hidden = !player.hiddenFromDefaultSignIn;
        void this.saveRosterChange(() => firstValueFrom(this.http.put(this.endpoint + '/players/' + player.id + '/visibility',
            {version: this.details.version, hidden})),
        hidden ? 'Player hidden from default Sign In.' : player.autoInactive
            ? 'Manual hide removed. The inactivity filter still applies.' : 'Player visible in default Sign In.');
    }

    async removePlayer(player: Player): Promise<void> {
        const version = this.details.version;
        if (this.busy || !await this.confirm({title: 'Remove from Recurring Roster?', action: 'Remove from Roster', tone: 'danger',
            message: this.playerName(player) + ' will be removed from this series roster. Past attendance and results will be kept.'})) return;
        await this.saveRosterChange(() => firstValueFrom(this.http.delete(this.endpoint + '/players/' + player.id,
            {params: {version}})), 'Player removed from the recurring roster.');
    }

    browsePlayers(): void {
        if (this.busy || this.rosterDialog) return;
        const pickup: PickupPlayerBrowser = {
            load: () => this.http.get<{players: PickupBrowserPlayer[]}>(this.endpoint + '/player-options'),
            add: id => from(this.addRosterPlayer(id))
        };
        const ref = this.dialogs.open(ExistingPlayerBrowserComponent, {width: 'min(1100px, calc(100vw - 16px))',
            maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100dvh - 16px)',
            data: {leagueName: this.details.name, pickup, onAdded: () => { this.notice = 'Player added to the recurring roster.'; }}});
        this.rosterDialog = ref;
        ref.afterClosed().subscribe(() => { if (this.rosterDialog === ref) this.rosterDialog = undefined; });
    }

    private async addRosterPlayer(id: number): Promise<void> {
        try {
            await firstValueFrom(this.http.post(this.endpoint + '/players/' + id, {version: this.details.version}));
            await this.reloadSavedRoster();
        } catch (error) {
            if (error.status === 409) await this.load();
            throw error;
        }
    }

    addGuest(): void {
        void this.saveRosterChange(() => firstValueFrom(this.http.post(this.endpoint + '/guest',
            {...this.guest, version: this.details.version})), 'Player added to the recurring roster.', true);
    }

    readonly matchesVenue = (facility: Facility) => facility.id === this.form.venueId;

    async findFacilities(): Promise<void> {
        try {
            this.facilities = await firstValueFrom(this.http.get<Facility[]>('/api/pickup/venues', {params: {q: this.facilityQuery.trim()}}));
        } catch (error) { this.error = this.message(error); }
    }

    saveManager(assigned: boolean, email = this.manager): void {
        if (this.settingsDirty) return;
        void this.action(async () => {
            await firstValueFrom(this.http.put(this.endpoint + '/managers', {assigned, email, version: this.details.version}));
            this.manager = '';
            await this.load();
            this.notice = 'Manager access updated.';
        });
    }

    openLegacy(date: string): void {
        void this.action(async () => {
            this.legacy = await firstValueFrom(this.http.get<LegacyDay>(this.endpoint + '/legacy/' + date));
        });
    }
}
