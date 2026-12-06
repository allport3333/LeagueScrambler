import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, firstValueFrom } from 'rxjs';
import {PlayoffBracketComponent} from './playoff-bracket.component';
import {placementRange, tierName} from './playoff-format.component';
import { EncounterMatrixComponent } from './encounter-matrix.component';
import { availabilityConflicts, divisionConflict, effectiveSplit, ScheduleBookings, separateDivisions } from './schedule-bookings';
import { WizardStepsComponent } from '../wizard-steps.component';
import { Router } from '@angular/router';
import { PageLoadingComponent } from '../page-loading.component';
import { StandingsShareDialogComponent } from '../league-standings/standings-share-dialog.component';
import { renderMatchupPrint } from '../matchup-print';
import { ScheduleCourtCard, ScheduleImageWeek } from '../league-standings/schedule-image';
import { EasternTimestampPipe, WallTimePipe, easternDay, formatCalendarDate, formatScheduleClockText, wallTime } from '../league-time';
import {
  View,
  Settings,
  Court,
  Pair,
  Game,
  Standing,
  Week,
  blankPair,
  blankGame,
  courtKey,
} from './rotating-pairs';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [PlayoffBracketComponent,
    EncounterMatrixComponent,
    WizardStepsComponent,
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    EasternTimestampPipe,
    WallTimePipe,
    RouterLink,
    PageLoadingComponent,
  ],
  templateUrl: './rotating-pairs.component.html',
  styleUrl: './rotating-pairs.component.css',
})
export class RotatingPairsComponent implements OnInit {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private destroy = inject(DestroyRef);
  @ViewChild('sheets') set printSheet(element: ElementRef<HTMLElement> | undefined) {
    this.sheets = element;
    if (element && this.route.snapshot.queryParamMap.get('print') === 'courts')
      requestAnimationFrame(() => { if (this.sheets === element) this.print(false, window); });
  }
  sheets?: ElementRef<HTMLElement>;
  @ViewChild('scheduleSheet') scheduleSheet?: ElementRef<HTMLElement>;
  id: number;
  mode: string;
  date = '';
  tab = '';
  busy = false;
  loading = true;
  error = '';
  message = '';
  archived = false;
  data: View;
  settings: Settings;
  reason = '';
  search = '';
  pair = blankPair();
  cancelConfirmed = false;
  attendanceChanges: Record<string, Record<string, number[] | null>> = {};
  partialMode = new Set<string>();
  readonly gameNumbers = [1,2,3,4,5,6];
  scoreDrafts: Record<string, Game[]> = {};
  dirty = new Set<string>();
  availability: Record<number, string[]> = {};
  openCourts: Record<string, number[]> = {};
  get courtNumbers() {
    return Array.from({ length: this.data.season.settings.courts }, (_, i) => i + 1);
  }
  toggleCourt(time: string, n: number, open: boolean) {
    const current = this.openCourts[time] ?? [];
    this.openCourts[time] = open ? [...current, n] : current.filter((value) => value !== n);
  }
  newDate = '';
  purpose = 'Seeding';
  number = 1;
  slot = '';
  assignment: number[] = [0, 0, 0, 0];
  gold: number[] = [];
  goldCount = 0;
  effective = '';
  divisionPreview = false;
  showSeason = false;
  tieOrder: number[] = [];
  tieKey = '';
  originCourt: Court;
  destinationDate = '';
  skillException = false;
  splitPair = false;
  selectedStats = 0;
  original: number;
  substitute: number;
  from = 1;
  through = 6;
  selectedCourt = '';
  printCourt = '';
  editingCourts = new Set<string>();
  readonly nonzero = (id: number) => id > 0;
  readonly sides = ['left', 'right'] as const;
  editingDivisions = false;
  divisionDirty = false;
  divisionRevision = 0;
  divisionReason = '';
  get confirmedSplit() {
    return this.data.season.divisions.reduce<(typeof this.data.season.divisions)[number] | undefined>(
      (latest, split) => !latest || split.effective > latest.effective ? split : latest, undefined);
  }
  get staleDivisionDraft() { return this.divisionDirty && this.divisionRevision !== this.data.revision; }
  private get divisionDraftKey() { return 'rotating-pairs:divisions:' + this.id + ':' + this.data.viewerId; }
  resetDivisions(discard = false) {
    const saved = this.confirmedSplit;
    this.divisionRevision = this.data.revision;
    this.goldCount = saved?.gold.length ?? Math.floor(this.active.length / 2);
    this.gold = saved ? saved.gold.filter(id => this.active.some(p => p.id === id)) :
      this.splitRows.slice(0,this.goldCount).map(r => r.id);
    this.effective = '';
    this.divisionReason = '';
    this.divisionDirty = this.divisionPreview = this.editingDivisions = false;
    if (discard) sessionStorage.removeItem(this.divisionDraftKey);
  }
  private restoreDivisionDraft() {
    this.resetDivisions();
    if (this.mode !== 'management' || !this.manager) return;
    const draft = sessionStorage.getItem(this.divisionDraftKey);
    if (!draft) return;
    try {
      const entry = JSON.parse(draft);
      if (!Array.isArray(entry.gold) || !Number.isInteger(entry.revision)) return;
      this.gold = entry.gold;
      this.goldCount = entry.count;
      this.effective = entry.effective;
      this.divisionReason = entry.reason;
      this.divisionRevision = entry.revision;
      this.divisionDirty = this.editingDivisions = true;
    } catch { sessionStorage.removeItem(this.divisionDraftKey); }
  }
  rememberDivisionDraft(resetPreview = true) {
    if (!this.manager || this.archived) return;
    if (resetPreview) this.divisionPreview = false;
    this.divisionDirty = true;
    sessionStorage.setItem(this.divisionDraftKey, JSON.stringify({revision:this.divisionRevision,
      gold:this.gold, count:this.goldCount, effective:this.effective, reason:this.divisionReason}));
  }
  confirmDivisions() {
    if (!this.divisionPreview || this.staleDivisionDraft) return;
    void this.save('division', {date:this.effective, ids:this.gold, reason:this.divisionReason,
      confirm:true, revision:this.divisionRevision}, () => this.resetDivisions(true));
  }
  get seedingComplete() {
    return this.data.completedSeedingDates.length;
  }
  get splitRows() {
    return (this.data.season.divisions.length ? this.data.standings : this.data.seeding).filter((r) =>
      this.active.some((p) => p.id === r.id),
    );
  }
  get unscheduled() {
    const used = new Set(this.courts.flatMap((c) => c.seats.map((s) => s.pairId)));
    return this.active.filter((p) => !used.has(p.id)).map((p) => p.name);
  }
  assignmentName(c: Court) {
    return (c.scheduleColumn ? 'Assignment ' : 'Court ') + c.number;
  }
  playoffTier(c: Court) {
    return c.playoffTier ? tierName(c.playoffTier) + ' · ' + placementRange(c.playoffTier) : '';
  }
  get hasOfficialPoints() {
    return this.data?.standings.some(s => s.history.some(h => !!h.pointsSource));
  }
  readonly calendarLabel = formatCalendarDate;
  courtTeam(c: Court, ids: number[]) {
    return ids.map((id) => c.seats.find((s) => s.pairId === id)?.name || this.pairName(id)).join(' + ');
  }
  courtResults(c: Court) {
    if (c.playoffStage != null) {
      const owner=this.playoffOwner;
      const stage=this.data.playoffs?.[owner?.date]?.[c.seats[0]?.division]?.[c.playoffStage];
      const places=stage?.courts.find(row=>row.number===c.number && row.slot===c.slot)?.places ?? [];
      return places.filter(place=>place.games>0 || place.wins+place.losses>0).map(place=>({
        id:place.id,
        name:c.seats.find(seat=>seat.pairId===place.id)?.name ?? this.pairName(place.id),
        result:{...place, pointsSource:null, outcomeSource:null},
      }));
    }
    return this.data.standings
      .map((row) => ({
        id: row.id,
        name: row.name,
        result: row.history.find((h) => h.date === this.date && h.slot === c.slot && h.court === c.number),
      }))
      .filter((row) => row.result);
  }
  historyRotations(h: { date: string; slot: string; court: number }) {
    const court = this.weeks.find(w => w.date === h.date)?.courts.find(c => c.slot === h.slot && c.number === h.court);
    const rotations = this.data.cards.find(c => c.date === h.date && c.slot === h.slot && c.number === h.court)?.rotations ?? [];
    return rotations.map((r, i) => ({ ...r, firstGame: i * 2 + 1 })).filter((_, i) => court?.games.slice(i * 2, i * 2 + 2).some(g =>
      g && (g.kind !== 'Ordinary' || (g.left != null && g.right != null))));
  }
  tieNames(t: string) {
    return this.data.standings
      .filter((r) => r.tie === t)
      .map((r) => r.name)
      .join(' / ');
  }
  isWinner(g: Game, side: 'left' | 'right') {
    return (
      g?.kind === 'Ordinary' &&
      g.left != null &&
      g.right != null &&
      g[side] > g[side === 'left' ? 'right' : 'left']
    );
  }
  playDay = 'Monday';
  readonly purposes = ['Seeding', 'Position', 'Split', 'Interdivision', 'Playoff'];
  readonly management = ['Overview', 'Pairs', 'Schedule', 'Divisions', 'Results', 'History'];
  readonly steps = ['Week', 'Schedule', 'Participants', 'Scores', 'Results', 'Complete'];
  readonly stepNames = [
    'Select League Week',
    'Review Court Assignments',
    'Review Participants',
    'Enter Scores',
    'Review Results',
    'Complete Week',
  ];
  printSaved = false;
  scoredGames(c: Court) {
    return c.games.filter(g=>g && (g.kind!=='Ordinary' || g.left!=null && g.right!=null)).length;
  }
  get scorecardTab() { return this.tab==='Scores' || this.tab==='Results'; }
  get scored() {
    return this.courts.reduce((sum,c)=>sum+this.scoredGames(c),0);
  }
  get seasonScored() {
    return this.weeks.reduce((sum, week) => week.status === 'Cancelled'
      ? sum
      : week.courts.reduce((total, court) => total + this.scoredGames(court), sum), 0);
  }
  get latestScoredWeek() {
    return this.weeks.reverse().find(week => week.status !== 'Cancelled' && week.courts.some(court => this.scoredGames(court) > 0));
  }
  get totalGames() {
    return this.courts.length * 6;
  }
  get readyToComplete() {
    if (this.totalGames === 0 || this.scored !== this.totalGames) return false;
    const owner=this.playoffOwner;
    return !owner || owner.bracket.every(d=>this.data.playoffs[owner.date][d.format.division]
      .every(result=>d.format.rounds[result.stage].date!==this.date || result.ready));
  }
  get completeLabel() {
    const owner=this.playoffOwner;
    if (!owner?.bracket?.some(d=>d.format.tiered)) return 'Complete Week';
    const dates=new Set(owner.bracket.flatMap(d=>d.format.rounds.map(r=>r.date)));
    if ([...dates].every(date=>date===this.date || this.weeks.some(w=>w.date===date && w.status==='Complete')))
      return 'Complete Playoffs';
    return this.date===owner.date ? 'Complete Opening Round' : 'Complete Playoff Date';
  }
  get optionalParticipants() {
    return !this.settings.signIn && !this.settings.substitutes;
  }
  get step() {
    return this.steps.indexOf(this.tab) + 1;
  }
  get wizardSteps() {
    const published = ['Published', 'Recorded', 'Complete'].includes(this.week?.status);
    const complete = this.week?.status === 'Complete';
    return this.stepNames.map((title, index) => ({
      title,
      optional: index === 2 && this.optionalParticipants,
      available:
        index === 0 || (!!this.week && (index === 1 || (published && (index < 4 || this.scored > 0 || index === 4 && this.week.status === 'Recorded')))),
      complete:
        complete ||
        (index === 0
          ? !!this.week
          : index === 1
            ? published
            : index === 2
              ? published && (this.optionalParticipants || this.week.step > 3)
              : index === 3
                ? this.readyToComplete
                : index === 4 && this.week?.step === 6),
    }));
  }
  get nextWeek() {
    return this.weeks.find((w) => w.date > this.date && !['Complete', 'Recorded', 'Cancelled'].includes(w.status));
  }
  startNextWeek() {
    if (this.nextWeek) {
      this.changeWeek(this.nextWeek.date);
    } else if (this.data.nextCalendarWeek) {
      const next = this.data.nextCalendarWeek;
      void this.save('week', { date: next.date, purpose: next.purpose }, () => {
        this.date = next.date;
        this.selectTab('Week');
      });
    }
  }
  get splitDue() {
    return !this.data.season.divisions.length && this.seedingComplete >= this.settings.seedingWeeks;
  }
  get weekNumber() {
    return this.weeks.findIndex((w) => w.date === this.date) + 1;
  }
  get completedCourts() {
    return this.courts.filter((c) =>
      c.games.every((g) => g && (g.kind !== 'Ordinary' || (g.left != null && g.right != null))),
    ).length;
  }
  private get resumeKey() {
    return 'rotating-pairs-week:' + this.data.viewerId + ':' + this.id;
  }
  moveStep(step: number) {
    if (this.wizardSteps[step - 1]?.available && this.canLeave()) this.selectTab(this.steps[step - 1]);
  }
  advance() {
    const next = this.step === 2 && this.optionalParticipants ? 4 : this.step + 1;
    if (this.step === 4 && this.dirty.size) { this.saveScores(this.courts,true); return; }
    if (['Recorded', 'Complete'].includes(this.week?.status)) {
      this.moveStep(next);
      return;
    }
    if (this.step === 4) {
      this.saveScores(this.courts, true);
      return;
    }
    void this.save('progress', { step: next }, () => this.selectTab(this.steps[next - 1]));
  }
  readonly rounds = [0, 1];
  readonly seats = [0, 1, 2, 3];
  readonly key = courtKey;
  private generation = 0;
  get endpoint() {
    return '/api/leagues/' + this.id + '/rotating-pairs';
  }
  get pairs() {
    return this.data.season.pairs;
  }
  get active() {
    return this.pairs.filter((p) => p.active);
  }
  keepPlayoffScores:Court[] | null=null;
  resetPlayoffScores: Court[] | null=null;
  get publishedPlayoffs(){return this.weeks.filter(w=>w.bracket?.some(d=>d.published>=0));}
  get playoffOwner(){return this.week?.playoffRoot ? this.weeks.find(w=>w.date===this.week.playoffRoot) : this.week?.bracket ? this.week : null;}
  get week() {
    return this.data?.season.weeks.find((w) => w.date === this.date);
  }
  get weeks() {
    return [...this.data.season.weeks].sort((a, b) => a.date.localeCompare(b.date));
  }
  get courts() {
    const courts=this.orderedCourts(this.week);
    const filter=this.route.snapshot.queryParamMap;
    const printing=this.scorecardTab && filter.get('print')==='courts';
    if(this.tab!=='Scores' && !printing)return courts;
    return courts.filter(c=>c.playoffStage==null || this.publishedCourt(c) &&
      (!printing || (!filter.has('division') || filter.get('division')===c.seats[0]?.division) &&
        (!filter.has('stage') || Number(filter.get('stage'))===c.playoffStage)));
  }
  publishedCourt(c:Court) {
    return c.playoffStage==null || this.playoffOwner?.bracket.some(d=>
      d.format.division===c.seats[0]?.division && d.published>=c.playoffStage);
  }
  canEditScores(c:Court) {
    return this.manager && !this.archived && c.seats.length===4 && this.publishedCourt(c) &&
      ['Published','Complete','Recorded'].includes(this.week?.status);
  }
  editingScores(c:Court) {
    return this.canEditScores(c) && (this.editingCourts.has(courtKey(c)) ||
      this.mode==='workspace' && this.tab==='Scores' && this.week.status==='Published');
  }
  orderedCourts(week?: Week) {
    return [...(week?.courts ?? [])].sort((a, b) => (a.slot ?? '').localeCompare(b.slot ?? '') || a.number - b.number);
  }
  get tabs() {
    if (this.mode === 'dashboard') return ['Overview', 'Schedule', 'Standings', 'Results', 'Rules'];
    return this.mode === 'management'
      ? this.management
      : this.mode === 'workspace'
        ? this.steps
        : ['Schedule', 'Standings', 'Results', 'Rules'];
  }
  get manager() {
    return this.data?.canManage && ['management', 'workspace'].includes(this.mode);
  }
  get players() {
    const q = this.search.toLowerCase();
    return this.data.players.filter(
      (p) => p.name.toLowerCase().includes(q) || [this.pair.first, this.pair.second].includes(p.id),
    );
  }
  ngOnInit() {
    combineLatest([this.route.paramMap,this.route.queryParamMap]).pipe(takeUntilDestroyed(this.destroy)).subscribe(([params,query]) => {
      const id=Number(params.get('leagueId'));
      const mode=this.route.snapshot.data.view;
      if(this.data && id===this.id && mode===this.mode && !this.canLeave()) {
        this.rememberView();
        return;
      }
      this.id = id;
      this.mode = mode;
      this.tab = query.get('tab') || (this.mode === 'standings' ? 'Standings' : this.tabs[0]);
      if (this.mode === 'management' && this.tab === 'Settings') {
        void this.router.navigate(['/league-management'], {
          queryParams: { leagueId: this.id, view: 'settings' },
          replaceUrl: true,
        });
        return;
      }
      const oldScoresLink=this.mode==='management' && this.tab==='Scores';
      if (this.mode === 'management' && (this.tab === 'Standings' || oldScoresLink)) this.tab = 'Results';
      if (this.mode === 'management' && this.tab === 'Participants') this.tab = 'Schedule';
      if (!this.tabs.includes(this.tab)) this.tab = this.tabs[0];
      this.selectedStats = Number(query.get('pair')) || 0;
      this.date = query.get('date') ?? '';
      if(oldScoresLink)this.rememberView();
      this.dirty.clear();
      this.editingCourts.clear();
      this.pair = blankPair();
      this.pair.id = Number(query.get('editPair')) || 0;
      this.message = '';
      this.data = null;
      void this.load();
    });
  }
  async load(revision?: number, preserve = false, savedRevision?: number) {
    const request = ++this.generation;
    if (!this.data) this.loading = true;
    this.error = '';
    try {
      const params: Record<string, string> = {};
      if (revision) params['revision'] = String(revision);
      const player = this.route.snapshot.queryParamMap.get('player');
      if (player) params['playerId'] = player;
      const view = await firstValueFrom(this.http.get<View>(this.endpoint, { params }));
      if (request !== this.generation) return;
      if (preserve && this.dirty.size && savedRevision !== view.revision) {
        this.error = 'Another organizer saved changes. Review your pending scores before choosing Reload.';
        return;
      }
      this.archived = !!revision;
      this.playDay = view.playDay;
      const initial = !this.data;
      this.data = view;
      if (this.mode === 'management' && this.pair.id) {
        const savedPair = view.season.pairs.find(p => p.id === this.pair.id);
        this.pair = structuredClone(savedPair ?? blankPair());
      }
      this.settings = structuredClone(view.season.settings);
      if (initial || !this.divisionDirty) this.restoreDivisionDraft();
      const today = easternDay();
      if (!this.week) {
        const open = this.weeks.filter((w) => !['Complete', 'Recorded', 'Cancelled'].includes(w.status));
        const remembered = this.mode === 'workspace' && !this.date && sessionStorage.getItem(this.resumeKey);
        this.date =
          (this.tab === 'Results' ? this.latestScoredWeek?.date : undefined) ??
          open.find((w) => w.date === remembered)?.date ??
          open.find((w) => w.status === 'Published' && w.date <= today)?.date ??
          open.find((w) => w.date >= today)?.date ??
          open.at(-1)?.date ??
          (this.mode === 'workspace' ? '' : this.weeks.at(-1)?.date) ??
          '';
      }
      if (initial && this.mode === 'workspace') {
        const requested = this.route.snapshot.queryParamMap.get('tab') ??
          (this.week && this.week.status !== 'Complete' ? sessionStorage.getItem(this.resumeKey + ':' + this.date) : null);
        const resume = this.week?.status === 'Complete' ? 6 : (this.week?.step ?? 1);
        this.tab =
          requested && this.wizardSteps[this.steps.indexOf(requested)]?.available
            ? requested
            : this.steps[this.wizardSteps[resume - 1]?.available ? resume - 1 : this.week ? 1 : 0];
      }
      this.slot ||= this.settings.slots[0];
      this.setWeek(preserve);
      if (!this.newDate) this.newDate = this.date || this.settings.starts || today;
    } catch (e) {
      if (request === this.generation) this.error = this.failure(e);
    } finally {
      if (request === this.generation) this.loading = false;
    }
  }
  private failure(e: any) {
    return (
      (e.error?.message ? formatScheduleClockText(e.error.message) : null) ??
      (typeof e.error === 'string' && e.error.length < 400 ? e.error : null) ??
      (e.error?.errors ? Object.values(e.error.errors).flat().join(' ') : null) ??
      (e.status === 403
        ? 'You do not have access to this league.'
        : 'Unable to load or save the league. Please retry.')
    );
  }
  canLeave() {
    if (this.busy || this.dirty.size) {
      this.error = 'Save or discard pending court scores before leaving.';
      return false;
    }
    return true;
  }
  @HostListener('window:beforeunload', ['$event']) preventLoss(e: BeforeUnloadEvent) {
    if (this.dirty.size) e.preventDefault();
  }
  changeWeek(date: string) {
    if (this.canLeave()) {
      this.date = date;
      if (this.mode === 'workspace')
        this.tab = this.week?.status === 'Complete' ? 'Complete' : this.steps[(this.week?.step || 1) - 1];
      this.setWeek();
      this.rememberView();
    }
  }
  setWeek(preserve = false) {
    this.cancelConfirmed = false;
    this.availability = structuredClone(this.week?.availability ?? {});
    this.openCourts = structuredClone(
      this.week?.openCourts ??
        Object.fromEntries(this.data.season.settings.slots.map((t) => [t, this.courtNumbers])),
    );
    this.originCourt = null;
    this.destinationDate = this.date;
    this.selectedCourt = this.courts[0] ? courtKey(this.courts[0]) : '';
    this.splitPair = false;
    this.skillException = false;
    if (!preserve) {
      this.attendanceChanges = {};
      this.partialMode.clear();
      this.editingCourts.clear();
      this.scoreDrafts = {};
      this.dirty.clear();
      this.keepPlayoffScores = this.resetPlayoffScores = null;
    }
    for (const c of this.courts)
      if (!this.dirty.has(courtKey(c)))
        this.scoreDrafts[courtKey(c)] = c.games.map((g) => structuredClone(g ?? blankGame()));
  }
  selectTab(tab: string) {
    this.tab = tab;
    this.message = '';
    this.error = '';
    this.rememberView();
  }
  private rememberView() {
    if (this.mode === 'workspace' && this.date) {
      sessionStorage.setItem(this.resumeKey, this.date);
      sessionStorage.setItem(this.resumeKey + ':' + this.date, this.tab);
    }
    const url = new URL(window.location.href);
    url.searchParams.set('tab', this.tab);
    if (this.date) url.searchParams.set('date', this.date);
    window.history.replaceState(window.history.state, '', url);
  }
  async save(action: string, fields: Record<string, unknown> = {}, onSuccess?: (result: {revision:number;pairId?:number}) => void) {
    if (
      this.busy ||
      this.archived ||
      (!this.manager && !(action === 'availability' && this.data.season.settings.reportAvailability))
    )
      return;
    if (this.dirty.size && action !== 'scores') {
      this.error = 'Save or discard pending score edits first.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.message = '';
    try {
      const saved = await firstValueFrom(
        this.http.post<{ revision: number; pairId?: number }>(this.endpoint, {
          action,
          revision: this.data.revision,
          date: this.date,
          reason: this.reason,
          ...fields,
        }),
      );
      onSuccess?.(saved);
      this.reason = '';
      await this.load(undefined, true, saved.revision);
      if (!this.error) this.message = action === 'pair' ? this.pair.name + ' saved.' : 'Saved.';
      else if (action === 'pair') this.error = 'Pair saved. Reload to see the current record. ' + this.error;
      else if (action === 'scores') this.error = 'Court scores saved. Reload to see the current results. ' + this.error;
    } catch (e) {
      this.error = this.failure(e);
      if(action==='scores'){
        const attempted=this.courts.filter(c=>(fields['scores'] as {number:number;slot:string}[]).some(s=>s.number===c.number && s.slot===c.slot));
        if(e?.error?.playoffReset)this.resetPlayoffScores=attempted;
        if(e?.error?.keepPlayoffField)this.keepPlayoffScores=attempted;
      }
    } finally {
      this.busy = false;
    }
  }
  pairName(id: number) {
    return this.pairs.find((p) => p.id === id)?.name ?? 'Open position';
  }
  playerName(id: number) {
    return this.data.players.find((p) => p.id === id)?.name ?? 'Unavailable';
  }
  team(ids: number[]) {
    return ids.map((id) => this.pairName(id)).join(' + ');
  }
  rotations(c: Court) {
    return (
      this.data.cards.find(
        (card) => card.date === this.date && card.slot === c.slot && card.number === c.number,
      )?.rotations ?? []
    );
  }
  editPair(p?: Pair) {
    this.pair = structuredClone(p ?? blankPair());
    this.search = '';
    this.error = this.message = '';
    this.rememberPair();
  }
  private rememberPair() {
    const url = new URL(window.location.href);
    if (this.pair.id) url.searchParams.set('editPair',String(this.pair.id));
    else url.searchParams.delete('editPair');
    window.history.replaceState(window.history.state,'',url);
  }
  savePair() {
    const p = { ...this.pair };
    const existing = this.pairs.find(entry => entry.id === p.id);
    const imported = this.data.season.importedRoster?.[p.id];
    if ((!p.first && (!imported || existing?.first)) || (!p.second && (!imported || existing?.second)) || p.first === p.second) {
      this.error = 'Select different registered players for the pair.';
      this.message = '';
      return;
    }
    p.name = p.name.trim() || [p.first, p.second].filter(Boolean).map(id => this.playerName(id)).join(' / ');
    void this.save('pair', { pair: p, confirm:this.rosterException || this.sharedMembers.length > 0 }, result => {
      this.pair = { ...p, id:result.pairId };
      this.rememberPair();
    });
  }
  get rosterException() {
    const [first,second] = [this.pair.first,this.pair.second].map(id => this.data.players.find(p => p.id === id));
    return !!first && !!second && first.id !== second.id && first.male === second.male;
  }
  get sharedMembers() {
    return this.pair.active ? [this.pair.first,this.pair.second].filter(id => id && this.pairs.some(other =>
      other.active && other.id !== this.pair.id && (other.first === id || other.second === id))) : [];
  }
  createWeek() {
    void this.save('week', { date: this.newDate, purpose: this.purpose }, () => {
      this.date = this.newDate;
    });
  }
  resetCourt() {
    this.originCourt = null;
    this.destinationDate = this.date;
    this.assignment = [0, 0, 0, 0];
  }
  saveCourt() {
    void this.save(
      'assignment',
      {
        court: this.number,
        slot: this.slot,
        ids: this.assignment,
        date: this.originCourt ? this.destinationDate : this.date,
        fromCourt: this.originCourt?.number ?? 0,
        fromSlot: this.originCourt?.slot,
        fromDate: this.date,
      },
      () => this.resetCourt(),
    );
  }
  get encounterDraft(): string {
    if (!this.week || this.destinationDate && this.destinationDate !== this.date || !this.assignment.some(Boolean) && !this.originCourt) return '';
    const old = this.originCourt ?? this.courts.find(c => c.number === this.number && c.slot === this.slot);
    const ids = this.assignment.filter(Boolean);
    if (old && old.slot === this.slot && old.number === this.number && ids.join() === old.seats.map(s=>s.pairId).join()) return '';
    const others = this.courts.filter(c => c !== old).map(c => ({number:c.number,slot:c.slot,ids:c.seats.map(s=>s.pairId)}));
    return JSON.stringify(ids.length ? [...others,{number:this.number,slot:this.slot,ids}] : others);
  }
  get assignmentConflicts(): string[] {
    const week = this.weeks.find(w => w.date === (this.destinationDate || this.date));
    if (!week || !this.assignment.some(id => id > 0)) return [];
    const rows = week.courts.filter(c => !(c.slot === this.slot && c.number === this.number) &&
      !(this.originCourt && week.date === this.date && c.slot === this.originCourt.slot && c.number === this.originCourt.number))
      .map(c => ({number:c.number,slot:c.slot,ids:c.seats.map(s=>s.pairId)}));
    rows.push({number:this.number,slot:this.slot,ids:this.assignment});
    const removed = this.originCourt && { date: this.date, number: this.originCourt.number, slot: this.originCourt.slot };
    const division = divisionConflict(rows[rows.length-1],week.purpose,effectiveSplit(this.data,week.date));
    return [division,...new ScheduleBookings(this.data,week,rows,removed).conflicts()].filter(Boolean);
  }
  get scheduledIdentityReview() {
    const rows = this.courts.map(c => ({number:c.number,slot:c.slot,ids:c.seats.map(s=>s.pairId)}));
    return new ScheduleBookings(this.data,this.week,rows).identityReview();
  }
  get unavailableAssignments() {
    const rows = this.courts.filter(c=>!c.protected).map(c=>({slot:c.slot,number:c.number,ids:c.seats.map(s=>s.pairId)}));
    return availabilityConflicts(rows,(id,slot)=>this.available(id,slot),id=>this.pairName(id));
  }
  editCourt(c: Court) {
    this.originCourt = c;
    this.destinationDate = this.date;
    this.slot = c.slot;
    this.number = c.number;
    this.assignment = c.draftPositions?.slice() ?? this.seats.map((i) => c.seats[i]?.pairId ?? 0);
  }
  available(id: number, slot: string) {
    return (this.availability[id] ?? this.settings.slots).includes(slot);
  }
  toggleSlot(id: number, slot: string, on: boolean) {
    const slots = this.availability[id] ?? this.settings.slots;
    this.availability[id] = on ? [...slots, slot] : slots.filter((v) => v !== slot);
  }
  mark(c: Court) {
    this.resetPlayoffScores=null; this.keepPlayoffScores=null;
    this.dirty.add(courtKey(c));
  }
  startEditingScores(c:Court) {
    this.editingCourts.add(courtKey(c));
    this.message = '';
  }
  cancelEditingScores(c:Court) {
    this.clearScoreEdits(c);
    this.scoreDrafts[courtKey(c)] = c.games.map(g=>structuredClone(g ?? blankGame()));
    this.keepPlayoffScores = this.resetPlayoffScores = null;
    this.error = '';
  }
  private clearScoreEdits(c:Court) {
    const key=courtKey(c);
    this.editingCourts.delete(key);
    this.dirty.delete(key);
    delete this.attendanceChanges[key];
    for(const partial of this.partialMode) if(partial.startsWith(key+'/')) this.partialMode.delete(partial);
  }
  members(pairId: number, court?: Court) {
    const pair = court ? court.seats.find(seat => seat.pairId === pairId) : this.pairs.find(pair => pair.id === pairId);
    const imported = this.data.season.importedRoster?.[pairId];
    return (['first','second'] as const).map((pos,index) => {
      const position = pairId+'/'+pos;
      const savedId = pair?.[pos] ?? (court?.sourceSheet ? imported?.[pos] : null);
      const reviewedId = court?.unlinkedAttendance?.[position] ? court.attendanceMembers?.[position] : null;
      const id = savedId ?? reviewedId;
      const candidate = !id && court?.hasResults ? imported?.[pos] : null;
      return {id, key:savedId ? String(savedId) : position, position,
        name: id ? this.playerName(id) : (imported?.[index === 0 ? 'firstName':'secondName'] ?? 'Unlinked member'),
        reviewName: candidate ? this.playerName(candidate) : null};
    });
  }
  missed(c: Court, id: string): number[] | null {
    const changes = this.attendanceChanges[courtKey(c)];
    if (changes && Object.hasOwn(changes,id)) return changes[id];
    const member = c.seats.flatMap(s => this.members(s.pairId,c)).find(m => m.key === id);
    return c.missedGames?.[Number(id)] ?? c.unlinkedAttendance?.[member?.position ?? id] ??
      (id.includes('/') || c.sourceSheet || this.week?.status === 'Recorded' ? null : this.gameNumbers.filter(n => c.replacements.some(r => r.original === Number(id) && r.fromGame <= n && r.throughGame >= n)));
  }
  attendanceStatus(c: Court, id: string) {
    const missed = this.missed(c,id);
    if (this.partialMode.has(courtKey(c)+'/'+id)) return 'Some games';
    return missed == null ? 'Unknown' : missed.length === 6 ? 'Subbed Out' : missed.length ? 'Some games' : 'Played';
  }
  setAttendance(c: Court,id: string, status: string) {
    const k = courtKey(c)+'/'+id;
    if (status === 'Some games') this.partialMode.add(k); else this.partialMode.delete(k);
    this.changeMissed(c,id,status === 'Unknown' ? null : status === 'Subbed Out' ? [...this.gameNumbers] : status === 'Some games' ? this.missed(c,id) ?? [] : []);
  }
  changeMissed(c: Court,id: string,missed: number[] | null) {
    (this.attendanceChanges[courtKey(c)] ??= {})[id] = missed;
    this.mark(c);
  }
  toggleMissed(c: Court,id: string,game: number,on:boolean) {
    const current = this.missed(c,id) || [];
    this.changeMissed(c,id,on ? [...current,game] : current.filter(g => g !== game));
  }
  gameKind(c: Court, g: Game) {
    if (g.kind === 'Ordinary') delete g.awards;
    else g.awards = Object.fromEntries(c.seats.map((s) => [s.pairId, { points: null, won: null }]));
    this.mark(c);
  }
  attendancePayload(c:Court,unlinked:boolean) {
    const entries=Object.entries(this.attendanceChanges[courtKey(c)] ?? {}).filter(([key]) => key.includes('/') === unlinked);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  get protectedScoreEdit() {
    return this.data.isActive === false || ['Recorded','Complete'].includes(this.week?.status) ||
      this.courts.some(c => this.dirty.has(courtKey(c)) && (c.sourceSheet || this.scoreDrafts[courtKey(c)].some((g,i) =>
        g.kind !== 'Ordinary' && JSON.stringify(g) !== JSON.stringify(c.games[i]))));
  }
  saveScores(courts: Court[], next = false, resetPlayoffAdvancement = false, keepPublishedPlayoffField=false) {
    this.resetPlayoffScores=null; this.keepPlayoffScores=null;
    const changed = courts.filter((c) => this.dirty.has(courtKey(c)));
    if (!changed.length) {
      if (next) void this.save('progress', { step: 5 }, () => this.selectTab('Results'));
      return;
    }
    if (
      changed.some((c) =>
        this.scoreDrafts[courtKey(c)].some(
          (g) => g.kind !== 'Ordinary' && Object.values(g.awards ?? {}).some((a) => a.points == null),
        ),
      )
    ) {
      this.error = 'Enter each awarded pair credit.';
      return;
    }
    void this.save(
      'scores',
      {
        step: next && this.week.status === 'Published' ? 5 : 0,
        resetPlayoffAdvancement,keepPublishedPlayoffField,
        scores: changed.map((c) => ({
          number: c.number,
          slot: c.slot,
          games: this.scoreDrafts[courtKey(c)],
          attendance: this.attendancePayload(c,false),
          unlinkedAttendance: this.attendancePayload(c,true),
        })),
      },
      () => {
        changed.forEach(c=>this.clearScoreEdits(c));
        if (next) this.selectTab('Results');
      },
    );
  }
  approveSub() {
    const c = this.courts.find((c) => courtKey(c) === this.selectedCourt);
    if (c)
      void this.save('substitute', {
        court: c.number,
        slot: c.slot,
        confirm: this.skillException,
        replacement: {
          original: this.original,
          player: this.substitute || null,
          fromGame: this.from,
          throughGame: this.through,
          reason: this.reason,
          split: this.splitPair,
        },
      });
  }
  get subCourt() {
    return this.courts.find((c) => courtKey(c) === this.selectedCourt);
  }
  suggestSplit() {
    this.gold = (this.data.season.divisions.length ? this.data.standings : this.data.seeding)
      .filter((s) => this.active.some((p) => p.id === s.id))
      .slice(0, this.goldCount)
      .map((s) => s.id);
    this.rememberDivisionDraft();
  }
  toggleGold(id: number, on: boolean) {
    this.gold = on ? [...this.gold, id] : this.gold.filter((v) => v !== id);
    this.goldCount = this.gold.length;
    this.rememberDivisionDraft();
  }
  get impacted() {
    return this.weeks
      .filter((w) => w.date >= this.effective && separateDivisions(w.purpose,true))
      .flatMap((w) =>
        w.courts
          .filter((c) => {
            const count = c.seats.filter((s) => this.gold.includes(s.pairId)).length;
            return count > 0 && count < c.seats.length;
          })
          .map((c) => w.date + ' · ' + (wallTime(c.slot) || 'Time unconfirmed') + ' · ' + this.assignmentName(c)),
      );
  }
  selectTie(key: string) {
    this.tieKey = key;
    this.tieOrder = this.data.standings.filter((s) => s.tie === key).map((s) => s.id);
  }
  moveTie(i: number) {
    if (i > 0) [this.tieOrder[i - 1], this.tieOrder[i]] = [this.tieOrder[i], this.tieOrder[i - 1]];
  }
  get ties() {
    return [...new Set(this.data.standings.filter((r) => r.games && r.tie).map((r) => r.tie))];
  }
  get groups() {
    return this.data.season.divisions.length ? ['Gold', 'Silver', 'Unassigned'] : ['Seeding Standings'];
  }
  rows(group: string) {
    return this.data.standings.filter(
      (s) => group === 'Seeding Standings' || (s.division || 'Unassigned') === group,
    );
  }
  get detail() {
    return this.data.standings.find((s) => s.id === this.selectedStats);
  }
  scheduleWeeks(): ScheduleImageWeek[] {
    const weeks = this.showSeason ? this.weeks : this.week ? [this.week] : [];
    return weeks.map(week => {
      const byTime = new Map<string, ScheduleCourtCard[]>();
      for (const court of this.orderedCourts(week)) {
        const slot = court.slot || '';
        if (!byTime.has(slot)) byTime.set(slot, []);
        byTime.get(slot).push({
          label: this.assignmentName(court),
          pairs: court.seats.map(seat => ({ id: seat.pairId, name: seat.name || this.pairName(seat.pairId) })),
        });
      }
      const groups = [...byTime].sort(([first], [second]) => Number(!first) - Number(!second) || first.localeCompare(second))
        .map(([slot, courts]) => ({ slot, time: wallTime(slot) || 'Time unconfirmed', courts }));
      return { date: week.date, heading: [this.calendarLabel(week.date), week.purpose, week.status].join(' · '), groups };
    });
  }
  share(schedule = false) {
    if (schedule) {
      const weeks = this.scheduleWeeks();
      if (!weeks.some(week => week.groups.length)) return;
      this.dialog.open(StandingsShareDialogComponent, {
        width: '96vw', maxWidth: '96vw', height: '90vh',
        data: { title: this.data.leagueName, dialogTitle: 'Share Schedule', schedule: weeks },
      });
      return;
    }
    const cols = ['Rank', 'Pair', 'Division', 'Points', 'W', 'L', this.hasOfficialPoints ? 'Scored games' : 'Games', 'Avg', 'Win %'];
    const groups = [];
    let start = 0;
    if (this.data.season.divisions.length)
      for (const division of this.groups) {
        const count = this.rows(division).length;
        if (count) {
          groups.push({
            start,
            label: division + ' Division',
            background: division === 'Gold' ? '#f4cf66' : '#dde3eb',
            foreground: '#192e48',
          });
          start += count;
        }
      }
    const rows = this.groups
          .flatMap((group) => this.rows(group))
          .map((s) => [
            s.games ? s.divisionRank ?? s.rank : null,
            s.name,
            s.division,
            s.points,
            s.wins,
            s.losses,
            s.games,
            s.average?.toFixed(1),
            s.winPercent?.toFixed(1),
          ]);
    if (!rows.length) return;
    this.dialog.open(StandingsShareDialogComponent, {
      width: '96vw',
      maxWidth: '96vw',
      height: '90vh',
      data: {
        title: this.data.leagueName,
        dialogTitle: 'Share Standings',
        subtitle: this.hasOfficialPoints ? 'Standings · W/L includes verified weekly records. Averages use detailed scores.' : 'Rotating Pairs Standings',
        columns: cols,
        groups,
        rows: rows.map((row) => row.map((v) => ({ text: String(v ?? '—') }))),
        rankedItemLabel: 'pairs',
      },
    });
  }
  print(schedule = false, destination?: Window) {
    const source = schedule ? this.scheduleSheet : this.sheets;
    if (!source) return;
    const popup = destination ?? window.open('', '_blank');
    if (!popup) {
      this.error = 'Allow the print preview window to open.';
      return;
    }
    renderMatchupPrint(
      popup,
      'Rotating Pairs',
      source.nativeElement.innerHTML,
      schedule ? `
        @page{size:letter landscape;margin:.4in}body{font:11pt/1.25 Arial;color:#192e48;margin:0}
        @media print{body{padding:0}}
        h2,h3,h4,h5,p{margin:0 0 .08in}h5{font-size:11pt}
        .schedule-week+.schedule-week{break-before:page}
        .schedule-time-group{margin:.14in 0}.schedule-time-group h4{break-after:avoid;color:#294766}
        .schedule-courts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.08in}
        .schedule-court{padding:.08in .12in;border:1px solid #aebdca;break-inside:avoid;overflow-wrap:anywhere}
        .schedule-court ul{list-style:none;padding:0;margin:0}.schedule-court li{margin:.035in 0}
      ` : `
            @page{size:letter landscape;margin:.4in}body{font:11pt Arial}section{break-inside:avoid;margin-bottom:.3in}
            h2,h3,p{margin:.1in 0}.rotations{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
            table{width:100%;table-layout:fixed;border-collapse:collapse}th,td{border:1px solid;padding:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            .rotations th:first-child{width:57%}.rotations td{height:26pt}small{display:block;overflow:hidden;text-overflow:ellipsis}
            @media print{body{padding:0}}`,
    );
    popup.focus();
    popup.print();
  }
  fullscreen(panel: HTMLElement) {
    void panel.requestFullscreen().catch(() => (this.error = 'Fullscreen is unavailable.'));
  }
}
