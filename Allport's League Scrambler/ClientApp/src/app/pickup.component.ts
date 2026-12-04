import { FacilityConflict, FacilityMatchDraft, FacilityMatchReviewComponent } from './facilities/facility-match-review.component';
import { googleStatus } from './google-auth/google-status';
﻿import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PickupSeriesCard, pickupWeekdays } from './pickup-series.component';
import { pickupSessionAction, pickupState } from './pickup-session-state';
import { PickupWorkspaceComponent } from './pickup-workspace.component';
import { AuthService } from './auth.service';
import { TournamentNotifications } from './tournament-notifications.service';
import { calendarDayInZone, easternTimeRange, easternTimeZone, easternTimestamp, formatCalendarDate, parseWallTime, wallTime } from './league-time';

const discoveryDefaults = () => ({sport: '', location: '', date: '', available: false, skill: '', radius: 25, days: 14, playing: false});

interface SessionCard {
    timing?: number; registrationOpen?: boolean; distanceMiles?: number; approximateLocation?: boolean;
    locationUnconfirmed?: boolean; postalCode?: string; displayCity?: string; displayRegion?: string;
    id: string; name: string; sport: string; startsUtc: string; endsUtc: string; skill?: string;
    seriesId?: string; seriesName?: string; playing?: number;
    hasStartTime?: boolean; localDate?: string;
    venueId?: number; directoryVisible?: boolean;
    venue: string; city: string; region: string; timeZone: string; capacity: number | null; confirmed: number; state: number;
}
interface Venue {
    displayCity?: string; displayRegion?: string;
    id: number; name: string; address: string; city: string; region: string; postalCode: string; country: string; timeZone: string;
}
interface Session extends Omit<SessionCard, 'venue' | 'city' | 'region' | 'timeZone' | 'playing'> {
    seriesId?: string;
    venue: Venue; organizer: string; description?: string; organizerNotes?: string; deadlineUtc?: string;
    approvalRequired: boolean; visibility: number; owner: boolean; canReopen: boolean; canDelete: boolean; registration: number | null;
    registrationOpen: boolean; playing: boolean; weeklyRegistered?: boolean; requestRequired: boolean;
    authenticated: boolean; guestRequestsOpen: boolean; guestRequest: {state: number; playing: boolean; canCancel: boolean} | null;
    canRemoveOccurrence?: boolean; occurrenceRemovalReason?: string; canReturnToOpen?: boolean; returnToOpenReason?: string;
    registrations?: {id: string; name: string; state: number}[];
}
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const durations = [60, 90, 120, 180];
const emptyForm = () => ({
    sport: 'Wallyball', name: '', date: '', time: '', startNow: false, duration: 120, customDuration: 120,
    venue: '', location: '', address: '', region: '', country: 'US', timeZone: easternTimeZone,
    deadlinePolicy: 'end', deadlineDate: '', deadlineTime: '',
    description: '', skill: '', organizerNotes: '', limitPlayers: false, capacity: null as number | null, visibility: 0, approvalRequired: false
});

