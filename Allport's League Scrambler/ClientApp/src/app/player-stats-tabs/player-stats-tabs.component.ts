import { onLeagueResume } from '../pwa/pending-work.service';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, take } from 'rxjs';
import { LeagueService } from '../services/league.service';
import { PlayerLeague, StatisticsService } from '../services/statistics.service';
import { LeagueFormat } from '../data-models/league-format';
@Component({
    selector: 'app-player-stats-tabs', templateUrl: './player-stats-tabs.component.html', styleUrls: ['./player-stats-tabs.component.css', './profile-statistics.shared.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PlayerStatsTabsComponent implements OnInit, OnDestroy {
    private readonly changeDetector = inject(ChangeDetectorRef);
    playerId: number; selectedLeagueId: number; selectedLeagueName: string;
    player: any = null; loading = false; error = ''; leagueError = ''; activeTab = 0;
    private subscriptions = new Subscription(); private version = 0; private key = ''; private resolvingLeague = false;
    private invalidLeagueRequest = false;
    private headerRequest: Subscription;
    private scopedRequest: Subscription;
    private scopedLeague?: PlayerLeague;
    private scopedKey = '';
    private get seasonLeagueRequested(): boolean { return this.route.snapshot.queryParamMap.has('seasonLeague'); }
    private get leagueFormat(): LeagueFormat {
        return this.scopedLeague?.format ?? this.leagues.leaguesAvailable.find(league => league.id === this.selectedLeagueId)?.format;
    }
    get selectingLeague(): boolean { return this.resolvingLeague; }
    get ladderLeague(): boolean {
        return this.leagueFormat === LeagueFormat.IndividualLadder;
    }
    get tabKeys(): string[] {
        const format = this.leagueFormat;
        if (format === LeagueFormat.TeamPlayOnly) return ['team'];
        if (format === LeagueFormat.KingQueenOnly) return ['kq'];
        if (format === LeagueFormat.IndividualLadder) return ['ladder'];
        return ['kq', 'team', 'player'];
    }
    constructor(private route: ActivatedRoute, private router: Router, private leagues: LeagueService, private stats: StatisticsService) { onLeagueResume(() => { if (this.player && !this.loading && this.headerRequest?.closed) this.loadHeader(true); }); }
    ngOnInit() {
        this.subscriptions.add(this.route.params.subscribe(params => { this.playerId = Number(params.playerId); if (this.seasonLeagueRequested) this.loadScopedLeague(); else this.loadHeader(); }));
        this.subscriptions.add(this.route.queryParams.subscribe(params => {
            this.activeTab = Math.max(0, this.tabKeys.indexOf(params.tab || 'kq'));
            if (this.seasonLeagueRequested) { this.loadScopedLeague(); return; }
            if (this.scopedRequest) {
                this.scopedRequest.unsubscribe();
                this.scopedRequest = undefined;
                this.scopedLeague = undefined;
                this.scopedKey = '';
                this.resolvingLeague = false;
                this.selectedLeagueId = undefined;
                this.selectedLeagueName = undefined;
                this.leagueError = '';
                this.leagues.selectedLeague$.pipe(take(1)).subscribe(selected => {
                    this.selectedLeagueId = selected.leagueId;
                    this.selectedLeagueName = selected.leagueName;
                });
                this.loadHeader();
            }
            if (params.leagueId !== undefined && Number(params.leagueId) !== this.selectedLeagueId) {
                const requested = Number(params.leagueId);
                if (!Number.isInteger(requested) || requested <= 0) { this.invalidLeagueRequest = true; this.leagueError = 'The requested league is invalid.'; return; }
                this.invalidLeagueRequest = false;
                this.resolvingLeague = true;
                this.subscriptions.add(this.leagues.selectNavigationLeague(requested).subscribe(found => {
                    this.resolvingLeague = false; this.invalidLeagueRequest = !found; this.leagueError = found ? '' : 'The requested league is unavailable.';
                    if (found) { this.activeTab = Math.max(0, this.tabKeys.indexOf(params.tab || 'kq')); this.syncUrl(); this.loadHeader(); }
                }, () => { this.resolvingLeague = false; this.invalidLeagueRequest = true; this.leagueError = 'Unable to select the requested league.'; }));
            }
        }));
        this.subscriptions.add(this.leagues.selectedLeague$.subscribe(selected => {
            if (this.seasonLeagueRequested) return;
            if (this.invalidLeagueRequest && this.selectedLeagueId && selected.leagueId && this.selectedLeagueId !== selected.leagueId) { this.invalidLeagueRequest = false; }
            this.selectedLeagueId = selected.leagueId; this.selectedLeagueName = selected.leagueName;
            this.activeTab = Math.max(0, this.tabKeys.indexOf(this.route.snapshot.queryParams.tab || 'kq'));
            if (!this.resolvingLeague && !this.invalidLeagueRequest) { this.leagueError = ''; this.syncUrl(); }
            this.loadHeader();
        }));
    }
    private loadScopedLeague() {
        const requested = Number(this.route.snapshot.queryParamMap.get('seasonLeague'));
        const key = this.playerId + ':' + requested;
        if (key === this.scopedKey) return;
        this.scopedKey = key;
        this.scopedRequest?.unsubscribe();
        this.scopedLeague = undefined;
        this.selectedLeagueId = undefined;
        this.selectedLeagueName = undefined;
        this.leagueError = '';
        this.resolvingLeague = true;
        this.scopedRequest = this.stats.getPlayerLeagues(this.playerId).subscribe(seasons => {
            this.resolvingLeague = false;
            this.scopedLeague = seasons.find(season => season.id === requested);
            if (!this.scopedLeague) {
                this.leagueError = 'This league season is unavailable for this player.';
            } else {
                this.selectedLeagueId = this.scopedLeague.id;
                this.selectedLeagueName = this.scopedLeague.leagueName;
                this.activeTab = Math.max(0, this.tabKeys.indexOf(this.route.snapshot.queryParams.tab));
                this.loadHeader();
            }
            this.changeDetector.markForCheck();
        }, () => {
            this.resolvingLeague = false;
            this.leagueError = 'Unable to load the requested league season.';
            this.changeDetector.markForCheck();
        });
    }
    get fromStandings(): boolean { return this.route.snapshot.queryParams.fromStandings === '1'; }
    backToStandings() {
        const p=this.route.snapshot.queryParams;
        this.router.navigate(['/standings'],{queryParams:{leagueId:this.selectedLeagueId||p.leagueId,
            standingsMode:p.standingsMode==='matchup'?'matchup':'round',divisionId:Number(p.divisionId)>0?Number(p.divisionId):0,
            gender:p.gender==='women'?'women':'men',mobileFullTable:p.mobileFullTable==='1'?'1':'0'}});
    }
    selectTab(index: number) { this.activeTab = index; this.syncUrl(); }
    private syncUrl() {
        if (!this.selectedLeagueId || !this.playerId || this.resolvingLeague) { return; }
        const current = this.route.snapshot.queryParams;
        if (Number(this.seasonLeagueRequested ? current.seasonLeague : current.leagueId) === this.selectedLeagueId && current.tab === this.tabKeys[this.activeTab]) { return; }
        this.router.navigate([], { relativeTo: this.route, queryParams: { [this.seasonLeagueRequested ? 'seasonLeague' : 'leagueId']: this.selectedLeagueId, tab: this.tabKeys[this.activeTab] }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    loadHeader(force = false) {
        if (!Number.isInteger(this.playerId) || this.playerId <= 0) { this.version++; this.key = ''; this.loading = false; this.player = null; this.error = 'This player profile is unavailable.'; return; }
        const key = this.playerId + ':' + (this.selectedLeagueId || ''); if (key === this.key && !force) { return; }
        this.headerRequest?.unsubscribe();
        const background = force && key === this.key && !!this.player;
        this.key = key; const version = ++this.version;
        if (!background) this.player = null;
        this.loading = !background; this.error = '';
        this.headerRequest = this.stats.getPlayerProfile(this.playerId, this.selectedLeagueId).subscribe(player => {
            if (version !== this.version) { return; } this.player = player; this.loading = false; this.changeDetector.markForCheck();
        }, error => { if (version !== this.version) { return; } this.loading = false; this.error = error.status === 404 ? 'This player could not be found.' : 'Unable to load this player. Please retry.'; this.changeDetector.markForCheck(); });
    }
    ngOnDestroy() { this.scopedRequest?.unsubscribe(); this.version++; this.headerRequest?.unsubscribe(); this.subscriptions.unsubscribe(); }
}
