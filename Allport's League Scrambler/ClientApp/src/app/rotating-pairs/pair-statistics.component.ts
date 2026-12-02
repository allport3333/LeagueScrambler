import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { PageLoadingComponent } from '../page-loading.component';
import { Standing } from './rotating-pairs';

interface HistoryGame {
  number: number; rotation: number; side: string[]; opponents: string[]; score: number | null;
  opponentScore: number | null; points: number | null; won: boolean | null; status: string;
}
interface HistoryCourt {
  week: number; date: string; number: number; scheduleColumn: boolean; slot: string;
  sourceSheet: string | null; credit: Standing['history'][number] | null; games: HistoryGame[];
}
interface Statistics {
  leagueName: string; isActive: boolean; starts: string; ends: string; pairs: {id:number;name:string}[];
  standing: Standing | null; members: {id:number | null; name:string | null}[]; linked:boolean;
  personalGames:number; attendanceKnown:number; courts: HistoryCourt[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe,RouterLink,MatButtonModule,PageLoadingComponent],
  templateUrl:'./pair-statistics.component.html', styleUrl:'./pair-statistics.component.css'
})
export class PairStatisticsComponent {
  private route=inject(ActivatedRoute);
  private router=inject(Router);
  private http=inject(HttpClient);
  private request=0;
  private contentKey = '';
  private panel?: ElementRef<HTMLElement>;
  data: Statistics | null=null;
  error='';
  games=false;
  selected='';
  @ViewChild('historyPanel') set historyPanel(panel:ElementRef<HTMLElement> | undefined) {
    this.panel = panel;
    this.revealGames();
  }
  private revealGames() {
    const element = this.panel?.nativeElement;
    if (element && this.games) requestAnimationFrame(() => {
      if (element.isConnected) (element.querySelector('details[open]') ?? element).scrollIntoView({block:'start'});
    });
  }
  league=0;
  player=0;
  constructor() {
    combineLatest([this.route.paramMap,this.route.queryParamMap]).pipe(takeUntilDestroyed())
      .subscribe(() => { void this.load(); });
  }
  async load() {
    const snapshot=this.route.snapshot;
    this.league=Number(snapshot.paramMap.get('leagueId'));
    this.player=Number(snapshot.queryParamMap.get('player'));
    this.games=snapshot.queryParamMap.get('view')==='games';
    this.selected=snapshot.queryParamMap.get('date') ?? '';
    const key = [this.league,snapshot.queryParamMap.get('pair'),this.player].join('/');
    if (this.contentKey === key && !this.error) {
      if (this.games && !this.selected) this.selected=this.data?.courts[0]?.date ?? '';
      this.revealGames();
      return;
    }
    this.contentKey=key;
    const sequence=++this.request;
    this.error=''; this.data=null;
    const params:Record<string,string>={};
    for (const [url,api] of [['pair','pairId'],['player','playerId']]) {
      const id=snapshot.queryParamMap.get(url);
      if (id) params[api]=id;
    }
    try {
      const data=await firstValueFrom(this.http.get<Statistics>('/api/leagues/'+this.league+'/rotating-pairs/statistics',{params}));
      if (sequence===this.request) {
        this.data=data;
        if (this.games && !this.selected) this.selected=data.courts[0]?.date ?? '';
      }
    } catch (e) {
      if (sequence===this.request) this.error=(e as {status?:number}).status===403 ?
        'You do not have access to this league.' : 'Unable to load these league statistics.';
    }
  }
  selectPair(value:string) {
    void this.router.navigate([], {relativeTo:this.route,queryParams:{pair:value || null,date:null},queryParamsHandling:'merge'});
  }
  status(c:HistoryCourt) {
    if (!c.games.length) return 'Official aggregate';
    if (c.credit?.pointsSource) return c.games.every(g => g.points!=null) ? 'Official points · detailed scores' : 'Official points · partial detail';
    return c.games.some(g => g.points==null) ? 'Partial scorecard' : 'Detailed scores';
  }
  get pending() { return this.data?.courts.reduce((sum,c)=>sum+c.games.filter(g=>g.status==='Awaiting verification').length,0) ?? 0; }
}
