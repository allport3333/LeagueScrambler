import { KingQueenSeasonPerformanceComponent } from './king-queen-season-performance.component';
import { TournamentRouteReuse } from './tournament-route-reuse';
import { MatchupPrintSheetComponent, MatchupPrintSixComponent } from './matchup-print-sheet.component';
import { MatRadioModule } from '@angular/material/radio';
import { pageReadinessInterceptor } from './page-readiness';
import { resolveHistoricalTools } from './historical-administration.component';
import { PageLoadingComponent } from './page-loading.component';
import { AppearanceComponent } from './appearance.component';
import { ManageScheduleComponent } from './schedule-management/manage-schedule.component';
import { ServiceWorkerModule } from '@angular/service-worker';
import { environment } from '../environments/environment';
import { InstallLocallyComponent } from './pwa/install-locally.component';
import { TeamRosterButtonComponent, TeamRosterDialogComponent } from './team-roster/team-roster.component';
import { ExistingPlayerBrowserComponent } from './league-management/existing-player-browser.component';
import { PlayerImportComponent } from './league-management/player-import.component';
import { LeaguePlayerEditComponent, ImportPlayerCreateComponent } from './league-management/player-management-dialogs.component';
import { PlayerHomeDashboardComponent } from './player-home-dashboard/player-home-dashboard.component';
import { PlayerAttendanceComponent } from './player-attendance/player-attendance.component';
import { PlayerNextGameComponent } from './player-next-game/player-next-game.component';
import { BrowserModule } from '@angular/platform-browser';
import { APP_ID, NgModule, inject } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptors, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { RouteReuseStrategy, RouterModule, Router } from '@angular/router';

import { AppComponent } from './app.component';
import { NavMenuComponent } from './nav-menu/nav-menu.component';
import { EventFacilityComponent } from './facilities/event-facility.component';
import { FacilityPickerComponent } from './facilities/facility-picker.component';
import { EventHomeComponent } from './home/event-home.component';
import { GoogleSignInComponent } from './google-auth/google-sign-in.component';
import { HomeComponent } from './home/home.component';
import { AccountRecoveryComponent } from './account-recovery.component';
import { ScramblerComponent } from './scrambler/scrambler.component';
import { leagueFormatGuard, nightManagementGuard } from './league-format.guard';
import { LadderScoreCorrectionComponent } from './scrambler/ladder-score-correction.component';
import { ladderManagementGuard } from './ladder/ladder-management.guard';
import { LadderComponent } from './ladder/ladder.component';
import { RotatingPairsSettingsComponent } from './rotating-pairs/rotating-pairs-settings.component';
import { LadderSetupComponent } from './ladder/ladder-setup.component';
import { LeagueManagementGuard, ScramblerWorkspaceComponent, WorkspaceRouteComponent, LeagueManagementDeniedComponent, requireSignedInTournament } from './scrambler/scrambler-workspace.component';
import { FetchDataComponent } from './fetch-data/fetch-data.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatNativeDateModule } from '@angular/material/core';
import { MatOptionModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialogModule } from '@angular/material/dialog';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { OverlayModule } from '@angular/cdk/overlay';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarContainer, MatSnackBarModule } from '@angular/material/snack-bar';
import { LeagueHubSnackBar } from './league-hub-snack-bar';
import { MatSortModule } from '@angular/material/sort';
import { MatStepperModule } from '@angular/material/stepper';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatTreeModule } from '@angular/material/tree';
import { KingQueenNightWizardComponent } from './king-queen-night-wizard.component';
import { LeagueNightWizardComponent } from './league-night-wizard.component';
import { WizardStepsComponent } from './wizard-steps.component';
import { TeamScoresComponent } from './team-scores/team-scores.component';
import { PlayerScoresComponent } from './player-scores/player-scores.component';
import { ScheduleComponent } from './schedule/schedule.component';
import { AuthService } from './auth.service';
import { ForgotPasswordDialogComponent } from './forgot-password-dialog/forgot-password-dialog.component';
import { ResetPasswordComponent } from './reset-password/reset-password.component';
import { DetailedPlayerStatsComponent } from './detailed-player-stats/detailed-player-stats.component';
import { SignInComponent } from './sign-in/sign-in.component';
import { PickupInvitationQrComponent } from './pickup-invitation-qr.component';
import { PickupWorkspaceComponent } from './pickup-workspace.component';
import { CreateTeamsComponent } from './create-teams/create-teams.component';
import { LeagueStandingsComponent } from './league-standings/league-standings.component';
import { LeagueDashboardComponent } from './league-dashboard/league-dashboard.component';
import { LeagueTeamsComponent } from './league-teams/league-teams.component';
import { TeamManagementComponent } from './team-management/team-management.component';
import { LeagueScheduleComponent } from './league-schedule/league-schedule.component';
import { LeagueTeamPlayerScoresComponent } from './league-team-player-scores/league-team-player-scores.component';
import { HistoricalSeasonsComponent } from './historical-seasons.component';
import { PlayerStatsTabsComponent } from './player-stats-tabs/player-stats-tabs.component';
import { CombinedStatsTabComponent } from './combined-stats-tab/combined-stats-tab.component';
import { LeagueTeamStandingsComponent } from './league-team-standings/league-team-standings.component';
import { IndividualTeamScoresComponent } from './individual-team-scores/individual-team-scores.component';
import { FaqComponent } from './faq/faq.component';
import { KqmatchupsComponent } from './kqmatchups/kqmatchups.component';
import { KingQueenNavigationComponent } from './king-queen-navigation.component';