@Component({
    selector: 'app-pickup',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, RouterLink, AsyncPipe, NgTemplateOutlet, PickupWorkspaceComponent, FacilityMatchReviewComponent],
    templateUrl: './pickup.component.html',
    styleUrl: './pickup.component.css'
})
export class PickupComponent implements OnInit {
    @ViewChild(PickupWorkspaceComponent) private workspace?: PickupWorkspaceComponent;
    canLeave(): boolean { return this.workspace?.canLeave() ?? true; }
    private readonly http = inject(HttpClient);
    readonly weekdays = pickupWeekdays;
    readonly stateLabel = pickupState;
    readonly sessionAction = pickupSessionAction;
    series: PickupSeriesCard[] = [];
    seriesUnavailable = false;
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly destroy = inject(DestroyRef);
    private readonly notifications = inject(TournamentNotifications);
    readonly durations = [{minutes: 60, label: '1 hour'}, {minutes: 90, label: '1.5 hours'},
        {minutes: 120, label: '2 hours'}, {minutes: 180, label: '3 hours'}];
    readonly zones = [...new Set([deviceZone, 'America/Detroit', 'America/New_York', 'America/Chicago', 'America/Denver',
        'America/Los_Angeles', 'UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])])];
    private readonly auth = inject(AuthService);
    readonly signedIn = this.auth.authenticationState$;
    get googleMessage(): string { return googleStatus(this.route.snapshot.queryParamMap.get('google')); }
    readonly levels = ['Beginner', 'Intermediate', 'Advanced', 'All levels'];
    readonly statuses = ['Pending verification', 'Pending approval', 'Confirmed', 'Cancelled', 'Declined', 'Waitlisted', 'Offered'];
    sports: string[] | null = null;
    filters = discoveryDefaults();
    locationError = '';
    locationChoices: string[] = [];
    deviceLocation?: {latitude: number; longitude: number};
    locating = false;
    form = emptyForm();
    venues: Venue[] = [];
    selectedVenue?: Venue;
    venueQuery = '';
    venueSearchFailed = false;
    venueConflict?: FacilityConflict;

    get facilityMatchDraft(): FacilityMatchDraft {
        const {venue, address, city, region, postalCode, country} = this.payload();
        return {name: venue, address, city, region, postalCode, country};
    }
    newVenue = false;
    advancedOpen = false;
    scheduleEdited = false;
    fieldErrors: Record<string, string> = {};
    resume?: {id: string; name: string; seriesId?: string; localDate?: string; state: number};
    blockedSessionId?: string;
    private venueRequest = 0;
    guestName = '';
    guestNameError = '';
    session?: Session;
    sessions: SessionCard[] = [];
    id?: string;
    view = '';
    page = 0;
    hasMore = false;
    loading = true;
    busy = false;
    editing = false;
    error = '';
    private request = 0;
    private initialToken = '';
    private initialWaitlist = false;

    ngOnInit(): void {
        if (!this.route.snapshot.paramMap.has('sessionId') && !['create', 'mine'].includes(this.route.snapshot.data['view']))
            void firstValueFrom(this.http.get<PickupSeriesCard[]>('/api/pickup/series')).then(cards => this.series = cards,
                () => this.seriesUnavailable = true);
        this.route.fragment.pipe(takeUntilDestroyed(this.destroy)).subscribe(fragment => {
            const parameters = new URLSearchParams(fragment ?? '');
            const token = parameters.get('verify');
            if (!token) return;
            this.initialToken = token;
            this.initialWaitlist = parameters.get('waitlist') === '1';
            window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
            void this.verifyIfReady();
        });
        this.route.url.pipe(takeUntilDestroyed(this.destroy)).subscribe(async () => {
            this.id = this.route.snapshot.paramMap.get('sessionId') ?? undefined;
            this.view = this.route.snapshot.data['view'] ?? '';
            if (this.view === 'find' && !this.filters.location) {
                try { this.filters.location = localStorage.getItem('pickup-discovery-location') ?? ''; } catch { /* Optional preference. */ }
            }
            this.session = undefined;
            this.editing = false;
            this.guestName = '';
            this.guestNameError = '';
            this.blockedSessionId = undefined;
            this.resetCreation();
            if (this.sports == null && !await this.loadCatalog()) return;
            if (this.view === 'create') void this.searchVenues();
            await this.load();
            await this.verifyIfReady();
        });

        let lastAuth: boolean | undefined;
        let rechecking = false;
        this.signedIn.pipe(takeUntilDestroyed(this.destroy)).subscribe(authenticated => {
            if (authenticated === null) {
                if (this.id && lastAuth !== undefined) {
                    rechecking = true;
                    // Don't reveal a retained registration while a restored page checks its sign-in.
                    this.request++;
                    this.session = undefined;
                    this.loading = true;
                }
                return;
            }
            const changed = lastAuth !== undefined && authenticated !== lastAuth;
            lastAuth = authenticated;
            if (this.id && this.sports && (changed || rechecking || (this.session && this.session.authenticated !== authenticated))) {
                this.session = undefined;
                this.editing = false;
                this.guestName = '';
                this.guestNameError = '';
                void this.load();
            }
            rechecking = false;
        });
    }

    private async verifyIfReady(): Promise<void> {
        if (!this.session || !this.initialToken || this.busy) return;
        const token = this.initialToken;
        this.initialToken = '';
        const waitlist = this.initialWaitlist;
        this.initialWaitlist = false;
        await this.act(async () => {
            await firstValueFrom(this.http.post(this.sessionUrl('/verify'), {token, waitlist}));
            await this.load();
            this.notifications.success(this.registrationFeedback(this.session?.guestRequest?.state) ?? 'Email verified.');
        });
    }

    private async loadCatalog(): Promise<boolean> {
        try { this.sports = await firstValueFrom(this.http.get<string[]>('/api/pickup/catalog')); return true; }
        catch { this.error = 'Pickup Games is unavailable here.'; this.loading = false; return false; }
    }

    private async activeOwnedSession(oneTimeOnly = false): Promise<PickupComponent['resume']> {
        const sessions = await firstValueFrom(this.http.get<(NonNullable<PickupComponent['resume']> & {owned: boolean})[]>('/api/pickup/selector'));
        const owned = sessions.filter(session => session.owned && (!oneTimeOnly || !session.seriesId));
        let current: string | null = null;
        try { current = sessionStorage.getItem('pickup-current-session'); } catch { /* Optional resume. */ }
        return owned.find(session => !session.seriesId && session.id === current) ?? owned[0];
    }

    private async loadResume(request: number): Promise<void> {
        this.resume = undefined;
        try {
            const session = await this.activeOwnedSession();
            if (request === this.request) this.resume = session;
        } catch { /* Discovery remains available when signed out or storage is unavailable. */ }
    }

    sessionTime(game: {startsUtc: string; endsUtc: string; hasStartTime?: boolean; localDate?: string; venue: {timeZone: string}}): string {
        const date = game.localDate || calendarDayInZone(game.startsUtc, game.venue.timeZone);
        if (game.hasStartTime === false) return formatCalendarDate(date);
        const range = easternTimeRange(game.startsUtc, game.endsUtc);
        return date === calendarDayInZone(game.startsUtc, easternTimeZone) ? range : formatCalendarDate(date) + ' · ' + range;
    }

    get oneTimeSessions(): SessionCard[] { return this.sessions.filter(card => !card.seriesId); }

    get recurringSessions(): {id: string; name: string; sessions: SessionCard[]}[] {
        const groups = new Map<string, {id: string; name: string; sessions: SessionCard[]}>();
        for (const card of this.sessions) {
            if (!card.seriesId) continue;
            if (!groups.has(card.seriesId)) groups.set(card.seriesId, {id: card.seriesId, name: card.seriesName || card.name, sessions: []});
            groups.get(card.seriesId).sessions.push(card);
        }
        return [...groups.values()];
    }

    dateLabel(value: string): string { return formatCalendarDate(value); }

    distanceLabel(miles: number, approximate = false): string {
        if (approximate && miles < 1) return 'Less than 1 mile away (approximate)';
        const shown = approximate ? Math.round(miles) : miles;
        return (approximate ? 'Approximately ' : '') + shown + (shown === 1 ? ' mile away' : ' miles away');
    }

    discoveryLocation(card: SessionCard): string {
        return [card.displayCity || card.city, [card.displayRegion || card.region, card.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    }

    discoveryTime(card: SessionCard): string {
        return this.sessionTime({...card, venue: {timeZone: card.timeZone}});
    }

    venueZoneLabel(venue: Venue): string {
        const zone = venue.timeZone;
        if (zone === 'America/Detroit' || (zone === 'America/New_York' && /^(MI|Michigan)$/i.test(venue.region)))
            return 'Detroit (Eastern Time)';
        const name = new Intl.DateTimeFormat(undefined, {timeZone: zone, timeZoneName: 'longGeneric'})
            .formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value;
        return name || this.zoneLabel(zone);
    }

    search(location?: string): void {
        if (location !== undefined) this.filters.location = location;
        if (location !== undefined || this.filters.location.trim()) this.deviceLocation = undefined;
        void this.load();
    }

    clearFilters(): void {
        this.filters = discoveryDefaults();
        this.search('');
    }

    expandRadius(): void {
        this.filters.radius = [5, 10, 25, 50].find(miles => miles > this.filters.radius) ?? 50;
        void this.load();
    }

    useLocation(): void {
        if (!navigator.geolocation) {
            this.notifications.error('Location is unavailable. Enter a city, ZIP code, or facility.');
            return;
        }
        this.locating = true;
        navigator.geolocation.getCurrentPosition(({coords}) => {
            this.locating = false;
            if (this.view !== 'find') return;
            // Send a rounded search origin only. Do not persist device coordinates.
            this.deviceLocation = {latitude: Math.round(coords.latitude * 100) / 100,
                longitude: Math.round(coords.longitude * 100) / 100};
            this.filters.location = '';
            void this.load();
        }, () => {
            this.locating = false;
            this.notifications.error('Could not use your location. You can still search by city, ZIP code, or facility.');
        }, {timeout: 10000, enableHighAccuracy: false});
    }

    async load(page = 0): Promise<void> {
        const request = ++this.request;
        this.loading = true;
        this.error = '';
        this.page = page;
        this.locationError = '';
        try {
            if (this.id) {
                const session = await firstValueFrom(this.http.get<Session>(this.sessionUrl()));
                if (request === this.request) {
                    this.session = session;
                    if ([1, 2].includes(session.state)) {
                        try {
                            const stored = JSON.parse(sessionStorage.getItem('pickup-recent-sessions') || '[]');
                            const recent = Array.isArray(stored) ? stored.filter(id => typeof id === 'string' && id !== session.id) : [];
                            sessionStorage.setItem('pickup-recent-sessions', JSON.stringify([session.id, ...recent].slice(0, 20)));
                        } catch { /* Optional resume. */ }
                    }
                    if (session.owner && [1, 2].includes(session.state)) {
                        try { sessionStorage.setItem('pickup-current-session', session.id); } catch { /* Optional resume. */ }
                    }
                }
            } else if (this.view === 'mine') {
                this.sessions = await firstValueFrom(this.http.get<SessionCard[]>('/api/pickup/mine'));
            } else if (this.view === 'find') {
                let params = new HttpParams().set('page', page);
                for (const [key, value] of Object.entries(this.filters)) if (value) params = params.set(key, value);
                if (this.deviceLocation) params = params.set('latitude', this.deviceLocation.latitude).set('longitude', this.deviceLocation.longitude);
                const result = await firstValueFrom(this.http.get<{sessions: SessionCard[]; hasMore: boolean; locationChoices?: string[]}>('/api/pickup/sessions', {params}));
                if (request === this.request) {
                    if (!Array.isArray(result?.sessions)) throw new Error('Invalid discovery response');
                    const now = Date.now();
                    this.sessions = result.sessions.map(card => ({...card, timing: card.timing ??
                        (card.state === 2 || Date.parse(card.startsUtc) <= now ? 0 : Date.parse(card.startsUtc) <= now + 7200000 ? 1 : 2)}));
                    this.hasMore = result.hasMore;
                    this.locationChoices = Array.isArray(result.locationChoices) ? result.locationChoices : [];
                    if (!this.deviceLocation) {
                        try {
                            if (this.filters.location.trim()) localStorage.setItem('pickup-discovery-location', this.filters.location.trim());
                            else localStorage.removeItem('pickup-discovery-location');
                        } catch { /* Optional preference. */ }
                    }
                }
            } else if (this.view === 'create') {
                const signedIn = await firstValueFrom(this.auth.isLoggedIn$);
                const active = signedIn ? await this.activeOwnedSession(true) : undefined;
                if (request === this.request) this.blockedSessionId = active?.id;
            } else if (!this.view) {
                await this.loadResume(request);
            }
        } catch (error) {
            if (request === this.request && this.view === 'find') {
                this.sessions = [];
                this.locationChoices = [];
                if (error.error?.field === 'location') this.locationError = this.describeError(error);
                else {
                    this.error = 'Unable to load games. Try again.';
                    this.notifications.error(this.error);
                }
            } else if (request === this.request) {
                if (this.id && error.status === 404) this.session = undefined;
                this.error = error.status === 404 ? 'This session is unavailable.' :
                    error.status === 401 ? 'Sign in to continue.' : this.describeError(error);
            }
        } finally { if (request === this.request) this.loading = false; }
    }

    async save(): Promise<void> {
        this.fieldErrors = {};
        this.error = '';
        this.validateCreation();
        if (Object.keys(this.fieldErrors).length) return;
        const data = this.payload();
        await this.act(async () => {
            if (this.editing) {
                await firstValueFrom(this.http.put(this.sessionUrl(), data));
                this.editing = false;
                await this.load();
                this.notifications.success('Session updated.');
            } else {
                const result = await firstValueFrom(this.http.post<{id: string}>('/api/pickup/sessions', data));
                await this.router.navigate(['/pickup', result.id]);
                this.notifications.success('Your pickup game is ready!');
            }
        });
    }

    async sessionDeleted(id: string): Promise<void> {
        const {seriesId, localDate} = this.session ?? {};
        try {
            if (sessionStorage.getItem('pickup-current-session') === id) sessionStorage.removeItem('pickup-current-session');
            sessionStorage.removeItem('pickup-tab-' + id);
            const recent = JSON.parse(sessionStorage.getItem('pickup-recent-sessions') || '[]');
            if (Array.isArray(recent)) sessionStorage.setItem('pickup-recent-sessions', JSON.stringify(recent.filter(entry => entry !== id)));
        } catch { /* Optional resume. */ }
        if (seriesId) await this.router.navigate(['/pickup/series', seriesId], {queryParams: {date: localDate}});
        else await this.router.navigate(['/pickup/mine']);
        this.notifications.success(seriesId ? 'Pickup occurrence removed.' : 'Pickup session deleted.');
    }

    edit(session: Session): void {
        this.resetCreation();
        this.selectedVenue = session.venue;
        const [date, time] = this.localInput(session.startsUtc, session.venue.timeZone).split('T');
        const minutes = Math.round((Date.parse(session.endsUtc) - Date.parse(session.startsUtc)) / 60000);
        const deadline = session.deadlineUtc && Date.parse(session.deadlineUtc);
        const [deadlineDate, deadlineTime] = deadline ? this.localInput(session.deadlineUtc, session.venue.timeZone).split('T') : ['', ''];
        this.form = {
            ...emptyForm(), sport: session.sport, name: session.name, date, time: wallTime(time),
            duration: durations.includes(minutes) ? minutes : 0, customDuration: minutes,
            description: session.description ?? '', skill: session.skill ?? '', organizerNotes: session.organizerNotes ?? '',
            limitPlayers: session.capacity != null, capacity: session.capacity, visibility: session.visibility, approvalRequired: session.approvalRequired,
            deadlinePolicy: deadline > Date.parse(session.startsUtc) ? 'end' : deadline && deadline < Date.parse(session.startsUtc) ? 'custom' : 'start',
            deadlineDate, deadlineTime: wallTime(deadlineTime)
        };
        this.scheduleEdited = true;
        this.editing = true;
    }

    private resetCreation(): void {
        this.form = emptyForm();
        this.venueConflict = undefined;
        this.selectedVenue = undefined;
        this.newVenue = false;
        this.venueQuery = '';
        this.scheduleEdited = false;
        this.fieldErrors = {};
        this.advancedOpen = false;
        this.setDefaultStart();
    }

    private setDefaultStart(): void {
        const halfHour = 30 * 60000;
        const instant = new Date(Math.ceil((Date.now() + 15 * 60000) / halfHour) * halfHour);
        [this.form.date, this.form.time] = this.localInput(instant.toISOString(), this.venueTimeZone).split('T');
        if (this.localInstant(this.startLocal, this.venueTimeZone) == null) {
            [this.form.date, this.form.time] = this.localInput(new Date(instant.getTime() + 2 * 3600000).toISOString(),
                this.venueTimeZone).split('T');
        }
        this.form.time = wallTime(this.form.time);
    }

    async searchVenues(): Promise<void> {
        const sequence = ++this.venueRequest;
        this.venueSearchFailed = false;
        try {
            const results = await firstValueFrom(this.http.get<Venue[]>('/api/pickup/venues', {params: {q: this.venueQuery}}));
            if (sequence === this.venueRequest) this.venues = results;
        } catch {
            if (sequence === this.venueRequest) {
                this.venues = [];
                this.venueSearchFailed = true;
            }
        }
    }

    chooseVenue(venue: Venue): void {
        this.selectedVenue = venue;
        this.venueConflict = undefined;
        this.newVenue = false;
        this.clearField('venue');
        if (!this.scheduleEdited) this.setDefaultStart();
    }

    changeVenue(): void {
        this.selectedVenue = undefined;
        this.venueConflict = undefined;
        this.newVenue = false;
        this.venueQuery = '';
        void this.searchVenues();
    }

    addVenue(): void {
        this.selectedVenue = undefined;
        this.newVenue = true;
        this.form.venue = this.venueQuery.trim().slice(0, 100);
        this.clearField('venue');
        if (!this.scheduleEdited) this.setDefaultStart();
    }

    setStartNow(value: boolean): void {
        this.form.startNow = value;
        this.clearField('start');
        this.clearField('deadline');
    }

    setZone(zone: string): void {
        this.form.timeZone = zone;
        this.clearField('timeZone');
        if (!this.scheduleEdited) this.setDefaultStart();
    }

    clearField(key: string): void { delete this.fieldErrors[key]; }
    get venueTimeZone(): string { return this.selectedVenue?.timeZone ?? this.form.timeZone; }
    get capacityMax(): number { return Math.max(80, this.editing ? this.session?.capacity ?? 0 : 0); }
    get durationMinutes(): number { return this.form.duration || this.form.customDuration; }
    get startLocal(): string {
        const time = parseWallTime(this.form.time);
        return this.form.date && time ? this.form.date + 'T' + time : '';
    }
    private get deadlineLocal(): string {
        const time = parseWallTime(this.form.deadlineTime);
        return this.form.deadlineDate && time ? this.form.deadlineDate + 'T' + time : '';
    }

    zoneLabel(zone: string): string {
        return zone === easternTimeZone || zone === 'America/Detroit' ? 'Eastern Time' : zone.replace(/_/g, ' ');
    }
    facilityLocation(venue: Venue): string {
        return [venue.displayCity || venue.city, [venue.displayRegion || venue.region, venue.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    }

    get endPreview(): string {
        const start = this.form.startNow ? Date.now() : this.localInstant(this.startLocal, this.venueTimeZone);
        const end = new Date((start ?? NaN) + this.durationMinutes * 60000);
        if (!this.durationMinutes || Number.isNaN(end.getTime())) return '';
        return this.format(end);
    }

    private validateCreation(): void {
        if (!this.selectedVenue && (!this.newVenue || !this.form.venue.trim())) this.fieldErrors['venue'] = 'Select a facility or add a new one.';
        if (this.newVenue && !this.form.location.trim()) this.fieldErrors['location'] = 'Enter a city or ZIP code.';
        if (this.form.limitPlayers && (!Number.isInteger(this.form.capacity) || this.form.capacity < 2 || this.form.capacity > this.capacityMax)) {
            this.advancedOpen = true;
            this.fieldErrors['capacity'] = 'Maximum players must be between 2 and ' + this.capacityMax + '.';
        }
        if (!Number.isInteger(this.durationMinutes) || this.durationMinutes < 1) {
            this.advancedOpen = true;
            this.fieldErrors['duration'] = 'Enter a duration of at least one minute.';
        }
        const start = this.form.startNow ? Date.now() : this.localInstant(this.startLocal, this.venueTimeZone);
        const unchanged = this.editing && this.startLocal === this.localInput(this.session.startsUtc, this.venueTimeZone);
        if (start == null || (start <= Date.now() && !this.form.startNow && !unchanged))
            this.fieldErrors['start'] = 'Choose an unambiguous future start time such as 7:00 PM, or use Start Now.';
        if (this.form.deadlinePolicy === 'custom') {
            const deadline = this.localInstant(this.deadlineLocal, this.venueTimeZone);
            if (deadline == null || (start != null && deadline > start)) {
                this.advancedOpen = true;
                this.fieldErrors['deadline'] = 'Choose a registration deadline no later than the start, or allow late joining.';
            }
        }
    }

    private payload() {
        const form = this.form;
        const location = form.location.trim();
        const postal = /^\d{5}(?:-\d{4})?$/.test(location);
        return {
            sport: form.sport, name: form.name, start: form.startNow ? null : this.startLocal,
            startNow: form.startNow, durationMinutes: this.durationMinutes, capacity: form.limitPlayers ? form.capacity : null,
            venueId: this.selectedVenue?.id, venue: form.venue, city: postal ? '' : location,
            postalCode: postal ? location : '', address: form.address, region: form.region,
            country: form.country, timeZone: this.venueTimeZone,
            description: form.description, skill: form.skill, organizerNotes: form.organizerNotes,
            visibility: form.visibility, approvalRequired: form.approvalRequired,
            lateJoinUntilEnd: form.deadlinePolicy === 'end',
            deadline: form.deadlinePolicy === 'custom' ? this.deadlineLocal : null
        };
    }

    private localInstant(value: string, zone: string): number | null {
        if (!value) return null;
        const wall = Date.parse(value + ':00Z');
        if (!Number.isFinite(wall)) return null;
        const matching = new Set<number>();
        // Test offsets on both sides of the local day to reject skipped or repeated DST times.
        for (const offset of [-24, 0, 24]) {
            const sample = wall + offset * 3600000;
            const formatted = this.localInput(new Date(sample).toISOString(), zone);
            const candidate = wall + sample - Date.parse(formatted + ':00Z');
            if (this.localInput(new Date(candidate).toISOString(), zone) === value) matching.add(candidate);
        }
        return matching.size === 1 ? [...matching][0] : null;
    }

    get pickupDestination(): string { return '/pickup/' + this.session?.id; }

    async joinGame(): Promise<void> {
        if (!this.session?.authenticated || !this.session.registrationOpen || this.busy) return;
        await this.change(this.sessionFull ? 'join?waitlist=true' : 'join');
    }

    async requestWalkIn(): Promise<void> {
        const name = this.guestName.trim();
        const sessionId = this.session?.id;
        if (!name || this.session?.authenticated !== false || !this.session.guestRequestsOpen || this.session.guestRequest) return;
        await this.act(async () => {
            this.guestNameError = '';
            try {
                await firstValueFrom(this.http.post('/api/pickup/sessions/' + sessionId + '/walk-in', {name, waitlist: this.sessionFull}));
                if (this.session?.id === sessionId) this.guestName = '';
            } catch (error) {
                if (error.status !== 409 || error.error?.code !== 'pickup-name-used') throw error;
                if (this.session?.id === sessionId) this.guestNameError = this.describeError(error);
                return;
            } finally {
                if (!this.destroy.destroyed && this.session?.id === sessionId) await this.load();
            }
        });
    }

    async newWalkInVisitor(): Promise<void> {
        const game = this.session;
        if (!game || game.authenticated || !game.guestRequestsOpen || ![3, 4].includes(game.guestRequest?.state)) return;
        await this.act(async () => {
            await firstValueFrom(this.http.post(this.sessionUrl('/walk-in/new-visitor'), {}));
            if (this.session?.id === game.id) {
                this.guestName = '';
                this.guestNameError = '';
                await this.load();
            }
        });
    }

    async change(action: string, data = {}): Promise<void> {
        await this.act(async () => {
            await firstValueFrom(this.http.post(this.sessionUrl('/' + action), data));
            await this.load();
            if (action === 'leave') this.notifications.success('Registration cancelled.');
            else if (action.startsWith('join')) {
                const message = this.registrationFeedback(this.session?.registration);
                if (message) this.notifications.success(message);
            }
        });
    }

    private registrationFeedback(state?: number): string | undefined {
        switch (state) {
            case 1: return 'Request sent.';
            case 2: return 'Registration confirmed.';
            case 5: return 'You joined the waitlist.';
        }
        return undefined;
    }

    get registered(): boolean {
        const game = this.session;
        if (!game?.authenticated) return false;
        if (game.registration === 2) return !game.seriesId || !!game.weeklyRegistered;
        return [1, 5, 6].includes(game.registration);
    }
    get sessionFull(): boolean { return this.session?.capacity != null && this.session.confirmed >= this.session.capacity; }
    get joinLabel(): string {
        if (this.sessionFull) return 'Join Waitlist';
        return this.session?.requestRequired ? 'Request to Play' : 'Join Game';
    }

    readonly format = easternTimestamp;

    private localInput(value: string, zone: string): string {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
            timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
        return parts['year'] + '-' + parts['month'] + '-' + parts['day'] + 'T' + parts['hour'] + ':' + parts['minute'];
    }

    private async act(action: () => Promise<void>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.error = '';
        try { await action(); }
        catch (error) {
            const field = error.error?.field;
            if (this.view === 'create' && error.status === 409 && error.error?.activeSessionId) {
                this.blockedSessionId = error.error.activeSessionId;
            } else if (error.status === 409 && error.error?.code === 'facility-match') {
                this.venueConflict = error.error;
                this.fieldErrors['venue'] = error.error.message;
            } else if (field && (this.editing || this.view === 'create')) {
                this.fieldErrors[field] = this.describeError(error);
                if (['deadline', 'timeZone', 'visibility', 'capacity', 'duration'].includes(field)) this.advancedOpen = true;
            } else if (this.session && error.status === 401) {
                this.auth.restoreSession();
                await this.load();
                this.notifications.error('Your sign-in session ended. Sign in again to continue.');
            } else this.notifications.error(this.describeError(error));
        }
        finally { this.busy = false; }
    }
    private sessionUrl(suffix = ''): string { return '/api/pickup/sessions/' + this.id + suffix; }
    private describeError(error: any): string {
        if (error?.status >= 500) return 'The request could not be completed. Try again.';
        return error?.error?.message || Object.values<string[]>(error?.error?.errors ?? {})[0]?.[0] || (error?.status === 429 ? 'Too many requests. Try again in a few minutes.' :
            error?.status === 401 ? 'Sign in to continue.' : 'The request could not be completed. Try again.');
    }
}
