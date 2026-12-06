import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, Input, Output, EventEmitter, OnChanges, OnDestroy, TemplateRef, ViewChild, HostListener } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe, NgClass, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom, timeout } from 'rxjs';
import { generateScramble, pairKey, PairFrequency } from './scrambler/scramble-engine';
import { buildScrambleDraft } from './scrambler/scramble-draft';
import { ScrambleDraftComponent, scrambleDraftDialogOptions } from './scrambler/scramble-draft.component';
import { renderLargeMatchupPrint } from './matchup-large-print';
import { ExistingPlayerBrowserComponent, PickupPlayerBrowser, PickupBrowserPlayer } from './league-management/existing-player-browser.component';
import { injectConfirmation } from './confirmation-dialog';
import { TournamentNotifications } from './tournament-notifications.service';
import { calendarDayInZone, easternDay, formatCalendarDate, parseWallTime } from './league-time';
import { PickupInvitationQrComponent, pickupInvitationUrl } from './pickup-invitation-qr.component';
import { PickupRequestReviewComponent, PickupReviewResult, pickupRequestReviewOptions } from './pickup-request-review.component';

interface Participant { id: string; playerId: number | null; name: string; gender: string | null; }
interface Registration extends Participant { state: number; playing: boolean | null; seriesRsvp?: boolean; }
interface Options { configurationMode?: 'size' | 'count'; teamCount: number | null; maxTeamSize: number | null; balanced: boolean; history: string; top: string[]; low: string[]; allowMinimumRepeats: boolean; }
interface Board { teams: Participant[][]; byes: Participant[]; gamesPerMatchup: number; options: Options; courts?: (number | null)[]; }
interface CourtDraft { value: string; version: number; saving: boolean; error?: string; }
interface Score { matchup: number; game: number; first: number; second: number; }
interface GameSet { id: string; number: number; version: number; board: Board; scores: Score[]; isActive: boolean; }
interface RemovedSet {
    id: string; number: number; version: number; createdUtc: string; removedUtc?: string; removedBy?: string;
    players: number; teams: number; scored: boolean;
}
interface PendingDraw {
    teams: string[][]; byes: string[]; gamesPerMatchup: number; options: Options; requestId: string; attendanceVersion: number;
    watch?: boolean;
}
type Priority = 'top' | 'low';
interface Workspace {
    players: Registration[] | null; checkedInOnly: boolean; playing: number; gamesPlayed: number; gameSets: number;
    cancelledGuestRequests: { id: string; name: string }[] | null;
    state: number; removedSets: RemovedSet[] | null;
    myRegistrationId: string | null; sets: GameSet[] | null; attendanceVersion?: number;
    defaults?: Omit<PickupWorkspaceComponent['options'], 'watch'>;
}
export interface PickupWorkspaceSession { id: string; seriesId?: string; hasStartTime?: boolean; localDate?: string; name: string; state: number; owner: boolean; confirmed: number; visibility: number; organizerNotes?: string; canReopen: boolean; canDelete: boolean; venue: {timeZone: string}; startsUtc: string; endsUtc: string; deadlineUtc?: string;
    registrationOpen: boolean; canRemoveOccurrence?: boolean; occurrenceRemovalReason?: string; canReturnToOpen?: boolean; returnToOpenReason?: string;
}
export interface PickupScramblePreferences {
    options?: PickupWorkspaceComponent['options'];
    priority?: Record<string, string>;
    exclusions?: Set<string>;
}

@Component({
    selector: 'app-pickup-workspace',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, DatePipe, NgClass, NgTemplateOutlet, RouterLink, MatDialogModule, MatIconModule, PickupInvitationQrComponent],
    templateUrl: './pickup-workspace.component.html',
    styleUrls: ['./pickup.component.css', './pickup-workspace.component.css']
})
export class PickupWorkspaceComponent implements OnChanges, OnDestroy {
    @Input({required: true}) session!: PickupWorkspaceSession;
    @Input({required: true}) statuses: string[] = [];
    @Input() scrambleOnly = false;
    @Input() scramblePreferences?: PickupScramblePreferences;
    @Output() returnToSignIn = new EventEmitter<void>();
    @Output() deleted = new EventEmitter<string>();
    @Output() sessionUpdated = new EventEmitter<void>();
    @Output() editSettings = new EventEmitter<void>();
    @Output() viewDetails = new EventEmitter<void>();
    shareUrl = '';
    showInvitationQr = false;

    private readonly route = inject(ActivatedRoute);
    private readonly injector = inject(Injector);
    private readonly http = inject(HttpClient);
    private readonly dialogs = inject(MatDialog);
    private readonly ask = injectConfirmation();
    private playerBrowser?: MatDialogRef<ExistingPlayerBrowserComponent>;
    private requestReview?: MatDialogRef<PickupRequestReviewComponent, PickupReviewResult>;
    private readonly notifications = inject(TournamentNotifications);
    private dialog?: MatDialogRef<ScrambleDraftComponent>;
    private drawSetId?: string;
    private currentId?: string;
    private request = 0;
    data?: Workspace;
    tab = 'Players';
    busy = false;
    error = '';
    workspaceLoadFailed = false;
    guestName = '';
    guestOpen = false;
    reschedule = false;
    reopenNow = false;
    reopenDate = '';
    reopenTime = '';
    priority: Record<string, string> = {};
    options = { configurationMode: 'size' as 'size' | 'count', teamCount: 2, maxTeamSize: 4, balanced: true, history: 'none', games: 1, watch: false };
    drawExclusions = new Set<string>();
    pendingDraw?: PendingDraw;
    watchingGeneratedDraw = false;
    selectedSetId?: string;
    scrambleSettingsOpen = true;
    private tvRefresh?: ReturnType<typeof setInterval>;
    @ViewChild('tvTemplate') private tvTemplate?: TemplateRef<unknown>;
    @ViewChild('drawCourt') private drawCourtTemplate?: TemplateRef<{$implicit: number}>;
    @ViewChild('prioritiesTemplate') private prioritiesTemplate?: TemplateRef<unknown>;
    @ViewChild('savedScrambleHeading') private savedScrambleHeading?: ElementRef<HTMLElement>;
    private tvDialog?: MatDialogRef<unknown>;
    private tvSelection = 0;
    tvSet?: GameSet;
    tvFullscreen = false;
    tvError = '';
    private priorityDialog?: MatDialogRef<unknown>;
    priorityDraft: Record<string, string> = {};
    prioritySearch = '';
    priorityFilter: 'all' | 'regular' | Priority = 'all';
    readonly priorityFilters = [{value: 'all', label: 'All'}, {value: 'top', label: 'Top'},
        {value: 'low', label: 'Low'}, {value: 'regular', label: 'Regular'}] as const;
    private courtDrafts = new Map<string, CourtDraft>();
    private courtQueue = Promise.resolve();

