import { ChangeDetectionStrategy, Component, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom, Subscription } from 'rxjs';
import { renderMatchupPrint } from '../matchup-print';
import { View } from './rotating-pairs';
import { WallTimePipe, easternDay, formatCalendarDate, formatScheduleClockText, wallTime } from '../league-time';

interface Axis { id: number; name: string; division: string; }
interface Summary { weeks: number; total: number; maximum: number; never: number; threeOrMore: number; incompletePairs: number; }
export interface EncounterReport {
  pairs: Axis[]; dates: string[]; previous: number[][]; counts: number[][]; totals: number[];
  repeats: {first:number;second:number;previous:number;proposed:number;court:number;slot:string;reason:string}[];
  threshold: number; baseline: Summary; summary: Summary; includesDraft: boolean; divisionDate: string;
}
type Paper = 'Letter' | 'Tabloid' | 'A3';
const formats = { Letter: 'letter landscape', Tabloid: '17in 11in', A3: 'A3 landscape' };
const explanation = 'Each number shows how many scheduled court sessions included both permanent pairs.';
function html(value: string) {
  return value.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-encounter-matrix', imports: [FormsModule, MatButtonModule, WallTimePipe],
  templateUrl: './encounter-matrix.component.html', styleUrl: './encounter-matrix.component.css'
})
export class EncounterMatrixComponent implements OnChanges, OnDestroy {
  private http = inject(HttpClient);
  @Input({required:true}) view: View;
  @Input({required:true}) leagueId: number;
  @Input() date = '';
  @Input() draftJson = '';
  @Input() showImpact = false;
  @Input() embedded = false;
  mode: 'Before'|'After'|'Changes' = 'After';
  selected: {i:number;j:number} | null = null;
  requestedThreshold: number | null = null;
  previousTotals: number[] = [];
  metrics: {label:string;before:number;after:number}[] = [];
  private positions = new Map<number,{number:number;slot:string}>();
  get expanded() { return this.open || this.embedded; }
  get activeCells() { return this.mode==='Before' && this.report?.includesDraft ? this.report.previous : this.report?.counts; }
  open = false;
  includeDraft = false;
  scope = 'All';
  division = 'All';
  threshold = 4;
  paper: Paper = 'Tabloid';
  readonly explanation = explanation;
  readonly clockText = formatScheduleClockText;
  report: EncounterReport;
  error = '';
  loading = false;
  private subscription?: Subscription;
  private lastDate = '';
  get draft() { return this.view.season.weeks.some(w => w.date === this.date && (w.status === 'Draft' || w.status === 'Published' && !!this.draftJson)); }
  get hasDivisions() { return this.view.season.divisions.some(d => this.scope !== 'Through' || d.effective <= this.date); }
  ngOnChanges(changes:SimpleChanges) {
    if (this.lastDate !== this.date) { this.includeDraft = false; this.lastDate = this.date; this.mode='After'; this.selected=null; }
    this.fetch(!!changes['draftJson'] && Object.keys(changes).length===1);
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }
  toggle() { this.open = !this.open; this.fetch(); }
  private draftFields(include: boolean) {
    if (!include || !this.draftJson) return {};
    const rows: {number:number;slot:string;ids:number[]}[] = JSON.parse(this.draftJson);
    return {draft:rows.map(r=>r.ids),draftCourts:rows.map(r=>({number:r.number,slot:r.slot}))};
  }
  fetch(keepView=false) {
    this.subscription?.unsubscribe();
    if(!keepView){this.report=undefined;this.selected=null;}
    this.error = '';
    this.loading = false;
    if (!this.view || (!this.expanded && !(this.showImpact && this.draft))) return;
    if (!this.hasDivisions) this.division = 'All';
    const includeDraft = this.draft && (this.embedded || !this.open || this.includeDraft);
    const request = {revision:this.view.revision, date:this.date, scope:this.open && !this.embedded ? this.scope : 'Through',
      division:this.expanded ? this.division : 'All', threshold:this.requestedThreshold, includeDraft, ...this.draftFields(includeDraft)};
    this.loading = true;
    this.subscription = this.http.post<EncounterReport>('/api/leagues/'+this.leagueId+'/rotating-pairs/encounters',request).subscribe({
      next: report => { this.applyReport(report); this.loading = false; },
      error: e => { this.report=undefined; this.error = this.clockText(e.error?.message || 'Unable to load pair encounters.'); this.loading = false; }
    });
  }
  private applyReport(report:EncounterReport) {
    this.report=report;
    this.threshold=report.threshold ?? 4;
    this.previousTotals=report.previous.map(row=>row.reduce((sum,n)=>sum+n,0));
    this.metrics=this.comparison(report);
    this.positions.clear();
    if (!report.includesDraft) return;
    const rows:{number:number;slot:string;ids:number[]}[]=this.draftJson ? JSON.parse(this.draftJson) :
      (this.view.season.weeks.find(w=>w.date===this.date)?.courts ?? []).map(c=>({number:c.number,slot:c.slot,ids:c.seats.map(s=>s.pairId)}));
    for(const row of rows) for(const id of row.ids) if(id) this.positions.set(id,row);
  }
  private comparison(m:EncounterReport) {
    const high=(matrix:number[][],n:number)=>matrix.reduce((s,row,i)=>s+row.slice(i+1).filter(v=>v>=n).length,0);
    return [
      {label:'Highest encounter count',before:m.baseline.maximum,after:m.summary.maximum},
      {label:'Combinations with 3+ encounters',before:m.baseline.threeOrMore,after:m.summary.threeOrMore},
      ...[4,5].map(n=>({label:'Combinations with '+n+' encounters or more',before:high(m.previous,n),after:high(m.counts,n)})),
      {label:'Never grouped',before:m.baseline.never,after:m.summary.never}
    ];
  }
  name(m:EncounterReport,id:number) { return m.pairs.find(p=>p.id===id)?.name ?? ''; }
  details(i:number,j:number) {
    const m=this.report, a=m.pairs[i], b=m.pairs[j], before=m.previous[i][j], after=m.counts[i][j];
    const court=this.positions.get(a.id);
    return a.name+' and '+b.name+' · Before '+before+' · Proposed '+after+' · Change '+(after>before?'+':'')+(after-before)+
      (court && court===this.positions.get(b.id)?' · Court '+court.number+' at '+wallTime(court.slot):'');
  }
  moveFocus(event:KeyboardEvent,i:number,j:number) {
    const offsets:Record<string,number[]>={ArrowRight:[0,1],ArrowLeft:[0,-1],ArrowUp:[-1,0],ArrowDown:[1,0]};
    const move=offsets[event.key];
    if(!move) return;
    event.preventDefault();
    i+=move[0]; j+=move[1]; if(i===j){i+=move[0];j+=move[1];}
    const target=(event.target as HTMLElement).closest('table')?.querySelector<HTMLButtonElement>('button[data-row="'+i+'"][data-col="'+j+'"]');
    if(target){this.selected={i,j};target.focus();}
  }
  shade(n:number,threshold=this.threshold) { return n >= threshold ? 'high' : n >= 3 ? 'often' : n === 2 ? 'twice' : n ? 'once' : 'none'; }
  async print() {
    const popup = window.open('', '_blank');
    if (!popup) { this.error = 'Allow the print preview to open.'; return; }
    try {
      let report = this.report;
      if (!this.expanded || !report) {
        // Printing straight from Management uses the same filters as the displayed report.
        report = await firstValueFrom(this.http.post<EncounterReport>('/api/leagues/'+this.leagueId+'/rotating-pairs/encounters',
          {revision:this.view.revision,date:this.date,scope:this.embedded?'Through':this.scope,division:this.division,threshold:this.requestedThreshold,includeDraft:this.draft && (this.embedded || this.includeDraft),
            ...this.draftFields(this.draft && (this.embedded || this.includeDraft))}));
      }
      this.renderPrint(popup,report);
      popup.focus();
      popup.print();
    } catch(e) { popup.close(); this.error = e?.error?.message || 'Unable to prepare the encounter report.'; }
  }
  private renderPrint(popup:Window,m:EncounterReport) {
    const letters = this.paper === 'Letter', rowLimit = letters ? 16 : 28, colLimit = letters ? 14 : 28;
    const panels: string[] = [];
    const rows = m.pairs.map((p,i)=>({...p,i}));
    const context = [...new Set(rows.map(p=>p.division).filter(Boolean))].sort().join(' and ') || 'Combined field';
    const s = m.summary, settings = this.view.season.settings;
    const caption = '<h1>'+(m.includesDraft?'Proposed · ':'')+'Pair Encounter Matrix</h1><p><strong>'+html(this.view.leagueName)+'</strong> · '+
      html([settings.starts,settings.ends].filter(Boolean).join(' – '))+' · '+html(context)+' · Report '+html(formatCalendarDate(easternDay()))+'</p>';
    const facts = '<p>'+s.weeks+' weeks · '+s.total+' encounters · Maximum '+s.maximum+' · '+s.never+' never grouped · '+
      s.threeOrMore+' grouped 3+ times · '+s.incompletePairs+' pairs without a full schedule</p>';
    const highlight = m.threshold ?? this.threshold;
    if(m.includesDraft){
      const comparison=this.comparison(m).map(v=>'<tr><th>'+html(v.label)+'</th><td>'+v.before+'</td><td>'+v.after+'</td></tr>').join('');
      const repeats=(m.repeats??[]).map(r=>'<tr><td>'+html(this.name(m,r.first))+'</td><td>'+html(this.name(m,r.second))+
        '</td><td>'+r.previous+' → '+r.proposed+'</td><td>'+r.court+' · '+html(wallTime(r.slot))+'</td><td>'+html(this.clockText(r.reason))+'</td></tr>').join('');
      panels.push('<section class="analysis">'+caption+'<h2>Scheduling Fairness Review · '+html(this.date)+'</h2>'+facts+
        '<p>'+explanation+' Each full court adds six combinations. The proposal adds '+(s.total-m.baseline.total)+' encounters.</p>'+
        '<table><thead><tr><th>Metric</th><th>Before</th><th>Proposed</th></tr></thead><tbody>'+comparison+'</tbody></table>'+
        (repeats?'<h3>Pairs reaching '+highlight+' or more encounters</h3><table><thead><tr><th>Pair A</th><th>Pair B</th><th>Change</th><th>Court and time</th><th>Reason for repetition</th></tr></thead><tbody>'+repeats+'</tbody></table>':'')+
        '<p>The search compares available court assignments under the round rules, keeping confirmed shared players at separate times. Manual assignments are preserved.</p></section>');
    }
    for (let start=0;start<Math.max(1,rows.length);start+=rowLimit) {
      for (let left=0;left<Math.max(1,rows.length);left+=colLimit) {
        const columns = rows.slice(left,left+colLimit);
        const body = rows.slice(start,start+rowLimit).map(p => '<tr><th scope="row">'+html(p.name)+'</th>'+
          columns.map(q => { const change=m.counts[p.i][q.i]-m.previous[p.i][q.i]; return p.i===q.i ? '<td class="self">X</td>' :
            '<td class="'+this.shade(m.counts[p.i][q.i],highlight)+'">'+m.counts[p.i][q.i]+(m.includesDraft && change?'<sup>'+(change>0?'+':'')+change+'</sup>':'')+'</td>'; }).join('')+
          '<td>'+m.totals[p.i]+'</td></tr>').join('');
        const header = '<thead><tr><th scope="col">Permanent pair</th>'+columns.map(q=>
          '<th scope="col" class="pair-heading"><span>'+html(q.name)+'</span></th>').join('')+'<th scope="col" class="pair-heading"><span>Total</span></th></tr></thead>';
        panels.push('<section>'+caption+facts+'<p>Included dates · '+html(m.dates.join(', ') || 'None')+
          (m.includesDraft?' · Proposed week '+html(this.date):'')+'</p><table>'+header+'<tbody>'+body+'</tbody></table>'+
          '<p>'+explanation+' X = same pair. Totals cover all columns. Highlight begins at '+highlight+' encounters.</p>'+
          '<p class="legend"><span class="none">0</span> <span class="once">1</span> <span class="twice">2</span> '+(highlight>3?'<span class="often">'+(highlight===4?'3':'3–'+(highlight-1))+'</span> ':'')+'<span class="high">'+highlight+'+ highlighted</span></p></section>');
      }
    }
    renderMatchupPrint(popup,'Pair Encounter Matrix',panels.join(''),`
      @page{size:${formats[this.paper]};margin:.35in}
      *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      body{font:10pt/1.18 Arial;padding:0!important;margin:0;color:#152638}
      h1{font-size:16pt;margin:0}p{margin:.05in 0}section+section{break-before:page}
      table{width:100%;border-collapse:collapse;table-layout:fixed;margin:.07in 0}th,td{border:1px solid #748397;padding:2pt;text-align:center;font-size:${letters?10:10.5}pt}
      tr{break-inside:avoid}th:first-child{width:1.65in;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group;background:#e7edf3}
      thead th{vertical-align:bottom}.pair-heading{padding:4pt 1pt}
      .analysis table{width:auto;max-width:100%;table-layout:auto}.analysis th,.analysis td{width:auto;text-align:left;padding:4pt}.analysis h2{font-size:13pt}sup{font-size:7pt}
      .pair-heading span{display:inline-block;vertical-align:bottom;writing-mode:vertical-rl;transform:rotate(180deg);max-inline-size:1.9in;overflow-wrap:anywhere;line-height:1.1;text-align:left}
      .legend span{border:1px solid #9aa9b5;padding:1pt 5pt}.none{background:#f3f6f4}.twice{background:#e2effb}.often{background:#fff1ce}.high{background:#f7d8d5}.self{background:#e6e9ed}
    `);
  }
}
