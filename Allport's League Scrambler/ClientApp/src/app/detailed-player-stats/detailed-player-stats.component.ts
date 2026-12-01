import { onLeagueResume } from '../pwa/pending-work.service';
import { Component, Input, OnChanges, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { forkJoin, map, of, Subscription, switchMap } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { PlayerService } from '../services/player.service';
import { playerFinish, PlayerFinish } from '../player-performance';
import { StatisticsService } from '../services/statistics.service';
type TeammateSort = 'playerName' | 'count' | 'winsTogether';
interface TeammateRecord { playerId: number; playerName: string; count: number | null; winsTogether: number | null; }

@Component({
    selector: 'app-detailed-player-stats', templateUrl: './detailed-player-stats.component.html', styleUrls: ['../player-stats-tabs/profile-statistics.shared.css', './grouped-rounds.css', './matchup-history.css', './teammate-statistics.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class DetailedPlayerStatsComponent implements OnChanges, OnDestroy {
 @Input() playerId: number; @Input() leagueId: number;
 loading = false; error = ''; performanceStats: any = null; history: any[] = []; detailedGroups: any[] = []; teammates: TeammateRecord[] = [];
 seasonFinish: PlayerFinish | null = null;
 seasonSettings: Record<string, string> = {};
 seasonFinal = false;
 private request: Subscription; private version = 0;
 readonly teammatePageSize = 25;
 teammateLimit = this.teammatePageSize;
 teammateSort: TeammateSort = 'count';
 teammateAscending = false;
 readonly teammateColumns: { field: TeammateSort; label: string }[] = [
  {field: 'playerName', label: 'Teammate'}, {field: 'count', label: 'Times Together'},
  {field: 'winsTogether', label: 'Wins Together'}
 ];
 constructor(private statistics: StatisticsService, private http: HttpClient, private players: PlayerService) { onLeagueResume(() => { if (!this.loading) this.loadDetailedPerformanceStats(this.leagueId); }); }
 ngOnChanges() {
  this.teammateSort = 'count';
  this.teammateAscending = false;
  this.teammateLimit = this.teammatePageSize;
  this.loadDetailedPerformanceStats(this.leagueId);
 }
 loadDetailedPerformanceStats(leagueId: number) {
  if (this.request) { this.request.unsubscribe(); } const version = ++this.version;
  this.performanceStats = null; this.history = []; this.detailedGroups = []; this.teammates = []; this.error = ''; this.loading = false;
  if (!this.playerId || !leagueId) { return; } this.loading = true;
  const playerId = this.playerId;
  this.request = forkJoin({
   data: this.statistics.getDetailedPerformanceStats(playerId, leagueId),
   history: this.http.get<{ activities: { name: string; standingsSettings: Record<string, string>; kingQueenFinal: boolean }[] }>(
    '/api/player-activity/' + playerId, {params: {category: 1, seasonId: leagueId}})
  }).pipe(switchMap(({data, history}) => {
   const season = history.activities?.[0];
   if (!season || !data?.seasonPerformance?.matchups.length) return of({data, finish: null, settings: {}, final: false});
   const settings = season.standingsSettings ?? {};
   const standings = settings['standingsType'] === 'matchup'
    ? this.players.getStandingsByLeagueMatchup(season.name, true) : this.players.getStandingsByLeague(season.name, true);
   return standings.pipe(map(result => ({data, settings, final: season.kingQueenFinal, finish: playerFinish(result, settings, playerId)})));
  })).subscribe(({data, finish, settings, final}) => {
   if (version !== this.version) { return; } this.loading = false;
   if (!data || !Array.isArray(data.individualRounds) || !Array.isArray(data.scrambleTotals)) { this.error = 'The historical statistics response is incomplete.'; return; }
   this.seasonFinish = finish; this.seasonSettings = settings; this.seasonFinal = final;
   this.performanceStats = data; this.teammates = this.orderTeammates(data.teammateCounts || []);
   this.history = data.scrambleTotals.map(matchup => {
    const rounds = data.individualRounds.filter(r => r.scrambleNumber === matchup.scrambleNumber).slice().sort((a,b) => a.roundNumber-b.roundNumber || a.id-b.id || (a.scoreId||0)-(b.scoreId||0));
    const ids = Array.from(new Set<number>(rounds.map(r => Number(r.id)).filter(id => Number.isInteger(id) && id>0)));
    const rawDate = matchup.dateOfTeam || (rounds[0] && rounds[0].dateOfTeam);
    const date = rawDate && !String(rawDate).startsWith('0001') && !isNaN(new Date(rawDate).getTime()) ? rawDate : null;
    const teams = ids.map(id => ({ id, rounds: rounds.filter(r => Number(r.id)===id), members: data.teamMembers ? data.teamMembers.filter(m=>Number(m.id)===id) : ids.length===1 ? matchup.team || [] : [] }));
    return { ...matchup, date, rounds, teams };
   }).sort((a,b) => (a.date?new Date(a.date).getTime():Infinity)-(b.date?new Date(b.date).getTime():Infinity) || a.scrambleNumber-b.scrambleNumber);
   const groups = new Map<string, any>();
   data.individualRounds.forEach((round,index) => {
    // The selected league is fixed by the request. Never merge separate saved scrambles just because their dates match.
    const key = round.scrambleNumber > 0 ? 'scramble:'+round.scrambleNumber : round.id > 0 ? 'team:'+round.id : 'unknown:'+index;
    if(!groups.has(key)) groups.set(key,{key,scrambleNumber:round.scrambleNumber,rounds:[]});
    groups.get(key).rounds.push(round);
   });
   this.detailedGroups = Array.from(groups.values()).map(group => {
    group.rounds.sort((a,b)=>a.roundNumber-b.roundNumber || (a.id||0)-(b.id||0) || (a.scoreId||0)-(b.scoreId||0));
    const dates=group.rounds.map(r=>this.validDate(r.dateOfTeam)).filter(Boolean).sort((a,b)=>new Date(a).getTime()-new Date(b).getTime());
    return {...group,date:dates[0]||null,won:group.rounds.filter(r=>r.roundWon===true).length,completed:group.rounds.filter(r=>r.roundWon===true||r.roundWon===false).length};
   }).sort((a,b)=>(a.date?new Date(a.date).getTime():Infinity)-(b.date?new Date(b.date).getTime():Infinity)||(a.scrambleNumber||0)-(b.scrambleNumber||0));
   this.detailedGroups.forEach((group,index)=>{
    group.number=index+1;
    group.sameDate=this.detailedGroups.filter(other=>this.dateKey(other.date)===this.dateKey(group.date)).length>1;
   });
  }, () => { if(version===this.version){this.loading=false;this.error='Unable to load King/Queen history. Please retry.';} });
 }
 dateKey(value:any):string { if(!value)return 'unknown';const date=new Date(value);return date.getFullYear()+'-'+date.getMonth()+'-'+date.getDate(); }
 canLink(matchup: any, team: any): boolean { return this.leagueId>0 && this.playerId>0 && matchup.scrambleNumber>0 && team.id>0 && team.rounds.length>0; }
 validDate(value: any): any { return value && !String(value).startsWith('0001') && !isNaN(new Date(value).getTime()) ? value : null; }
 matchupQuery(matchup: any, team: any, roundId?: number): any { return { leagueId:this.leagueId, playerId:this.playerId, scrambleNumber:matchup.scrambleNumber, kingQueenTeamId:team.id, roundId:roundId || null, fromStandings:'1', fromProfile:'1', profilePlayerId:this.playerId, profileTab:'kq' }; }
 sortTeammates(field: TeammateSort): void {
  this.teammateAscending = field === this.teammateSort ? !this.teammateAscending : field === 'playerName';
  this.teammateSort = field;
  this.teammates = this.orderTeammates(this.teammates);
 }

 private orderTeammates(rows: TeammateRecord[]): TeammateRecord[] {
  const direction = this.teammateAscending ? 1 : -1;
  const compareNumber = (a: number | null, b: number | null, sign: number) =>
   a == null ? (b == null ? 0 : 1) : b == null ? -1 : sign * (a - b);
  return [...rows].sort((a, b) => {
   const field = this.teammateSort;
   const comparison = field === 'playerName' ? direction * a.playerName.localeCompare(b.playerName)
    : compareNumber(a[field], b[field], direction);
   return comparison || (field === 'count' ? compareNumber(a.winsTogether, b.winsTogether, -1) : 0)
    || a.playerId - b.playerId;
  });
 }
 ngOnDestroy(){this.version++;if(this.request)this.request.unsubscribe();}
}