    canLeave(): boolean { return !this.busy && !this.watchingGeneratedDraw; }

    async copyAttendance(): Promise<void> {
        const id = this.currentId;
        if (this.busy || !await this.ask({title: 'Copy Previous Attendance?',
            message: 'Add players from the last completed session to the current playing roster.',
            action: 'Copy Attendance', dismiss: 'Cancel'}) || id !== this.currentId || this.busy) return;
        this.busy = true;
        try {
            const last = await firstValueFrom(this.http.get<{found: boolean; players: string[]}>(this.endpoint + '/previous-attendance'));
            if (id !== this.currentId) return;
            if (!last.found) { this.error = 'No earlier completed series session has attendance to copy.'; return; }
            const present = [...new Set([...this.presentPlayers.map(player => player.id), ...last.players])];
            this.busy = false;
            await this.mutate('/dated-attendance', {version: this.data?.attendanceVersion, present}, 'PUT',
                () => this.notifications.success('Previous players added.'));
        } catch (error) {
            if (id === this.currentId) this.error = this.message(error);
        } finally {
            if (id === this.currentId) this.busy = false;
        }
    }

    removePlayer(player: Registration): void {
        void this.mutate('/sign-in', {version: this.data?.attendanceVersion, playerId: player.id, present: false}, 'PUT');
    }

    @HostListener('window:focus')
    refreshOnFocus(): void {
        if (this.active && !this.busy && !this.tvDialog && ['Players', 'Scramble Teams', 'Teams & Scores'].includes(this.tab)) void this.load();
    }

    async openTv(set: GameSet): Promise<void> {
        if (!this.tvTemplate || this.tvDialog || !this.canLeave()) return;
        const saved = await this.refreshSet(set.id);
        if (!saved || !this.tvTemplate || this.tvDialog || !this.canLeave()) return;
        this.tvSet = saved;
        this.tvError = '';
        this.tvDialog = this.dialogs.open(this.tvTemplate, {width: '100vw', maxWidth: '100vw',
            height: '100dvh', maxHeight: '100dvh', ariaLabel: 'View Scramble'});
        this.tvDialog.afterClosed().subscribe(() => {
            this.tvSelection++;
            clearInterval(this.tvRefresh);
            this.tvDialog = undefined;
            this.tvSet = undefined;
        });
        this.tvRefresh = setInterval(() => void this.load(), 5000);
    }

    get tvBoard(): Board | undefined { return this.tvSet?.board; }
    get parentFullscreen(): boolean { return this.scrambleOnly && document.fullscreenElement === document.documentElement; }

    async selectTvSet(id: string): Promise<void> {
        const selection = ++this.tvSelection;
        this.tvError = '';
        const saved = await this.refreshSet(id);
        if (selection === this.tvSelection) this.tvSet = saved;
    }

    private async refreshSet(id: string): Promise<GameSet | undefined> {
        const session = this.currentId;
        try {
            const set = await firstValueFrom(this.http.get<GameSet>(this.endpoint + '/sets/' + id));
            if (session === this.currentId) return set;
        } catch (error) {
            if (session !== this.currentId) return;
            if (error.status === 404) {
                await this.load();
                if (session === this.currentId) this.error = this.tvError = 'This scramble is no longer active.';
            } else {
                this.error = this.tvError = this.message(error);
            }
        }
    }

    @HostListener('document:fullscreenchange')
    syncTvFullscreen(): void {
        this.tvFullscreen = document.fullscreenElement?.classList.contains('pickup-tv') ?? false;
    }

    async toggleTvFullscreen(stage: HTMLElement): Promise<void> {
        try {
            if (document.fullscreenElement === stage) await document.exitFullscreen();
            else await stage.requestFullscreen();
        } catch {
            this.tvError = 'Fullscreen is unavailable in this browser.';
        }
    }

    closeTv(): void {
        if (this.tvFullscreen) void document.exitFullscreen().catch(() => {});
        this.tvDialog?.close();
    }

    async watchTvDraw(): Promise<void> {
        if (!this.tvSet || !this.canLeave()) return;
        const set = await this.refreshSet(this.tvSet.id);
        if (!set || !this.canLeave()) return;
        if (this.tvFullscreen) await document.exitFullscreen();
        if (this.canLeave()) this.playDraw(set);
    }

    async watchSavedDraw(set: GameSet): Promise<void> {
        if (!this.canLeave()) return;
        const saved = await this.refreshSet(set.id);
        if (saved && this.canLeave()) this.playDraw(saved);
    }

    get drawSet(): GameSet | undefined { return this.data?.sets?.find(set => set.id === this.drawSetId); }

    private playDraw(set: GameSet, autoReveal = false): void {
        if (this.dialog) return;
        const board = set.board;
        const players = [...board.teams.flat(), ...board.byes];
        const ids = new Map(players.map((player, index) => [player.id, index + 1]));
        const draft = buildScrambleDraft(board.teams.map((team, i) => ({id: i + 1, playerIds: team.map(player => ids.get(player.id))})),
            board.byes.map(player => ids.get(player.id)), players.map(player => ({id: ids.get(player.id), name: player.name, gender: player.gender ?? undefined})),
            board.options.top.map(id => ids.get(id)), board.options.low.map(id => ids.get(id)));
        const dialog = this.dialogs.open(ScrambleDraftComponent, {...scrambleDraftDialogOptions,
            restoreFocus: !autoReveal,
            data: {draft, pickup: this.session.name, pickupCourtEditor: this.drawCourtTemplate, pickupAutoReveal: autoReveal}});
        this.drawSetId = set.id;
        this.acceptCourtUpdate(set);
        this.dialog = dialog;
        dialog.afterClosed().subscribe(() => {
            if (this.dialog !== dialog) return;
            this.dialog = undefined;
            this.drawSetId = undefined;
            if (autoReveal) {
                this.watchingGeneratedDraw = false;
                this.showSavedScramble(true);
            }
        });
    }

