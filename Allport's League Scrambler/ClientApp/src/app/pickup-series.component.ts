import { AsyncPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { injectConfirmation } from './confirmation-dialog';
import { protectPendingWork } from './pwa/pending-work.service';
import { easternTimeZone, parseWallTime, wallTime } from './league-time';
import { pickupSessionAction, pickupState } from './pickup-session-state';

export const pickupWeekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
interface Occurrence {id: string; localDate: string; state: number; gameSets: number; playing: number; registrationOpen: boolean; attendanceVersion: number;}
export interface PickupSeriesCard { id: string; name: string; sport: string; weekday: number; status: string; nextDate?: string; current?: Occurrence; upcoming?: Occurrence[]; }
interface Player {id: number; firstName: string; lastName: string; gender: string; displayName?: string;}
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
    imports: [FormsModule, RouterLink, DatePipe, AsyncPipe],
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
    busy = false;
    pendingRegistration?: 'join-series' | 'leave-series' | 'join-week' | 'cancel-week';
    private readonly confirm = injectConfirmation();
    query = '';
    results: Player[] = [];
    private searchVersion = 0;
    draftRoster = new Map<number, Player>();
    rosterDirty = false;
    settingsDirty = false;
    guest = {firstName: '', lastName: '', gender: 'Unspecified'};
    manager = '';
    editingPlayer?: Player;
    displayName = '';
    facilityQuery = '';
    facilities: Facility[] = [];
    legacy?: LegacyDay;
    form: SeriesSettings = { name: '', sport: 'Wallyball', description: '', venueId: null,
        timeZone: easternTimeZone, weekday: 6, startTime: null, endDate: null,
        durationMinutes: 120, status: 'Active', registrationEnabled: true,
        defaults: {configurationMode: 'size', teamCount: 2, maxTeamSize: 4, balanced: true, history: 'none', games: 1} };

    constructor() {
        protectPendingWork(() => this.rosterDirty || this.settingsDirty || this.busy);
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
        if (!this.rosterDirty && !this.settingsDirty) return true;
        return this.confirm({title: 'Discard Unsaved Changes?', message: 'Your Pickup series changes have not been saved.',
            action: 'Discard Changes', dismiss: 'Keep Editing'});
    }

    async changeSection(section: string): Promise<void> {
        if (!await this.canLeave()) return;
        this.rosterDirty = this.settingsDirty = false;
        this.resetDrafts();
        this.section = this.section === section ? '' : section;
        this.error = this.notice = '';
    }

    private resetDrafts(): void {
        if (!this.details) return;
        this.form = {...this.details, startTime: wallTime(this.details.startTime) || null, defaults: {...this.details.defaults}};
        this.draftRoster = new Map((this.details.roster ?? []).map(player => [player.id, player]));
    }

    private async load(initial = false): Promise<void> {
        try {
            const details = await firstValueFrom(this.http.get<SeriesDetails>(this.endpoint));
            if (this.destroy.destroyed) return;
            this.details = details;
            this.resetDrafts();
            if (initial) this.selectedDate = this.route.snapshot.queryParamMap.get('date') ?? this.nextDate ?? '';
        } catch (error) { this.error = this.message(error); }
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
            this.rosterDirty = this.settingsDirty = this.busy = false;
            await this.router.navigate(['/pickup', session.id]);
        });
    }

    async reopen(session: Occurrence): Promise<void> {
        if (!await this.canLeave()) return;
        void this.action(async () => {
            await firstValueFrom(this.http.post('/api/pickup/sessions/' + session.id + '/reopen',
                {attendanceVersion: session.attendanceVersion}));
            if (this.destroy.destroyed) return;
            this.rosterDirty = this.settingsDirty = this.busy = false;
            await this.router.navigate(['/pickup', session.id]);
        });
    }

    async search(): Promise<void> {
        const current = ++this.searchVersion;
        if (this.query.trim().length < 2) { this.results = []; return; }
        try {
            const matches = await firstValueFrom(this.http.get<Player[]>(this.endpoint + '/players', {params: {q: this.query.trim()}}));
            if (current === this.searchVersion && !this.destroy.destroyed) this.results = matches;
        } catch (error) { if (current === this.searchVersion) this.error = this.message(error); }
    }

    toggle(player: Player, selected: boolean): void {
        if (selected) this.draftRoster.set(player.id, player);
        else this.draftRoster.delete(player.id);
        this.rosterDirty = true;
    }

    editPlayer(player: Player): void {
        this.editingPlayer = player;
        this.displayName = player.displayName ?? '';
    }

    savePlayer(): void {
        if (!this.editingPlayer || this.rosterDirty) return;
        void this.action(async () => {
            await firstValueFrom(this.http.put(this.endpoint + '/players/' + this.editingPlayer.id,
                {version: this.details.version, displayName: this.displayName}));
            this.editingPlayer = undefined;
            await this.load();
            this.notice = 'Series display name saved.';
        });
    }

    saveRoster(): void {
        void this.action(async () => {
            await firstValueFrom(this.http.put(this.endpoint + '/players',
                {version: this.details.version, playerIds: [...this.draftRoster.keys()]}));
            this.rosterDirty = false;
            await this.load();
            this.notice = 'Recurring roster saved.';
        });
    }

    addGuest(): void {
        if (this.rosterDirty) return;
        void this.action(async () => {
            await firstValueFrom(this.http.post(this.endpoint + '/guest', {...this.guest, version: this.details.version}));
            this.guest = {firstName: '', lastName: '', gender: 'Unspecified'};
            await this.load();
            this.notice = 'Player added to the recurring roster.';
        });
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
