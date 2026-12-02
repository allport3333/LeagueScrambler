import { ChangeDetectionStrategy, Component, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom, Subscription } from 'rxjs';
import { renderMatchupPrint } from '../matchup-print';
import { View } from './rotating-pairs';

interface Axis { id: number; name: string; division: string; }
interface Summary { weeks: number; total: number; maximum: number; never: number; threeOrMore: number; incompletePairs: number; }
export interface EncounterReport {
  pairs: Axis[]; dates: string[]; previous: number[][]; counts: number[][]; totals: number[];
  review?: string; baseline: Summary; summary: Summary; includesDraft: boolean; divisionDate: string;
}
type Paper = 'Letter' | 'Tabloid' | 'A3';
const formats = { Letter: 'letter landscape', Tabloid: '17in 11in', A3: 'A3 landscape' };
const explanation = 'Each number shows how many scheduled court sessions included both permanent pairs.';
function html(value: string) {
  return value.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-encounter-matrix', imports: [FormsModule, MatButtonModule],
  templateUrl: './encounter-matrix.component.html', styleUrl: './encounter-matrix.component.css'
})
export class EncounterMatrixComponent implements OnChanges, OnDestroy {
  private http = inject(HttpClient);
  @Input({required:true}) view: View;
  @Input({required:true}) leagueId: number;
  @Input() date = '';
  @Input() draftJson = '';
  @Input() showImpact = false;
  open = false;
  includeDraft = false;
  scope = 'All';
  division = 'All';
  threshold = 4;
  paper: Paper = 'Tabloid';
  readonly explanation = explanation;
  report: EncounterReport;
  error = '';
  loading = false;
  private subscription?: Subscription;
  private lastDate = '';
  get draft() { return this.view.season.weeks.some(w => w.date === this.date && (w.status === 'Draft' || w.status === 'Published' && !!this.draftJson)); }
  get hasDivisions() { return this.view.season.divisions.some(d => this.scope !== 'Through' || d.effective <= this.date); }
  ngOnChanges() {
    if (this.lastDate !== this.date) { this.includeDraft = false; this.lastDate = this.date; }
    this.fetch();
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }
  toggle() { this.open = !this.open; this.fetch(); }
  private draftFields(include: boolean) {
    if (!include || !this.draftJson) return {};
    const rows: {number:number;slot:string;ids:number[]}[] = JSON.parse(this.draftJson);
    return {draft:rows.map(r=>r.ids),draftCourts:rows.map(r=>({number:r.number,slot:r.slot}))};
  }
  fetch() {
    this.subscription?.unsubscribe();
    this.report = undefined;
    this.error = '';
    this.loading = false;
    if (!this.view || (!this.open && !(this.showImpact && this.draft))) return;
    if (!this.hasDivisions) this.division = 'All';
    const includeDraft = this.draft && (this.open ? this.includeDraft : true);
    const request = {revision:this.view.revision, date:this.date, scope:this.open ? this.scope : 'Through',
      division:this.open ? this.division : 'All', includeDraft, ...this.draftFields(includeDraft)};
    this.loading = true;
    this.subscription = this.http.post<EncounterReport>('/api/leagues/'+this.leagueId+'/rotating-pairs/encounters',request).subscribe({
      next: report => { this.report = report; this.loading = false; },
      error: e => { this.error = e.error?.message || 'Unable to load pair encounters.'; this.loading = false; }
    });
  }
  get repeats() {
    const m = this.report;
    if (!m?.includesDraft) return [];
    return m.pairs.flatMap((p,i) => m.pairs.slice(i+1).map((q,k) => {
      const j=i+1+k;
      return {a:p.name,b:q.name,previous:m.previous[i][j],count:m.counts[i][j]};
    })).filter(x => x.count >= this.threshold && x.count > x.previous).sort((a,b)=>b.count-a.count);
  }
  shade(n:number) { return n >= this.threshold ? 'high' : n >= 3 ? 'often' : n === 2 ? 'twice' : n ? 'once' : 'none'; }
  async print() {
    const popup = window.open('', '_blank');
    if (!popup) { this.error = 'Allow the print preview to open.'; return; }
    try {
      let report = this.report;
      if (!this.open || !report) {
        // Printing straight from Management uses the same filters as the displayed report.
        report = await firstValueFrom(this.http.post<EncounterReport>('/api/leagues/'+this.leagueId+'/rotating-pairs/encounters',
          {revision:this.view.revision,date:this.date,scope:this.scope,division:this.division,includeDraft:this.draft && this.includeDraft,
            ...this.draftFields(this.draft && this.includeDraft)}));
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
    const caption = '<h1>Pair Encounter Matrix</h1><p><strong>'+html(this.view.leagueName)+'</strong> · '+
      html([settings.starts,settings.ends].filter(Boolean).join(' – '))+' · '+html(context)+' · Report '+html(new Date().toLocaleDateString())+'</p>';
    const facts = '<p>'+s.weeks+' weeks · '+s.total+' encounters · Maximum '+s.maximum+' · '+s.never+' never grouped · '+
      s.threeOrMore+' grouped 3+ times · '+s.incompletePairs+' pairs without a full schedule</p>';
    for (let start=0;start<Math.max(1,rows.length);start+=rowLimit) {
      for (let left=0;left<Math.max(1,rows.length);left+=colLimit) {
        const columns = rows.slice(left,left+colLimit);
        const body = rows.slice(start,start+rowLimit).map(p => '<tr><th scope="row">'+html(p.name)+'</th>'+
          columns.map(q => p.i===q.i ? '<td class="self">X</td>' : '<td class="'+this.shade(m.counts[p.i][q.i])+'">'+m.counts[p.i][q.i]+'</td>').join('')+
          '<td>'+m.totals[p.i]+'</td></tr>').join('');
        const header = '<thead><tr><th scope="col">Permanent pair</th>'+columns.map(q=>
          '<th scope="col" class="pair-heading"><span>'+html(q.name)+'</span></th>').join('')+'<th scope="col" class="pair-heading"><span>Total</span></th></tr></thead>';
        panels.push('<section>'+caption+facts+'<p>Included dates · '+html(m.dates.join(', ') || 'None')+
          (m.includesDraft?' · Includes current draft':'')+'</p><table>'+header+'<tbody>'+body+'</tbody></table>'+
          '<p>'+explanation+' X = same pair. Totals cover all columns. Highlight begins at '+this.threshold+' encounters.</p>'+
          '<p class="legend"><span class="none">0</span> <span class="once">1</span> <span class="twice">2</span> '+(this.threshold>3?'<span class="often">'+(this.threshold===4?'3':'3–'+(this.threshold-1))+'</span> ':'')+'<span class="high">'+this.threshold+'+ highlighted</span></p></section>');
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
      .pair-heading span{display:inline-block;vertical-align:bottom;writing-mode:vertical-rl;transform:rotate(180deg);max-inline-size:1.9in;overflow-wrap:anywhere;line-height:1.1;text-align:left}
      .legend span{border:1px solid #9aa9b5;padding:1pt 5pt}.none{background:#f3f6f4}.twice{background:#e2effb}.often{background:#fff1ce}.high{background:#f7d8d5}.self{background:#e6e9ed}
    `);
  }
}