    get priorityPlayers(): Registration[] {
        const terms = this.prioritySearch.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
        return this.eligible.filter(player => (this.priorityFilter === 'all' ||
            (this.priorityDraft[player.id] || 'regular') === this.priorityFilter) &&
            terms.every(term => player.name.toLocaleLowerCase().includes(term)));
    }

    get priorityDuplicateNames(): Set<string> {
        const seen = new Set<string>();
        const duplicates = new Set<string>();
        for (const player of this.eligible) {
            const name = player.name.toLocaleLowerCase();
            if (seen.has(name)) duplicates.add(name);
            seen.add(name);
        }
        return duplicates;
    }

    priorityCount(priorities: Record<string, string>) {
        const players = this.eligible;
        const top = players.filter(player => priorities[player.id] === 'top');
        const low = players.filter(player => priorities[player.id] === 'low');
        return {total: players.length, top, low, regular: players.length - top.length - low.length};
    }

    priorityQualifier(player: Participant, duplicates: Set<string>): string {
        if (!duplicates.has(player.name.toLocaleLowerCase())) return '';
        return player.playerId == null ? 'Guest ' + player.id.slice(-8) : 'Player ' + player.playerId;
    }

    priorityNames(players: Registration[], duplicates: Set<string>): string {
        return players.slice(0, 3).map(player => [player.name, this.priorityQualifier(player, duplicates)].filter(Boolean).join(' · ')).join(', ') +
            (players.length > 3 ? ' and ' + (players.length - 3) + ' more' : '');
    }

    togglePriority(id: string, priority: Priority): void {
        if (this.priorityDraft[id] === priority) delete this.priorityDraft[id];
        else this.priorityDraft[id] = priority;
    }

    openPriorities(): void {
        if (this.busy || this.priorityDialog || !this.prioritiesTemplate) return;
        this.priorityDraft = {...this.priority};
        this.prioritySearch = '';
        this.priorityFilter = 'all';
        const width = 'clamp(min(35rem, calc(100vw - 16px)), 90vw, 132rem)';
        const dialog = this.dialogs.open(this.prioritiesTemplate, {ariaLabel: 'Player Priorities',
            width,
            maxWidth: 'calc(100vw - 16px)', maxHeight: 'min(92dvh, calc(100dvh - 16px))', autoFocus: 'first-heading'});
        this.priorityDialog = dialog;
        const viewport = window.visualViewport;
        let previousSize = '';
        const fitKeyboard = () => {
            // A software keyboard can shrink the visible viewport while leaving the layout viewport unchanged.
            const keyboard = viewport?.scale === 1 && viewport.height < window.innerHeight - 80;
            const height = keyboard ? Math.floor(viewport.height - 16) + 'px' : '';
            const top = keyboard ? Math.round(viewport.offsetTop + 8) + 'px' : undefined;
            const size = height + (top ?? '');
            if (size === previousSize) return;
            previousSize = size;
            if (keyboard) dialog.addPanelClass('pickup-priority-keyboard');
            else dialog.removePanelClass('pickup-priority-keyboard');
            dialog.updateSize(width, height).updatePosition({top});
        };
        viewport?.addEventListener('resize', fitKeyboard);
        viewport?.addEventListener('scroll', fitKeyboard);
        dialog.afterClosed().subscribe(() => {
            viewport?.removeEventListener('resize', fitKeyboard);
            viewport?.removeEventListener('scroll', fitKeyboard);
            if (this.priorityDialog === dialog) this.priorityDialog = undefined;
        });
    }

    applyPriorities(): void {
        for (const id of Object.keys(this.priority)) delete this.priority[id];
        Object.assign(this.priority, this.priorityDraft);
        try { sessionStorage.setItem(this.priorityKey, JSON.stringify(this.priority)); } catch { /* The open workspace retains the choices. */ }
        this.priorityDialog?.close();
    }

    private get priorityKey(): string { return 'pickup-priorities-' + this.session.id; }

    courtDraft(set: GameSet, matchup: number): CourtDraft | undefined {
        return this.courtDrafts.get(set.id + ':' + matchup);
    }

    changeCourt(set: GameSet, matchup: number, value: string): void {
        const draft = this.courtDraft(set, matchup);
        this.courtDrafts.set(set.id + ':' + matchup, {value, version: draft?.version ?? set.version, saving: false});
    }

    saveCourt(set: GameSet, matchup: number): void {
        const draft = this.courtDraft(set, matchup);
        if (!draft || draft.saving || !this.canManageScrambles) return;
        const key = set.id + ':' + matchup;
        const value = draft.value.trim();
        const court = value === '' ? null : Number(value);
        if (court != null && (!/^\d+$/.test(value) || court < 1 || court > 2147483647)) {
            draft.error = 'Enter a positive whole court number.';
            return;
        }
        draft.saving = true;
        draft.error = '';
        const session = this.currentId;
        const endpoint = this.endpoint + '/sets/' + set.id + '/courts/' + matchup;
        this.courtQueue = this.courtQueue.then(async () => {
            if (session !== this.currentId) return;
            try {
                const saved = await firstValueFrom(this.http.put<GameSet>(endpoint, {version: draft.version, court}).pipe(timeout(12000)));
                if (session !== this.currentId) return;
                this.courtDrafts.delete(key);
                for (const [otherKey, other] of this.courtDrafts) {
                    if (otherKey.startsWith(set.id + ':') && other.version === draft.version) other.version = saved.version;
                }
                this.acceptCourtUpdate(saved);
            } catch (error) {
                if (session !== this.currentId) return;
                draft.error = this.message(error);
                if ([0, 409, 404].includes(error.status) || error.name === 'TimeoutError') {
                    const latest = await this.refreshSet(set.id);
                    if (latest) {
                        this.acceptCourtUpdate(latest);
                        draft.version = latest.version;
                        const savedCourt = latest.board.courts?.[matchup - 1] ?? null;
                        if (savedCourt === court) {
                            this.courtDrafts.delete(key);
                            return;
                        }
                        if (error.status === 409) draft.error = savedCourt == null
                            ? 'This matchup has no saved court. Retry to apply your change.'
                            : 'The saved court is ' + savedCourt + '. Retry to apply your change.';
                    }
                }
            } finally {
                draft.saving = false;
            }
        });
    }

