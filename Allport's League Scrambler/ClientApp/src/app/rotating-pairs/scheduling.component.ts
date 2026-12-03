import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, HostListener, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { PageLoadingComponent } from '../page-loading.component';
import { WizardStepsComponent } from '../wizard-steps.component';
import { EncounterMatrixComponent } from './encounter-matrix.component';
import { availabilityConflicts, divisionConflict, effectiveSplit, pairDivision, ScheduleBookings, separateDivisions, sharedRoster } from './schedule-bookings';
import { PlayoffFormat, PlayoffRedraw, PlayoffSeedPosition, View } from './rotating-pairs';
import {PlayoffBracketComponent} from './playoff-bracket.component';
import {PlayoffFormatComponent} from './playoff-format.component';
import {WallTimePipe, formatScheduleClockText, wallTime} from '../league-time';

interface DraftCourt { number: number; slot: string; ids: number[]; locked: boolean; column: boolean; }
const key = (c: {slot: string; number: number}) => c.slot + '/' + c.number;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [PlayoffFormatComponent, PlayoffBracketComponent, EncounterMatrixComponent, CommonModule, FormsModule, RouterLink, MatButtonModule, PageLoadingComponent, WizardStepsComponent, WallTimePipe],
  templateUrl: './scheduling.component.html',
  styleUrls: ['./rotating-pairs.component.css', './scheduling.component.css'],
})
export class SchedulingComponent {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private generation = 0;
  id: number;
  data: View;
  date = '';
  step = 1;
  loading = true;
  busy = false;
  dirty = false;
  qualifiersEdited = false;
  error = '';
  message = '';
  pendingReadback: {action:string; next:number; redraw?:PlayoffRedraw} | null = null;
  redrawSummary?:PlayoffRedraw;
  purpose = '';
  releaseDraftCourts = new Set<string>();
  get heldCourts() { return this.week?.courts.filter(c => !c.protected && c.generated !== true) ?? []; }
  get canChangeRound() { return !this.owner?.bracket && !this.immutable && !this.week?.previouslyPublished && !this.week?.courts.some(c => c.protected); }
  toggleRelease(court: {slot:string;number:number}, checked: boolean) {
    if (checked) this.releaseDraftCourts.add(key(court));
    else this.releaseDraftCourts.delete(key(court));
  }
  formats:PlayoffFormat[]=[];
  @ViewChild(PlayoffBracketComponent) bracketEditor?:PlayoffBracketComponent;
  get owner(){return this.week?.playoffRoot ? this.weeks.find(w=>w.date===this.week.playoffRoot) : this.week;}
  get selectedFormats(){return this.formats.filter(f=>f.seeds.length);}
  get playoff(){return this.purpose==='Playoff' && (!this.immutable || !!this.owner?.bracket);}
  get stalePlayoff(){return this.playoff && this.data.stalePlayoffDrafts?.includes(this.owner?.date);}
  get openingDraft(){return this.owner === this.week && !this.immutable && !this.owner?.previouslyPublished &&
    !this.owner?.courts.some(c=>c.protected) && !this.owner?.bracket?.some(d=>d.published>=0 || d.generated>0);}
  playoffCommand(c:{action:string;fields:Record<string,unknown>}){return this.save(c.action,c.fields,this.step);}
  get canRepublish(){return this.stalePlayoff && this.data.republishablePlayoffs?.includes(this.owner?.date);}
  get currentPlayoffStandings(){return this.data.playoffSeedStandings?.[this.owner?.date] ?? [];}
  async synchronize(view:View, token:number, retry=true): Promise<View> {
    const week = view.season.weeks.find(w=>w.date===this.date);
    const date = week?.playoffRoot ?? week?.date;
    if (!view.stalePlayoffDrafts?.includes(date) || !view.synchronizablePlayoffs?.includes(date)) return view;
    try {
      const {redraw} = await firstValueFrom(this.http.post<{redraw?:PlayoffRedraw}>(this.endpoint,
        {action:'playoff-sync',date,revision:view.revision}));
      if (token !== this.generation) return view;
      const current = await firstValueFrom(this.http.get<View>(this.endpoint));
      if (token === this.generation && redraw) this.redrawSummary = redraw;
      return current;
    } catch (error) {
      if (token !== this.generation) return view;
      if (error?.status === 409) {
        const current = await firstValueFrom(this.http.get<View>(this.endpoint));
        if (!current.stalePlayoffDrafts?.includes(date)) return current;
        if (retry && token === this.generation) return this.synchronize(current, token, false);
        this.error = 'The schedule changed during synchronization. Recheck the current standings.';
        return current;
      }
      this.error = 'Automatic synchronization could not finish. The saved bracket is shown below. '+this.failure(error);
      return view;
    }
  }
  seedPosition(position:PlayoffSeedPosition) {
    return position ? `${position.division} rank ${position.rank} (seed ${position.seed})` : 'Outside the qualified field';
  }
  generate() {
    if(this.playoff)return this.save('playoff-generate',{playoffStage:0},5);
    const releaseDraftCourts = this.heldCourts.filter(court => this.releaseDraftCourts.has(key(court)))
      .map(({slot,number}) => ({slot,number}));
    return this.save('suggest', {releaseDraftCourts}, 5);
  }
  schedulable: number | null = null;
  confirmedAvailable: number | null = null;
  previewMessage = '';
  private previewVersion = 0;
  async preview() {
    const version = ++this.previewVersion;
    if(this.playoff)return;
    this.schedulable = null;
    this.confirmedAvailable = null;
    this.previewMessage = '';
    try {
      const result = await firstValueFrom(this.http.post<{available:number;schedulable:number}>(this.endpoint+'/schedule-preview',
        {date:this.date, revision:this.data.revision, availability:this.activeAvailability()}));
      if (version === this.previewVersion) {
        this.confirmedAvailable = result.available;
        this.schedulable = result.schedulable;
      }
    } catch (e) { if (version === this.previewVersion) this.previewMessage = this.failure(e); }
  }
  activeAvailability() {
    return Object.fromEntries(this.pairs.filter(p => this.availability[p.id]).map(p => [p.id,this.availability[p.id]]));
  }
  availability: Record<number, string[]> = {};
  capacity: Record<string, number[]> = {};
  rows: DraftCourt[] = [];
  get matrixDraft() { return this.week?.status === 'Draft' && !this.playoff ? JSON.stringify(this.rows.map(r => ({number:r.number,slot:r.slot,ids:r.ids}))) : ''; }
  positions = [0, 1, 2, 3];
  purposes = ['Seeding', 'Position', 'Split', 'Interdivision', 'Playoff'];
  get titles() { return this.playoff ? ['Select Playoff Week','Review Qualified Pairs','Configure Playoff Format','Generate Opening Courts','Review Seeding and Assignments','Review and Publish Playoffs'] : ['Select League Week', 'Review Pair Availability', 'Review Courts and Round', 'Generate Suggested Schedule', 'Review Assignments', 'Review and Publish']; }
  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
      this.id = Number(params.get('leagueId'));
      this.data = null;
      this.date = this.route.snapshot.queryParamMap.get('date') || '';
      void this.load();
    });
  }
  get endpoint() { return '/api/leagues/' + this.id + '/rotating-pairs'; }
  get storage() { return 'rp-scheduling:' + this.data.viewerId + ':' + this.id; }
  get weeks() { return [...this.data.season.weeks].sort((a,b) => a.date.localeCompare(b.date)); }
  get week() { return this.data?.season.weeks.find(w => w.date === this.date); }
  get immutable() { return !!this.week && this.week.status !== 'Draft'; }
  get settings() { return this.data.season.settings; }
  get pairs() { return this.data.season.pairs.filter(p => p.active); }
  get availableCount() { return this.confirmedAvailable ?? this.pairs.filter(p => this.times(p.id).length).length; }
  get numbers() { return Array.from({length: this.settings.courts}, (_, i) => i + 1); }
  get slots() { return this.settings.slots; }
  get capacityCount() { return Object.values(this.capacity).reduce((a,b) => a + b.length, 0); }
  get scheduled() { return new Set(this.rows.flatMap(r => r.ids).filter(Boolean)); }
  get sharedPlayers() { return sharedRoster(this.data); }
  get bookings() { return new ScheduleBookings(this.data,this.week,this.rows); }
  get unscheduled() { const used = this.scheduled; return this.pairs.filter(p => !used.has(p.id)); }
  get playoffStepLimit(){
    if(!this.playoff || this.immutable)return 6;
    if(!this.owner?.bracket)return 3;
    return this.owner.bracket.every(d=>d.generated>=0)?6:4;
  }
  get steps() {
    const max = this.immutable ? 6 : Math.min(this.playoffStepLimit,Math.max(this.step, this.week?.schedulingStep || 1));
    return this.titles.map((title, i) => ({
      title,
      available: this.immutable ? this.playoff || i === 0 || i === 5 : i < max,
      complete: (this.immutable || i + 1 < max) && !(this.stalePlayoff && i >= 3)
    }));
  }
  get divisions() {
    return effectiveSplit(this.data,this.date);
  }
  get divisionCourts() { return separateDivisions(this.purpose,!!this.divisions); }
  division(id: number) { return pairDivision(id,this.divisions); }
  grouping(row: DraftCourt) { return [...new Set(row.ids.filter(Boolean).map(id => this.division(id)).filter(Boolean))].join(' / '); }
  slotCount(slot: string) { return this.rows.filter(r => r.slot === slot).length; }
  divisionCount(label: string) { return this.rows.filter(r => this.grouping(r) === label).length; }
  name(id: number) { return this.data.season.pairs.find(p => p.id === id)?.name; }
  times(id: number) { return this.slots.filter(t => !this.availability[id] || this.availability[id].includes(t)); }
  why(id: number) {
    if (!this.times(id).length) return 'Unavailable';
    if (this.purpose === 'Playoff') return 'Awaiting playoff seeding or qualification';
    if (this.divisionCourts && !this.division(id)) return 'Division unconfirmed';
    const bookings = this.bookings;
    const division = this.divisionCourts ? this.division(id) : '';
    const bench = this.unscheduled.filter(p => !division || this.division(p.id) === division);
    return this.times(id).map(slot => {
      const capacity = this.capacity[slot]?.length ?? 0;
      if (!capacity) return wallTime(slot)+' has no open courts.';
      const [conflict] = bookings.unavailableTimes(id,[slot]);
      if (conflict) return wallTime(slot)+' overlaps another booking. '+conflict+'.';
      if (this.slotCount(slot)>=capacity) return 'All court openings at '+wallTime(slot)+' are assigned.';
      const count = bench.filter(p => this.times(p.id).includes(slot) && !bookings.unavailableTimes(p.id,[slot]).length).length;
      if (count<4) return wallTime(slot)+' has '+count+' unassigned '+(division ? division+' ' : '')+
        (count===1?'pair':'pairs')+' available. A court needs four.';
      return 'No compatible group of four found at '+wallTime(slot)+' with the existing assignments.';
    }).join(' ');
  }
  get issues() {
    const used = new Set<number>(), courts = new Set<string>(), issues = new Set<string>();
    for (const row of this.rows) {
      if (courts.has(key(row))) issues.add('Two assignments use the same court and time.');
      courts.add(key(row));
      const ids = row.ids.filter(Boolean);
      if (ids.length !== 4) issues.add('Each published court needs four pairs.');
      for (const id of ids) {
        if (used.has(id)) issues.add('A permanent pair appears twice.');
        used.add(id);
      }
      if (!this.immutable && !row.locked && !this.capacity[row.slot]?.includes(row.number)) issues.add('An assignment uses a closed court.');
      const conflict=divisionConflict(row,this.purpose,this.divisions);
      if (!this.immutable && conflict) issues.add(conflict);
    }
    const unavailable = this.immutable ? [] : availabilityConflicts(this.rows.filter(r=>!r.locked),
      (id,slot)=>this.times(id).includes(slot),id=>this.name(id));
    return [...issues, ...unavailable, ...this.bookings.conflicts()];
  }
  async load() {
    const token = ++this.generation;
    this.loading = true;
    this.busy = false;
    this.error = this.message = '';
    this.redrawSummary = undefined;
    this.pendingReadback = null;
    try {
      const data = await firstValueFrom(this.http.get<View>(this.endpoint));
      if (token !== this.generation) return;
      if (!data.canManage) throw new Error('Organizer access is required.');
      this.data = data;
      const existing = sessionStorage.getItem(this.storage);
      this.date ||= this.weeks.find(w => w.date === existing && w.status === 'Draft')?.date ||
        this.weeks.find(w => w.status === 'Draft')?.date || data.nextCalendarWeek?.date || this.weeks.at(-1)?.date || '';
      const synchronized = await this.synchronize(data, token);
      if (token !== this.generation) return;
      this.data = synchronized;
      this.restore();
      const last = Number(sessionStorage.getItem(this.storage + ':' + this.date));
      const savedStep=this.week?.schedulingStep || 1;
      const resume=this.playoff && !this.owner?.bracket && savedStep>3 ? 2 : Math.min(savedStep,this.playoffStepLimit);
      this.step = last && this.steps[last - 1]?.available && (!this.immutable || this.playoff) ? last : this.immutable ? 6 : resume;
      if (this.step === 2) await this.preview();
    } catch (e) { if (token === this.generation) this.error = this.failure(e); }
    finally { if (token === this.generation) this.loading = false; }
  }
  restore() {
    this.releaseDraftCourts.clear();
    ++this.previewVersion;
    this.confirmedAvailable = this.schedulable = null;
    this.previewMessage = '';
    this.availability = structuredClone(this.week?.availability ?? {});
    const openings = this.week?.openCourts;
    this.capacity = Object.fromEntries(this.slots.map(t => [t,this.numbers.filter(n=>!openings || openings[t]?.includes(n))]));
    this.purpose = this.week?.purpose ?? this.data.calendar?.find(w => w.date === this.date)?.purpose ??
      (this.data.nextCalendarWeek?.date === this.date ? this.data.nextCalendarWeek.purpose : 'Seeding');
    this.formats=structuredClone(this.owner?.bracket?.map(d=>d.format) ?? this.data.playoffDefaults?.[this.date] ?? []);
    this.rows = [...(this.week?.courts ?? [])].sort((a,b) => a.slot.localeCompare(b.slot) || a.number-b.number)
      .map(c => ({number:c.number, slot:c.slot, locked:c.protected, column:c.scheduleColumn, ids:c.draftPositions?.slice() ?? this.positions.map(i => c.seats[i]?.pairId || 0)}));
    this.dirty = false;
    this.qualifiersEdited = false;
  }
  editQualifiers() { this.dirty = this.qualifiersEdited = true; }
  selectDate(date: string) {
    if (!this.canLeave()) return;
    this.redrawSummary = undefined;
    this.date = date;
    this.restore();
    this.revisit(1);
  }
  go(step: number) {
    this.step = Math.min(step,this.playoffStepLimit);
    if (this.step === 2) void this.preview();
    sessionStorage.setItem(this.storage, this.date);
    sessionStorage.setItem(this.storage + ':' + this.date, String(step));
    const url = new URL(location.href);
    url.searchParams.set('date', this.date);
    history.replaceState(history.state, '', url);
  }
  navigate(step: number) {
    if (this.canLeave() && this.steps[step-1]?.available) this.revisit(step);
  }
  async revisit(step: number) {
    this.error = this.message = '';
    if (!this.playoff) { this.go(step); return; }
    const token = ++this.generation;
    this.busy = true;
    try {
      const view = await firstValueFrom(this.http.get<View>(this.endpoint));
      if (token !== this.generation) return;
      const synchronized = await this.synchronize(view, token);
      if (token !== this.generation) return;
      this.data = synchronized;
      this.restore();
      this.go(step);
    } catch (error) {
      if (token === this.generation) this.error = 'Could not check current standings. '+this.failure(error);
    } finally {
      if (token === this.generation) this.busy = false;
    }
  }
  @HostListener('window:focus') checkOnReturn() {
    if (this.data && !this.loading && this.playoff && !this.busy && !this.pendingReadback &&
      !this.dirty && !this.bracketEditor?.pendingCourtEdit && !this.bracketEditor?.ruleEdit) void this.revisit(this.step);
  }
  @HostListener('window:pageshow', ['$event']) checkRestoredPage(event: PageTransitionEvent) {
    if (event.persisted) this.checkOnReturn();
  }
  canLeave() {
    if (this.pendingReadback) { this.error = 'Reload the saved draft before continuing.'; return false; }
    if (this.dirty || this.busy || this.bracketEditor?.pendingCourtEdit || this.bracketEditor?.ruleEdit) { this.error = 'Save the draft or discard pending edits before leaving.'; return false; }
    return true;
  }
  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent) { if (this.dirty || this.bracketEditor?.pendingCourtEdit) event.preventDefault(); }
  toggleTime(id: number, slot: string, on: boolean) {
    const times = this.times(id);
    this.availability[id] = on ? [...times, slot] : times.filter(t => t !== slot);
    this.dirty = true;
    void this.preview();
  }
  toggleCourt(slot: string, number: number, on: boolean) {
    const courts = this.capacity[slot] ?? [];
    this.capacity[slot] = on ? [...courts, number] : courts.filter(n => n !== number);
    this.dirty = true;
  }
  discard() {
    this.restore(); this.message = this.error = '';
    if (this.step === 2) void this.preview();
  }
  addCourt() {
    for (const slot of this.slots) for (const number of this.capacity[slot] ?? []) {
      if (!this.rows.some(r => r.slot === slot && r.number === number)) {
        this.rows.push({slot, number, ids:[0,0,0,0], locked:false, column:false}); this.dirty = true; return;
      }
    }
    this.error = 'Every available court and time already has an assignment.';
  }
  assign(row: DraftCourt, pos: number, id: number) {
    const other = id ? this.rows.find(r => r.ids.includes(id)) : undefined;
    if (other?.locked) { this.error = 'That pair belongs to a protected court.'; return; }
    if (other) other.ids[other.ids.indexOf(id)] = row.ids[pos];
    row.ids[pos] = id;
    this.dirty = true;
  }
  edits() {
    const edits = new Map<string, {number:number; slot:string; ids:number[]}>();
    for (const c of this.week.courts) {
      if (!this.rows.some(r => key(r) === key(c))) edits.set(key(c), {number:c.number, slot:c.slot, ids:[]});
    }
    for (const r of this.rows) {
      const old = this.week.courts.find(c => key(c) === key(r));
      const positions = old?.draftPositions ?? this.positions.map(i => old?.seats[i]?.pairId ?? 0);
      if ((!old && r.ids.some(Boolean)) || old && r.ids.join() !== positions.join())
        edits.set(key(r), {number:r.number, slot:r.slot, ids:r.ids});
    }
    return [...edits.values()];
  }
  failure(e: any) { return formatScheduleClockText(e?.error?.message || e?.message || 'Unable to load or save this schedule.'); }
  async save(action: string, fields: object, next: number) {
    if (this.busy || this.pendingReadback) return;
    this.busy = true;
    this.error = this.message = '';
    const token = this.generation;
    try {
      const savedStep=this.playoff && !this.owner?.bracket ? Math.min(2,this.week?.schedulingStep || 1) : this.week?.schedulingStep || 1;
      const progress = (action.startsWith('playoff-') && (!['playoff-format','playoff-edit','playoff-generate','playoff-refresh'].includes(action) || this.immutable) || action === 'publish') ? {} : { schedulingStep: Math.max(savedStep, action === 'playoff-refresh' ? 5 : next) };
      const {redraw} = await firstValueFrom(this.http.post<{redraw?:PlayoffRedraw}>(this.endpoint, {action, revision:this.data.revision, date:this.date, ...progress, ...fields}));
      if (token !== this.generation) return;
      this.pendingReadback = {action,next,redraw};
      await this.readSavedDraft(token);
    } catch (e) { if (token === this.generation) this.error = this.failure(e); }
    finally { if (token === this.generation) this.busy = false; }
  }
  async readSavedDraft(token=this.generation) {
    const pending = this.pendingReadback;
    if (!pending) return;
    this.busy = true;
    try {
      const view = await firstValueFrom(this.http.get<View>(this.endpoint));
      if (token !== this.generation) return;
      this.error = '';
      const synchronized = await this.synchronize(view, token);
      if (token !== this.generation) return;
      this.data = synchronized;
      this.restore();
      if (pending.redraw) this.redrawSummary = pending.redraw;
      const stayed = this.step === pending.next;
      this.go(this.immutable ? 6 : pending.next);
      this.message = pending.redraw ? '' : ['publish','playoff-publish'].includes(pending.action) ? 'Schedule published.' :
        ['playoff-format','playoff-generate'].includes(pending.action) ? 'Playoff courts saved.' : pending.action === 'suggest' ?
        'Suggested schedule saved.' : stayed ? 'Draft saved.' : '';
      this.pendingReadback = null;
    } catch (e) {
      if (token === this.generation) this.error = 'Changes were saved. Reload the draft to review them. '+this.failure(e);
    } finally { if (token === this.generation) this.busy = false; }
  }
  persist(next: number) {
    if (!this.date) { this.error = 'Choose a league date.'; return; }
    if (this.immutable) { this.revisit(this.playoff ? next : 6); return; }
    if (this.step === 1 && !this.week) return this.save('week', {purpose:this.purpose}, next);
    if (this.step === 2) {
      if (this.playoff && this.owner?.bracket) {
        if (!this.dirty) { this.revisit(next); return; }
        return this.save('playoff-format', {formats:this.selectedFormats, availability:this.activeAvailability()}, next);
      }
      return this.save('availability', {availability:this.activeAvailability(),
        ...(this.playoff && this.qualifiersEdited ? {playoffSeeds:Object.fromEntries(this.formats.map(f=>[f.division,f.seeds]))} : {})}, next);
    }
    if (this.playoff && this.step === 3) {
      if (this.owner?.bracket && !this.dirty) { this.revisit(next); return; }
      return this.save('playoff-format',{formats:this.selectedFormats,openCourts:this.capacity},5);
    }
    if (this.playoff && this.bracketEditor?.pendingCourtEdit)
      return this.save('playoff-edit',this.bracketEditor.pendingCourtEdit,next);
    if (this.playoff && this.step === 5) return this.save('schedule-progress',{},next);
    if (this.step === 3) return this.save('capacity', {openCourts:this.capacity, purpose:this.purpose}, next);
    if (this.step === 5) {
      if (new Set(this.rows.map(key)).size !== this.rows.length) { this.error = 'Choose a different court or time for each assignment.'; return; }
      return this.save('schedule-draft', {assignments:this.edits()}, next);
    }
    return this.save('schedule-progress', {}, next);
  }
}