@NgModule({ declarations: [
        AppearanceComponent,
        AppComponent,
        NavMenuComponent,
        HomeComponent,
        PlayerHomeDashboardComponent,
        ScramblerComponent,
        FetchDataComponent,
        TeamScoresComponent,
        LeagueNightWizardComponent,
        KingQueenNightWizardComponent,
        PlayerScoresComponent,
        ScheduleComponent,
        ForgotPasswordDialogComponent,
        ResetPasswordComponent,
        DetailedPlayerStatsComponent,
        SignInComponent,
        CreateTeamsComponent,
        LeagueDashboardComponent,
        LeagueScheduleComponent,
        LeagueTeamsComponent,
        TeamManagementComponent,
        LeagueTeamPlayerScoresComponent,
        PlayerStatsTabsComponent,
        PlayerNextGameComponent,
        InstallLocallyComponent,
        TeamRosterButtonComponent,
        TeamRosterDialogComponent,
        PlayerImportComponent,
        ManageScheduleComponent,
        LeaguePlayerEditComponent,
        ImportPlayerCreateComponent,
        PlayerAttendanceComponent,
        CombinedStatsTabComponent,
        LeagueTeamStandingsComponent,
        IndividualTeamScoresComponent,
        FaqComponent,
        KqmatchupsComponent,
        ScramblerWorkspaceComponent,
        WorkspaceRouteComponent,
        LeagueManagementDeniedComponent
    ],
    bootstrap: [AppComponent], imports: [RotatingPairsSettingsComponent, KingQueenSeasonPerformanceComponent, BrowserModule, WizardStepsComponent, LadderScoreCorrectionComponent, LadderComponent, LadderSetupComponent,
        EventHomeComponent,
        EventFacilityComponent,
        FacilityPickerComponent,
        GoogleSignInComponent,
        PickupInvitationQrComponent,
        PickupWorkspaceComponent,
        AccountRecoveryComponent,
        FormsModule,
        MatInputModule,
        MatChipsModule,
        MatCardModule,
        MatButtonModule,
        MatSlideToggleModule,
        MatMenuModule, OverlayModule,
        MatProgressSpinnerModule, MatRadioModule,
        MatToolbarModule,
        MatIconModule,
        MatTableModule,
        MatPaginatorModule,
        MatSortModule,
        MatSidenavModule,
        MatTabsModule,
        MatTooltipModule,
        MatCheckboxModule,
        ReactiveFormsModule,
        MatGridListModule,
        MatSelectModule,
        MatFormFieldModule,
        MatListModule,
        MatOptionModule,
        MatAutocompleteModule,
        MatExpansionModule,
        MatDialogModule,
        MatStepperModule,
        MatNativeDateModule,
        MatDatepickerModule,
        MatTreeModule,
        MatSnackBarModule,
        PageLoadingComponent,
        MatchupPrintSheetComponent,
        MatchupPrintSixComponent,
        LeagueStandingsComponent,
        ExistingPlayerBrowserComponent,
        RouterModule.forRoot([
            { path: 'account-recovery', loadComponent: () => import('./account-recovery.component').then(m => m.AccountRecoveryComponent) },
            { path: 'change-email', data: { mode: 'email-change' }, loadComponent: () => import('./account-recovery.component').then(m => m.AccountRecoveryComponent) },
            { path: 'recovery-review', data: { mode: 'review' }, loadComponent: () => import('./account-recovery.component').then(m => m.AccountRecoveryComponent) },
            { path: 'access-denied', component: LeagueManagementDeniedComponent },
            { path: 'facilities', loadComponent: () => import('./facilities/facilities.component').then(m => m.FacilitiesComponent) },
            { path: 'facilities/:id/events/:eventId', loadComponent: () => import('./facilities/facilities.component').then(m => m.FacilitiesComponent) },
            { path: 'facilities/:id', loadComponent: () => import('./facilities/facilities.component').then(m => m.FacilitiesComponent) },
            { path: 'pickup', loadComponent: () => import('./pickup.component').then(m => m.PickupComponent) },
            { path: 'pickup/find', data: { view: 'find' }, loadComponent: () => import('./pickup.component').then(m => m.PickupComponent) },
            { path: 'pickup/create', data: { view: 'create' }, loadComponent: () => import('./pickup.component').then(m => m.PickupComponent) },
            { path: 'pickup/mine', data: { view: 'mine' }, loadComponent: () => import('./pickup.component').then(m => m.PickupComponent) },
            { path: 'pickup/series/create', canDeactivate: [(component: {canLeave(): Promise<boolean>}) => component.canLeave()],
                loadComponent: () => import('./pickup-series.component').then(m => m.PickupSeriesComponent) },
            { path: 'pickup/series/:seriesId', canDeactivate: [(component: {canLeave(): Promise<boolean>}) => component.canLeave()],
                loadComponent: () => import('./pickup-series.component').then(m => m.PickupSeriesComponent) },
            { path: 'pickup/:sessionId/sign-in', component: SignInComponent, data: {playerMode: true, pickupSignIn: true},
                canDeactivate: [(component: SignInComponent) => !component.signingIn] },
            { path: 'pickup/:sessionId', canDeactivate: [(component: {canLeave(): boolean}) => component.canLeave()], loadComponent: () => import('./pickup.component').then(m => m.PickupComponent) },
            { path: 'tournament', canActivate: [requireSignedInTournament], loadComponent: () => import('./tournament-landing.component').then(m => m.TournamentLandingComponent) },
            { path: 'tournament/:leagueId', data: { tournamentContext: true }, canDeactivate: [(component: { canLeave(): Promise<boolean> }) => component.canLeave()], canActivate: [requireSignedInTournament], loadComponent: () => import('./tournament-center.component').then(m => m.TournamentCenterComponent) },
            { path: 'tournament/:leagueId/rounds', data: { tournamentContext: true }, loadComponent: () => import('./tournament-matchups.component').then(m => m.TournamentMatchupsComponent) },
            { path: 'tournament/:leagueId/check-in', redirectTo: ({ params }) => inject(Router).createUrlTree(['/'], { queryParams: { leagueId: params['leagueId'] }, fragment: 'attendance' }), pathMatch: 'full' },
            { path: 'connected-accounts', title: 'Connected Accounts', loadComponent: () => import('./google-auth/connected-accounts.component').then(m => m.ConnectedAccountsComponent) },
            { path: 'privacy', title: "Privacy Policy | Allport's League Hub", data: { document: 'privacy' }, loadComponent: () => import('./legal/legal.component').then(m => m.LegalComponent) },
            { path: 'terms', title: "Terms of Service | Allport's League Hub", loadComponent: () => import('./legal/legal.component').then(m => m.LegalComponent) },
            { path: '', component: HomeComponent, pathMatch: 'full' },
            { path: '', component: ScramblerWorkspaceComponent, children: [
                    { path: 'scrambler', component: WorkspaceRouteComponent, canActivate: [leagueFormatGuard], data: { competition: 'kq' }, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
                    { path: 'league-management', component: WorkspaceRouteComponent, canActivate: [LeagueManagementGuard], canDeactivate: [(component: WorkspaceRouteComponent) => component.canLeave()] }
                ] },
            { path: 'fetch-data', component: FetchDataComponent },
            { path: 'rotating-pairs/:leagueId/stats', loadComponent: () => import('./rotating-pairs/pair-statistics.component').then(m => m.PairStatisticsComponent) },
            { path: 'rotating-pairs/:leagueId/scheduling', canActivate: [nightManagementGuard],
              canDeactivate: [(component: import('./rotating-pairs/scheduling.component').SchedulingComponent) => component.canLeave()],
              loadComponent: () => import('./rotating-pairs/scheduling.component').then(m => m.SchedulingComponent) },
            ...['dashboard','workspace','management','standings','schedule'].map(view => ({
                path: 'rotating-pairs/:leagueId/' + view, data: {view},
                canActivate: ['workspace','management'].includes(view) ? [nightManagementGuard] : [],
                canDeactivate: [(component: import('./rotating-pairs/rotating-pairs.component').RotatingPairsComponent) => component.canLeave()],
                loadComponent: () => import('./rotating-pairs/rotating-pairs.component').then(m => m.RotatingPairsComponent)
            })),
            { path: 'ladder/:leagueId/play', component: LadderComponent, data: {playerView: 'Ladder Standings'} },
            { path: 'ladder/:leagueId/play/results', component: LadderComponent, data: {playerView: 'Results'}, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
            { path: 'ladder/:leagueId/play/games', component: LadderComponent, data: {playerView: 'Weekly Games'}, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
            { path: 'ladder/:leagueId/play/schedule', component: LadderComponent, data: {playerView: 'Season Schedule'} },
            { path: 'ladder/:leagueId/play/history', component: LadderComponent, data: {playerView: 'Movement History'} },
            { path: 'ladder/:leagueId', component: LadderComponent, canActivate: [ladderManagementGuard],
                canDeactivate: [(component: LadderComponent) => component.canLeaveWizard()] },
            { path: 'ladder/:leagueId/wizard', component: LadderComponent, data: {guided: true}, canActivate: [ladderManagementGuard],
                canDeactivate: [(component: LadderComponent) => component.canLeaveWizard()] },
            { path: 'king-queen/:leagueId/wizard', component: KingQueenNightWizardComponent, canActivate: [nightManagementGuard],
                canDeactivate: [(component: KingQueenNightWizardComponent) => component.canLeave()] },
            { path: 'league-play/:leagueId/wizard', component: LeagueNightWizardComponent, canActivate: [nightManagementGuard],
                canDeactivate: [(component: LeagueNightWizardComponent) => component.canLeave()] },
            { path: 'team-scores', component: TeamScoresComponent, canActivate: [leagueFormatGuard], data: { competition: 'team' }, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
            { path: 'player-scores', component: PlayerScoresComponent },
            { path: 'schedule', component: ScheduleComponent },
            { path: 'resetpassword', component: ResetPasswordComponent },
            { path: 'player-stats/:playerId', redirectTo: 'player-stats-tabs/:playerId', pathMatch: 'full' },
            { path: 'sign-in', component: SignInComponent },
            { path: 'sign-in/player', component: SignInComponent, data: { playerMode: true } },
            { path: 'historical-seasons/:slug', component: HistoricalSeasonsComponent },
            { path: 'historical-seasons', component: HistoricalSeasonsComponent },
            { path: 'overall-wallyball-standings', data: {historicalTool: 'ratings'}, resolve: {tools: resolveHistoricalTools},
                loadComponent: () => import('./wallyball-standings/standings.component').then(m => m.StandingsComponent) },
            { path: 'overall-wallyball-standings/:playerId', data: {historicalTool: 'ratings'}, resolve: {tools: resolveHistoricalTools},
                loadComponent: () => import('./wallyball-standings/standings.component').then(m => m.StandingsComponent) },
            { path: 'administration', resolve: {tools: resolveHistoricalTools},
                loadComponent: () => import('./historical-administration.component').then(m => m.HistoricalAdministrationComponent) },
            { path: 'historical-season-administration', component: HistoricalSeasonsComponent,
                data: {managed: true, historicalTool: 'seasons'}, resolve: {tools: resolveHistoricalTools} },
            { path: 'profile/:playerId/event/:eventId', loadComponent: () => import('./player-activity-results.component').then(m => m.PlayerActivityResultsComponent) },
            { path: 'profile/:playerId/pickup/:sessionId', loadComponent: () => import('./player-activity-results.component').then(m => m.PlayerActivityResultsComponent) },
            { path: 'historical-event-review', data: {historicalTool: 'events'}, resolve: {tools: resolveHistoricalTools}, loadComponent: () => import('./historical-event-review.component').then(m => m.HistoricalEventReviewComponent) },
            { path: 'legacy-event-classification', data: {historicalTool: 'classifications'}, resolve: {tools: resolveHistoricalTools}, loadComponent: () => import('./activity-classification.component').then(m => m.ActivityClassificationComponent) },
            { path: 'profile/:playerId', loadComponent: () => import('./overall-player-profile.component').then(m => m.OverallPlayerProfileComponent) },
            { path: 'player-stats-tabs/:playerId', component: PlayerStatsTabsComponent },
            { path: 'past-leagues/player/:playerId', loadComponent: () => import('./historical-player.component').then(m => m.HistoricalPlayerComponent) },
            { path: 'past-leagues', loadComponent: () => import('./event-history.component').then(m => m.EventHistoryComponent) },
            { path: 'past-tournaments', data: { tournaments: true }, loadComponent: () => import('./event-history.component').then(m => m.EventHistoryComponent) },
            { path: 'league-dashboard', component: LeagueDashboardComponent, canActivate: [leagueFormatGuard], data: { competition: 'team' }, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
            { path: 'faq', component: FaqComponent },
            { path: 'install-locally', component: InstallLocallyComponent },
            { path: '', component: KingQueenNavigationComponent, children: [
                { path: 'standings', component: LeagueStandingsComponent, canActivate: [leagueFormatGuard], data: { competition: 'kq' }, runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
                { path: 'kqmatchups', component: KqmatchupsComponent, canActivate: [leagueFormatGuard], data: { competition: 'kq' }, runGuardsAndResolvers: 'paramsOrQueryParamsChange' }
            ] }
        ], {}),
        ServiceWorkerModule.register('ngsw-worker.js', { enabled: environment.production }),
        BrowserAnimationsModule], providers: [{ provide: RouteReuseStrategy, useClass: TournamentRouteReuse }, { provide: APP_ID, useValue: 'ng-cli-universal' }, { provide: MatSnackBar, useClass: LeagueHubSnackBar }, AuthService, provideHttpClient(withXhr(), withInterceptors([pageReadinessInterceptor]), withInterceptorsFromDi())] })
export class AppModule { }
