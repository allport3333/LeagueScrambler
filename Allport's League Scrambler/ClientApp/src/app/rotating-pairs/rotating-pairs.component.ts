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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { PageLoadingComponent } from '../page-loading.component';
import { StandingsShareDialogComponent } from '../league-standings/standings-share-dialog.component';
import { renderMatchupPrint } from '../matchup-print';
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
  imports: [CommonModule, FormsModule, MatButtonModule, RouterLink, PageLoadingComponent],
  templateUrl: './rotating-pairs.component.html',
  styleUrl: './rotating-pairs.component.css',
})
export class RotatingPairsComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private destroy = inject(DestroyRef);
  @ViewChild('sheets') sheets?: ElementRef<HTMLElement>;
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
  slots = '';
  reason = '';
  search = '';
  pair = blankPair();
  scoreDrafts: Record<string, Game[]> = {};
  dirty = new Set<string>();
  confirmed = false;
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
  scoreEdit = false;
  readonly nonzero = (id: number) => id > 0;
  readonly sides = ['left', 'right'] as const;
  readonly closePreview = () => {
    this.divisionPreview = false;
  };
  get seedingComplete() {
    return this.weeks.filter((w) => w.status === 'Complete' && w.purpose === 'Seeding').length;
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
  seatNames(c: Court) {
    return c.seats.map((s) => s.name || this.pairName(s.pairId)).join(' · ');
  }
  courtTeam(c: Court, ids: number[]) {
    return ids.map((id) => c.seats.find((s) => s.pairId === id)?.name || this.pairName(id)).join(' + ');
  }
  courtResults(c: Court) {
    return this.data.standings
      .map((row) => ({
        id: row.id,
        name: row.name,
        result: row.history.find((h) => h.date === this.date && h.slot === c.slot && h.court === c.number),
      }))
      .filter((row) => row.result);
  }
  historyRotations(id: number, h: { date: string; slot: string; court: number }) {
    return (
      this.data.cards.find((c) => c.date === h.date && c.slot === h.slot && c.number === h.court)?.rotations ?? []
    );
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
  readonly weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  readonly purposes = ['Seeding', 'Position', 'Split', 'Interdivision', 'Playoff'];
  readonly management = [
    'Pairs',
    'Settings',
    'Schedule',
    'Participants',
    'Scores',
    'Results',
    'Standings',
    'Divisions',
    'History',
  ];
  readonly steps = ['Week', 'Schedule', 'Participants', 'Scores', 'Results', 'Complete'];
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
  get week() {
    return this.data?.season.weeks.find((w) => w.date === this.date);
  }
  get weeks() {
    return [...this.data.season.weeks].sort((a, b) => a.date.localeCompare(b.date));
  }
  get courts() {
    return [...(this.week?.courts ?? [])].sort((a, b) => a.slot.localeCompare(b.slot) || a.number - b.number);
  }
  get tabs() {
    if (this.mode === 'dashboard') return ['Overview','Schedule','Standings','Results','Rules'];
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
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.id = Number(params.get('leagueId'));
      this.mode = this.route.snapshot.data.view;
      this.tab =
        this.route.snapshot.queryParamMap.get('tab') || (this.mode === 'standings' ? 'Standings' : this.tabs[0]);
      if (!this.tabs.includes(this.tab)) this.tab = this.tabs[0];
      this.date = this.route.snapshot.queryParamMap.get('date') ?? '';
      this.dirty.clear();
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
      this.data = view;
      this.settings = structuredClone(view.season.settings);
      this.slots = this.settings.slots.join(', ');
      const today = new Date().toLocaleDateString('sv-SE');
      if (!this.week)
        this.date =
          this.weeks.find((w) => w.date >= today && w.status !== 'Cancelled')?.date ??
          this.weeks.at(-1)?.date ??
          '';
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
      e.error?.message ??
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
      this.setWeek();
      this.rememberView();
    }
  }
  setWeek(preserve = false) {
    this.availability = structuredClone(this.week?.availability ?? {});
    this.openCourts = structuredClone(
      this.week?.openCourts ??
        Object.fromEntries(this.data.season.settings.slots.map((t) => [t, this.courtNumbers])),
    );
    this.originCourt = null;
    this.destinationDate = this.date;
    this.confirmed = false;
    this.selectedCourt = this.courts[0] ? courtKey(this.courts[0]) : '';
    this.splitPair = false;
    this.skillException = false;
    if (!preserve) {
      this.scoreDrafts = {};
      this.dirty.clear();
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
    const url = new URL(window.location.href);
    url.searchParams.set('tab', this.tab);
    if (this.date) url.searchParams.set('date', this.date);
    window.history.replaceState(window.history.state, '', url);
  }
  async save(action: string, fields: Record<string, unknown> = {}, onSuccess?: () => void) {
    if (
      this.busy || this.archived ||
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
        this.http.post<{ revision: number }>(this.endpoint, {
          action,
          revision: this.data.revision,
          date: this.date,
          reason: this.reason,
          ...fields,
        }),
      );
      onSuccess?.();
      this.reason = '';
      await this.load(undefined, true, saved.revision);
      if (!this.error) this.message = 'Saved.';
    } catch (e) {
      this.error = this.failure(e);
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
      this.data.cards.find((card) => card.date === this.date && card.slot === c.slot && card.number === c.number)
        ?.rotations ?? []
    );
  }
  editPair(p?: Pair) {
    this.pair = structuredClone(p ?? blankPair());
    this.search = '';
  }
  savePair() {
    const p = { ...this.pair };
    p.name = p.name.trim() || [p.first, p.second].map((id) => this.playerName(id)).join(' / ');
    void this.save('pair', { pair: p }, () => this.editPair());
  }
  saveSettings() {
    void this.save('settings', {
      playDay: this.playDay,
      settings: { ...this.settings, slots: this.slots.split(',').map((s) => s.trim()) },
    });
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
        ids: this.assignment.filter(this.nonzero),
        date: this.originCourt ? this.destinationDate : this.date,
        fromCourt: this.originCourt?.number ?? 0,
        fromSlot: this.originCourt?.slot,
        fromDate: this.date,
      },
      () => this.resetCourt(),
    );
  }
  editCourt(c: Court) {
    this.originCourt = c;
    this.destinationDate = this.date;
    this.slot = c.slot;
    this.number = c.number;
    this.assignment = this.seats.map((i) => c.seats[i]?.pairId ?? 0);
  }
  available(id: number, slot: string) {
    return (this.availability[id] ?? this.settings.slots).includes(slot);
  }
  toggleSlot(id: number, slot: string, on: boolean) {
    const slots = this.availability[id] ?? this.settings.slots;
    this.availability[id] = on ? [...slots, slot] : slots.filter((v) => v !== slot);
  }
  mark(c: Court) {
    this.dirty.add(courtKey(c));
  }
  gameKind(c: Court, g: Game) {
    if (g.kind === 'Ordinary') delete g.awards;
    else g.awards = Object.fromEntries(c.seats.map((s) => [s.pairId, { points: null, won: null }]));
    this.mark(c);
  }
  saveScores(courts: Court[], next = false) {
    const changed = courts.filter((c) => this.dirty.has(courtKey(c)));
    if (!changed.length) {
      if (next) this.selectTab('Results');
      return;
    }
    if (!this.confirmed) {
      this.error = 'Confirm the participants and entered results before saving.';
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
        scores: changed.map((c) => ({ number: c.number, slot: c.slot, games: this.scoreDrafts[courtKey(c)] })),
        confirm: true,
      },
      () => {
        changed.forEach((c) => this.dirty.delete(courtKey(c)));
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
    this.divisionPreview = false;
  }
  toggleGold(id: number, on: boolean) {
    this.gold = on ? [...this.gold, id] : this.gold.filter((v) => v !== id);
    this.divisionPreview = false;
  }
  get impacted() {
    return this.weeks
      .filter((w) => w.date >= this.effective && w.purpose === 'Split')
      .flatMap((w) =>
        w.courts
          .filter((c) => {
            const count = c.seats.filter((s) => this.gold.includes(s.pairId)).length;
            return count > 0 && count < c.seats.length;
          })
          .map((c) => w.date + ' · ' + c.slot + ' · Court ' + c.number),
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
  scheduleWeeks() {
    return this.showSeason ? this.weeks : this.week ? [this.week] : [];
  }
  share(schedule = false) {
    const cols = schedule
      ? ['Date', 'Round', 'Status', 'Time', 'Court', 'Pairs']
      : ['Rank', 'Pair', 'Division', 'Points', 'W', 'L', 'Games', 'Avg', 'Win %'];
    const groups = [];
    let start = 0;
    if (!schedule && this.data.season.divisions.length)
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
    const rows = schedule
      ? this.scheduleWeeks().flatMap((w) =>
          w.courts.map((c) => [w.date, w.purpose, w.status, c.slot, c.number, this.seatNames(c)]),
        )
      : this.groups
          .flatMap((group) => this.rows(group))
          .map((s) => [
            s.games ? s.rank : null,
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
        dialogTitle: schedule ? 'Share Schedule' : 'Share Standings',
        subtitle: schedule ? 'Rotating Pairs Schedule' : 'Rotating Pairs Standings',
        columns: cols,
        groups,
        rows: rows.map((row) => row.map((v) => ({ text: String(v ?? '—') }))),
        rankedItemLabel: schedule ? 'courts' : 'pairs',
      },
    });
  }
  print(schedule = false) {
    const source = schedule ? this.scheduleSheet : this.sheets;
    if (!source) return;
    const popup = window.open('', '_blank');
    if (!popup) {
      this.error = 'Allow the print preview window to open.';
      return;
    }
    renderMatchupPrint(
      popup,
      'Rotating Pairs',
      source.nativeElement.innerHTML,
      `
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
