import { googleStatus, loginDestination, pickupDestination } from '../google-auth/google-status';
import { inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { backgroundPageRequest, PageReadiness } from '../page-readiness';
import { isActiveLandingEvent } from '../event-selection';
import { setPickupSignupIntent } from '../pickup-signup-intent';
import { ProfileMatch } from '../data-models/profile-match';
import { Component, OnInit, DestroyRef, ViewChild, TemplateRef, ChangeDetectionStrategy } from '@angular/core';
import { LeagueService } from '../services/league.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LoginService } from '../services/login.service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';

import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBarConfig, MatSnackBar } from '@angular/material/snack-bar';
import { Router, ActivatedRoute, NavigationStart } from '@angular/router';
import { AuthService } from '../auth.service';
import { ForgotPasswordDialogComponent } from '../forgot-password-dialog/forgot-password-dialog.component';
import { AbstractControl, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { catchError, combineLatest, filter, firstValueFrom, forkJoin, map, Observable, of, Subscription, takeUntil, timeout } from 'rxjs';
import { Player } from '../data-models/player.model';
import { PlayerService } from '../services/player.service';
import { LeagueFormat } from '../data-models/league-format';
@Component({
    selector: 'app-home',
    templateUrl: './home.component.html',
    styleUrls: ['./home.component.less'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class HomeComponent implements OnInit {
    readonly rotatingFormat = LeagueFormat.RotatingPairs;
    readonly ladderFormat = LeagueFormat.IndividualLadder;
    @ViewChild('claimProfileDialog', { static: true }) claimProfileDialog: TemplateRef<unknown>;
    loginEmail: string = '';
    loginPassword: string = '';
    loginError = '';
    googleMessage = '';
    googleLinkRequired = false;
    pickupReturn = '';
    signInReturn = '';
    googleReturn = '/';
    loginPending = false;
    landingPending = false;
    landingError = '';
    registerEmail: string = '';
    registerPassword: string = '';
    confirmPassword: string = '';
    registerFirstName: string = '';
    registerLastName: string = '';
    showRegistrationForm: boolean = false;
    showLoginForm: boolean = false;
    userId: number;
    authenticationChecked = false;
    isLoggedIn: boolean = false;
    registerForm: UntypedFormGroup; 
    dialogRef: MatDialogRef<ForgotPasswordDialogComponent>; 
    readonly claimViewportLimit = signal<string | null>(null);
    private readonly http = inject(HttpClient);
    private readonly page = inject(PageReadiness);
    private googleLandingHandled = false;
    private landingAttempt = 0;
    private claimDialogRef: MatDialogRef<unknown>;
    private claimSearch: Subscription;
    private claimSearchTimer: ReturnType<typeof setTimeout>;
    searchTerm = '';
    claimResults: ProfileMatch[] = [];
    claimedProfiles: ProfileMatch[] = [];
    recoveryProfile: ProfileMatch | null = null;
    selectedPlayer: ProfileMatch;
    claimStep: 'search' | 'create' | 'recover' = 'search';
    claimedExactMatch = false;
    searchLoading = false;
    claimError = '';
    claimPending = false;
    registrationPending = false;
    isEmailValid: boolean = true;

    readonly attendanceLink = this.route.fragment.pipe(map(fragment => fragment === 'attendance'));
    readonly attendancePlayer = this.loginService.getUsersPlayer().pipe(
        map(player => player?.playerId), catchError(() => of(undefined))
    );

    readonly eventContext = combineLatest([
        this.route.queryParamMap, this.leagues.authorizedLeagues$, this.leagues.selectedLeague$
    ]).pipe(map(([params, events, selected]) => {
        if (params.get('context') === 'pickup')
            return {kind: 'pickup', sessionId: params.get('pickupSession') ?? undefined};
        if (events === null) return {kind: 'loading'};
        const requested = Number(params.get('leagueId'));
        const event = events.find(item => item.id === (requested || selected.leagueId));
        if (event?.eventTypeId === 2) return {kind: 'tournament', event};
        if (event?.eventTypeId === 3) return {kind: 'pickup'};
        if (requested && !event) return {kind: 'unavailable'};
        if (requested && requested !== selected.leagueId) return {kind: 'loading'};
        return {kind: 'league', event};
    }));

    constructor(private loginService: LoginService, public playerService: PlayerService, private snackBar: MatSnackBar, private dialog: MatDialog, private router: Router, private authService: AuthService, private route: ActivatedRoute,private fb: UntypedFormBuilder, private destroyRef: DestroyRef, private leagues: LeagueService) {
        destroyRef.onDestroy(() => {
            if (this.landingPending || this.landingError) this.leagues.endLoginSelection();
            this.cancelClaimSearch(); this.claimDialogRef?.close();
        });
        this.route.queryParams.pipe(takeUntilDestroyed(destroyRef)).subscribe((queryParams) => {
            const leagueId = Number(queryParams.leagueId);
            if (Number.isSafeInteger(leagueId) && leagueId > 0) {
                this.landingError = '';
                this.leagues.selectNavigationLeague(leagueId).pipe(takeUntilDestroyed(destroyRef)).subscribe();
            }
            if (queryParams.context === 'pickup') this.landingError = '';
            this.pickupReturn = pickupDestination(queryParams.returnTo ?? null);
            this.signInReturn = queryParams.returnTo === '/' ? '' : loginDestination(queryParams.returnTo ?? null);
            const {toggleLoginForm, returnTo, google, signedIn, ...destinationParams} = queryParams;
            this.googleReturn = this.signInReturn || (this.hasExplicitHomeContext()
                ? this.router.serializeUrl(this.router.createUrlTree(['/'], {
                    queryParams: destinationParams, fragment: this.route.snapshot.fragment ?? undefined
                })) : '/');
            this.googleLinkRequired = queryParams.google === 'existing-account';
            this.googleMessage = googleStatus(queryParams.google ?? null);
            if (this.pickupReturn && queryParams.toggleRegistrationForm === 'true') {
                this.toggleRegistrationForm();
            } else if (queryParams.toggleLoginForm === 'true' || this.googleMessage || this.googleLinkRequired) {
                this.toggleLoginForm();
            }
        });
    }

    validateEmail(): void {
        const emailPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        this.isEmailValid = emailPattern.test(this.loginEmail);
    }

    ngOnInit() {
        this.registerForm = this.fb.group({
            registerEmail: ['', [Validators.required, Validators.email]],
            registerPassword: ['', Validators.required],
            confirmPassword: ['', Validators.required],
            registerFirstName: ['', Validators.required],
            registerLastName: ['', Validators.required]
        }, {
            validator: this.passwordMatchValidator // Add custom validation function
        });
        this.authService.authenticationState$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((state) => {
            this.authenticationChecked = state !== null;
            this.isLoggedIn = state === true;
            if (state === true && !this.googleLandingHandled && this.route.snapshot.queryParamMap.get('signedIn') === 'google') {
                this.googleLandingHandled = true;
                const needsSelection = !this.signInReturn && !this.hasExplicitHomeContext();
                if (needsSelection) this.beginLandingSelection();
                void this.router.navigate([], {relativeTo: this.route, queryParams: {signedIn: null},
                    queryParamsHandling: 'merge', replaceUrl: true}).then(navigated => {
                    if (navigated && needsSelection && !this.destroyRef.destroyed) this.routeAfterLogin();
                });
            }
        });
    }

    passwordMatchValidator(control: AbstractControl): { [key: string]: boolean } | null {
        const password = control.get('registerPassword').value;
        const confirmPassword = control.get('confirmPassword').value;

        if (password !== confirmPassword) {
            return { 'passwordMismatch': true };
        }

        return null;
    }

    logout() {
        this.authService.setLoggedIn(false);
    }

    openForgotPasswordDialog(): void {
        this.dialogRef = this.dialog.open(ForgotPasswordDialogComponent, {
            width: '300px',
        });

        this.dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                // User clicked "Submit" in the dialog
                // Pass the entered email to the forgotPassword method
            }
        });
    }



    showNotification(message: string): void {
        this.snackBar.open(message, 'Close', {
            duration: 5000, // Adjust the duration as needed
            panelClass: ['custom-snackbar']
        });
    }

    login() {
        if (this.loginPending || !this.isEmailValid || !this.loginEmail || !this.loginPassword) return;
        this.loginError = '';
        this.loginPending = true;
        const pickupReturn = this.pickupReturn;
        const destination = this.signInReturn;
        const googleLinkRequired = this.googleLinkRequired;
        this.loginService.login(this.loginEmail, this.loginPassword).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(
            () => {
                this.loginPending = false;
                const needsSelection = !destination && !googleLinkRequired && !this.hasExplicitHomeContext();
                if (needsSelection) this.beginLandingSelection();
                this.authService.setLoggedIn(true);
                if (googleLinkRequired) {
                    void this.router.navigate(['/connected-accounts'], {
                        queryParams: pickupReturn ? {returnTo: pickupReturn} : {},
                        replaceUrl: true
                    });
                    return;
                }
                if (destination) {
                    void this.router.navigateByUrl(destination, {replaceUrl: true});
                    return;
                }

                if (needsSelection) this.routeAfterLogin();
            },
            (error) => {
                this.loginPending = false;
                this.loginError = error.status === 429
                    ? 'Too many attempts. Please try again in 15 minutes.'
                    : error.status === 400 || error.status === 401
                        ? 'Invalid email or password.'
                        : 'Unable to sign in. Please try again.';
            }
        );
    }




    private hasExplicitHomeContext(): boolean {
        const params = this.route.snapshot.queryParamMap;
        return params.get('context') === 'pickup' || Number(params.get('leagueId')) > 0 || this.route.snapshot.fragment === 'attendance';
    }

    private beginLandingSelection(): void {
        this.landingAttempt++;
        this.landingError = '';
        this.landingPending = true;
        this.leagues.beginLoginSelection();
    }

    retryLandingSelection(): void {
        if (!this.isLoggedIn || this.landingPending) return;
        this.beginLandingSelection();
        this.routeAfterLogin();
    }

    private routeAfterLogin(): void {
        const attempt = this.landingAttempt;
        const current = this.leagues.loginSelectionIsCurrent();
        const preferred = this.leagues.preferredLeagueId;
        const leaving = this.router.events.pipe(filter(event => event instanceof NavigationStart));
        const request = <T>(source: Observable<T>) => firstValueFrom(source.pipe(
            timeout(20000), takeUntil(leaving), takeUntilDestroyed(this.destroyRef)), {defaultValue: null});
        void this.page.rebuild(async () => {
            try {
                const result = await request(forkJoin({
                    selection: this.loginService.getLeagueAfterSignIn(preferred),
                    role: this.loginService.getUsersRole(), events: this.leagues.getLeagues()
                }));
                if (!result || !current()) return;
                const {selection, role, events} = result;
                if (selection.leagueId !== null) {
                    if (!events.some(event => event.id === selection.leagueId && event.eventTypeId === 1 && event.isActive))
                        throw new Error('The selected league is unavailable.');
                    this.leagues.setSelectedLeague(selection.leagueId);
                    return;
                }
                if (role.role === 'Admin' || role.role === 'Manager') {
                    this.leagues.endLoginSelection();
                    this.leagues.restoreLeagues(events);
                    void this.router.navigateByUrl('/scrambler', {replaceUrl: true});
                    return;
                }
                const tournaments = events.filter(event => event.eventTypeId === 2 && isActiveLandingEvent(event, new Date()))
                    .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
                for (const event of tournaments) {
                    const summary = await request(this.http.get<{status?: string}>('/api/tournaments/' + event.id + '/home',
                        {context: backgroundPageRequest()}));
                    if (!summary || !current()) return;
                    if (summary.status !== 'Completed' && summary.status !== 'Ended') {
                        this.leagues.setSelectedLeague(event.id);
                        return;
                    }
                }
                const catalog = await request(this.http.get<string[]>('/api/pickup/catalog', {context: backgroundPageRequest()}));
                if (current() && Array.isArray(catalog) && catalog.length)
                    void this.router.navigateByUrl('/pickup', {replaceUrl: true});
            } catch {
                if (current()) this.landingError = 'Unable to load your upcoming league schedule. Please try again.';
            } finally {
                if (attempt === this.landingAttempt) {
                    if (!this.landingError) this.leagues.endLoginSelection();
                    this.landingPending = false;
                }
            }
        });
    }

    toggleRegistrationForm() {
        this.showRegistrationForm = true;
        this.showLoginForm = false;
    }

    toggleLoginForm() {
        this.loginError = '';
        this.showLoginForm = true;
        this.showRegistrationForm =false;
    }

    register() {
        if (this.registrationPending || this.claimDialogRef) return;
        if (this.registerForm.invalid) {
            // Form is invalid, show an error message and mark invalid fields as touched
            this.showSnackBar('Please fill in all required fields and make sure the email is valid.', true);
            this.markFormGroupTouched(this.registerForm);
            return;
        }

        const password = this.registerForm.get('registerPassword').value;
        const confirmPassword = this.registerForm.get('confirmPassword').value;

        if (password !== confirmPassword) {
            // Password and confirm password do not match, show an error message
            this.showSnackBar('Passwords do not match. Please make sure they match.', true);
            return;
        }

        // If the control reaches here, the form is valid, and passwords match
        // Proceed with registration
        this.registrationPending = true;
        const pickupReturn = this.pickupReturn;
        this.loginService.register(
            this.registerForm.get('registerEmail').value,
            password,
            this.registerForm.get('registerFirstName').value,
            this.registerForm.get('registerLastName').value
        ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(
            (response) => {
                // After a successful registration, show the snackbar.
                this.registrationPending = false;
                if (pickupReturn) {
                    this.authService.setLoggedIn(true);
                    void this.router.navigateByUrl(pickupReturn, {replaceUrl: true});
                    return;
                }
                this.userId = response.userId;
                this.showLoginForm = true;
                this.showRegistrationForm = false;

                this.openClaimModal(true);
            },
            (error) => {
                // Handle registration error
                this.registrationPending = false;
                this.showSnackBar('Unable to register. Check your details or use Forgot Password.', true); // Show fail message
            }
        );
    }

    markFormGroupTouched(formGroup: UntypedFormGroup) {
        Object.values(formGroup.controls).forEach(control => {
            control.markAsTouched();
            if (control instanceof UntypedFormGroup) {
                this.markFormGroupTouched(control);
            }
        });
    }


    addPlayerForm = this.fb.group({
        firstName: ['', [Validators.required, Validators.maxLength(100)]],
        lastName: ['', [Validators.required, Validators.maxLength(100)]],
        gender: ['', Validators.required]
    });

    openClaimModal(onboarding = false): void {
        if (this.claimDialogRef) return;
        const first = onboarding ? this.registerForm.get('registerFirstName').value : '';
        const last = onboarding ? this.registerForm.get('registerLastName').value : '';
        this.searchTerm = (first + ' ' + last).trim();
        this.addPlayerForm.reset({ firstName: first, lastName: last, gender: '' });
        this.claimStep = 'search';
        this.recoveryProfile = null;
        this.selectedPlayer = null;
        const ref = this.dialog.open(this.claimProfileDialog, { width: '470px', maxWidth: '94vw', restoreFocus: true });
        this.claimDialogRef = ref;
        const viewport = window.visualViewport;
        const resize = () => {
            const reduced = viewport && viewport.height < window.innerHeight - 60;
            this.claimViewportLimit.set(reduced ? Math.floor(viewport.height * .92) + 'px' : null);
            ref.updatePosition(reduced ? { top: Math.round(viewport.offsetTop + viewport.height * .04) + 'px' } : {});
        };
        viewport?.addEventListener('resize', resize);
        viewport?.addEventListener('scroll', resize);
        resize();
        ref.afterClosed().subscribe(() => {
            viewport?.removeEventListener('resize', resize);
            viewport?.removeEventListener('scroll', resize);
            this.cancelClaimSearch();
            this.claimDialogRef = null;
            if (onboarding) {
                this.userId = undefined;
                this.loginService.logout().subscribe({
                    next: () => this.authService.setLoggedIn(false),
                    error: () => this.showSnackBar('Sign out before signing in to a different account.', true)
                });
            }
        });
        this.loadClaimResults();
    }

    private cancelClaimSearch(): void {
        clearTimeout(this.claimSearchTimer);
        this.claimSearch?.unsubscribe();
    }

    queueClaimSearch(search: string): void {
        this.searchTerm = search;
        this.cancelClaimSearch();
        this.selectedPlayer = null;
        this.claimResults = [];
        this.claimedExactMatch = false;
        this.claimedProfiles = [];
        this.claimError = '';
        this.searchLoading = true;
        this.claimSearchTimer = setTimeout(() => this.loadClaimResults(), 250);
    }

    loadClaimResults(): void {
        this.cancelClaimSearch();
        this.claimError = '';
        this.selectedPlayer = null;
        this.claimResults = [];
        this.claimedExactMatch = false;
        this.claimedProfiles = [];
        this.searchLoading = true;
        this.claimSearch = this.playerService.claimablePlayers(this.searchTerm).subscribe({
            next: result => {
                this.claimResults = result.players;
                this.claimedExactMatch = result.claimedExactMatch;
                this.claimedProfiles = result.claimedProfiles ?? [];
                this.searchLoading = false;
            },
            error: () => {
                this.searchLoading = false;
                this.claimError = 'Unable to load player profiles. Try again.';
            }
        });
    }

    openRecovery(profile: ProfileMatch | null): void {
        this.recoveryProfile = profile;
        this.setClaimStep('recover');
    }

    setClaimStep(step: 'search' | 'create' | 'recover'): void {
        this.claimStep = step;
        this.claimError = '';
    }

    claimSelectedPlayer(): void {
        if (this.claimPending || !this.selectedPlayer) return;
        this.finishClaim(this.playerService.claimPlayer({ playerId: this.selectedPlayer.id }));
    }

    addPlayer(): void {
        if (this.claimPending || this.addPlayerForm.invalid) return;
        this.finishClaim(this.playerService.createAndClaimPlayer(this.addPlayerForm.value));
    }

    private finishClaim(request: import('rxjs').Observable<unknown>): void {
        this.claimPending = true;
        this.claimError = '';
        const ref = this.claimDialogRef;
        ref.disableClose = true;
        request.subscribe({
            next: () => {
                this.claimPending = false;
                ref.close();
                if (!this.userId) this.authService.restoreSession();
                this.showSnackBar('Player profile linked to your account.');
            },
            error: error => {
                this.claimPending = false;
                ref.disableClose = false;
                if (error.status === 409 && this.claimStep === 'search') this.loadClaimResults();
                this.claimError = error.status === 409 ? 'This profile is no longer available. Search again or use Account Recovery.' :
                    'Unable to link the profile. Check your details and try again.';
            }
        });
    }

    openClaimPasswordReset(): void {
        const ref = this.claimDialogRef;
        ref.afterClosed().subscribe(() => this.openForgotPasswordDialog());
        ref.close();
    }

    cancel() {
        this.clearPickupSignup();
        this.loginError = '';
        this.loginPassword = '';
        this.showLoginForm = false;
        this.showRegistrationForm = false;
    }

    clearPickupSignup(): void {
        if (this.pickupReturn) setPickupSignupIntent(this.pickupReturn, null);
    }


    showSnackBar(message: string, error: boolean = false) {
        const config = new MatSnackBarConfig();
        config.verticalPosition = 'top'; // Set the vertical position to center
        config.horizontalPosition = 'center'; // Set the horizontal position to center
        config.duration = 3000;
        config.panelClass = 'custom-snackbar';
        if (error) {
            this.snackBar.open(message, 'Close', {
                verticalPosition: 'top',
                horizontalPosition: 'center',
                panelClass: ['red-snackbar'] // Apply custom CSS class for styling (for errors)
            });
        }
        else {
            this.snackBar.open(message, 'Close', config);
        }
    }
}