    private acceptCourtUpdate(saved: GameSet): void {
        if (this.tvSet?.id === saved.id && this.tvSet.version <= saved.version) this.tvSet = saved;
        if (this.data?.sets) this.data.sets = this.data.sets.map(set => set.id === saved.id && set.version <= saved.version ? saved : set);
    }
    warnings: string[] = [];
    strictFallback = false;
    open = new Set<string>();
    private showLatestOnLoad = false;
    scoring?: GameSet;
    scoreEdits: {matchup: number; game: number; first: number | null; second: number | null}[] = [];
    editing?: GameSet;
    teamEdits: Participant[][] = [];
    swapFirst = '';
    swapSecond = '';

    ngOnChanges(): void {
        if (this.currentId !== this.session.id) {
            this.closeDraw();
            this.priorityDialog?.close();
            this.courtDrafts.clear();
            this.currentId = this.session.id;
            this.data = undefined;
            this.shareUrl = '';
            this.showInvitationQr = false;
            this.drawExclusions = new Set<string>();
            this.closeTv();
            this.tab = this.scrambleOnly ? 'Scramble Teams' :
                this.session.owner || this.session.canReopen || this.session.canDelete ? this.savedTab() : 'Teams & Scores';
            if (this.route.snapshot.queryParamMap.has('tab') && this.tabs.includes(this.tab)) this.selectTab(this.tab);
            this.busy = false;
            this.error = '';
            this.open.clear();
            this.showLatestOnLoad = this.tab === 'Teams & Scores' && this.route.snapshot.queryParamMap.get('set') === 'latest';
            this.selectedSetId = undefined;
            try { this.pendingDraw = JSON.parse(sessionStorage.getItem(this.pendingDrawKey) ?? 'null') ?? undefined; }
            catch { this.pendingDraw = undefined; }
            this.scoring = this.editing = undefined;
            this.priority = {};
            this.playerBrowser?.close();
            this.requestReview?.close();
            this.guestOpen = this.reschedule = this.reopenNow = false;
            this.reopenDate = this.reopenTime = '';
        }
        if (this.tabs.length && !this.tabs.includes(this.tab)) this.selectTab(this.tabs[0]);
        void this.load();
    }

    ngOnDestroy(): void {
        this.currentId = undefined;
        ++this.request;
        clearInterval(this.tvRefresh);
        this.playerBrowser?.close();
        this.requestReview?.close();
        this.priorityDialog?.close();
        this.closeDraw();
        this.closeTv();
    }

    private closeDraw(): void {
        const dialog = this.dialog;
        this.dialog = undefined;
        this.drawSetId = undefined;
        this.watchingGeneratedDraw = false;
        dialog?.close();
    }

    get tabs(): string[] {
        if (this.scrambleOnly) return [];
        if (!this.session.owner) return this.session.canReopen || this.session.canDelete ? ['Session Settings'] : [];
        return ['Players', ...(this.active ? ['Scramble Teams'] : []), 'Teams & Scores',
            ...(this.session.visibility !== 2 ? ['Invite Players'] : []), 'Session Settings'];
    }

    get invitationDate(): string {
        return this.session.localDate || calendarDayInZone(this.session.startsUtc, this.session.venue.timeZone);
    }

    async copyInvitation(): Promise<void> {
        const id = this.session.id;
        const url = pickupInvitationUrl(id);
        try {
            await navigator.clipboard.writeText(url);
            this.notifications.success('Invitation link copied.');
        } catch {
            if (this.session.id !== id) return;
            this.shareUrl = url;
            this.notifications.error('Automatic copying is unavailable. Copy the invitation link shown in the session.');
        }
    }

    tabId(tab: string): string { return 'pickup-tab-' + tab.split(' ')[0].toLowerCase(); }

    tabKey(event: KeyboardEvent, index: number): void {
        const tabs = this.tabs;
        const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
            : event.key === 'ArrowRight' ? (index + 1) % tabs.length
            : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : -1;
        if (target < 0) return;
        event.preventDefault();
        this.selectTab(tabs[target]);
        document.getElementById(this.tabId(tabs[target]))?.focus();
    }

    selectTab(tab: string): void {
        this.tab = tab;
        try { sessionStorage.setItem('pickup-tab-' + this.session.id, tab); } catch { /* Optional resume. */ }
    }

    private savedTab(): string {
        const requested = this.route.snapshot.queryParamMap.get('tab');
        if (requested && this.tabs.includes(requested)) return requested;
        try {
            const tab = sessionStorage.getItem('pickup-tab-' + this.session.id);
            if (tab && this.tabs.includes(tab)) return tab;
        } catch { /* Optional resume. */ }
        return !this.session.owner || this.session.state === 4 ? 'Session Settings' : 'Players';
    }

    get active(): boolean {
        const state = this.data?.state ?? this.session.state;
        return this.session.owner && (state === 1 || state === 2);
    }
    get canManageScrambles(): boolean { return this.active || (this.session.owner && this.data?.state === 3); }
    get selectedSet(): GameSet | undefined {
        return this.data?.sets?.find(set => set.id === this.selectedSetId) ?? this.data?.sets?.at(-1);
    }
    get presentPlayers(): Registration[] { return (this.data?.players ?? []).filter(player => this.playing(player)); }
    get eligible(): Registration[] { return this.presentPlayers.filter(player => !this.drawExclusions.has(player.id)); }
    selectDrawPlayer(id: string, included: boolean): void {
        if (included) this.drawExclusions.delete(id); else this.drawExclusions.add(id);
    }
    private get endpoint(): string { return '/api/pickup/sessions/' + this.session.id; }

    get pendingRequests(): Registration[] { return (this.data?.players ?? []).filter(player => player.state === 1); }

    restoreGuestRequest(id: string): void {
        void this.mutate('/registrations/' + id + '/restore', {}, 'POST',
            () => this.notifications.success('Request restored for review.'));
    }
    get verifying(): Registration[] { return (this.data?.players ?? []).filter(player => player.state === 0); }

