import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { LoginService } from '../services/login.service';
import { LeagueService } from '../services/league.service';
import { LadderApi, LadderDetails, LadderGame, LadderMove, LadderPlayer, LadderResult, LadderRules, LadderSlot, LadderStanding, LadderWeek } from './ladder-api';
import { LadderScoreCorrectionComponent } from '../scrambler/ladder-score-correction.component';
import { EventFacilityComponent } from '../facilities/event-facility.component';

type View = 'Courts' | 'Weekly Games' | 'Results' | 'Ladder Standings' | 'Movement History';

@Component({
    selector: 'app-ladder',
    imports: [FormsModule, DecimalPipe, NgTemplateOutlet, RouterLink, LadderScoreCorrectionComponent, EventFacilityComponent],
    changeDetection: ChangeDetectionStrategy.Eager,
    templateUrl: './ladder.component.html',
    styleUrl: './ladder.component.css'
})
export class LadderComponent implements OnInit {
    @Input() leagueId = 0;
    @Input() home = false;
    @Output() claimPlayer = new EventEmitter<void>();
    readonly views: View[] = ['Courts','Weekly Games','Results','Ladder Standings','Movement History'];
    view: View = 'Courts';
    weeks: LadderWeek[] = [];
    details?: LadderDetails;
    selectedWeek = 0;
    standings: LadderStanding[] = [];
    roster: LadderPlayer[] = [];
    substitutes: LadderPlayer[] = [];
    assignments: LadderSlot[] = [];
    attendance = new Set<number>();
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
    search = '';
    substituteSearch = '';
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
    exchanges: number[] = [];
    tieRanks: Record<number, number | null> = {};
    overrides: Record<number, number | null> = {};
    movementReason = '';
    sort: 'season' | 'court' = 'season';
    scores: Record<string,{first:number|null;second:number|null}> = {};

    constructor(private route: ActivatedRoute, private api: LadderApi, private login: LoginService, private leagues: LeagueService) {}

    ngOnInit(): void {
        this.leagueId ||= Number(this.route.snapshot.paramMap.get('leagueId'));
        if (!this.home) this.leagues.selectNavigationLeague(this.leagueId).subscribe();
        const requested = this.route.snapshot.queryParamMap.get('view');
        if (this.views.includes(requested as View)) this.view = requested as View;
        this.historyPlayer = Number(this.route.snapshot.queryParamMap.get('playerId')) || 0;
        this.login.getUsersPlayer().subscribe({next: player => {
            this.ownPlayer = player?.playerId ?? 0;
            this.profileChecked = true;
            if (!this.historyPlayer) this.historyPlayer = this.ownPlayer;
        }, error: error => { this.profileChecked = error.status === 404; }});
        void this.run(async () => {
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            if (this.weeks.length) await this.readWeek(Number(this.route.snapshot.queryParamMap.get('week')) || this.weeks[0].id);
            else if (!this.home) {
                try {
                    const setup = await firstValueFrom(this.api.setup(this.leagueId));
                    this.canManage = true;
                    this.setupRules = setup.rules;
                    this.rulesConfigured = setup.configured;
                    this.date = setup.firstDate ?? '';
                    await this.readRoster();
                }
                catch (error) { if ((error as {status?:number}).status !== 403) throw error; }
            }
            this.loaded = true;
        });
    }

    private async readWeek(id: number): Promise<void> {
        const details = await firstValueFrom(this.api.week(this.leagueId,id));
        this.selectedWeek = id;
        this.details = details;
        this.canManage = details.canManage && !this.home;
        this.assignments = details.slots.length ? details.slots.map(row => ({...row})) :
            Array.from({length:details.rules.courts*6},(_,index) => ({
                court: Math.floor(index/6)+1, seat: index%6+1, playerId:0, playingPlayerId:0, deduction:0
            }));
        this.scores = Object.fromEntries(details.games.map(game => [this.scoreKey(game),{first:game.firstScore,second:game.secondScore}]));
        this.editingCourts = !details.slots.length;
        this.targetCourt = 1;
        this.viewCourt = null;
        this.targetSeat = null;
        this.editingSlot = undefined;
        this.exchanges = Array.from({length:details.rules.courts-1},() => details.rules.exchanges);
        this.movement = undefined;
        this.tieRanks = {};
        this.overrides = {};
        this.movementReason = '';
        this.showCorrections = false;
        if (this.canManage) await this.readRoster();
    }

    private async readRoster(): Promise<void> {
        const roster = await firstValueFrom(this.api.roster(this.leagueId,this.details?.week.gameDate));
        this.roster = roster.players;
        this.attendance = new Set(roster.attended);
    }

