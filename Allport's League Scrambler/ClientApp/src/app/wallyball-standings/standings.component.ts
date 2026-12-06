import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, Pipe, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, Subscription } from 'rxjs';
import { HistoryAxis, SkillSnapshot, historyChart } from './history-chart';

@Pipe({name:'historyChart'})
class HistoryChartPipe { transform = historyChart; }

type Model = 'Current' | 'Career';
interface Standing {
    id: number; name: string; model: Model; rating: number | null; deviation: number; rank: number | null; pool: number;
    rankingValue: number; reliability: string; reasons: string[]; active: boolean; recent: boolean; games: number; wins: number;
    losses: number; ties: number; pointsFor: number; pointsAgainst: number; winPercent: number; margin: number; lastPlayed: string;
    days: number; opponents: number; teammates: number; trend: number; limitedComparison: boolean;
}
interface FormatLine { format: string; games: number; wins: number; losses: number; ties: number; pointsFor: number; pointsAgainst: number; events: number; }
interface PeakEstimate { rating: number; date: string | null; reliability: string | null; }
interface CurrentSkillPeak { highest: PeakEstimate; established: PeakEstimate | null; difference: number; }
interface Detail { standing: Standing; history: SkillSnapshot[]; formats: FormatLine[]; peak?: CurrentSkillPeak; playingDates?: string[]; }
interface Coverage { format: string; events: number; games: number; bothScores: number; opponents: number; participants: number;
    sport: number; eligible: number; excluded: number; players: number; first: string; last: string; unpairedSources: number; reasons: Record<string,number>;
    participation?: { recordedLineups: number; verifiedAttendance: number; inferred: number; verifiedSubstitutes: number; unresolved: number }; }
interface Game { id: string; date: string; event: {name: string; format: string}; a: number[]; b: number[]; scoreA: number; scoreB: number;
    prediction: { expected: number; actual: number; weight: number };
    participation?: { source: string; verifiedSubstitute: boolean; vacantPositions: number }; }
interface Page<T> { count: number; rows: T[]; }
interface Rankings extends Page<Standing & { position: number | null }> { gender: string; sort: string; }
interface EvidencePage extends Page<Game> { names: Record<number,string>; }
interface DrawReview {
    evidence: string;
    generation: { mode: string; source: string; retainedTop: number[] } | null;
}
interface Issue { source: string; event: string; format: string; reason: string; }
interface Status { conservativeOfficialRanks: boolean; activeMonths: number; publishedRun: number; lastCheckedUtc: string; publishedUtc: string; algorithm: string; freshness: string; failure: string; enabled: boolean; progress: string; retryAfterUtc: string;
    sourceVersion?: string; summary: Record<Model,{rated:number;established:number;provisional:number;unrated:number;eligible:number;excluded:number;pools:number}>; coverage: Coverage[]; }