    playing(player: Registration): boolean {
        return player.state === 2 && (player.playing ?? (player.seriesRsvp || !this.data?.checkedInOnly));
    }

    async load(): Promise<boolean> {
        const request = ++this.request;
        if (this.workspaceLoadFailed) this.error = '';
        this.workspaceLoadFailed = false;
        try {
            const result = await firstValueFrom(this.http.get<Workspace>(this.endpoint + '/workspace' + (this.scrambleOnly ? '?signIn=true' : '')));
            if (request === this.request) {
                if (!this.data) {
                    this.scrambleSettingsOpen = !this.scrambleOnly || !result.sets?.length;
                    if (result.defaults) this.options = {...result.defaults, watch: false};
                    const last = result.sets?.at(-1)?.board;
                    if (last) {
                        const {configurationMode, teamCount, maxTeamSize, balanced, history, top, low} = last.options;
                        Object.assign(this.options, {configurationMode: configurationMode || (maxTeamSize ? 'size' : 'count'),
                            teamCount, maxTeamSize, balanced, history, games: last.gamesPerMatchup});
                        this.priority = Object.fromEntries([...top.map(id => [id, 'top']), ...low.map(id => [id, 'low'])]);
                    }
                    this.priority = this.scramblePreferences?.priority ?? this.priority;
                    try {
                        const stored = sessionStorage.getItem(this.priorityKey);
                        if (stored) this.priority = JSON.parse(stored);
                    } catch { /* Use the latest saved scramble's priorities. */ }
                    if (this.scramblePreferences) {
                        this.options = this.scramblePreferences.options ??= this.options;
                        this.scramblePreferences.priority = this.priority;
                        this.drawExclusions = this.scramblePreferences.exclusions ??= this.drawExclusions;
                    }
                }
                if (result.sets) result.sets = result.sets.map(set => {
                    const known = this.data?.sets?.find(row => row.id === set.id);
                    return known && known.version > set.version ? known : set;
                });
                this.data = result;
                if (this.tvSet) {
                    this.tvSet = result.sets?.find(set => set.id === this.tvSet.id);
                    if (!this.tvSet) this.tvError = 'This scramble is no longer active.';
                }
                if (this.showLatestOnLoad) {
                    const latest = result.sets?.at(-1);
                    if (latest) this.open.add(latest.id);
                    this.showLatestOnLoad = false;
                }
                return true;
            }
        } catch (error) {
            if (request === this.request) {
                this.workspaceLoadFailed = true;
                this.error = this.message(error);
            }
        }
        return false;
    }

    async mutate(path: string, body: object, method = 'POST', success?: () => void): Promise<void> {
        if (this.busy) return;
        const id = this.currentId;
        this.busy = true;
        this.error = '';
        try {
            await firstValueFrom(this.http.request(method, this.endpoint + path, {body}));
            if (id !== this.currentId) return;
            success?.();
            await this.load();
            this.sessionUpdated.emit();
        } catch (error) {
            if (id === this.currentId) {
                this.notifications.error(this.message(error));
                if (error.status === 409 && this.session.seriesId && ['/reopen', '/lifecycle', '/return-to-open'].includes(path))
                    this.sessionUpdated.emit();
            }
        } finally {
            if (id === this.currentId) this.busy = false;
        }
    }

    private message(error: any): string {
        return error?.status < 500 && error?.error?.message || 'The Pickup workspace could not complete that action. Try again.';
    }

    reviewRequest(requestId: string): void {
        if (!this.active || this.busy || this.requestReview) return;
        const sessionId = this.session.id;
        const ref = this.dialogs.open(PickupRequestReviewComponent, {
            ...pickupRequestReviewOptions, data: {sessionId, requestId}
        });
        this.requestReview = ref;
        ref.afterClosed().subscribe(result => {
            if (this.requestReview === ref) this.requestReview = undefined;
            if (this.currentId !== sessionId) return;
            if (result?.message) this.notifications.success(result.message);
            void this.load();
            if (result?.refresh) this.sessionUpdated.emit();
        });
    }