    get courts(): number[] { return Array.from({length:this.details?.rules.courts ?? 0},(_,i) => i+1); }
    get rules(): LadderRules | undefined { return this.details?.rules ?? this.setupRules; }
    get requiredPlayers(): number { return (this.rules?.courts ?? 0) * 6; }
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
        return current.slots.length === this.requiredPlayers ? 'Ready to generate games' : 'Court assignments incomplete';
    }
    get prepareReason(): string {
        if (!this.rulesConfigured) return 'Save your Ladder Season Rules before preparing Week 1.';
        if (!this.date) return 'Choose the first league date to prepare Week 1.';
        return '';
    }
    get nextAction(): {label:string; view:View} {
        if (this.details?.week.finalizedUtc) return {label:this.nextWeek ? 'Review Finalized Results' : 'Publish Next Week',view:'Results'};
        if (!this.details?.games.length) return {label:this.details?.slots.length ? 'Generate Weekly Games' : 'Assign Players to Courts',view:'Courts'};
        return this.scored === this.details.games.length ? {label:'Review Results and Movement',view:'Results'} :
            {label:'Enter Scores',view:'Weekly Games'};
    }
    get leagueName(): string { return this.leagues.leaguesAvailable.find(league => league.id === this.leagueId)?.leagueName ?? ''; }
    get scored(): number { return this.details?.games.filter(g => g.firstScore != null && g.secondScore != null).length ?? 0; }
    get editable(): boolean { return this.canManage && !!this.details && !this.details.week.finalizedUtc; }
    get canEditCourts(): boolean { return this.editable && !this.scored; }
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
        return this.sort === 'court' ? rows.sort((a,b) => this.currentCourt(a)-this.currentCourt(b) || this.courtPosition(a)-this.courtPosition(b)) : rows;
    }
    currentCourt(row: LadderStanding): number { return row.currentCourt; }
    courtPosition(row: LadderStanding): number {
        return 1 + this.standings.filter(other => this.currentCourt(other) === this.currentCourt(row) && other.total > row.total).length;
    }
    seasonRank(row: LadderStanding): number { return 1 + this.standings.filter(other => other.total > row.total).length; }
    seasonTotal(playerId: number): number {
        const week = this.details?.week.weekNumber ?? 0;
        return this.standing(playerId)?.history.filter(row => row.weekNumber <= week)
            .reduce((sum,row) => sum + row.seasonPoints,0) ?? 0;
    }
    standing(playerId: number): LadderStanding | undefined { return this.standings.find(s => s.playerId === playerId); }
    assignedSlot(playerId: number): LadderSlot | undefined { return this.details?.slots.find(s => s.playerId === playerId); }
    courtNames(court: number): string { return this.names(this.slots(court).map(slot => slot.playerId)); }
    slots(court: number): LadderSlot[] { return this.assignments.filter(s => s.court === court); }
    occupiedSlots(court: number): LadderSlot[] { return this.slots(court).filter(slot => slot.playerId); }
    placedOnCourt(court: number): number { return this.occupiedSlots(court).length; }
    games(court: number): LadderGame[] { return this.details?.games.filter(g => g.court === court) ?? []; }
    scoredOnCourt(court: number): number { return this.games(court).filter(game => game.firstScore != null && game.secondScore != null).length; }
    scoreKey(game: LadderGame): string { return game.court + ':' + game.number; }
    name(id: number): string {
        if (!id) return 'Open position';
        const player = this.details?.players.find(p => p.id === id) ?? this.roster.find(p => p.id === id) ?? this.substitutes.find(p => p.id === id);
        return player ? player.firstName+' '+player.lastName : this.standings.find(s => s.playerId === id)?.name ?? 'Player '+id;
    }
    names(ids: number[]): string {
        return ids.map(id => this.name(this.details?.slots.find(s => s.playerId === id)?.playingPlayerId ?? id)).join(', ');
    }
    participants(slot: LadderSlot): LadderPlayer[] {
        const unique = new Map([...this.roster,...(this.details?.players ?? []),...this.substitutes].map(p => [p.id,p]));
        const playing = new Set(this.assignments.filter(row => row !== slot).map(row => row.playingPlayerId));
        return [...unique.values()].filter(p => p.id !== slot.playerId && !playing.has(p.id));
    }
    canPlace(id: number): boolean {
        const target = this.availableSeat;
        return !!target && target.playerId !== id && (!target.playerId || this.assignments.some(slot => slot.playerId === id)) &&
            !this.assignments.some(slot => slot.playingPlayerId === id && slot.playerId !== id);
    }
    openView(view: View, court: number | null = null): void { this.view = view; this.viewCourt = court; }
    async selectWeek(id: number): Promise<void> {
        const unsubmittedScores = this.editable && this.details?.games.some(game => {
            const draft = this.scores[this.scoreKey(game)];
            return draft.first !== game.firstScore || draft.second !== game.secondScore;
        });
        if ((unsubmittedScores || this.assignmentsDirty) && !window.confirm('Discard the unsaved edits for this week?')) return;
        await this.run(() => this.readWeek(id));
    }
    async refreshAttendance(): Promise<void> { await this.run(() => this.readRoster(),'Attendance refreshed.'); }
    async findSubstitutes(): Promise<void> {
        const query = this.substituteSearch.trim();
        if (query.length < 2) return;
        await this.run(async () => { this.substitutes = await firstValueFrom(this.api.substitutes(query)); },
            'Substitute search updated.');
    }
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
            playerId:slot.playerId,playingPlayerId:slot.playingPlayerId,deduction:slot.deduction,deductionReason:slot.deductionReason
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
            this.date = '';
        },'Week 1 prepared.');
    }
    async saveAssignments(): Promise<void> {
        if (!this.canEditCourts || this.placed !== this.requiredPlayers || !this.assignmentsDirty) return;
        if (this.details?.games.length && !window.confirm('Changing court assignments removes this week’s unscored games. Continue?')) return;
        await this.change(this.api.put(this.leagueId,this.weekPath+'/assignments',{
            version:this.details?.week.version, slots:this.assignments.map(s => ({...s,reason:s.deductionReason}))
        }),'Court assignments saved.');
    }
    async generate(): Promise<void> {
        if (this.assignmentsDirty) return;
        await this.change(this.api.post(this.leagueId,this.weekPath+'/games',{version:this.details?.week.version}),'Weekly games generated.');
        if (!this.error) this.view = 'Weekly Games';
    }
    async saveScore(game: LadderGame): Promise<void> {
        await this.run(async () => {
            const score = this.scores[this.scoreKey(game)];
            const result = await firstValueFrom(this.api.put<{version:string}>(this.leagueId,
                this.weekPath+'/games/'+game.court+'/'+game.number,{version:this.details?.week.version,...score}));
            if (this.details) this.details.week.version = result.version;
            game.firstScore = score.first;
            game.secondScore = score.second;
            this.movement = undefined;
            if (this.details?.games.length === this.scored)
                this.details.results = (await firstValueFrom(this.api.week(this.leagueId,this.selectedWeek))).results;
            else if (this.details) this.details.results = null;
        },'Game score saved.');
    }
    gamePoint(result: LadderResult, game: LadderGame): number | null {
        return game.teams.first.includes(result.playerId) ? game.firstScore : game.secondScore;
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
    private movementInput(confirmed: boolean) {
        const entries = Object.entries(this.tieRanks).filter(([,rank]) => rank != null);
        const changes = Object.entries(this.overrides).filter(([,court]) => court != null);
        const changed = this.exchanges.some(value => value !== this.details?.rules.exchanges);
        return {version:this.details?.week.version,exchanges:changed ? this.exchanges : null,
            tieRanks:entries.length ? Object.fromEntries(entries) : null,
            overrides:changes.length ? Object.fromEntries(changes) : null,reason:this.movementReason,confirmed};
    }
    async preview(): Promise<void> {
        this.movement = undefined;
        await this.run(async () => {
            const result = await firstValueFrom(this.api.post<{moves:LadderMove[]}>(this.leagueId,this.weekPath+'/movement',this.movementInput(false)));
            this.movement = result.moves;
        });
    }
    async finalize(): Promise<void> {
        if (!this.movement || !window.confirm('Finalize this week’s scores and publish the reviewed court movement?')) return;
        await this.change(this.api.post(this.leagueId,this.weekPath+'/finalize',this.movementInput(true)),'Week finalized.');
    }
    async publish(): Promise<void> {
        if (!window.confirm('Create the next week using the finalized court assignments?')) return;
        await this.run(async () => {
            await firstValueFrom(this.api.post(this.leagueId,this.weekPath+'/next',{version:this.details?.week.version,date:this.date}));
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            await this.readWeek(this.weeks[0].id);
            this.view = 'Courts';
            this.date = '';
        },'Next week’s courts are ready.');
    }
    async reloadAfterCorrection(): Promise<void> {
        await this.run(async () => {
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            this.details = await firstValueFrom(this.api.week(this.leagueId,this.selectedWeek));
        });
    }
    private async change(request: Observable<unknown>, message: string): Promise<void> {
        await this.run(async () => {
            await firstValueFrom(request);
            this.weeks = await firstValueFrom(this.api.weeks(this.leagueId));
            this.standings = await firstValueFrom(this.api.standings(this.leagueId));
            await this.readWeek(this.selectedWeek);
        },message);
    }
    private async run(action: () => Promise<void>, message = ''): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.error = this.notice = '';
        try { await action(); this.notice = message; }
        catch (error) {
            this.error = (error as {error?:{message?:string}}).error?.message || 'The ladder request failed. Refresh and try again.';
        } finally { this.busy = false; }
    }
    print(): void { window.print(); }
}
