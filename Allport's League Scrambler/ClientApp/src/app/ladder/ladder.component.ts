import { PageReadiness } from '../page-readiness';
import { openLadderScoreSheets } from './ladder-score-sheet';
import { ChangeDetectionStrategy, Component, inject, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { DatePipe, DecimalPipe, formatDate, Location, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { LoginService } from '../services/login.service';
import { LeagueService } from '../services/league.service';
import { LadderApi, LadderCalendar, LadderDetails, LadderGame, LadderMove, LadderPlayer, LadderResult, LadderRules, LadderSlot, LadderStanding, LadderWeek } from './ladder-api';
import { LadderScoreCorrectionComponent } from '../scrambler/ladder-score-correction.component';
import { EventFacilityComponent } from '../facilities/event-facility.component';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ExistingPlayerBrowserComponent } from '../league-management/existing-player-browser.component';
import { LeagueAttendanceAvailability, PlayerService } from '../services/player.service';
import { WizardStep, WizardStepsComponent } from '../wizard-steps.component';
import { injectConfirmation } from '../confirmation-dialog';
import { protectPendingWork } from '../pwa/pending-work.service';

import { LadderWeekReviewComponent } from './ladder-week-review.component';

type View = 'Courts' | 'Weekly Games' | 'Results' | 'Ladder Standings' | 'Movement History' | 'Season Schedule' | 'Attendance and Substitutes' | 'Corrections';

@Component({
    selector: 'app-ladder',
    imports: [FormsModule, DatePipe, DecimalPipe, NgTemplateOutlet, RouterLink, LadderScoreCorrectionComponent,
        EventFacilityComponent, WizardStepsComponent, LadderWeekReviewComponent, MatIconModule],
    changeDetection: ChangeDetectionStrategy.Eager,
    templateUrl: './ladder.component.html',
    styleUrls: ['./ladder.component.css','./ladder-wizard.css','./ladder-results.css']
})
export class LadderComponent implements OnInit {
    @Input() leagueId = 0;
    @Input() home = false;
    weeklyStanding = false;
    @ViewChild(LadderWeekReviewComponent) weekReview?: LadderWeekReviewComponent;
    @Output() claimPlayer = new EventEmitter<void>();
    @ViewChild('facilityEditor') facilityEditor?: EventFacilityComponent;
    @ViewChild('finalizedCorrection') finalizedCorrection?: LadderScoreCorrectionComponent;
    guided = false;
    playerView = false;
    initialSetup = false;
    step = 1;
    stepSaving = false;
    newPlayer = {firstName:'',lastName:'',gender:'Female'};
    creatingPlayer = false;
    private readonly confirm = injectConfirmation();
    private readonly setupTitles = ['League Details','Ladder Season Rules','Register Players','Choose First Date','Initial Court Placement','Review Setup'];
    private readonly weekTitles = ['Select or Prepare Week','Review Court Assignments','Attendance and Substitutes','Generate Games',
        'Review and Print Matchups','Enter Scores','Review Weekly Results','Preview Movement','Finalize Week','Publish Next Week'];
    readonly sections: ReadonlyArray<{ key: string; label: string; view: View }> = [
        { key: 'courts', label: 'Courts', view: 'Courts' },
        { key: 'attendance', label: 'Attendance', view: 'Attendance and Substitutes' },
        { key: 'games', label: 'Games', view: 'Weekly Games' },
        { key: 'schedule', label: 'Schedule', view: 'Season Schedule' },
        { key: 'results', label: 'Results', view: 'Results' },
        { key: 'standings', label: 'Standings', view: 'Ladder Standings' },
        { key: 'movement', label: 'Movement', view: 'Movement History' },
        { key: 'corrections', label: 'Corrections', view: 'Corrections' }
    ];
    focusedSection?: string;
    readonly expandedPlayers = new Set<number>();
    @ViewChild('sectionTabs') private sectionTabs?: ElementRef<HTMLElement>;
    get activeSection(): string {
        return this.sections.find(section => section.view === this.view)?.key ?? 'courts';
    }
    view: View = 'Courts';
    weeks: LadderWeek[] = [];
    details?: LadderDetails;
    publishedWeek?: LadderDetails;
    calendar?: LadderCalendar;
    private resultsCourt: number | null = null;
    printCourt: number | null = null;
    printSavedScores = false;
    printTally = false;
    selectedWeek = 0;
    standings: LadderStanding[] = [];
    roster: LadderPlayer[] = [];
    assignments: LadderSlot[] = [];
    attendance = new Set<number>();
    attendanceAvailability?: LeagueAttendanceAvailability;
    setupRules?: LadderRules;
    rulesConfigured = false;
    editingCourts = false;
    targetCourt = 1;
    viewCourt: number | null = null;
    targetSeat: number | null = null;
    editingSlot?: LadderSlot;
    rosterSearch = '';
    rosterFilter: 'all' | 'assigned' | 'unassigned' = 'all';
    date = '';
    private suggestedDate = '';
    search = '';
    historyPlayer = 0;
    ownPlayer = 0;
    profileChecked = false;
    canManage = false;
    loaded = false;
    busy = false;
    error = '';
    notice = '';
    showCorrections = false;
    movement?: LadderMove[];
    standingView: 'current' | 'rosters' | 'season' = 'current';
    sort: 'total' | 'lastScore' | 'weeksPlayed' | 'promotions' | 'relegations' = 'total';
    currentRoster?: LadderDetails;
    historySearch = '';
    savingScores = new Set<string>();
    failedScores = new Set<string>();
    scores: Record<string,{first:number|null;second:number|null}> = {};

    constructor(private route: ActivatedRoute, private api: LadderApi, private login: LoginService, private leagues: LeagueService,
        private dialog: MatDialog, private players: PlayerService, private location: Location) {
        protectPendingWork(() => this.guided ? this.wizardDirty : !!this.scoreDrafts.length || this.assignmentsDirty);
    }

    ngOnInit(): void {
        this.leagueId ||= Number(this.route.snapshot.paramMap.get('leagueId'));
        this.guided = !this.home && !!this.route.snapshot.data['guided'];
        if (!this.home) this.leagues.selectNavigationLeague(this.leagueId).subscribe();
        this.playerView = !!this.route.snapshot.data['playerView'];
        const requested = this.home ? null : this.route.snapshot.data['playerView'] ?? this.route.snapshot.queryParamMap.get('view');
        const section = this.sections.find(item => item.view === requested || item.key === requested);
        if (section && section.view !== 'Corrections') this.view = section.view;
        if (!this.playerView && !this.guided && !this.home) {
            if (section?.view === 'Corrections' || requested === 'Correction History') this.view = 'Corrections';
            if (requested === 'Weekly Standings') { this.view = 'Ladder Standings'; this.weeklyStanding = true; }
        }
        this.historyPlayer = Number(this.route.snapshot.queryParamMap.get('playerId')) || 0;
        this.login.getUsersPlayer().subscribe({next: player => {
            this.ownPlayer = player?.playerId ?? 0;
            this.profileChecked = true;
            if (!this.historyPlayer) this.historyPlayer = this.ownPlayer;
        }, error: error => { this.profileChecked = error.status === 404; }});
        void this.run(async () => {
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            this.calendar = await firstValueFrom(this.api.calendar(this.leagueId));
            if (this.weeks.length) {
                const requested = Number(this.route.snapshot.queryParamMap.get('week')) || (!this.playerView && !this.guided && !this.home ? this.readCursor('review-week') : 0);
                const available = this.playerView && this.view === 'Results' ? this.weeks.filter(w => !!w.finalizedUtc) : this.weeks;
                const selected = available.find(w => w.id === requested) ?? available.find(w => w.weekNumber === requested) ??
                    (this.playerView && this.view === 'Weekly Games'
                        ? available.find(w => w.id === this.nextCalendarNight?.weekId) ?? available.find(w => !w.finalizedUtc)
                        : available[0]);
                if (selected) await this.readWeek(selected.id);
            }
            else if (!this.home && !this.playerView) {
                try {
                    const setup = await firstValueFrom(this.api.setup(this.leagueId));
                    this.canManage = true;
                    this.setupRules = setup.rules;
                    this.rulesConfigured = setup.configured;
                    this.date = this.suggestedDate = setup.firstDate ?? '';
                    await this.readRoster();
                }
                catch (error) { if ((error as {status?:number}).status !== 403) throw error; }
            }
            if (this.guided && this.canManage) this.resumeWizard();
            this.loaded = true;
        });
    }

    private async readWeek(id: number): Promise<void> {
        const details = await firstValueFrom(this.api.week(this.leagueId,id));
        this.currentRoster = undefined;
        // Read the newest saved roster independently of the week open for review.
        for (const week of this.weeks) {
            const roster = week.id === id ? details : await firstValueFrom(this.api.week(this.leagueId,week.id));
            if (!roster.slots.length) continue;
            this.currentRoster = roster;
            break;
        }
        if (this.selectedWeek !== id) { this.resultsCourt = null; this.resultGamePage = 0; this.showCorrections = false; }
        if (this.selectedWeek !== id) { this.expandedPlayers.clear(); }
        this.selectedWeek = id;
        if (!this.playerView && !this.guided && !this.home) { try { sessionStorage.setItem(this.cursorKey('review-week'),String(id)); } catch {} }
        this.details = details;
        this.canManage = details.canManage && !this.home && !this.playerView;
        this.assignments = details.slots.length ? details.slots.map(row => ({...row})) :
            Array.from({length:details.rules.courts*details.rules.playersPerCourt},(_,index) => ({
                court: Math.floor(index/details.rules.playersPerCourt)+1, seat: index%details.rules.playersPerCourt+1, playerId:0, playingPlayerId:0, deduction:0
            }));
        this.scores = Object.fromEntries(details.games.map(game => [this.scoreKey(game),{first:game.firstScore,second:game.secondScore}]));
        this.editingCourts = !details.slots.length;
        this.targetCourt = 1;
        this.viewCourt = this.defaultCourt(this.view);
        const requestedCourt = Number(this.route.snapshot.queryParamMap.get('court'));
        if (this.playerView && this.view === 'Weekly Games' && this.courts.includes(requestedCourt)) this.viewCourt = requestedCourt;
        this.failedScores.clear();
        this.targetSeat = null;
        this.editingSlot = undefined;
        this.movement = undefined;
        if (this.canManage) await this.readRoster();
        const next = this.canManage ? this.nextWeek : undefined;
        this.publishedWeek = next ? this.currentRoster?.week.id === next.id ? this.currentRoster :
            await firstValueFrom(this.api.week(this.leagueId,next.id)) : undefined;
    }

    private async readRoster(): Promise<void> {
        const roster = await firstValueFrom(this.api.roster(this.leagueId,this.details?.week.gameDate));
        this.roster = roster.players;
        this.attendance = new Set(roster.attended);
        if (this.editable) this.attendanceAvailability =
            await firstValueFrom(this.players.getLeagueAttendanceAvailability(this.leagueId));
    }

    get assignmentsSaved(): boolean { return !!this.details && this.details.slots.length === this.requiredPlayers; }
    get attendanceReady(): boolean {
        return this.gamesSaved || this.assignmentsSaved && !!this.details?.week.attendanceReviewedUtc && !this.assignmentsDirty;
    }
    get reviewingAttendance(): boolean {
        return this.guided ? !this.initialSetup && this.step === 3 : this.view === 'Attendance and Substitutes';
    }
    get canRecordAttendanceToday(): boolean {
        return this.editable && !!this.attendanceAvailability &&
            this.attendanceAvailability.attendanceDate === this.details?.week.gameDate;
    }
    async openWeekAttendance(): Promise<void> {
        if (!this.canRecordAttendanceToday) return;
        await this.run(async () => {
            this.attendanceAvailability = await firstValueFrom(this.players.setSignInMode('open',this.leagueId));
        });
    }
    async recordWeekAttendance(playerId: number): Promise<void> {
        if (!this.canRecordAttendanceToday || this.attendanceAvailability?.locked) return;
        await this.run(async () => {
            await firstValueFrom(this.players.signInPlayer({playerSignInId:0,dateTime:new Date(),leagueId:this.leagueId,playerId}));
            await this.readRoster();
        },'Player signed in.');
    }
    get gamesSaved(): boolean { return !!this.details && this.details.games.length === this.courts.length * this.gamesPerCourt; }
    get scoresComplete(): boolean { return this.gamesSaved && this.scored === this.details?.games.length && !!this.details.results; }
    get scoreDrafts(): LadderGame[] {
        return this.editable ? (this.details?.games ?? []).filter(game => this.scoreModified(game)) : [];
    }
    get wizardDirty(): boolean {
        return this.assignmentsDirty || !!this.scoreDrafts.length ||
            !!this.facilityEditor?.hasUnsavedChanges ||
            (!!this.date && this.date !== this.suggestedDate) ||
            !!this.newPlayer.firstName.trim() || !!this.newPlayer.lastName.trim();
    }
    get showPlacementTools(): boolean { return !this.reviewingAttendance && (!this.guided || this.initialSetup || this.step === 2); }
    get wizardEntryLabel(): string {
        if (!this.details) return this.rulesConfigured ? 'Continue Ladder Setup' : 'Start Ladder Workspace';
        return this.details.week.finalizedUtc ? 'Review Finalized Week' : 'Resume Week '+this.details.week.weekNumber;
    }
    get wizardSteps(): WizardStep[] {
        const finalized = !!this.details?.week.finalizedUtc;
        if (this.initialSetup) {
            const registered = this.requiredPlayers > 0 && this.roster.length >= this.requiredPlayers;
            const complete = [!!this.leagueName,this.rulesConfigured,registered,!!this.details,this.assignmentsSaved,false];
            const available = [true,true,this.rulesConfigured,this.rulesConfigured && registered,!!this.details && registered,this.assignmentsSaved];
            return this.setupTitles.map((title,index) => ({title,complete:complete[index],available:available[index]}));
        }
        const complete = [!!this.details,this.assignmentsSaved,this.attendanceReady,this.gamesSaved,false,
            this.scoresComplete,this.scoresComplete,finalized,finalized,!!this.nextWeek];
        const available = [true,!!this.details,this.assignmentsSaved,this.attendanceReady,this.gamesSaved,
            this.gamesSaved,this.gamesSaved,this.scoresComplete,finalized || !!this.movement,finalized];
        return this.weekTitles.map((title,index) => ({title,complete:complete[index],available:available[index],optional:index === 4}));
    }
    get wizardHint(): string {
        if (this.initialSetup) {
            if (this.step === 3 && this.roster.length < this.requiredPlayers)
                return 'Register '+(this.requiredPlayers-this.roster.length)+' more players before preparing Week 1.';
            if (this.step === 4 && !this.details) return this.prepareReason;
            if (this.step === 5 && this.placed < this.requiredPlayers) return 'Fill all '+this.requiredPlayers+' court positions.';
        } else {
            if (this.step === 2 && this.placed < this.requiredPlayers) return 'Fill all '+this.requiredPlayers+' court positions.';
            if (this.step === 3 && this.assignmentsSaved && !this.attendanceReady && !this.gamesSaved)
                return 'Review all courts and confirm attendance before generating games.';
            if (this.step === 6 && !this.scoresComplete) return 'Save scores as you go. Complete all games to review weekly results.';
            if (this.step === 7 && !this.scoresComplete) return 'Finish score entry before reviewing movement.';
            if (this.step === 8 && !this.movement && !this.details?.week.finalizedUtc) return 'Calculate and review the movement preview.';
        }
        return '';
    }
    get continueLabel(): string {
        if (this.initialSetup) {
            switch (this.step) {
                case 1: return this.facilityEditor?.hasUnsavedChanges ? 'Save & Continue' : 'Continue';
                case 4: return this.details ? 'Continue' : 'Save & Continue';
                case 5: return this.assignmentsDirty ? 'Save & Continue' : 'Continue';
                case 6: return 'Begin Week 1';
            }
        }
        if (!this.initialSetup && this.step === 3 && this.canEditSubstitutes) return 'Confirm Attendance and Continue';
        if (!this.initialSetup && (this.step === 2 && this.assignmentsDirty || this.step === 6 && this.scoreDrafts.length)) return 'Save & Continue';
        return 'Continue';
    }
    get canContinue(): boolean {
        if (this.busy || this.stepSaving || this.facilityEditor?.busy) return false;
        if (this.initialSetup) {
            if (this.step === 6) return this.assignmentsSaved;
            if (this.step === 1) return !!this.facilityEditor?.current;
            if (this.step === 2) return this.rulesConfigured;
            if (this.step === 4) return !!this.details || !this.prepareReason;
            if (this.step === 5) return this.placed === this.requiredPlayers;
        } else {
            if (this.step >= 9) return false;
            if (this.step === 2) return this.placed === this.requiredPlayers;
            if (this.step === 3) return this.assignmentsSaved;
            if (this.step === 6) return this.scoresComplete || this.scoreDrafts.length > 0;
        }
        return !!this.wizardSteps[this.step]?.available;
    }
    private cursorKey(key: string): string { return 'league-hub:ladder-wizard:'+this.leagueId+':'+key; }
    private readCursor(key: string): number {
        try { return Number(sessionStorage.getItem(this.cursorKey(key))); } catch { return 0; }
    }
    private rememberStep(): void {
        if (!this.guided) return;
        try {
            sessionStorage.setItem(this.cursorKey('setup'),String(this.initialSetup ? 1 : 0));
            sessionStorage.setItem(this.cursorKey((this.initialSetup ? 'setup:' : 'step:')+this.selectedWeek),String(this.step));
        } catch { /* Saved weeks are the fallback when browser storage is unavailable. */ }
        const query = new URLSearchParams({step:String(this.step)});
        if (this.selectedWeek) query.set('week',String(this.selectedWeek));
        if (this.initialSetup) query.set('setup','1');
        this.location.replaceState('/ladder/'+this.leagueId+'/wizard',query.toString());
    }
    private resumeWizard(allowDeepLink = true): void {
        const explicit = allowDeepLink ? Number(this.route.snapshot.queryParamMap.get('step')) : 0;
        const setupRequested = allowDeepLink && this.route.snapshot.queryParamMap.get('setup') === '1';
        this.initialSetup = !this.details || (this.details.week.weekNumber === 1 &&
            (setupRequested || !explicit && this.readCursor('setup') === 1) && !this.gamesSaved);
        if (this.initialSetup && this.details) { this.setupRules = this.details.rules; this.rulesConfigured = true; }
        const recommended = this.initialSetup ?
            !this.rulesConfigured ? 1 : this.roster.length < this.requiredPlayers ? 3 : !this.details ? 4 : !this.assignmentsSaved ? 5 : 6 :
            this.details?.week.finalizedUtc ? 10 : this.scoresComplete ? 8 : this.gamesSaved ? 6 :
                this.assignmentsSaved ? this.attendanceReady ? 4 : 3 : 2;
        const remembered = this.readCursor((this.initialSetup ? 'setup:' : 'step:')+this.selectedWeek);
        const candidate = explicit || (this.initialSetup ? remembered : 0);
        this.enterStep(this.wizardSteps[candidate-1]?.available ? candidate : recommended);
    }
    private enterStep(step: number): void {
        this.step = step;
        this.editingCourts = !this.assignmentsSaved && (this.initialSetup ? step === 5 : step === 2);
        this.viewCourt = this.initialSetup ? null : step === 5 ? 1 : step === 7 ? this.resultsCourt : step === 6 ? this.nextUnfinished?.court ?? 1 : null;
        this.rememberStep();
        if (this.loaded) requestAnimationFrame(() => document.getElementById('ladder-step-heading')?.focus());
    }
    get correctionDraftPending(): boolean {
        return !!(this.weekReview?.dirty || this.finalizedCorrection?.dirty);
    }
    async canLeaveWizard(): Promise<boolean> {
        if (this.finalizedCorrection?.busy) return false;
        if (this.correctionDraftPending) return this.confirm({title:'Discard correction draft?',message:'The reviewed correction has not been saved.',action:'Discard Draft',tone:'danger'});
        if (!this.guided && !this.scoreDrafts.length && !this.assignmentsDirty) return true;
        if (this.busy || this.stepSaving || this.facilityEditor?.busy) return false;
        return !(this.guided ? this.wizardDirty : this.scoreDrafts.length || this.assignmentsDirty) || this.confirm({title:'Leave with unsaved changes?',
            message:'Saved court assignments and scores stay in place. Unsaved fields on this step will be discarded.',
            action:'Discard Changes',tone:'danger'});
    }
    private discardForStep(next?: number): void {
        this.assignments = this.details?.slots.length ? this.details.slots.map(slot => ({...slot})) :
            this.assignments.map(slot => ({court:slot.court,seat:slot.seat,playerId:0,playingPlayerId:0,deduction:0}));
        this.editingSlot = undefined;
        this.targetSeat = null;
        this.scores = Object.fromEntries((this.details?.games ?? []).map(game => [this.scoreKey(game),{first:game.firstScore,second:game.secondScore}]));
        if (!(next === 9 && this.step === 8) && !(next === 8 && this.step === 9)) this.movement = undefined;
        this.newPlayer = {firstName:'',lastName:'',gender:'Female'};
        this.date = this.suggestedDate;
    }
    async goToStep(step: number): Promise<void> {
        if (step === this.step || !this.wizardSteps[step-1]?.available) return;
        // A reviewed movement preview belongs to the finalization step as well.
        const retainsPreview = !this.initialSetup && ((this.step === 8 && step === 9) || (this.step === 9 && step === 8));
        if (this.busy || this.stepSaving || (!retainsPreview && !await this.canLeaveWizard())) return;
        this.discardForStep(step);
        this.error = this.notice = '';
        this.enterStep(step);
    }
    async advanceWizard(): Promise<void> {
        if (!this.canContinue) return;
        this.stepSaving = true;
        try {
            if (this.initialSetup) {
                if (this.step === 1 && !await this.facilityEditor?.save()) return;
                if (this.step === 4 && !this.details) {
                    await this.prepareWeek();
                    if (this.error || !this.details) return;
                }
                if (this.step === 6) {
                    this.initialSetup = false;
                    this.enterStep(3);
                    return;
                }
            }
            if ((this.initialSetup ? this.step === 5 : this.step === 2) && this.assignmentsDirty) {
                if (!await this.saveAssignments()) return;
            }
            if (this.initialSetup && this.step === 3 && (this.newPlayer.firstName || this.newPlayer.lastName) &&
                !await this.confirm({title:'Discard the unsaved player?',message:'Use Add Player to save these details before continuing.',
                    action:'Discard Changes',tone:'danger'})) return;
            if (!this.initialSetup && this.step === 6 && this.scoreDrafts.length) {
                if (!await this.saveScores() || !this.scoresComplete) return;
            }
            if (!this.initialSetup && this.step === 3 && this.canEditSubstitutes) {
                const saved = this.gamesSaved ? await this.saveSubstitutes(true) : await this.saveAssignments(true);
                if (!saved) return;
            }
            const next = this.step+1;
            this.discardForStep(next);
            this.enterStep(next);
        } finally { this.stepSaving = false; }
    }
    async addWizardPlayer(): Promise<void> {
        if (!this.newPlayer.firstName.trim() || !this.newPlayer.lastName.trim()) return;
        await this.run(async () => {
            await firstValueFrom(this.players.AddPlayer({...this.newPlayer,isMale:this.newPlayer.gender === 'Male'},encodeURIComponent(this.leagueName)));
            this.newPlayer = {firstName:'',lastName:'',gender:'Female'};
            await this.readRoster();
        },'Player registered.');
        if (!this.error) this.creatingPlayer = false;
    }
    openWizardPlayerBrowser(): void {
        this.dialog.open(ExistingPlayerBrowserComponent, {width:'94vw',maxWidth:'96vw',height:'94vh',
            panelClass:'existing-player-browser-panel',data:{leagueId:this.leagueId,leagueName:this.leagueName,
                onAdded:() => { void this.refreshAttendance(); }}}).afterClosed().subscribe(() => { void this.refreshAttendance(); });
    }

    get courts(): number[] { return Array.from({length:this.details?.rules.courts ?? 0},(_,i) => i+1); }
    get rules(): LadderRules | undefined { return this.details?.rules ?? this.setupRules; }
    get playersPerCourt(): number { return this.rules?.playersPerCourt ?? 6; }
    get gamesPerCourt(): number { return this.rules?.gamesPerCourt ?? 10; }
    get requiredPlayers(): number { return (this.rules?.courts ?? 0) * this.playersPerCourt; }
    get nextStructureChanged(): boolean {
        const next = this.details?.nextRules;
        return !!next && (next.courts !== this.rules?.courts || next.playersPerCourt !== this.playersPerCourt);
    }
    get publishedCourts(): number[] {
        return Array.from({length:this.publishedWeek?.rules.courts ?? 0}, (_,index) => index+1);
    }
    resultGamePage = 0;
    resultGames(court: number): LadderGame[] { return this.games(court).slice(this.resultGamePage * 12,(this.resultGamePage+1) * 12); }
    resultGameEnd(page: number): number { return Math.min(this.gamesPerCourt,(page+1)*12); }
    get resultGamePages(): number[] { return Array.from({length:Math.ceil(this.gamesPerCourt/12)},(_,i)=>i); }
    get awaitingRegistration(): boolean { return this.canManage && !this.roster.length && !this.details?.slots.length; }
    get placed(): number { return this.assignments.filter(slot => slot.playerId).length; }
    get weekStatus(): string {
        const current = this.details;
        if (!current) return this.rulesConfigured ? 'Season setup' : 'Rules needed';
        if (current.week.finalizedUtc) return 'Week finalized';
        if (current.games.length) {
            if (!this.scored) return 'Games generated';
            return this.scored < current.games.length ? 'Scores in progress' : 'Ready for movement review';
        }
        if (this.canManage && this.roster.length < this.requiredPlayers && !current.slots.length) return 'Awaiting player registration';
        return current.slots.length === this.requiredPlayers ? this.attendanceReady ? 'Ready to generate games' : 'Attendance review required' : 'Court assignments incomplete';
    }
    get prepareReason(): string {
        if (!this.rulesConfigured) return 'Save your Ladder Season Rules before preparing Week 1.';
        if (!this.date) return 'Save the first Ladder night in Manage Schedule before preparing Week 1.';
        return '';
    }
    get finalizedCount(): number { return this.weeks.filter(week => !!week.finalizedUtc).length; }
    get upcomingCount(): number {
        return this.calendar?.entries.filter(day => day.date >= this.calendar!.today && day.status === 'Scheduled').length ?? 0;
    }
    get nextCalendarNight() {
        return this.calendar?.entries.find(day => day.date >= this.calendar!.today && ['Scheduled','Prepared','In Progress'].includes(day.status));
    }
    async refreshInitialSchedule(): Promise<void> {
        await this.run(async () => {
            const setup = await firstValueFrom(this.api.setup(this.leagueId));
            this.date = this.suggestedDate = setup.firstDate ?? '';
            this.calendar = await firstValueFrom(this.api.calendar(this.leagueId));
        });
    }
    get nextAction(): {label:string; view:View} {
        if (this.details?.week.finalizedUtc) return {label:this.nextWeek ? 'Review Finalized Results' : this.nextStructureChanged ? 'Prepare Week for Placement' : 'Publish Next Week',view:'Results'};
        if (!this.details?.games.length) return {label:this.assignmentsSaved ? this.attendanceReady ? 'Generate Weekly Games' : 'Review Attendance and Substitutes' : 'Assign Players to Courts',view:this.assignmentsSaved && !this.attendanceReady ? 'Attendance and Substitutes' : 'Courts'};
        return this.scored === this.details.games.length ? {label:'Review Results and Movement',view:'Results'} :
            {label:this.scored ? 'Resume Scoring' : 'Enter Scores',view:'Weekly Games'};
    }
    get leagueName(): string { return this.leagues.leaguesAvailable.find(league => league.id === this.leagueId)?.leagueName ?? ''; }
    get scored(): number { return this.details?.games.filter(g => g.firstScore != null && g.secondScore != null).length ?? 0; }
    get editable(): boolean { return this.canManage && !!this.details && !this.details.week.finalizedUtc; }
    get canEditSubstitutes(): boolean { return this.editable && this.assignmentsSaved && !this.scored && !this.scoreDrafts.length; }
    get substituteDrafts(): LadderSlot[] {
        if (!this.canEditSubstitutes) return [];
        return this.assignments.filter(slot => {
            const saved = this.details?.slots.find(row => row.playerId === slot.playerId);
            return saved && saved.playingPlayerId === saved.playerId &&
                (saved.subPlaying !== slot.subPlaying || (saved.substituteName ?? '') !== (slot.substituteName ?? ''));
        });
    }
    async saveSubstitutes(confirmAttendance = false): Promise<boolean> {
        if (!this.canEditSubstitutes || this.scoreDrafts.length || this.busy || !confirmAttendance && !this.substituteDrafts.length) return false;
        if (this.assignments.some(slot => {
            const saved = this.details?.slots.find(row => row.playerId === slot.playerId);
            return !saved || saved.court !== slot.court || saved.seat !== slot.seat ||
                saved.deduction !== slot.deduction || saved.deductionReason !== slot.deductionReason;
        })) {
            this.error = 'Save court assignments and deductions before saving substitute changes.';
            return false;
        }
        const slots = this.substituteDrafts.map(({playerId,subPlaying,substituteName}) => ({playerId,subPlaying,substituteName}));
        await this.change(this.api.put(this.leagueId,this.weekPath+'/substitutes',{
            version:this.details?.week.version,slots,confirmAttendance
        }),confirmAttendance ? 'Attendance review confirmed.' : 'Substitute changes saved.');
        return !this.error;
    }
    get canEditCourts(): boolean { return this.editable && !this.gamesSaved; }
    get availableSeat(): LadderSlot | undefined {
        const slots = this.slots(this.targetCourt);
        return this.targetSeat == null ? slots.find(slot => !slot.playerId) :
            slots.find(slot => slot.seat === this.targetSeat);
    }
    get registeredOptions(): {player:LadderPlayer;court?:number}[] {
        const assigned = new Map(this.assignments.filter(slot => slot.playerId).map(slot => [slot.playerId,slot.court]));
        const query = this.rosterSearch.trim().toLowerCase();
        return this.roster.map(player => ({player,court:assigned.get(player.id)})).filter(row =>
            (this.rosterFilter === 'all' || (this.rosterFilter === 'assigned') === !!row.court) &&
            (row.player.firstName+' '+row.player.lastName).toLowerCase().includes(query));
    }
    get assignmentsDirty(): boolean {
        const saved = this.details?.slots ?? [];
        return saved.length ? JSON.stringify(saved) !== JSON.stringify(this.assignments) :
            this.assignments.some(slot => slot.playerId || slot.playingPlayerId);
    }
    get ownSlot(): LadderSlot | undefined { return this.details?.slots.find(s => s.playerId === this.ownPlayer); }
    get ownStanding(): LadderStanding | undefined { return this.standings.find(s => s.playerId === this.ownPlayer); }
    get nextWeek(): LadderWeek | undefined {
        return this.weeks.find(w => w.weekNumber === (this.details?.week.weekNumber ?? 0)+1);
    }
    get weekPath(): string { return '/' + this.selectedWeek; }
    get filteredStandings(): LadderStanding[] {
        const rows = this.standings.filter(s => s.name.toLowerCase().includes(this.search.trim().toLowerCase()));
        return rows.sort((a,b) => b[this.sort] - a[this.sort] || a.name.localeCompare(b.name));
    }
    get currentCourts(): number[] {
        return Array.from({length:this.currentRoster?.rules.courts ?? 0}, (_,index) => index+1);
    }
    get finalizedWeeks(): LadderWeek[] { return this.weeks.filter(week => !!week.finalizedUtc); }
    get isPlayerLanding(): boolean { return this.home || this.playerView && this.view === 'Ladder Standings'; }
    courtPlayerNames(court: number): string {
        return this.currentSlots(court,true).map(slot => this.name(slot.playerId)).join(', ');
    }
    scrollToCourt(court: number): void {
        document.getElementById('ladder-court-'+court)?.scrollIntoView({block:'start'});
    }
    get myCourt(): LadderSlot | undefined { return this.currentRoster?.slots.find(slot => slot.playerId === this.ownPlayer); }
    get latestMovement() {
        const week = this.latestFinalized?.weekNumber;
        const entries = this.standings.flatMap(player => player.history.filter(entry => entry.weekNumber === week));
        return {
            promoted: entries.filter(entry => entry.nextCourt < entry.court),
            relegated: entries.filter(entry => entry.nextCourt > entry.court),
            stayed: entries.filter(entry => entry.nextCourt === entry.court).length
        };
    }
    get latestFinalized(): LadderWeek | undefined { return this.weeks.find(week => !!week.finalizedUtc); }
    currentSlots(court: number, includeFiltered = false): LadderSlot[] {
        return (this.currentRoster?.slots ?? []).filter(slot => slot.court === court &&
            (includeFiltered || this.matchesPlayer(slot))).sort((a,b) => a.seat-b.seat);
    }
    matchesPlayer(slot: LadderSlot): boolean {
        return this.name(slot.playerId).toLowerCase().includes(this.search.trim().toLowerCase());
    }
    currentCourt(row: LadderStanding): number {
        return this.currentRoster?.slots.find(slot => slot.playerId === row.playerId)?.court ?? 0;
    }
    currentMove(slot: LadderSlot): string {
        const latest = this.standing(slot.playerId)?.history.at(-1);
        return latest?.weekNumber === this.latestFinalized?.weekNumber && latest ?
            this.movementLabel(latest.court,latest.nextCourt) : '—';
    }
    historyCourtCount(row: LadderStanding): number {
        return Math.max(this.currentCourts.length,...row.history.map(week => week.court));
    }
    pendingHistoryPlacement(row: LadderStanding): {week:number;court:number} | undefined {
        const week = this.currentRoster?.week.weekNumber;
        const court = this.currentCourt(row);
        return week && court && !row.history.some(entry => entry.weekNumber === week) ? {week,court} : undefined;
    }
    get historyOptions(): {id:number;name:string}[] {
        const players = new Map(this.standings.map(row => [row.playerId,row.name]));
        for (const slot of this.currentRoster?.slots ?? []) players.set(slot.playerId,this.name(slot.playerId));
        const query = this.historySearch.trim().toLowerCase();
        return [...players].filter(([id,name]) => id === this.historyPlayer || name.toLowerCase().includes(query))
            .map(([id,name]) => ({id,name})).sort((a,b) => a.name.localeCompare(b.name));
    }
    showPlayerHistory(id: number, event: MouseEvent): void {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        this.historyPlayer = id;
        this.historySearch = '';
        this.openView('Movement History');
    }
    subPercentAt(playerId: number): number | null {
        const through = this.details?.week.weekNumber ?? 0;
        const history = this.standing(playerId)?.history.filter(row => row.weekNumber <= through) ?? [];
        const total = history.reduce((sum,row) => sum+row.seasonPoints,0);
        const substitute = history.reduce((sum,row) => sum+(row.usedSubstitute ? row.seasonPoints : 0),0);
        return total > 0 && substitute >= 0 && substitute <= total ? 100*substitute/total : null;
    }
    courtPosition(row: LadderStanding): number {
        return 1 + this.standings.filter(other => this.currentCourt(other) === this.currentCourt(row) && other.total > row.total).length;
    }
    seasonRank(row: LadderStanding): number { return 1 + this.standings.filter(other => other.total > row.total).length; }
    seasonTotal(playerId: number): number {
        const week = this.details?.week.weekNumber ?? 0;
        return this.standing(playerId)?.history.filter(row => row.weekNumber <= week)
            .reduce((sum,row) => sum + row.seasonPoints,0) ?? 0;
    }
    pendingSeasonTotal(result: LadderResult): number {
        const credit = result.usedSubstitute && this.rules?.creditSubstitutePoints === false ? 0 : result.adjustedPoints;
        return this.seasonTotal(result.playerId) + credit;
    }
    standing(playerId: number): LadderStanding | undefined { return this.standings.find(s => s.playerId === playerId); }
    assignedSlot(playerId: number): LadderSlot | undefined { return this.details?.slots.find(s => s.playerId === playerId); }
    courtNames(court: number): string { return this.names(this.slots(court).map(slot => slot.playerId)); }
    slots(court: number): LadderSlot[] { return this.assignments.filter(s => s.court === court); }
    occupiedSlots(court: number): LadderSlot[] { return this.slots(court).filter(slot => slot.playerId); }
    publishedSlots(court: number): LadderSlot[] { return this.publishedWeek?.slots.filter(slot => slot.court === court) ?? []; }
    placedOnCourt(court: number): number { return this.occupiedSlots(court).length; }
    games(court: number): LadderGame[] { return this.details?.games.filter(g => g.court === court) ?? []; }
    scoredOnCourt(court: number): number { return this.games(court).filter(game => game.firstScore != null && game.secondScore != null).length; }
    scoreKey(game: LadderGame): string { return game.court + ':' + game.number; }
    name(id: number): string {
        if (!id) return 'Open position';
        const player = this.details?.players.find(p => p.id === id) ?? this.roster.find(p => p.id === id) ??
            this.publishedWeek?.players.find(p => p.id === id) ?? this.currentRoster?.players.find(p => p.id === id);
        return player ? player.firstName+' '+player.lastName : this.standings.find(s => s.playerId === id)?.name ?? 'Player '+id;
    }
    substituteLabel(slot?: LadderSlot): string {
        if (!slot) return '';
        if (slot.subPlaying) return slot.substituteName ? 'Sub: '+slot.substituteName : 'Sub';
        return slot.playingPlayerId !== slot.playerId ? 'Sub: '+this.name(slot.playingPlayerId) : '';
    }
    setSubstituteName(slot: LadderSlot, name: string): void {
        slot.subPlaying = true;
        slot.substituteName = name;
    }
    names(ids: number[]): string {
        return ids.map(id => {
            const sub = this.substituteLabel(this.assignedSlot(id));
            return this.name(id) + (sub ? ' ('+sub+')' : '');
        }).join(', ');
    }
    setSubstitute(slot: LadderSlot, checked: boolean): void {
        slot.subPlaying = checked;
        if (!checked) slot.substituteName = null;
    }
    canPlace(id: number): boolean {
        const target = this.availableSeat;
        return !!target && target.playerId !== id && (!target.playerId || this.assignments.some(slot => slot.playerId === id)) &&
            !this.assignments.some(slot => slot.playingPlayerId === id && slot.playerId !== id);
    }
    openView(view: View, court?: number | null): void {
        if ((this.correctionDraftPending || this.finalizedCorrection?.busy) && view !== this.view) { this.error = 'Apply or discard the correction draft before changing sections.'; return; }
        if (this.substituteDrafts.length && view !== 'Courts' && view !== 'Attendance and Substitutes') {
            this.error = 'Save substitute changes before leaving the court roster.';
            return;
        }
        const changed = view !== this.view;
        this.view = view;
        this.viewCourt = court === undefined ? this.defaultCourt(view) : court;
        if (changed) {
            this.focusedSection = undefined;
            this.saveSectionInUrl();
        }
    }
    selectManagementSection(key: string, select: HTMLSelectElement): void {
        const section = this.sections.find(item => item.key === key);
        if (section && section.view !== this.view) this.openView(section.view);
        select.value = this.activeSection;
    }
    playerDetailsPinned(slot: LadderSlot): boolean {
        const saved = this.details?.slots.find(row => row.playerId === slot.playerId);
        return !!saved && (saved.subPlaying !== slot.subPlaying || (saved.substituteName ?? '') !== (slot.substituteName ?? '') ||
            saved.deduction !== slot.deduction || saved.deductionReason !== slot.deductionReason);
    }
    togglePlayerDetails(slot: LadderSlot): void {
        if (this.playerDetailsPinned(slot)) return;
        if (this.expandedPlayers.has(slot.playerId)) this.expandedPlayers.delete(slot.playerId);
        else this.expandedPlayers.add(slot.playerId);
    }
    setWeeklyStanding(weekly: boolean): void {
        this.weeklyStanding = weekly;
        this.saveSectionInUrl();
    }
    private saveSectionInUrl(): void {
        if (this.guided || this.home || this.playerView) return;
        const [path, search] = this.location.path().split('?');
        const query = new URLSearchParams(search);
        query.set('view', this.view === 'Ladder Standings' && this.weeklyStanding ? 'Weekly Standings' : this.activeSection);
        this.location.replaceState(path, query.toString());
    }
    onSectionKeydown(event: KeyboardEvent): void {
        const strip = this.sectionTabs?.nativeElement;
        if (!strip || !(event.target instanceof HTMLButtonElement)) return;
        const tabs = Array.from(strip.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const index = tabs.indexOf(event.target);
        if (index < 0) return;
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
            event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length :
            event.key === 'ArrowRight' ? (index + 1) % tabs.length : -1;
        if (next < 0) return;
        event.preventDefault();
        const tab = tabs[next];
        this.focusedSection = tab.dataset['section'];
        tab.focus({preventScroll: true});
    }
    onSectionFocusout(event: FocusEvent): void {
        if (!this.sectionTabs?.nativeElement?.contains(event.relatedTarget as Node | null)) this.focusedSection = undefined;
    }
    private defaultCourt(view: View): number | null {
        if (view === 'Weekly Games') return this.nextUnfinished?.court ?? 1;
        return view === 'Results' ? this.resultsCourt : null;
    }
    chooseCourt(court: number | null, results: boolean): void {
        this.viewCourt = court;
        if (results) this.resultsCourt = court;
    }
    private readonly pageReadiness = inject(PageReadiness);

    async selectWeek(id: number): Promise<void> {
        if (this.correctionDraftPending || this.finalizedCorrection?.busy) { this.error = 'Apply or discard the correction draft before changing weeks.'; return; }
        if (this.guided) {
            if (!await this.canLeaveWizard()) return;
            await this.pageReadiness.rebuild(() => this.run(async () => {
                this.date = this.suggestedDate = '';
                await this.readWeek(id);
                this.resumeWizard(false);
            }));
            return;
        }
        const unsubmittedScores = this.editable && this.details?.games.some(game => {
            const draft = this.scores[this.scoreKey(game)];
            return draft.first !== game.firstScore || draft.second !== game.secondScore;
        });
        if ((unsubmittedScores || this.assignmentsDirty) && !window.confirm('Discard the unsaved edits for this week?')) return;
        await this.pageReadiness.rebuild(() => this.run(async () => {
            await this.readWeek(id);
            if (this.playerView || this.home) return;
            const [path, search] = this.location.path().split('?');
            const query = new URLSearchParams(search);
            if (query.has('week')) {
                query.set('week', String(id));
                this.location.replaceState(path, query.toString());
            }
        }));
    }
    chooseWizardWeek(event: Event): void {
        const select = event.target as HTMLSelectElement;
        const id = Number(select.value);
        select.value = String(this.selectedWeek);
        void this.selectWeek(id);
    }
    async refreshAttendance(): Promise<void> { await this.run(() => this.readRoster(),'Attendance refreshed.'); }
    selectPlacement(court: number, seat: number | null = null): void {
        this.targetCourt = court;
        this.targetSeat = seat;
        this.editingCourts = true;
    }
    focusPlacement(court: number, seat: number | null = null): void {
        this.selectPlacement(court,seat);
        requestAnimationFrame(() => document.getElementById('ladder-roster-search')?.focus());
    }
    assignRegistered(id: number): void {
        const target = this.availableSeat;
        if (!this.canEditCourts || !target || !this.canPlace(id)) return;
        const source = this.assignments.find(slot => slot.playerId === id);
        const placement = (slot: LadderSlot) => ({
            playerId:slot.playerId,playingPlayerId:slot.playingPlayerId,subPlaying:slot.subPlaying,substituteName:slot.substituteName,deduction:slot.deduction,deductionReason:slot.deductionReason
        });
        if (source) {
            const previous = placement(target);
            Object.assign(target,placement(source));
            Object.assign(source,previous);
        } else {
            this.setPlayer(target,id);
        }
        this.targetSeat = null;
        this.editingSlot = undefined;
    }
    removeAssignment(slot: LadderSlot): void {
        if (!this.canEditCourts) return;
        this.setPlayer(slot,0);
        this.selectPlacement(slot.court,slot.seat);
        this.editingSlot = undefined;
    }
    editParticipant(slot: LadderSlot): void {
        if (this.canEditCourts) this.editingSlot = this.editingSlot === slot ? undefined : slot;
    }
    private setPlayer(slot: LadderSlot,id: number): void {
        slot.playerId = slot.playingPlayerId = id;
        slot.subPlaying = false;
        slot.substituteName = null;
        slot.deduction = 0;
        slot.deductionReason = null;
    }
    assignRemaining(): void {
        if (!this.canEditCourts || this.details?.games.length) return;
        const assigned = new Set(this.assignments.flatMap(slot => [slot.playerId,slot.playingPlayerId]));
        const remaining = this.roster.filter(player => !assigned.has(player.id));
        this.assignments.filter(slot => !slot.playerId).forEach((slot,index) => {
            if (remaining[index]) this.setPlayer(slot,remaining[index].id);
        });
        this.targetSeat = null;
    }
    clearAssignments(): void {
        if (!this.canEditCourts || this.details?.games.length || !this.placed ||
            !window.confirm('Clear all unfinalized assignments from the editor? Saved courts stay in place until you save a complete roster.')) return;
        this.assignments.forEach(slot => this.setPlayer(slot,0));
        this.editingSlot = undefined;
        this.targetSeat = null;
    }
    randomize(): void {
        if (!this.canEditCourts || this.details?.games.length) return;
        const roster = [...this.roster];
        if (roster.length < this.assignments.length) { this.error = 'Add enough players to fill all courts.'; return; }
        if (this.placed && !window.confirm('Replace the current draft placements with a random draw?')) return;
        for (let index=roster.length-1; index>0; index--) {
            const other = Math.floor(Math.random()*(index+1));
            [roster[index],roster[other]] = [roster[other],roster[index]];
        }
        this.assignments.forEach((slot,index) => this.setPlayer(slot,roster[index].id));
        this.editingSlot = undefined;
        this.targetSeat = null;
    }
    async prepareWeek(): Promise<void> {
        if (this.prepareReason) return;
        await this.run(async () => {
            const created = await firstValueFrom(this.api.post<{id:number}>(this.leagueId,'',{date:this.date}));
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            await this.readWeek(created.id);
            this.calendar = await firstValueFrom(this.api.calendar(this.leagueId));
            this.date = this.suggestedDate = '';
        },'Week 1 prepared.');
    }
    async saveAssignments(confirmAttendance = false): Promise<boolean> {
        if (!this.canEditCourts || this.placed !== this.requiredPlayers || !confirmAttendance && !this.assignmentsDirty) return false;
        await this.change(this.api.put(this.leagueId,this.weekPath+'/assignments',{
            version:this.details?.week.version, confirmAttendance, slots:this.assignments.map(s => ({...s,reason:s.deductionReason}))
        }),confirmAttendance ? 'Attendance review confirmed.' : 'Court assignments saved.');
        return !this.error && this.assignmentsSaved && !this.assignmentsDirty;
    }
    async generate(): Promise<void> {
        if (!this.attendanceReady || this.gamesSaved) return;
        await this.change(this.api.post(this.leagueId,this.weekPath+'/games',{version:this.details?.week.version}),'Weekly games generated.');
        if (!this.error && !this.guided) this.openView('Weekly Games');
    }
    scoreModified(game: LadderGame): boolean {
        const draft = this.scores[this.scoreKey(game)];
        return !!draft && (draft.first !== game.firstScore || draft.second !== game.secondScore);
    }
    validScore(game: LadderGame): boolean {
        const {first,second} = this.scores[this.scoreKey(game)];
        if (first == null || second == null || !this.rules ||
            ![first,second].every(score => Number.isInteger(score) && score >= 0 && score <= 10000)) return false;
        return Math.max(first,second) === Math.max(this.rules.target,Math.min(first,second)+this.rules.margin);
    }
    scoreStatus(game: LadderGame): string {
        const key = this.scoreKey(game);
        if (this.savingScores.has(key)) return 'Saving…';
        if (this.failedScores.has(key)) return 'Save failed';
        if (this.details?.week.finalizedUtc) return 'Finalized';
        if (this.scoreModified(game)) return 'Unsaved Changes';
        return game.firstScore == null ? 'Unentered' : 'Saved';
    }
    pendingCourtScores(court: number): number {
        return this.scoreDrafts.filter(game => game.court === court).length;
    }
    async saveScores(court?: number): Promise<boolean> {
        if (this.busy || !this.editable) return false;
        const pending = this.scoreDrafts.filter(game => court == null || game.court === court);
        if (!pending.length) return true;
        const invalid = pending.filter(game => !this.validScore(game));
        if (invalid.length) {
            this.notice = '';
            this.error = 'Enter valid final scores for ' + invalid.map(game => 'Court '+game.court+', game '+game.number).join('; ') + '. No scores were saved.';
            return false;
        }
        return this.sendScores(pending,true);
    }
    async saveScore(game: LadderGame): Promise<void> {
        if (this.busy || !this.editable || !this.validScore(game) || !this.scoreModified(game)) return;
        await this.sendScores([game],false);
    }
    private async sendScores(games: LadderGame[], batch: boolean): Promise<boolean> {
        const details = this.details!;
        const entries = games.map(game => ({
            court:game.court, game:game.number, ...this.scores[this.scoreKey(game)]
        }));
        this.savingScores = new Set(games.map(game => this.scoreKey(game)));
        for (const key of this.savingScores) this.failedScores.delete(key);
        let saved = false;
        await this.run(async () => {
            const version = details.week.version;
            const first = entries[0];
            const request = batch ? this.api.put<{version:string}>(this.leagueId,this.weekPath+'/scores',{version,scores:entries}) :
                this.api.put<{version:string}>(this.leagueId,this.weekPath+'/games/'+first.court+'/'+first.game,
                    {version,first:first.first,second:first.second});
            const result = await firstValueFrom(request);
            details.week.version = result.version;
            for (const [index,game] of games.entries()) {
                game.firstScore = entries[index].first;
                game.secondScore = entries[index].second;
            }
            saved = true;
            this.movement = undefined;
            details.results = null;
            if (this.gamesSaved && this.scored === details.games.length) {
                const latest = await firstValueFrom(this.api.week(this.leagueId,this.selectedWeek));
                if (latest.week.version === result.version) details.results = latest.results;
                else throw {error:'Scores were saved. Another organizer changed this week afterward. Reload to see the latest results.'};
            }
        },batch ? games.length + (games.length === 1 ? ' game saved.' : ' games saved.') : '');
        if (!saved) for (const key of this.savingScores) this.failedScores.add(key);
        this.savingScores.clear();
        return saved && !this.error;
    }
    gamePoint(result: LadderResult, game: LadderGame): number | null {
        return game.teams.first.includes(result.playerId) ? game.firstScore : game.secondScore;
    }
    get savedMovement(): LadderMove[] {
        return (this.details?.slots ?? []).filter(slot => slot.nextCourt != null)
            .map(slot => ({playerId:slot.playerId,from:slot.court,to:slot.nextCourt!}));
    }
    get nextUnfinished(): LadderGame | undefined {
        return this.details?.games.find(game => game.firstScore == null || game.secondScore == null);
    }
    async focusUnfinished(): Promise<void> {
        if (this.scoreDrafts.length && !await this.saveScores()) return;
        const next = this.viewCourt == null ? this.nextUnfinished :
            this.games(this.viewCourt).find(game => game.firstScore == null || game.secondScore == null) ??
            this.details?.games.find(game => game.court > this.viewCourt! && (game.firstScore == null || game.secondScore == null)) ??
            this.nextUnfinished;
        if (!next) {
            if (!this.scoresComplete) return;
            if (this.guided) await this.goToStep(7);
            else this.openView('Results');
            return;
        }
        this.viewCourt = next.court;
        requestAnimationFrame(() => {
            const input = document.getElementById('ladder-first-'+next.court+'-'+next.number);
            input?.focus({preventScroll:true});
            if (input) this.keepScoreVisible(input, true);
        });
    }
    keepScoreVisible(control: HTMLElement, showRow = false): void {
        const row = control.closest('.matchup');
        const footer = document.querySelector('.wizard-actions')?.getBoundingClientRect();
        const bottom = Math.min(window.innerHeight, footer?.top ?? window.innerHeight) - 12;
        const target = showRow ? row ?? control : control;
        const bounds = target.getBoundingClientRect();
        if (bounds.top < 12 || bounds.bottom > bottom) target.scrollIntoView({block:'center'});
    }
    movementLabel(from: number,to?: number|null): string {
        return to == null ? 'Pending' : to < from ? 'Up' : to > from ? 'Down' : 'Stay';
    }
    movementResult(playerId: number): {rank:number; points:number; restricted:boolean} | undefined {
        const court = this.details?.results?.find(row => row.results.some(player => player.playerId === playerId));
        const player = court?.results.find(row => row.playerId === playerId);
        if (!court || !player) return undefined;
        return { rank: 1 + court.results.filter(row => row.adjustedPoints > player.adjustedPoints).length,
            points:player.adjustedPoints, restricted:player.usedSubstitute && !!this.details?.rules.restrictSubstitutes };
    }
    movementCount(direction: number): number {
        return this.movement?.filter(move => Math.sign(move.to-move.from) === direction).length ?? 0;
    }
    private movementInput(confirmed: boolean) {
        return {version:this.details?.week.version,confirmed,reviewedMoves:confirmed ? this.movement : null};
    }
    async preview(): Promise<void> {
        this.movement = undefined;
        await this.run(async () => {
            const result = await firstValueFrom(this.api.post<{moves:LadderMove[]}>(this.leagueId,this.weekPath+'/movement',this.movementInput(false)));
            this.movement = result.moves;
        });
    }
    async finalize(): Promise<void> {
        const current = this.details;
        const movement = this.movement;
        if (!current || this.busy || !movement || !this.scoresComplete) return;
        const moving = movement.filter(move => move.from !== move.to).length;
        const approved = await this.confirm({
            title:'Finalize Week '+current.week.weekNumber+'?',
            action:'Finalize Week',
            details:[
                {label:'League',value:this.leagueName},
                {label:'League date',value:formatDate(current.week.gameDate+'T12:00:00Z','longDate','en-US','UTC')},
                {label:'Courts',value:current.rules.courts},
                {label:'Games completed',value:this.scored+' / '+current.games.length},
                {label:'Missing scores',value:current.games.length-this.scored},
                {label:'Players moving',value:moving},
                {label:'Movement',value:'Ready'},
                {label:'Blocking exceptions',value:'None'}
            ],
            message:'This finalizes the week’s scores and approved movement. Next week’s assignments are published separately.'
        });
        if (!approved || this.busy || this.details !== current || this.movement !== movement) return;
        await this.change(this.api.post(this.leagueId,this.weekPath+'/finalize',this.movementInput(true)),'Week finalized.');
        if (this.error) this.movement = undefined;
        if (this.guided && this.details?.week.finalizedUtc) this.enterStep(10);
    }
    async publish(): Promise<void> {
        const current = this.details;
        const date = current?.nextScheduledDate;
        if (this.busy || !current?.week.finalizedUtc || !date || this.nextWeek) return;
        await this.run(async () => {
            await firstValueFrom(this.api.post(this.leagueId,this.weekPath+'/next',{version:current.week.version,date,reassign:this.nextStructureChanged,reviewedRules:current.nextRules}));
            await this.readPublication();
        },'Next week’s courts are ready.');
    }
    async reloadPublication(): Promise<void> { await this.run(() => this.readPublication()); }
    private async readPublication(): Promise<void> {
        this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
        await this.readWeek(this.selectedWeek);
        this.calendar = await firstValueFrom(this.api.calendar(this.leagueId));
    }
    async openPublishedWeek(id: number): Promise<void> {
        await this.selectWeek(id);
        if (!this.guided && !this.playerView && this.selectedWeek === id) this.openView('Courts');
    }
    async reloadAfterCorrection(): Promise<void> {
        await this.run(async () => {
            const court = this.viewCourt;
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            await this.readWeek(this.selectedWeek);
            this.viewCourt = court;
        });
    }
    private async change(request: Observable<unknown>, message: string): Promise<void> {
        await this.run(async () => {
            await firstValueFrom(request);
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            await this.readWeek(this.selectedWeek);
            this.calendar = await firstValueFrom(this.api.calendar(this.leagueId));
        },message);
    }
    private async run(action: () => Promise<void>, message = ''): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.error = this.notice = '';
        try { await action(); this.notice = message; }
        catch (error) {
            const payload = (error as {error?:string|{message?:string}}).error;
            this.error = (typeof payload === 'string' ? payload : payload?.message) || 'The ladder request failed. Refresh and try again.';
        } finally { this.busy = false; }
    }
    printScoreSheets(): void {
        if (!this.details?.games.length) return;
        const opened = openLadderScoreSheets(this.details,this.leagueName,id => this.names([id]),{
            court:this.printCourt,savedScores:this.printSavedScores,tally:this.printTally
        });
        if (!opened) this.error = 'Allow pop-ups to open the score sheet preview.';
    }
    print(): void { window.print(); }
}