    browse(): void {
        if (!this.active || this.playerBrowser) return;
        const endpoint = this.endpoint;
        const sessionId = this.currentId;
        const pickup: PickupPlayerBrowser = {
            load: () => this.http.get<{players: PickupBrowserPlayer[]}>(endpoint + '/player-options'),
            add: id => this.http.post(endpoint + '/players', {playerIds: [id]})
        };
        this.playerBrowser = this.dialogs.open(ExistingPlayerBrowserComponent, {
            width: 'min(1100px, calc(100vw - 16px))', maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100dvh - 16px)',
            data: {leagueName: this.session.name, pickup, onAdded: () => {
                if (sessionId !== this.currentId) return;
                this.sessionUpdated.emit();
                this.notifications.success('Player added.');
                void this.load();
            }}
        });
        this.playerBrowser.afterClosed().subscribe(() => { this.playerBrowser = undefined; });
    }

    readonly clearGuest = () => { this.guestName = ''; this.notifications.success('Player added.'); };

    onTeam(roster: Participant[], id: string): boolean { return roster.some(player => player.id === id); }

    get sessionDate(): string {
        const session = this.session;
        return formatCalendarDate(session.hasStartTime === false ?
            session.localDate || calendarDayInZone(session.startsUtc, session.venue.timeZone) : easternDay(session.startsUtc));
    }

    get occurrenceDate(): string {
        return new Intl.DateTimeFormat('en-US', {dateStyle: 'full', timeZone: 'UTC'})
            .format(new Date(this.invitationDate + 'T12:00:00Z'));
    }

    async removeOccurrence(): Promise<void> {
        const session = this.session;
        const attendanceVersion = this.data?.attendanceVersion;
        if (this.busy || !session.canRemoveOccurrence || !this.data) return;
        if (!await this.ask({title: 'Remove This Session?', message: this.occurrenceDate,
            action: 'Remove This Session', dismiss: 'Keep Session', tone: 'danger'}) ||
            this.busy || session.id !== this.currentId) return;
        this.busy = true;
        try {
            const params = attendanceVersion == null ? undefined : {attendanceVersion};
            await firstValueFrom(this.http.delete(this.endpoint + '/occurrence', {params}));
            if (session.id === this.currentId) this.deleted.emit(session.id);
        } catch (error) {
            if (session.id === this.currentId) {
                this.notifications.error(this.message(error));
                this.sessionUpdated.emit();
            }
        } finally {
            if (session.id === this.currentId) this.busy = false;
        }
    }

    get rescheduleRequired(): boolean {
        return Date.parse(this.session.endsUtc) <= Date.now() ||
            Date.parse(this.session.deadlineUtc ?? this.session.startsUtc) <= Date.now();
    }

    async deleteSession(): Promise<void> {
        const session = this.session;
        const summary = this.data;
        if (this.busy || !session.canDelete || !summary) return;
        if (!await this.ask({
            title: 'Permanently Delete Pickup Session?',
            message: 'This permanently removes the session, registrations, saved teams, and scores. The session cannot be reopened.',
            action: 'Permanently Delete', dismiss: 'Keep Session', tone: 'danger', confirmName: session.name,
            details: [
                {label: 'Session', value: session.name},
                {label: 'Scheduled date', value: this.sessionDate},
                {label: 'Registered participants', value: session.confirmed},
                {label: 'Saved Game Sets', value: summary.gameSets},
                {label: 'Recorded scores', value: summary.gamesPlayed > 0 ? 'Yes' : 'No'}
            ]
        }) || this.busy || session.id !== this.currentId) return;
        this.busy = true;
        try {
            await firstValueFrom(this.http.delete('/api/pickup/sessions/' + session.id, {body: {name: session.name}}));
            this.deleted.emit(session.id);
        } catch (error) {
            this.notifications.error(this.message(error));
        } finally {
            this.busy = false;
        }
    }

    async reopen(): Promise<void> {
        if (this.session.seriesId) {
            await this.mutate('/reopen', {attendanceVersion: this.data?.attendanceVersion}, 'POST', () => {
                this.selectTab(this.data?.gamesPlayed ? 'Teams & Scores' : 'Players');
                this.notifications.success('Pickup session reopened.');
            });
            return;
        }
        const scheduleStart = (this.rescheduleRequired || this.reschedule) && !this.reopenNow;
        const time = parseWallTime(this.reopenTime);
        if (scheduleStart && (!this.reopenDate || !time)) {
            this.error = 'Choose a new start date and enter a time such as 7:00 PM, or choose Start Now.';
            return;
        }
        if (!await this.ask({title: 'Reopen Pickup Session?', action: 'Reopen Session',
            message: 'Restore registration and management for this session. Previous teams, scores and attendance will be kept.'})) return;
        await this.mutate('/reopen', {
            startNow: this.reopenNow, start: scheduleStart ? this.reopenDate + 'T' + time : null
        }, 'POST', () => {
            this.reschedule = this.reopenNow = false;
            this.reopenDate = this.reopenTime = '';
            this.notifications.success('Pickup session reopened.');
        });
    }

    async cancelSession(): Promise<void> {
        if (!await this.ask({title: 'Cancel Pickup Session?', action: 'Cancel Session', dismiss: 'Keep Session', tone: 'danger',
            message: 'This will cancel the session and prevent new players from joining. You can reopen it later.'})) return;
        const version = this.session.seriesId ? '?attendanceVersion=' + this.data?.attendanceVersion : '';
        await this.mutate('/cancel' + version, {}, 'POST', () => {
            this.scoring = this.editing = undefined;
            this.notifications.success('Pickup session cancelled.');
        });
    }

    startPlaying(): void { void this.mutate('/lifecycle', {complete: false, attendanceVersion: this.data?.attendanceVersion}); }

    returnToOpen(): void {
        void this.mutate('/return-to-open', {attendanceVersion: this.data?.attendanceVersion}, 'POST',
            () => this.notifications.success('Session returned to Open.'));
    }

    async completeSession(): Promise<void> {
        if (!await this.ask({title: 'Complete Pickup Session?', action: 'Complete Session',
            message: 'Finish play and keep this session?s teams, results, and attendance.'})) return;
        await this.mutate('/lifecycle', {complete: true, attendanceVersion: this.data?.attendanceVersion}, 'POST', () => {
            this.scoring = this.editing = undefined;
            this.selectTab('Teams & Scores');
            this.notifications.success('Pickup session completed.');
        });
    }


    get plannedTeams(): number | null {
        const count = this.eligible.length;
        const {configurationMode, teamCount, maxTeamSize} = this.options;
        const value = configurationMode === 'size' ? maxTeamSize : teamCount;
        if (!Number.isInteger(value) || value < 1 || value > 80 || count < 2 || count > 80) return null;
        const teams = configurationMode === 'size' ? 2 * Math.ceil(count / (2 * value)) : value;
        return teams >= 2 && teams <= count && teams % 2 === 0 ? teams : null;
    }

    genderClass(player: Participant): string {
        const gender = player.gender?.toLowerCase();
        return gender === 'male' || gender === 'female' ? gender : '';
    }

    async generate(allowMinimumRepeats = false): Promise<void> {
        if (this.busy || this.dialog || this.pendingDraw) return;
        const id = this.currentId;
        const watch = this.options.watch;
        this.busy = true;
        this.error = '';
        this.warnings = [];
        this.strictFallback = false;
        try {
            if (!await this.load() || id !== this.currentId) return;
            if (!this.active) { this.error = 'This session is read only.'; return; }
            const roster = this.eligible;
            const attendanceVersion = this.data.attendanceVersion;
            if (roster.length < 2 || roster.length > 80) {
                this.error = roster.length > 80 ? (this.session.seriesId ? 'The Scrambler supports 80 players per draw. Choose which present players are in this game set.'
                    : 'The Scrambler supports 80 players per draw. Mark some participants Not Playing to select a smaller group.')
                    : 'At least two playing participants are needed to scramble.';
                return;
            }
            const {configurationMode, teamCount, maxTeamSize, balanced, history, games} = this.options;
            const planned = this.plannedTeams;
            if (!planned || !Number.isInteger(games) || games < 1 || games > 20) {
                this.error = !planned ? (configurationMode === 'size'
                    ? 'Choose a maximum size from 1 to 80 that allows complete matchups for every playing participant.'
                    : 'Choose an even number of teams between 2 and the playing roster size.') : 'Choose 1 to 20 games per matchup.';
                return;
            }
            const ids = new Map(roster.map((player, index) => [player.id, index + 1]));
            const top = roster.filter(p => this.priority[p.id] === 'top');
            const low = roster.filter(p => this.priority[p.id] === 'low');
            const topIds = top.map(p => ids.get(p.id)!);
            const lowIds = low.map(p => ids.get(p.id)!);
            const frequencies = this.history(ids);
            const mode = balanced ? 'balanced' : 'random';
            const result = await generateScramble({
                players: roster.map((p, i) => ({id: i + 1, isMale: p.gender?.toLowerCase() !== 'female'})),
                topIds, lowIds, balancePriorities: top.length + low.length > 0, mode,
                numberOfTeams: planned, prioritizeMatchupComposition: balanced, tournamentTopPairing: true,
                prioritizeHistory: history !== 'none', frequencies,
                prohibitedPairs: history === 'strict' ? frequencies.map(p => pairKey(p.player1Id, p.player2Id)) : [],
                allowMinimumRepeats, cancelled: () => id !== this.currentId
            });
            if (id !== this.currentId) return;
            if (result.status !== 'success') {
                this.strictFallback = result.strictImpossible && frequencies.length > 0;
                this.error = result.reason;
                return;
            }
            this.warnings = result.warnings;
            const teams = result.teams.map(team => team.map(p => roster[p.id - 1]));
            const byes = result.byes.map(p => roster[p.id - 1]);
            const assigned = [...teams.flat(), ...byes];
            if (teams.length !== planned || byes.length || assigned.length !== roster.length ||
                new Set(assigned.map(p => p?.id)).size !== roster.length || assigned.some(p => !p) ||
                teams.some(team => team.length < Math.floor(roster.length / planned) || team.length > Math.ceil(roster.length / planned) ||
                    (configurationMode === 'size' && team.length > maxTeamSize))) {
                this.error = 'The generated teams do not satisfy the selected configuration.';
                return;
            }
            this.rememberDraw({teams: teams.map(team => team.map(player => player.id)), byes: byes.map(player => player.id),
                gamesPerMatchup: games, requestId: crypto.randomUUID(), attendanceVersion, watch, options: {
                    configurationMode, teamCount: configurationMode === 'count' ? teamCount : null,
                    maxTeamSize: configurationMode === 'size' ? maxTeamSize : null, balanced, history, allowMinimumRepeats,
                    top: top.map(p => p.id), low: low.map(p => p.id)
                }});
            await this.persistDraw();
        } catch (error) {
            if (id === this.currentId) this.error = error instanceof Error ? error.message : this.message(error);
        } finally {
            if (id === this.currentId) this.busy = false;
        }
    }

    private history(ids: Map<string, number>): PairFrequency[] {
        const frequencies = new Map<string, PairFrequency>();
        for (const set of this.data?.sets ?? []) {
            for (const team of set.board.teams) {
                const players = team.map(p => ids.get(p.id)).filter((id): id is number => id != null);
                for (const [position, a] of players.entries()) {
                    for (const b of players.slice(position + 1)) {
                        const key = pairKey(a, b);
                        const pair = frequencies.get(key) ?? {player1Id: Math.min(a, b), player2Id: Math.max(a, b), count: 0};
                        pair.count++;
                        frequencies.set(key, pair);
                    }
                }
            }
        }
        return [...frequencies.values()];
    }

    private get pendingDrawKey(): string { return 'pickup-pending-draw-' + this.session.id; }

    private rememberDraw(draw?: PendingDraw): void {
        this.pendingDraw = draw;
        // Retain the exact request for an ambiguous save response, including across a refresh.
        try {
            if (draw) sessionStorage.setItem(this.pendingDrawKey, JSON.stringify(draw));
            else sessionStorage.removeItem(this.pendingDrawKey);
        } catch { /* In-memory retry remains available. */ }
    }

    async retryDraw(): Promise<void> {
        if (this.busy || !this.pendingDraw) return;
        const id = this.currentId;
        this.busy = true;
        try { await this.persistDraw(); }
        finally { if (id === this.currentId) this.busy = false; }
    }

    private async persistDraw(): Promise<void> {
        const id = this.currentId;
        const {watch, ...input} = this.pendingDraw!;
        this.error = '';
        let saved: GameSet;
        try {
            saved = await firstValueFrom(this.http.post<GameSet>(this.endpoint + '/sets', input).pipe(timeout(20000)));
        } catch (error) {
            if (id !== this.currentId) return;
            if (error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) {
                this.rememberDraw();
                await this.load();
                this.error = this.message(error);
            } else {
                this.error = 'The save could not be confirmed. Retry saving this scramble.';
            }
            return;
        }
        if (id !== this.currentId) return;
        if (!saved.isActive) {
            this.rememberDraw();
            await this.load();
            if (id === this.currentId) this.error = 'This scramble is no longer active.';
            return;
        }
        // Gate the results before selecting the saved set or starting a workspace refresh.
        this.watchingGeneratedDraw = !!watch;
        this.rememberDraw();
        this.selectedSetId = saved.id;
        this.scrambleSettingsOpen = !this.scrambleOnly;
        this.open.add(saved.id);
        this.data.sets = [...(this.data.sets ?? []).filter(set => set.id !== saved.id), saved].sort((a, b) => a.number - b.number);
        this.data.gameSets = this.data.sets.length;
        if (watch) {
            try { this.playDraw(saved, true); }
            catch {
                this.watchingGeneratedDraw = false;
                this.error = 'The scramble was saved. Open Watch the Draw to replay it.';
                this.showSavedScramble(true);
            }
        } else if (!this.scrambleOnly) this.showSavedScramble();
        void this.load();
    }

    private showSavedScramble(focus = false): void {
        afterNextRender(() => {
            const heading = this.savedScrambleHeading?.nativeElement;
            heading?.scrollIntoView({block: 'nearest'});
            if (focus) heading?.focus({preventScroll: true});
        }, {injector: this.injector});
    }

    async changeScramble(set: GameSet | RemovedSet, active: boolean, andReturn = false): Promise<void> {
        if (this.busy || !this.canManageScrambles) return;
        const id = this.currentId;
        this.busy = true;
        try {
            const scored = !active && 'scores' in set && set.scores.length > 0;
            if (scored && !await this.ask({title: 'Delete Scored Scramble?', action: 'Delete Scramble', tone: 'danger',
                message: 'The recorded scores will be removed from Pickup results and player statistics. Restoring the scramble will put the scores back.'})) return;
            if (id !== this.currentId) return;
            await firstValueFrom(this.http.put(this.endpoint + '/sets/' + set.id + '/active',
                {version: set.version, active, confirmScored: scored}));
            if (id !== this.currentId) return;
            if (active) this.selectedSetId = set.id;
            else {
                if (this.scoring?.id === set.id) this.scoring = undefined;
                if (this.editing?.id === set.id) this.editing = undefined;
                if (this.tvSet?.id === set.id) this.closeTv();
                this.open.delete(set.id);
                if (this.data?.sets) {
                    this.data.sets = this.data.sets.filter(entry => entry.id !== set.id);
                    this.data.gameSets = this.data.sets.length;
                    this.data.gamesPlayed = this.data.sets.reduce((total, entry) => total + entry.scores.length, 0);
                }
            }
            await this.load();
            if (!this.scrambleOnly) this.sessionUpdated.emit();
            this.notifications.success(active ? 'Scramble restored.' : 'Scramble removed.');
            if (andReturn) {
                this.busy = false;
                this.returnToSignIn.emit();
            }
        } catch (error) {
            if (id !== this.currentId) return;
            await this.load();
            this.error = this.message(error);
        } finally {
            if (id === this.currentId) this.busy = false;
        }
    }

    matchups(teams: Participant[][]): {first: Participant[]; second: Participant[]}[] {
        return teams.filter((_, i) => i % 2 === 0).map((first, i) => ({first, second: teams[i * 2 + 1]}));
    }

    toggleSet(id: string): void { if (this.open.has(id)) this.open.delete(id); else this.open.add(id); }

    startScores(set: GameSet): void {
        this.scoring = set;
        this.editing = undefined;
        this.scoreEdits = this.matchups(set.board.teams).flatMap((_, index) => Array.from({length: set.board.gamesPerMatchup}, (_, game) => {
            const saved = set.scores.find(s => s.matchup === index + 1 && s.game === game + 1);
            return {matchup: index + 1, game: game + 1, first: saved?.first ?? null, second: saved?.second ?? null};
        }));
    }

    scoreRows(matchup: number) { return this.scoreEdits.filter(s => s.matchup === matchup); }
    results(set: GameSet, matchup: number): {game: number; score?: Score}[] {
        return Array.from({length: set.board.gamesPerMatchup}, (_, i) => ({
            game: i + 1, score: set.scores.find(s => s.matchup === matchup && s.game === i + 1)
        }));
    }
    savedScores(set: GameSet, matchup: number): Score[] { return set.scores.filter(score => score.matchup === matchup); }

    saveScores(): void {
        if (!this.scoring) return;
        const scores = this.scoreEdits.filter(s => s.first != null || s.second != null);
        if (scores.some(s => !Number.isInteger(s.first) || !Number.isInteger(s.second) || s.first! < 0 || s.second! < 0)) {
            this.error = 'Enter both whole-number scores for each game you want to record.';
            return;
        }
        const {id, version} = this.scoring;
        void this.mutate('/sets/' + id + '/scores', {version, scores}, 'PUT', () => {
            this.scoring = undefined;
            this.notifications.success('Pickup scores saved.');
        });
    }

    startTeams(set: GameSet): void {
        this.scoring = undefined;
        this.editing = set;
        this.teamEdits = set.board.teams.map(team => [...team]);
        this.swapFirst = this.swapSecond = '';
    }

    move(player: Participant, from: number, to: number, select: HTMLSelectElement): void {
        if (from === to) return;
        if (this.teamEdits[from].length === 1) {
            this.error = 'Each team needs at least one player. Use Swap Players to exchange the last player.';
            select.value = String(from);
            return;
        }
        this.error = '';
        this.teamEdits[from] = this.teamEdits[from].filter(p => p.id !== player.id);
        this.teamEdits[to].push(player);
    }

    swap(): void {
        const a = this.teamEdits.findIndex(team => team.some(p => p.id === this.swapFirst));
        const b = this.teamEdits.findIndex(team => team.some(p => p.id === this.swapSecond));
        if (a < 0 || b < 0 || a === b) { this.error = 'Select two players on different teams.'; return; }
        const x = this.teamEdits[a].findIndex(p => p.id === this.swapFirst);
        const y = this.teamEdits[b].findIndex(p => p.id === this.swapSecond);
        [this.teamEdits[a][x], this.teamEdits[b][y]] = [this.teamEdits[b][y], this.teamEdits[a][x]];
        this.error = '';
        this.swapFirst = this.swapSecond = '';
    }

    saveTeamEdits(): void {
        if (!this.editing) return;
        const {id, version} = this.editing;
        void this.mutate('/sets/' + id + '/teams', {version, teams: this.teamEdits.map(team => team.map(p => p.id))}, 'PUT',
            () => { this.editing = undefined; this.notifications.success('Pickup teams updated.'); });
    }

    async print(selected: GameSet): Promise<void> {
        const popup = window.open('', '_blank');
        if (!popup) { this.error = 'Allow pop-ups to print the teams.'; return; }
        const set = await this.refreshSet(selected.id);
        if (!set || popup.closed) { popup.close(); return; }
        const name = (p: Participant) => ({firstName: p.name, lastName: ''});
        renderLargeMatchupPrint(popup, this.session.name + ' · Game Set ' + set.number, [{
            court: teamIndex => String(set.board.courts?.[Math.floor(teamIndex / 2)] ?? ''),
            teams: set.board.teams.map((roster, i) => ({players: roster.map(name),
                scores: this.savedScores(set, Math.floor(i / 2) + 1).map(s => ({game: s.game, points: i % 2 ? s.second : s.first}))})),
            byes: set.board.byes.map(name), games: set.board.gamesPerMatchup
        }], 'landscape-balanced');
        popup.print();
    }
}
