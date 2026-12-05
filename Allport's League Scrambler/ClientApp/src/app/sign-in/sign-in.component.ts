import { Location } from '@angular/common';
import { afterNextRender, Component, inject, Injector, Input, Output, EventEmitter, DestroyRef, OnInit, ViewChild, ElementRef, NgZone, TemplateRef, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { backgroundPageRequest, PageReadiness } from '../page-readiness';
import { BehaviorSubject, combineLatest, firstValueFrom, forkJoin, fromEvent, interval, of, Subscription, switchMap, timeout } from 'rxjs';
import { AttendanceLive } from './attendance-live.service';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialogRef, MatDialog } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarRef, SimpleSnackBar } from '@angular/material/snack-bar';
import { UntypedFormGroup, UntypedFormControl } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { LeagueAttendanceAvailability, LeagueAttendanceMode, PlayerService } from '../services/player.service';
import { TournamentNotifications } from '../tournament-notifications.service';
import { PlayerSignIn } from '../data-models/playerSignIn.model';
import { Leagues } from '../data-models/leagues.model';
import { PlayerSignInResult } from '../data-models/playerSignInResult.model';
import { StatisticsService } from '../services/statistics.service';
import { Player } from '../data-models/player.model';
import { LoginService } from '../services/login.service';
import { LeagueService } from '../services/league.service';
import { AuthService } from '../auth.service';
import { pickupState } from '../pickup-session-state';
import { ExistingPlayerBrowserComponent, PickupPlayerBrowser, PickupBrowserPlayer, PickupPendingRequest } from '../league-management/existing-player-browser.component';
import { PickupRequestReviewComponent, PickupReviewResult, pickupRequestReviewOptions } from '../pickup-request-review.component';
import type { PickupScramblePreferences, PickupWorkspaceSession } from '../pickup-workspace.component';

interface PickupAttendance {
    name: string;
    localDate: string;
    seriesId?: string;
    state: number;
    attendanceVersion: number;
    rosterVersion?: number;
    checkedInOnly: boolean;
    locked: boolean;
    invitationOpen: boolean;
    startsUtc: string;
    endsUtc: string;
    timeZone: string;
    visibility: number;
    requests: PickupPendingRequest[];
    players: {id: string; name: string; gender: string | null; present: boolean; hiddenByDefault: boolean}[];
}

interface BulkAttendancePreview {
    leagueName: string;
    date: string;
    signedIn: number;
    additional: number;
    records: number;
    lockedReason: string | null;
    version: string;
}