@Component({
    imports: [CommonModule, FormsModule, RouterLink, HistoryChartPipe],
    templateUrl: './standings.component.html', styleUrl: './standings.component.css'
})
export class StandingsComponent implements OnInit, OnDestroy {
    private readonly http=inject(HttpClient);
    private readonly route=inject(ActivatedRoute);
    private readonly change=inject(ChangeDetectorRef);
    readonly base='/overall-wallyball-standings';
    readonly api='/api/wallyball-standings';
    readonly modes: Model[]=['Current','Career'];
    readonly axes: HistoryAxis[]=['Playing Dates','Calendar Time'];
    axis: HistoryAxis='Playing Dates';
    inspectedDate='';
    drawReviews = new Map<string, DrawReview | 'loading' | 'error'>();
    private subscription?: Subscription;
    private timer?: ReturnType<typeof setInterval>;
    private debounce?: ReturnType<typeof setTimeout>;
    private sequence=0;
    playerId=0; model: Model='Current'; search=''; gender='All'; reliability='Rated'; activity='All'; sort='Rank';
    page=1; gamePage=1; issuePage=1; format=''; from=''; to='';
    status?: Status; rows?: Rankings; details: Detail[]=[]; games?: EvidencePage; issues?: Page<Issue>;
    coverage=false; issueFormat=''; loading=true; updating=false; error=''; requesting=false; confirmExistingWallyball=false;
    get selected() { return this.details.find(d=>d.standing.model===this.model); }
    get summary() { return this.status?.summary?.[this.model]; }
    get positionHeading() {
        if(this.rows?.sort==='Rank') return 'Official rank';
        if(this.rows?.sort!=='Rating') return 'Position';
        switch(this.rows.gender) {
            case 'Female': return "Women's rank";
            case 'Male': return "Men's rank";
            default: return 'WSR rank';
        }
    }
    get busy() { return this.requesting || ['Calculating','Recalculation pending'].includes(this.status?.freshness??''); }
    get currentDetail() { return this.details.find(d=>d.standing.model==='Current'); }
    get peak() { return this.currentDetail?.peak; }
    ngOnInit() {
        this.subscription=this.route.paramMap.subscribe(p=>{
            this.axis='Playing Dates';this.inspectedDate='';
            this.playerId=Number(p.get('playerId')||0); this.gamePage=1;this.loading=true;void this.load();
        });
        this.timer=setInterval(()=>{ if (!this.loading && !this.updating && !this.error) void this.poll(); },5000);
    }
    ngOnDestroy() { this.sequence++;this.subscription?.unsubscribe();clearInterval(this.timer);clearTimeout(this.debounce); }
    private get<T>(path:string,params: Record<string,string|number>={}) {
        return firstValueFrom(this.http.get<T>(this.api+path,{params}));
    }
    mode(value:Model) { this.model=value;this.page=1;if(!this.playerId) void this.load(); }
    filter() { this.page=1;void this.load(); }
    find() {clearTimeout(this.debounce);this.debounce=setTimeout(()=>this.filter(),180);}
    async poll() {
        const n=this.sequence;
        try { const s=await this.get<Status>('/status');if(n!==this.sequence)return;
            if(s.publishedRun!==this.status?.publishedRun){await this.load();return;}
            this.status=s;
        } catch { if(n===this.sequence)this.error='Calculation status could not be loaded.'; }
        this.change.markForCheck();
    }
    async recalculate() {
        if(this.busy)return;
        this.requesting=true;
        try {
            const initial=!this.status?.enabled;
            const path=initial?'/initial':'/recalculate'+(this.status?.publishedRun?'?publishedRun='+this.status.publishedRun:'');
            await firstValueFrom(this.http.post(this.api+path,initial?{confirmExistingWallyball:this.confirmExistingWallyball}:{}));
            await this.poll();
        }
        catch {this.error='The recalculation request could not be confirmed. Retry loading its status.';}
        finally {this.requesting=false;this.change.markForCheck();}
    }
    async load() {
        const n=++this.sequence; this.error=''; this.updating=true;
        try {
            const status=await this.get<Status>('/status');
            const run=status.publishedRun;
            const [rows,details,games,issues]=await Promise.all([
                run&&!this.playerId?this.get<Rankings>('/players',{run,model:this.model,search:this.search,gender:this.gender,reliability:this.reliability,activity:this.activity,sort:this.sort,page:this.page}):undefined,
                run&&this.playerId?this.get<Detail[]>('/players/'+this.playerId,{run}):undefined,
                run&&this.playerId?this.get<EvidencePage>('/players/'+this.playerId+'/games',{run,format:this.format,page:this.gamePage,...(this.from?{from:this.from}:{}),...(this.to?{to:this.to}:{})}):undefined,
                run&&this.coverage?this.get<Page<Issue>>('/issues',{run,format:this.issueFormat,page:this.issuePage}):undefined
            ]);
            if(n===this.sequence){this.status=status;this.rows=rows;this.details=details??[];this.games=games;this.issues=issues;}
        } catch {if(n===this.sequence)this.error='Could not load Wallyball standings. Check the selected filters and retry.';}
        finally {if(n===this.sequence){this.loading=false;this.updating=false;this.change.markForCheck();}}
    }
    people(ids:number[]) {return ids.map(id=>this.games?.names[id]??String(id)).join(', ');}
    drawPath(game:Game) {
        const match = game.event.format === 'King Queen' && /^draw\/(\d+)\/(\d+)\//.exec(game.id);
        return match ? '/king-queen/'+match[1]+'/'+match[2]+'/priorities' : '';
    }
    async reviewDraw(path:string) {
        const previous = this.drawReviews.get(path);
        if (previous && previous !== 'error') return;
        this.drawReviews.set(path,'loading');
        try { this.drawReviews.set(path,await this.get<DrawReview>(path)); }
        catch { this.drawReviews.set(path,'error'); }
        this.change.markForCheck();
    }
    matchupTops(review:DrawReview,game:Game) {
        const players = [...game.a,...game.b];
        return this.people(review.generation.retainedTop.filter(id=>players.includes(id))) || 'None';
    }
    inspect(points:{x:number;date:string}[],event:PointerEvent) {
        const box=(event.currentTarget as SVGSVGElement).getBoundingClientRect();
        const x=100*(event.clientX-box.left)/box.width;
        this.inspectedDate=points.reduce((nearest,p)=>Math.abs(p.x-x)<Math.abs(nearest.x-x)?p:nearest).date;
    }
    step(points:SkillSnapshot[],event:KeyboardEvent) {
        if(event.key!=='ArrowRight' && event.key!=='ArrowLeft') return;
        event.preventDefault();
        const i=points.findIndex(p=>p.date===this.inspectedDate);
        this.inspectedDate=points[Math.max(0,Math.min(points.length-1,i+(event.key==='ArrowLeft'?-1:1)))].date;
    }
}