@Component({
    selector: 'app-sign-in',
    templateUrl: './sign-in.component.html',
    styleUrls: ['./sign-in.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    providers: [AttendanceLive],
    standalone: false
})
export class SignInComponent implements OnInit {
    @ViewChild('bulkDialog', { static: true }) bulkDialog!: TemplateRef<unknown>;
    @ViewChild('confirmationDialog', { static: true }) confirmationDialog!: TemplateRef<any>;
    @ViewChild('pickupEntryDialog', { static: true }) pickupEntryDialog!: TemplateRef<unknown>;
    @ViewChild('pickupRequestsDialog', { static: true }) pickupRequestsDialog!: TemplateRef<unknown>;
    @ViewChild('pickupScrambleDialog', { static: true }) pickupScrambleDialog!: TemplateRef<unknown>;
    @ViewChild('pickupNameMeasure') private pickupNameMeasure?: ElementRef<HTMLDivElement>;
    dialogRef!: MatDialogRef<any>;
    playerId: number | null = null;
    leaguesAvailable: Leagues[] = []; // Available leagues
    selectedLeague: Leagues | null = null; // Selected league
    players: any[] = [];
    showAddPlayerForm: boolean = false;
    playerSignIn: any[] = []; 
    filteredPlayers: any[] = [];
    isSignInLocked = true;
    availability: LeagueAttendanceAvailability;
    savingSignInMode = false;
    @Output() openingPlayerMode = new EventEmitter<void>();
    @Input() wizardNight?: { leagueId: number; date: string };
    get playerModeParams() {
        return { leagueId: this.selectedLeague?.id, date: this.availability?.attendanceDate,
            wizardDate: this.wizardNight?.leagueId === this.selectedLeague?.id ? this.wizardNight.date : undefined };
    }

    readonly playerMode = this.route.snapshot.data['playerMode'] === true;
    readonly pickupId = this.route.snapshot.data['pickupSignIn'] ? this.route.snapshot.paramMap.get('sessionId') : null;
    pickupAttendance?: PickupAttendance;
    readonly pickupState = pickupState;
    pickupGender = '';
    private pickupDialogRef?: MatDialogRef<unknown>;
    private pickupScrambleRef?: MatDialogRef<unknown>;
    private pickupScrambleHistoryEntry = false;
    private pickupScrambleClosing = false;
    pickupScrambleSession?: PickupWorkspaceSession;
    readonly pickupScramblePreferences: PickupScramblePreferences = {};
    private pickupReviewRef?: MatDialogRef<PickupRequestReviewComponent, PickupReviewResult>;
    pickupEntryKind: 'profile' | 'guest' = 'guest';
    pickupGuest = '';
    pickupProfile = {firstName: '', lastName: '', gender: ''};
    private pickupProfileRequestId = '';
    pickupProfileMatches: {id: number; firstName: string; lastName: string; gender: string}[] = [];
    pickupProfileChoice: number | 'separate' | null = null;
    pickupEntryError = '';
    pickupPendingGuest?: PickupPendingRequest;
    pickupEntryBusy = false;
    pickupFeedback = '';
    pickupRefreshing = false;
    // Only the occurrence's registration UUID is sent to Pickup. Tile numbers are display keys.
    private pickupRegistrationIds = new Map<number, string>();

    private readonly routeDate = this.route.snapshot.queryParamMap.get('date');
    calendar?: {today: string; dates: string[]};
    selectedDate = '';
    private readonly pageReadiness = inject(PageReadiness);
    private readonly injector = inject(Injector);

    selectAttendanceDate(date: string): void {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || this.signingIn || this.bulkBusy || this.savingSignInMode) return;
        this.selectedDate = date;
        const [path, search] = this.location.path().split('?');
        const params = new URLSearchParams(search);
        params.set('leagueId', String(this.selectedLeague.id));
        params.set('date', date);
        this.location.replaceState(path, params.toString(), this.location.getState());
        void this.pageReadiness.rebuild(async () => this.loadAttendance());
    }

    private readonly routeLeagueId = Number(this.route.snapshot.queryParamMap.get('leagueId'));
    private roster: Player[] = [];
    substituteIds = new Set<number>();
    private readonly attendanceLeague = new BehaviorSubject<number | null>(null);
    search = '';
    signedInSearch = '';
    private availableSearch = '';
    bulkBusy = false;
    bulkError = '';
    bulkText = '';
    bulkOperation: 'sign-in' | 'remove';
    bulkPreview: BulkAttendancePreview;
    private bulkDialogRef: MatDialogRef<unknown>;
    visibleRoster: Player[] = [];
    signedInPlayers: PlayerSignInResult[] = [];
    signingIn = false;
    private playerIdentityReady = false;
    fullscreenAvailable = document.fullscreenEnabled;
    userRole: string; // To store the role of the user
    canManageAttendance = false;
    isLoggedIn: boolean = false;
    maleCount: number = 0;
    femaleCount: number = 0;
    player: Player | null = null;
    isPlayerSignedIn: boolean = false;  // Track if the player is signed in
    currentPlayerId: number;  
    private signInNotice: MatSnackBarRef<SimpleSnackBar>;
    attendanceLoading = false;
    attendanceError = '';
    private attendanceRequest: Subscription;
    private refreshTimer?: ReturnType<typeof setTimeout>;
    private refreshPending = false;
    private resizeObserver?: ResizeObserver;
    private rosterSize?: HTMLElement;
    private canvas = document.createElement('canvas').getContext('2d');
    rosterPage = 1;
    rosterPageSize = 1;
    rosterColumns = 1;
    rosterTileHeight = 48;
    rosterFont = 16;
    rosterNameFonts = new Map<number, number>();
    private loadedLeague: number | null = null;
    PlayerForm = new UntypedFormGroup({
        firstName: new UntypedFormControl(),
        lastName: new UntypedFormControl(),
        isMale: new UntypedFormControl('Male'),
        leagueName: new UntypedFormControl()
    });


    constructor(private playerService: PlayerService, private loginService: LoginService, private authService: AuthService,
        private leagueService: LeagueService, private http: HttpClient, private snackBar: MatSnackBar, private dialog: MatDialog,
        private destroyRef: DestroyRef, private notifications: TournamentNotifications, private route: ActivatedRoute, private router: Router, private location: Location, public live: AttendanceLive, private zone: NgZone) {
        this.destroyRef.onDestroy(() => {
            this.signInNotice?.dismiss();
            this.live.stop();
            this.resizeObserver?.disconnect();
            this.pickupReviewRef?.close();
            this.pickupDialogRef?.close();
            this.pickupScrambleRef?.close();
            clearTimeout(this.refreshTimer);
        });
    }

    ngOnInit() {
        if (this.pickupId) {
            this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
                if (params.get('scramble') === '1') this.showPickupScramble();
                else {
                    this.pickupScrambleClosing = false;
                    this.pickupScrambleRef?.close();
                }
            });
            void this.loadPickupAttendance();
            void document.fonts.ready.then(() => {
                if (!this.destroyRef.destroyed) this.fitRoster();
            });
            interval(10000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.pollPickupAttendance());
            return;
        }
        this.loadLeagues();
        combineLatest([this.authService.isLoggedIn$, this.attendanceLeague]).pipe(
            switchMap(([loggedIn, leagueId]) => {
                this.isLoggedIn = loggedIn;
                this.playerIdentityReady = false;
                this.canManageAttendance = false;
                return loggedIn ? this.loginService.getManagementAccess(leagueId)
                    : of({ role: '', canManage: false });
            }),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(access => {
            const shouldLoadProfile = access.role === 'Player' && this.userRole !== 'Player';
            this.userRole = access.role;
            this.playerIdentityReady = !this.isLoggedIn || !!access.role;
            this.canManageAttendance = access.canManage;
            this.connectAttendance();
            if (!access.canManage) this.showAddPlayerForm = false;
            if (shouldLoadProfile) this.loadPlayerIdForUser();
        });
        interval(15000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            if (document.hidden) return;
            this.connectAttendance();
            if (this.live.status !== 'Live' || this.attendanceError)
                this.queueRefresh();
        });
        fromEvent(document, 'visibilitychange').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            if (document.hidden) this.live.stop();
            else {
                this.connectAttendance();
                this.queueRefresh();
            }
        });
        this.leagueService.selectedLeague$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(selectedLeague => {
            if (selectedLeague.leagueId && !this.routeLeagueId && (!this.wizardNight || selectedLeague.leagueId === this.wizardNight.leagueId)) {
                this.selectedLeague = {
                    id: selectedLeague.leagueId,
                    leagueName: selectedLeague.leagueName
                };
                this.onLeagueSelect(this.selectedLeague);
            }
        });

    }

    togglePlayerSignIn(): void {
        if (this.isPlayerSignedIn) {
            const signedInPlayer = this.playerSignIn.find(
                (p) => p.playerId === this.currentPlayerId
            );

            if (signedInPlayer) {
                this.unselectPlayer(signedInPlayer, true);  // Pass `true` to skip confirmation
                this.isPlayerSignedIn = false;
            }
        } else {
            this.signInPlayer(this.player, true);
            this.isPlayerSignedIn = true;
        }
    }


    private loadPlayerIdForUser(): void {
        this.loginService.getUsersPlayer().subscribe(
            (response) => {
                this.playerId = response.playerId;

                this.playerService.getPlayerByPlayerId().subscribe({
                    next: (player: Player) => {
                        this.currentPlayerId = player.id;
                        this.player = player;
                        this.updatePlayerSignInStatus();
                    },
                    error: (err) => {
                        console.error('Error fetching player details:', err);
                    }
                });
            },
            (error) => {
                console.error('Error fetching player ID:', error);
            }
        );
    }

    setSignInMode(mode: LeagueAttendanceMode): void {
        const league = this.selectedLeague;
        if (!this.canManageAttendance || !league || this.savingSignInMode || this.availability?.mode === 'dated') return;
        this.savingSignInMode = true;
        this.attendanceRequest?.unsubscribe();
        this.playerService.setSignInMode(mode, league.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: state => {
                this.savingSignInMode = false;
                if (this.selectedLeague?.id !== league.id) return;
                this.applyAvailability(state);
                this.queueRefresh();
                this.notifications.success(mode === 'automatic' ? 'Using the automatic sign-in schedule.'
                    : state.locked ? 'Sign in locked.' : 'Sign in unlocked.');
            },
            error: () => {
                this.savingSignInMode = false;
                this.notifications.error('Unable to update sign-in availability.');
            }
        });
    }

    private applyAvailability(state: LeagueAttendanceAvailability): void {
        this.availability = state;
        this.isSignInLocked = state.locked;
    }

    loadLeagues() {
        this.playerService.GetLeagues().subscribe(
            (result: Leagues[]) => {
                this.leaguesAvailable = result.filter(league => league.eventTypeId !== 2);
                const requested = this.leaguesAvailable.find(league => league.id === (this.wizardNight?.leagueId ?? this.routeLeagueId));
                if (requested) this.onLeagueSelect(requested);
            },
            (error) => console.error('Error fetching leagues:', error)
        );
    }

    selectPlayer(player: any): void {
        if (this.pickupId) {
            const playerId = this.pickupRegistrationIds.get(player.id);
            if (playerId) void this.changePickupAttendance({playerId, present: true});
            return;
        }
        if (this.isSignInLocked) {
            this.snackBar.open('Sign-in is currently locked.', 'Close', {
                duration: 3000,
                horizontalPosition: 'center',
                verticalPosition: 'top',
                panelClass: ['red-snackbar']
            });
            return;
        }

        // Player can only sign in themselves
        if (this.userRole === 'Player' && player.id !== this.playerId) {
            this.snackBar.open('You can only sign in yourself.', 'Close', {
                duration: 3000,
                horizontalPosition: 'center',
                verticalPosition: 'top',
                panelClass: ['red-snackbar']
            });
            return;
        }

        this.signInPlayer(player, this.playerMode);

    }

    unselectPlayer(player: any, isFromButton: boolean = false): void {
        if (this.pickupId) {
            const playerId = this.pickupRegistrationIds.get(player.playerId);
            if (playerId) this.openConfirmationDialog(`Remove ${player.firstName.trim()} from sign-in?`,
                () => void this.changePickupAttendance({playerId, present: false}));
            return;
        }
        if (this.isSignInLocked) {
            this.openDialog('Sign-in is currently locked.');
            return;
        }

        if (this.userRole === 'Player' && player.playerId !== this.playerId) {
            this.openDialog('You can only remove yourself from the sign-in list.');
            return;
        }

        if (!isFromButton) {
            this.openConfirmationDialog(
                `Remove ${player.firstName} ${player.lastName} from sign-in?`,
                () => this.removePlayerFromSignIn(player)
            );
        } else {
            this.removePlayerFromSignIn(player);
        }
    }

    private removePlayerFromSignIn(player: PlayerSignInResult): void {
        if (this.signingIn || this.bulkBusy || this.selectedLeague?.id !== player.leagueId) return;
        this.signingIn = true;
        this.attendanceRequest?.unsubscribe();
        this.playerService.deleteSignInPlayer(player.playerSignInId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.signingIn = false;
                if (this.selectedLeague?.id !== player.leagueId) return;
                this.updateAttendance(this.playerSignIn.filter(p => p.playerSignInId !== player.playerSignInId));
                const message = `${player.firstName} ${player.lastName} has been removed.`;
                if (this.playerMode) this.notifications.success(message);
                else this.openDialog(message);
            },
            error: () => {
                this.signingIn = false;
                this.openDialog('Error removing player from sign-in.');
            }
        });
    }

    canRemoveFromTilePanel(player: PlayerSignInResult): boolean {
        if (this.pickupId) return !!this.pickupAttendance && !this.pickupAttendance.locked;
        return this.playerIdentityReady && (this.canManageAttendance ||
            (this.isLoggedIn && player.playerId === this.currentPlayerId));
    }

    applyFilter(filterValue: string) {
        this.availableSearch = filterValue;
        const trimmedValue = filterValue.trim().toLowerCase();
        this.filteredPlayers = this.players.filter(player =>
            player.firstName.toLowerCase().includes(trimmedValue) ||
            player.lastName.toLowerCase().includes(trimmedValue)
        );
    }

    onLeagueSelect(league: Leagues): void {
        this.live.stop();
        if (this.selectedLeague?.id !== league.id || this.loadedLeague !== league.id) {
            this.calendar = undefined;
            this.selectedDate = '';
        }
        this.selectedLeague = league;
        this.attendanceLeague.next(league.id);
        this.connectAttendance();
        this.loadAttendance();
    }

    private connectAttendance(): void {
        const league = this.selectedLeague;
        if (!document.hidden && league && (this.playerMode || this.canManageAttendance))
            this.live.follow(league.id, () => this.queueRefresh());
    }

    get connectionStatus(): string {
        return this.attendanceError ? 'Connection Lost' : this.live.status;
    }

    queueRefresh(): void {
        this.refreshPending = true;
        if (this.refreshTimer || document.hidden) return;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            if (document.hidden || !this.refreshPending) return;
            if (this.signingIn || this.bulkBusy || this.savingSignInMode ||
                (this.attendanceRequest && !this.attendanceRequest.closed)) {
                this.queueRefresh();
                return;
            }
            this.refreshPending = false;
            this.loadAttendance(true);
        }, 250);
    }

    loadAttendance(background = false): void {
        if (this.pickupId) {
            if (!this.signingIn && !this.pickupRefreshing) {
                this.pickupFeedback = '';
                void this.loadPickupAttendance();
            }
            return;
        }
        const context = background ? backgroundPageRequest() : undefined;
        const league = this.selectedLeague;
        this.attendanceRequest?.unsubscribe();
        this.attendanceError = '';
        if (!league) return;
        this.attendanceLoading = !this.hasCurrentAttendance;
        this.attendanceRequest = (this.calendar ? of(this.calendar) : this.playerService.getLeagueAttendanceDates(league.id, context)).pipe(
            switchMap(calendar => {
                this.calendar = calendar;
                const date = this.wizardNight?.date ?? (this.routeLeagueId === league.id ? this.routeDate : null);
                this.selectedDate ||= date || calendar.dates?.find(day => day >= calendar.today) || calendar.today || '';
                return this.playerService.getLeagueAttendanceAvailability(league.id, this.selectedDate || undefined, context);
            }),
            switchMap(state => forkJoin([
                of(state),
                this.playerService.GetPlayersByLeague(league.id, context),
                this.playerService.getSignedInPlayers(league.id, state.attendanceDate, context)
            ])),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe({
            next: ([state, players, signedIn]) => {
                this.applyAvailability(state);
                this.live.updateDate(league.id, state.attendanceDate);
                this.roster = players.slice().sort((a, b) => a.firstName.localeCompare(b.firstName)
                    || a.lastName.localeCompare(b.lastName));
                this.substituteIds = new Set(players.filter(player => player.isSub).map(player => player.id));
                this.updateAttendance(signedIn ?? []);
                this.loadedLeague = league.id;
                this.attendanceLoading = false;
            },
            error: () => {
                this.attendanceError = 'Unable to load the sign-in sheet.';
                this.attendanceLoading = false;
            }
        });
    }

    private async loadPickupAttendance(): Promise<boolean> {
        if (this.pickupRefreshing) return false;
        this.pickupRefreshing = true;
        this.attendanceLoading = !this.pickupAttendance;
        this.attendanceError = '';
        try {
            const result = await firstValueFrom(this.http.get<PickupAttendance>(this.pickupSignInEndpoint)
                .pipe(takeUntilDestroyed(this.destroyRef)));
            if (this.destroyRef.destroyed) return false;
            this.applyPickupAttendance(result);
            return true;
        } catch (error) {
            if (!this.destroyRef.destroyed) {
                this.attendanceError = error.status === 401 || error.status === 404
                    ? 'This Pickup Sign In Mode is available to authorized organizers and managers.'
                    : 'Could not load Pickup attendance. Try again.';
            }
            return false;
        } finally {
            this.pickupRefreshing = false;
            this.attendanceLoading = false;
        }
    }

    private applyPickupAttendance(result: PickupAttendance): void {
        this.pickupAttendance = result;
        this.isSignInLocked = result.locked;
        this.pickupRegistrationIds.clear();
        const players = result.players.map((player, index) => {
            const id = index + 1;
            this.pickupRegistrationIds.set(id, player.id);
            return {id, firstName: player.name, lastName: '', gender: player.gender, present: player.present,
                hiddenByDefault: player.hiddenByDefault};
        });
        this.players = players.filter(player => !player.present);
        this.signedInPlayers = players.filter(player => player.present).map(player => ({
            ...player, leagueId: 0, playerId: player.id, playerSignInId: player.id, dateTime: result.localDate
        }));
        this.maleCount = this.signedInPlayers.filter(player => player.gender?.toLowerCase() === 'male').length;
        this.femaleCount = this.signedInPlayers.filter(player => player.gender?.toLowerCase() === 'female').length;
        this.searchRoster(this.search);
        if (this.route.snapshot.queryParamMap.get('scramble') === '1') this.showPickupScramble();
    }

    private async pollPickupAttendance(): Promise<void> {
        if (!this.canPollPickup) return;
        try {
            const result = await firstValueFrom(this.http.get<PickupAttendance>(this.pickupSignInEndpoint,
                {context: backgroundPageRequest()}).pipe(timeout(8000), takeUntilDestroyed(this.destroyRef)));
            if (this.canPollPickup && (result.attendanceVersion > this.pickupAttendance.attendanceVersion ||
                result.rosterVersion > this.pickupAttendance.rosterVersion))
                this.applyPickupAttendance(result);
        } catch { /* The next poll or Refresh Attendance can recover. */ }
    }

    private get canPollPickup(): boolean {
        return !!this.pickupAttendance && !document.hidden && !this.pickupDialogRef && !this.pickupScrambleRef &&
            !this.signingIn && !this.pickupRefreshing && !this.attendanceError;
    }

    private get pickupEndpoint(): string { return '/api/pickup/sessions/' + this.pickupId; }
    private get pickupSignInEndpoint(): string { return this.pickupEndpoint + '/sign-in'; }

    openPickupScramble(): void {
        if (!this.canManagePickupPlayers || this.pickupScrambleRef || this.pickupScrambleHistoryEntry) return;
        this.pickupScrambleHistoryEntry = true;
        void this.router.navigate([], {relativeTo: this.route, queryParams: {scramble: '1'}, queryParamsHandling: 'merge'})
            .then(navigated => { if (!navigated) this.pickupScrambleHistoryEntry = false; });
    }

    private showPickupScramble(): void {
        const game = this.pickupAttendance;
        if (!game || this.pickupScrambleRef || this.pickupScrambleClosing) return;
        const {seriesId, localDate, name, state, startsUtc, endsUtc, timeZone, visibility} = game;
        this.pickupScrambleSession = {id: this.pickupId, seriesId, localDate, name, state, startsUtc, endsUtc, visibility,
            owner: true, confirmed: this.signedInPlayers.length, venue: {timeZone}, canReopen: false, canDelete: false,
            registrationOpen: game.invitationOpen};
        const ref = this.dialog.open(this.pickupScrambleDialog, {width: 'min(1024px, calc(100vw - 16px))',
            maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100dvh - 16px)', autoFocus: 'first-heading',
            ariaLabelledBy: 'pickup-sign-in-scramble-title', disableClose: true, closeOnNavigation: false});
        this.pickupScrambleRef = ref;
        ref.keydownEvents().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
            if (event.key !== 'Escape') return;
            const button = document.querySelector<HTMLButtonElement>('#pickup-back-to-sign-in');
            if (button && !button.disabled) {
                event.preventDefault();
                ref.close();
            }
        });
        ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.pickupScrambleRef = undefined;
            const pushed = this.pickupScrambleHistoryEntry;
            this.pickupScrambleHistoryEntry = false;
            if (this.route.snapshot.queryParamMap.get('scramble') === '1') {
                this.pickupScrambleClosing = true;
                if (pushed) this.location.back();
                else void this.router.navigate([], {relativeTo: this.route, queryParams: {scramble: null},
                    queryParamsHandling: 'merge', replaceUrl: true});
            }
            void this.loadPickupAttendance();
        });
    }

    closePickupScramble(): void { this.pickupScrambleRef?.close(); }

    async changePickupAttendance(change: {playerId?: string; present?: boolean; checkedInOnly?: boolean}): Promise<void> {
        const state = this.pickupAttendance;
        if (!state || state.locked || this.signingIn || this.pickupRefreshing || this.attendanceError) return;
        this.signingIn = true;
        this.pickupFeedback = '';
        try {
            await firstValueFrom(this.http.put(this.pickupSignInEndpoint, {...change, version: state.attendanceVersion})
                .pipe(takeUntilDestroyed(this.destroyRef)));
            if (await this.loadPickupAttendance())
                this.pickupFeedback = 'Attendance saved.';
        } catch (error) {
            if (this.destroyRef.destroyed) return;
            if (error.status === 409 || error.status === 404) await this.loadPickupAttendance();
            this.pickupFeedback = error.error?.message || 'Could not save Pickup attendance. Try again.';
        } finally {
            this.signingIn = false;
        }
    }

    get canManagePickupPlayers(): boolean {
        return !!this.pickupAttendance && !this.isSignInLocked && !this.attendanceError &&
            !this.signingIn && !this.pickupRefreshing;
    }

    openPickupPlayerDialog(kind: 'existing' | 'profile' | 'guest' | 'requests', event: Event): void {
        if (!this.canManagePickupPlayers || this.pickupDialogRef) return;
        const opener = event.currentTarget as HTMLElement;
        const config = {maxWidth: 'calc(100vw - 1rem)', maxHeight: 'calc(100dvh - 1rem)', restoreFocus: false};
        this.pickupEntryError = '';
        this.pickupPendingGuest = undefined;
        if (kind === 'existing') {
            const pickup: PickupPlayerBrowser = {
                load: () => this.http.get<{players: PickupBrowserPlayer[]}>(this.pickupEndpoint + '/player-options?rosterOnly=true'),
                selection: {
                    save: playerIds => this.savePickupPlayers('/sign-in/players',
                        {playerIds, version: this.pickupAttendance.attendanceVersion}),
                    approve: async (id, keepOpen) => {
                        await this.savePickupPlayers('/registrations/' + id, {approve: true});
                        if (keepOpen) await this.loadPickupAttendance();
                    }
                }
            };
            this.pickupDialogRef = this.dialog.open(ExistingPlayerBrowserComponent, {...config, width: '44rem',
                height: 'min(38rem, calc(100dvh - 1rem))', autoFocus: 'dialog',
                data: {leagueName: this.pickupAttendance.name, pickup}});
        } else if (kind === 'requests') {
            this.pickupDialogRef = this.dialog.open(this.pickupRequestsDialog, {...config, width: '30rem'});
        } else {
            this.pickupEntryKind = kind;
            this.pickupGuest = '';
            this.pickupProfile = {firstName: '', lastName: '', gender: ''};
            this.pickupProfileRequestId = kind === 'profile' ? crypto.randomUUID() : '';
            this.clearPickupProfileMatches();
            this.pickupDialogRef = this.dialog.open(this.pickupEntryDialog, {...config,
                width: kind === 'profile' ? '33rem' : '26rem', autoFocus: 'input'});
        }
        this.pickupDialogRef.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(async saved => {
            this.pickupDialogRef = undefined;
            if (saved === true && await this.loadPickupAttendance()) this.pickupFeedback = 'Playing roster updated.';
            if (this.destroyRef.destroyed) return;
            afterNextRender(() => {
                const target = opener.isConnected && !opener.matches(':disabled')
                    ? opener : document.querySelector<HTMLButtonElement>('.pickup-sign-in-actions button');
                target?.focus({preventScroll: true});
            }, {injector: this.injector});
        });
    }

    private async savePickupPlayers(path: string, data: object): Promise<unknown> {
        try {
            return await firstValueFrom(this.http.post(this.pickupEndpoint + path, data)
                .pipe(timeout(20000), takeUntilDestroyed(this.destroyRef)));
        } catch (error) {
            if (error.error?.refreshAttendance) await this.loadPickupAttendance();
            throw error;
        }
    }

    clearPickupProfileMatches(): void {
        this.pickupProfileMatches = [];
        this.pickupProfileChoice = null;
        this.pickupPendingGuest = undefined;
        this.pickupEntryError = '';
    }

    get pickupEntryValid(): boolean {
        if (this.pickupEntryKind === 'guest') return !!this.pickupGuest.trim();
        if (typeof this.pickupProfileChoice === 'number') return true;
        return !!(this.pickupProfile.firstName.trim() && this.pickupProfile.lastName.trim() && this.pickupProfile.gender &&
            (!this.pickupProfileMatches.length || this.pickupProfileChoice === 'separate'));
    }

    async submitPickupEntry(): Promise<void> {
        if (!this.pickupEntryValid) return;
        const version = this.pickupAttendance.attendanceVersion;
        if (this.pickupEntryKind === 'guest') {
            await this.submitPickupDialog('/players', {guestName: this.pickupGuest.trim(), attendanceVersion: version});
        } else if (typeof this.pickupProfileChoice === 'number') {
            await this.submitPickupDialog('/sign-in/players', {playerIds: [this.pickupProfileChoice], version});
        } else {
            await this.submitPickupDialog('/sign-in/profile', {...this.pickupProfile, version,
                requestId: this.pickupProfileRequestId, reviewedMatches: this.pickupProfileMatches.map(player => player.id)});
        }
    }

    async decidePickupRequest(id: string, approve: boolean, keepOpen = false): Promise<void> {
        await this.submitPickupDialog('/registrations/' + id, {approve}, keepOpen);
    }

    reviewPickupRequest(requestId: string): void {
        if (this.pickupReviewRef || this.pickupEntryBusy || !this.pickupId) return;
        const ref = this.dialog.open(PickupRequestReviewComponent, {...pickupRequestReviewOptions,
            data: {sessionId: this.pickupId, requestId}});
        this.pickupReviewRef = ref;
        ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(async result => {
            this.pickupReviewRef = undefined;
            if (!await this.loadPickupAttendance()) return;
            if (result?.message) this.pickupFeedback = result.message;
            if (!this.pickupAttendance.requests.length) this.pickupDialogRef?.close();
        });
    }

    private async submitPickupDialog(path: string, data: object, keepOpen = false): Promise<void> {
        const ref = this.pickupDialogRef;
        if (!ref || this.pickupEntryBusy) return;
        this.pickupEntryBusy = ref.disableClose = true;
        this.pickupEntryError = '';
        this.pickupPendingGuest = undefined;
        try {
            await this.savePickupPlayers(path, data);
            if (keepOpen) await this.loadPickupAttendance();
            else ref.close(true);
        } catch (error) {
            if (error.error?.matches) {
                this.pickupProfileMatches = error.error.matches;
                this.pickupProfileChoice = null;
            }
            this.pickupPendingGuest = error.error?.pendingGuest;
            this.pickupEntryError = error.error?.message || 'Could not save the player. Try again.';
        } finally {
            this.pickupEntryBusy = ref.disableClose = false;
        }
    }

    setPickupGender(gender: string): void {
        this.pickupGender = gender;
        this.rosterPage = 1;
        this.searchRoster(this.search);
    }

    private matchesPickupGender(gender: string | null): boolean {
        const value = gender?.toLowerCase();
        return !this.pickupId || !this.pickupGender || value === this.pickupGender ||
            (this.pickupGender === 'other' && value !== 'male' && value !== 'female');
    }

    get hasCurrentAttendance(): boolean {
        if (this.pickupId) return !!this.pickupAttendance;
        return this.selectedLeague?.id === this.loadedLeague &&
            this.availability?.attendanceDate === (this.selectedDate || this.availability?.attendanceDate);
    }

    private updateAttendance(records: PlayerSignInResult[]): void {
        const signedIn = new Map<number, PlayerSignInResult>();
        for (const record of records) signedIn.set(record.playerId, record);
        this.playerSignIn = records.slice().sort((a, b) => a.firstName.localeCompare(b.firstName)
            || a.lastName.localeCompare(b.lastName));
        this.signedInPlayers = this.playerSignIn.filter(record => signedIn.get(record.playerId) === record);
        this.players = this.roster.filter(player => !signedIn.has(player.id));
        this.applyFilter(this.availableSearch);
        this.searchRoster(this.search);
        this.updatePlayerSignInStatus();
        this.updateGenderCounts();
    }

    updateGenderCounts(): void {
        const rosterIds = new Set(this.roster.map(player => player.id));
        const signedInPlayers = this.playerMode ? this.signedInPlayers
            : this.signedInPlayers.filter(record => rosterIds.has(record.playerId));
        this.maleCount = signedInPlayers.filter(player => player.gender === 'Male').length;
        this.femaleCount = signedInPlayers.filter(player => player.gender === 'Female').length;
    }

    private updatePlayerSignInStatus(): void {
        if (this.userRole === 'Player' && this.currentPlayerId) {
            // Check if the current player is in the signed-in list
            this.isPlayerSignedIn = this.playerSignIn.some(
                (player) => player.playerId === this.currentPlayerId
            );
        }
    }

    signInPlayer(player: any, isFromButton: boolean = false): void {
        if (!this.selectedLeague) {
            this.openDialog('Please select a league before signing in players.');
            return;
        }

        if (!this.hasCurrentAttendance) return;
        const attendanceDate = this.availability.attendanceDate;
        const now = new Date();
        const playerSignIn: PlayerSignIn = {
            playerSignInId: 0,
            dateTime: now, // Extract the local date part
            playerId: player.id,
            leagueId: this.selectedLeague.id
        };

        if (isFromButton) {
            this.executePlayerSignIn(playerSignIn, player, attendanceDate);
        } else {
            this.openConfirmationDialog(
                `Sign in ${player.firstName} ${player.lastName}?`,
                () => this.executePlayerSignIn(playerSignIn, player, attendanceDate)
            );
        }
    }

    private executePlayerSignIn(playerSignIn: PlayerSignIn, player: any, attendanceDate: string): void {
        if (this.signingIn || this.bulkBusy || this.isSignInLocked || attendanceDate !== this.availability?.attendanceDate) return;
        this.signingIn = true;
        this.attendanceRequest?.unsubscribe();
        this.playerService.signInPlayer(playerSignIn, attendanceDate).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(
            (result: PlayerSignInResult) => {
                this.signingIn = false;
                if (this.selectedLeague?.id !== result.leagueId) return;
                this.updateAttendance([...this.playerSignIn, result]);
                if (this.playerMode) {
                    this.notifications.success(`${player.firstName} ${player.lastName} has been signed in.`);
                } else {
                    this.signInNotice?.dismiss();
                    this.signInNotice = this.snackBar.open(`${player.firstName} ${player.lastName} has been signed in.`, 'OK', {
                        duration: 3000, panelClass: ['custom-snackbar'], horizontalPosition: 'center'
                    });
                }
            },
            (error) => {
                this.signingIn = false;
                console.error('Error signing in player:', error);
                if (error.status === 423) {
                    this.isSignInLocked = true;
                    this.loadAttendance();
                    this.openDialog('Sign-in is currently locked for this league.');
                } else if (error.status === 409) {
                    this.openDialog('This player is already signed in for today.');
                    this.loadAttendance();
                } else if (error.status === 400) {
                    this.openDialog('This player is not assigned to the selected league.');
                } else {
                    this.openDialog('Unable to sign in this player. Please try again.');
                }
            }
        );
    }

    get rosterCount(): number { return this.roster.length; }
    get eligibleSignedInCount(): number { return this.roster.length - this.players.length; }

    get filteredSignedIn(): PlayerSignInResult[] {
        const terms = this.signedInSearch.trim().toLocaleLowerCase().split(/\s+/);
        return this.signedInPlayers.filter(player => {
            const name = `${player.firstName} ${player.lastName}`.toLocaleLowerCase();
            return this.matchesPickupGender(player.gender) && terms.every(term => name.includes(term));
        });
    }

    reviewBulk(operation: 'sign-in' | 'remove'): void {
        const leagueId = this.selectedLeague?.id;
        if (!leagueId || !this.canManageAttendance || this.bulkBusy || this.signingIn) return;
        this.bulkBusy = true;
        this.http.get<BulkAttendancePreview>(`/api/LeagueAttendance/${leagueId}/bulk?date=${encodeURIComponent(this.availability.attendanceDate)}`)
            .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
                next: preview => {
                    this.bulkBusy = false;
                    if (this.selectedLeague?.id !== leagueId) return;
                    this.bulkOperation = operation;
                    this.bulkPreview = preview;
                    this.bulkText = '';
                    this.bulkError = '';
                    this.bulkDialogRef = this.dialog.open(this.bulkDialog, {
                        data: leagueId, width: '32rem', autoFocus: 'first-header', disableClose: true
                    });
                },
                error: () => {
                    this.bulkBusy = false;
                    this.notifications.error('Could not load current attendance. Try again.');
                }
            });
    }

    confirmBulk(leagueId: number): void {
        if (this.bulkBusy || leagueId !== this.selectedLeague?.id || this.bulkError || this.bulkPreview.date !== this.availability?.attendanceDate) return;
        this.bulkBusy = true;
        this.attendanceRequest?.unsubscribe();
        this.http.post<{ affected: number }>(`/api/LeagueAttendance/${leagueId}/bulk?date=${encodeURIComponent(this.availability.attendanceDate)}`, {
            operation: this.bulkOperation, version: this.bulkPreview.version, text: this.bulkText
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: result => {
                this.bulkBusy = false;
                this.bulkDialogRef.close();
                this.loadAttendance();
                this.notifications.success(this.bulkOperation === 'remove'
                    ? `Removed ${result.affected} sign-ins.` : `Signed in ${result.affected} players.`);
            },
            error: error => {
                this.bulkBusy = false;
                this.bulkError = error.error?.message || 'Could not update attendance. Try again.';
                this.loadAttendance();
            }
        });
    }

    searchRoster(value: string): void {
        if (value !== this.search) this.rosterPage = 1;
        this.search = value;
        const query = value.trim().toLocaleLowerCase();
        const terms = query.split(/\s+/);
        this.visibleRoster = this.players.filter(player => {
            const name = `${player.firstName} ${player.lastName}`.toLocaleLowerCase();
            return (!this.pickupId || query || !player.hiddenByDefault) &&
                this.matchesPickupGender(player.gender) && terms.every(term => name.includes(term));
        });
        this.fitRoster();
    }

    @ViewChild('rosterSpace') set rosterSpace(ref: ElementRef<HTMLElement> | undefined) {
        this.resizeObserver?.disconnect();
        this.rosterSize = ref?.nativeElement;
        if (!this.rosterSize) return;
        this.resizeObserver = new ResizeObserver(() => this.zone.run(() => this.fitRoster()));
        this.resizeObserver.observe(this.rosterSize);
    }

    get rosterPages(): number { return Math.max(1, Math.ceil(this.visibleRoster.length / this.rosterPageSize)); }
    get pageRoster(): Player[] {
        const start = (this.rosterPage - 1) * this.rosterPageSize;
        return this.visibleRoster.slice(start, start + this.rosterPageSize);
    }

    private fitRoster(): void {
        const area = this.rosterSize;
        if (!area || !area.clientWidth || !area.clientHeight) return;
        const width = area.clientWidth;
        const height = area.clientHeight;
        const count = this.visibleRoster.length;
        const gap = 6;
        const minWidth = 106;
        const maxColumns = Math.max(1, Math.min(count, Math.floor((width + gap) / (minWidth + gap))));
        const ideal = Math.max(1, Math.ceil(Math.sqrt(Math.ceil(count / 10) * 10 * width / (2.4 * height))));
        const fontFamily = getComputedStyle(area).fontFamily;
        const names = this.visibleRoster.map(player => (player.firstName + ' ' + player.lastName).trim().split(/\s+/));
        let best = { columns: 1, count: 0, height: 48, width: Math.min(230, width) };
        for (let columns = 1; columns <= maxColumns; columns++) {
            const tileWidth = Math.min(230, (width - gap * (columns - 1)) / columns);
            // Size the grid at a readable baseline before growing the text in each tile.
            const row = Math.max(48, ...names.map(name => this.nameHeight(name, tileWidth, 16, fontFamily)));
            const fit = (room: number) => Math.max(1, Math.floor((room + gap) / (row + gap)));
            const allFit = count <= columns * fit(height);
            const room = allFit ? height : height - 42;
            const capacity = Math.min(count, columns * fit(room));
            if (capacity < best.count || (capacity === best.count &&
                Math.abs(columns - ideal) >= Math.abs(best.columns - ideal))) continue;
            const rows = Math.max(1, Math.ceil(capacity / columns));
            best = { columns, count: capacity, width: tileWidth,
                height: Math.max(row, Math.min(96, Math.floor((room - gap * (rows - 1)) / rows))) };
        }
        this.rosterColumns = best.columns;
        this.rosterPageSize = Math.max(1, best.count);
        this.rosterTileHeight = best.height;
        this.rosterFont = Math.max(14, Math.min(26, Math.round(Math.min(best.width * .112, best.height * .27))));
        const overrides = new Map<number, number>();
        names.forEach((name, index) => {
            let font = this.rosterFont;
            while (font > 16 && this.nameHeight(name, best.width, font, fontFamily) > best.height) font--;
            if (font !== this.rosterFont) overrides.set(this.visibleRoster[index].id, font);
        });
        if (this.pickupNameMeasure) this.fitPickupNames(names, overrides, best.width, best.height);
        this.rosterNameFonts = overrides;
        this.rosterPage = Math.min(this.rosterPage, this.rosterPages);
    }

    private fitPickupNames(names: string[][], overrides: Map<number, number>, width: number, height: number): void {
        const probe = this.pickupNameMeasure.nativeElement;
        probe.style.width = Math.max(1, Math.floor(width - 14)) + 'px';
        // Browser wrapping can use break points inside a name that the canvas estimate cannot see.
        const samples = names.map((words, index) => {
            const id = this.visibleRoster[index].id;
            const font = overrides.get(id) ?? this.rosterFont;
            const label = document.createElement('div');
            label.textContent = words.join(' ');
            label.style.fontSize = font + 'px';
            return {id, label, font};
        });
        probe.replaceChildren(...samples.map(sample => sample.label));
        let overflowing = samples;
        while (overflowing.length) {
            overflowing = overflowing.filter(sample => sample.font > 14 && sample.label.getBoundingClientRect().height > height - 14);
            for (const sample of overflowing) {
                sample.font--;
                sample.label.style.fontSize = sample.font + 'px';
                overrides.set(sample.id, sample.font);
            }
        }
        probe.replaceChildren();
    }

    private nameHeight(words: string[], width: number, font: number, fontFamily: string): number {
        if (!this.canvas) return 48;
        this.canvas.font = `650 ${font}px ${fontFamily}`;
        const usable = Math.max(1, width - 14);
        const space = this.canvas.measureText(' ').width;
        let lines = 1;
        let used = 0;
        for (const word of words) {
            const size = this.canvas.measureText(word).width;
            if (used && used + space + size > usable) { lines++; used = 0; }
            if (used) used += space;
            lines += Math.max(0, Math.ceil(size / usable) - 1);
            used += size > usable ? size % usable || usable : size;
        }
        return Math.ceil(lines * font * 1.15 + 14);
    }

    canSignInFromTile(player: Player): boolean {
        if (this.pickupId) return !!this.pickupAttendance && !this.isSignInLocked && !this.attendanceError && !this.signingIn && !this.pickupRefreshing;
        return this.playerIdentityReady && !this.isSignInLocked && !this.attendanceError && !this.signingIn
            && (this.userRole !== 'Player' || player.id === this.playerId);
    }

    async enterFullscreen(): Promise<void> {
        try { await document.documentElement.requestFullscreen(); }
        catch { this.notifications.error('Fullscreen is unavailable in this browser.'); }
    }

    async exitPlayerMode(): Promise<void> {
        if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
        if (this.pickupId) {
            await this.router.navigate(['/pickup', this.pickupId], {queryParams: {tab: 'Players'}, replaceUrl: true});
            return;
        }
        const leagueId = Number(this.route.snapshot.queryParamMap.get('leagueId'));
        const pairsReturn = this.route.snapshot.queryParamMap.get('pairsReturn');
        if (['workspace','management'].includes(pairsReturn) && this.routeDate && leagueId > 0) {
            await this.router.navigate(['/rotating-pairs', leagueId, pairsReturn], {queryParams:{date:this.routeDate, tab:'Participants'}});
            return;
        }
        const date = this.route.snapshot.queryParamMap.get('wizardDate');
        if (Number.isSafeInteger(leagueId) && leagueId > 0 && leagueId === this.selectedLeague?.id &&
            date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
            await this.router.navigate(['/king-queen', leagueId, 'wizard'], {queryParams: {date, attendance: '1'}, replaceUrl: true});
            return;
        }
        await this.router.navigate(['/sign-in'], { queryParams: this.routeDate && this.routeDate !== this.calendar?.today ? {leagueId: this.selectedLeague?.id, date: this.routeDate} : this.isLoggedIn ? {} : { leagueId: this.selectedLeague?.id } });
    }

    openDialog(message: string): void {
        this.dialogRef = this.dialog.open(this.confirmationDialog, {
            width: '400px',
            data: { message: message, confirm: false },
            panelClass: 'custom-dialog'
        });

        this.dialogRef.afterClosed().subscribe(result => {
            // Optional: Handle post-dialog actions here if needed
        });
    }

    openConfirmationDialog(message: string, confirmCallback: () => void): void {
        this.dialogRef = this.dialog.open(this.confirmationDialog, {
            width: '400px',
            data: { message: message, confirm: true },
            panelClass: 'custom-dialog'
        });

        this.dialogRef.afterClosed().subscribe(result => {
            if (result === 'confirm') {
                confirmCallback();
            }
        });
    }

    onConfirm(): void {
        this.dialogRef.close('confirm');
    }

    onCancel(): void {
        this.dialogRef.close('cancel');
    }

    toggleAddPlayerForm() {
        this.showAddPlayerForm = !this.showAddPlayerForm;
    }

    addNewSignInPlayer() {
        const newPlayer = {
            id: 0,
            firstName: this.PlayerForm.value.firstName,
            lastName: this.PlayerForm.value.lastName,
            isMale: this.PlayerForm.value.isMale === 'Male',
            gender: this.PlayerForm.value.isMale,
            leagueId: this.selectedLeague ? this.selectedLeague.id : 0,

            isSub: false
        };
        
        // API call to add player
        this.playerService.AddPlayer(newPlayer, this.selectedLeague.leagueName).subscribe(
            () => this.loadAttendance(),
            (error) => console.error(error)
        );
    }
}
