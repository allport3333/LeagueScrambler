import { injectConfirmation } from '../confirmation-dialog';
import { MatSelect } from '@angular/material/select';
import { onLeagueResume, protectPendingWork } from '../pwa/pending-work.service';
import { Component, Input, OnChanges, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { combineLatest, forkJoin, firstValueFrom, of, Subscription, switchMap } from 'rxjs';
import { StatisticsService } from '../services/statistics.service';
import { LeagueTeams } from '../data-models/leagueTeams.model';
import { LeagueService } from '../services/league.service';
import { LoginService } from '../services/login.service';
import { AuthService } from '../auth.service';

interface ScoreEntry { team1Score: number | null; team2Score: number | null; }
interface SavedScore { id: number; teamId: number; opponentsTeamId: number; teamScore: number;
    wonGame: boolean; gameNumber?: number; version?: string; }
interface MatchupCorrection { rows: (SavedScore & {score: number | null})[]; games?: ScoreEntry[]; }
interface MatchupEditor {
    correction?: MatchupCorrection;
    scheduleId?: number;
    team1Id: number;
    team2Id: number;
    division?: string;
    description?: string;
    manual: boolean;
    customGameCount?: boolean;
    games: ScoreEntry[];
    saving: boolean;
    message?: string;
    error?: string;
}

@Component({
    selector: 'app-team-scores',
    templateUrl: './team-scores.component.html',
    styleUrls: ['./team-scores.component.less'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class TeamScoresComponent implements OnInit, OnDestroy, OnChanges {
    @Input() scheduledNight?: { leagueId: number; leagueName: string; date: string };
    @Input() matchupOverview = false;
    @Input() reviewOnly = false;
    selectedWorkspaceTab = 0;

    revealWorkspaceTab(workspace: HTMLElement, index: number): void {
        requestAnimationFrame(() => workspace.querySelector('[role="tab"][aria-selected="true"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
        if (index === 0 && this.isActionAllowed && !this.anySaving() && !this.hasScoreDrafts()) this.loadMatchups();
    }
    teams: LeagueTeams[] = [];
    selectedLeague: string;
    leagueID: number;
    loading = true;
    loadingMatchups = false;
    numberOfGames = 3;
    gameDate = new Date();
    loadedDate: Date = new Date();
    isActionAllowed = false;
    matchups: MatchupEditor[] = [];
    savedScores: SavedScore[] = [];
    loadError = '';
    scheduledCount = 0;
    bulkSaving = false;
    bulkMessage = '';
    bulkError = '';
    private requestVersion = 0;
    private readonly confirmAction = injectConfirmation();
    private subscriptions = new Subscription();

    constructor(public statisticsService: StatisticsService,
        public leagueService: LeagueService, public loginService: LoginService, private authService: AuthService) {
        protectPendingWork(() => this.anySaving() || this.matchups.some(matchup => !this.hasSaved(matchup) &&
            (matchup.manual && (!!matchup.team1Id || !!matchup.team2Id) ||
                matchup.games.length !== this.numberOfGames ||
                matchup.games.some(game => game.team1Score !== null || game.team2Score !== null))));
        onLeagueResume(() => { if (this.isActionAllowed && !this.loadingMatchups && !this.hasScoreDrafts() && !this.anySaving()) this.loadMatchups(); });
    }

    ngOnChanges() {
        if (!this.scheduledNight || (this.leagueID === this.scheduledNight.leagueId &&
            this.dateKey(this.gameDate) === this.scheduledNight.date)) return;
        const { leagueId, leagueName, date } = this.scheduledNight;
        const [year, month, day] = date.split('-').map(Number);
        this.leagueID = leagueId;
        this.selectedLeague = leagueName;
        this.gameDate = new Date(year, month - 1, day, 12);
        this.isActionAllowed = true;
        this.loading = false;
        this.loadMatchups();
    }

    ngOnInit() {
        if (this.scheduledNight) return;
        this.subscriptions.add(combineLatest([
            this.authService.authenticationState$, this.leagueService.selectedLeague$
        ]).pipe(switchMap(([loggedIn, selected]) => {
            this.leagueID = selected.leagueId;
            this.selectedLeague = selected.leagueName;
            this.isActionAllowed = false;
            this.loadMatchups();
            this.loading = loggedIn === null || (!!loggedIn && !!selected.leagueId);
            return loggedIn ? this.loginService.getManagementAccess(selected.leagueId)
                : of({ role: '', canManage: false });
        })).subscribe(access => {
            this.isActionAllowed = access.canManage;
            this.loading = false;
            if (access.canManage) this.loadMatchups();
        }));
    }

    ngOnDestroy() { this.requestVersion++; this.subscriptions.unsubscribe(); }

    dateKey(date: Date): string {
        return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2);
    }

    hasScoreDrafts(): boolean {
        return this.pendingMatchups.length > 0;
    }

    get pendingMatchups(): MatchupEditor[] {
        return this.matchups.filter(matchup => this.hasPendingScores(matchup));
    }

    hasPendingScores(matchup: MatchupEditor): boolean {
        if (matchup.correction) {
            return this.correctionValues(matchup).some((value, index) => value.score !== matchup.correction.rows[index].teamScore);
        }
        return !this.hasSaved(matchup) && matchup.games.some(game => game.team1Score !== null || game.team2Score !== null);
    }

    get completedMatchups(): number {
        return this.matchups.filter(matchup => this.scoreStatus(matchup) === 'Completed').length;
    }

    get matchupGroups() {
        const groups = new Map<string, {division: string; entries: {matchup: MatchupEditor; number: number}[]}>();
        for (const [index, matchup] of this.matchups.entries()) {
            const division = matchup.division?.trim() || '';
            let group = groups.get(division);
            if (!group) {
                group = {division, entries: []};
                groups.set(division, group);
            }
            group.entries.push({matchup, number: index + 1});
        }
        return Array.from(groups.values());
    }

    editScores(matchup: MatchupEditor): void {
        if (!this.scheduledNight || this.reviewOnly || this.anySaving()) return;
        const rows = this.storedRows(matchup).map(row => ({...row, score: row.teamScore}));
        if (!rows.length) return;
        const numbers = [...new Set(rows.map(row => row.gameNumber))].sort((a, b) => a - b);
        const games = numbers.map(gameNumber => ({
            home: rows.filter(row => row.gameNumber === gameNumber && row.teamId === matchup.team1Id),
            away: rows.filter(row => row.gameNumber === gameNumber && row.teamId === matchup.team2Id)
        }));
        const paired = numbers.every((number, index) => number === index + 1)
            && games.every(game => game.home.length === 1 && game.away.length === 1);
        matchup.correction = {rows, games: paired ? games.map(game => ({
            team1Score: game.home[0].score, team2Score: game.away[0].score
        })) : undefined};
        matchup.error = '';
        matchup.message = '';
    }

    cancelCorrection(matchup: MatchupEditor): void {
        matchup.correction = undefined;
        matchup.error = '';
    }

    private correctionValues(matchup: MatchupEditor) {
        const {rows, games} = matchup.correction;
        return rows.map(row => ({
            id: row.id, version: row.version,
            score: !games ? row.score : row.teamId === matchup.team1Id
                ? games[row.gameNumber - 1].team1Score : games[row.gameNumber - 1].team2Score
        }));
    }

    scoreStatus(matchup: MatchupEditor): string {
        const [home, away] = this.savedTeamResults(matchup);
        if (!home.scores.length && !away.scores.length) return 'Awaiting Scores';
        return home.scores.length === away.scores.length ? 'Completed' : 'Partially Scored';
    }

    entryStatus(matchup: MatchupEditor): string {
        if (this.hasSaved(matchup) && !this.hasPendingScores(matchup)) return this.scoreStatus(matchup);
        return this.hasPendingScores(matchup) ? 'Unsaved Changes' : 'Not Scored';
    }

    saveAllMatchups(): Promise<boolean> {
        return this.saveScheduledMatchups(this.pendingMatchups);
    }

    private async saveScheduledMatchups(pending: MatchupEditor[], individual?: MatchupEditor): Promise<boolean> {
        if (!this.scheduledNight || this.reviewOnly || this.anySaving() || this.loadError || this.loadingMatchups) return false;
        this.bulkMessage = '';
        this.bulkError = '';
        if (!pending.length) return true;
        if (individual) { individual.error = ''; individual.message = ''; }
        const invalid = pending.filter(matchup => !this.valid(matchup));
        if (invalid.length) {
            if (individual) {
                individual.error = 'Enter valid scores for both teams in every game before saving.';
                return false;
            }
            this.bulkError = 'Complete the game scores or clear the entries for matchup ' +
                invalid.map(matchup => this.matchups.indexOf(matchup) + 1).join(', ') + '.';
            return false;
        }
        this.bulkSaving = !individual;
        if (individual) individual.saving = true;
        pending.forEach(matchup => matchup.error = '');
        try {
            const result = await firstValueFrom(this.statisticsService.recordNightMatchupScores(
                pending.map(matchup => this.scorePayload(matchup))));
            pending.forEach(matchup => matchup.correction = undefined);
            if (individual) {
                const belongsToMatchup = row => this.isPair(individual, row.teamId, row.opponentsTeamId);
                this.savedScores = this.savedScores.filter(row => !belongsToMatchup(row))
                    .concat(result.scores.filter(belongsToMatchup));
                individual.message = 'Scores saved.';
                return true;
            }
            this.savedScores = result.scores;
            this.bulkMessage = result.matchupsSaved === 1 ? '1 matchup saved.' : result.matchupsSaved + ' matchups saved.';
            return true;
        } catch (error) {
            const message = error?.error?.message || 'Scores could not be confirmed. Check the saved results before retrying.';
            if (individual) individual.error = message;
            else this.bulkError = message;
            return false;
        } finally {
            this.bulkSaving = false;
            if (individual) individual.saving = false;
        }
    }

    async changeDate() {
        const version = this.requestVersion;
        const date = this.gameDate;
        if (this.hasScoreDrafts()) {
            const confirmed = await this.confirmAction({
                title: 'Change game date', message: 'Unsaved score entries will be discarded.',
                action: 'Change date', tone: 'danger'
            });
            if (version !== this.requestVersion || date !== this.gameDate) return;
            if (!confirmed || this.anySaving()) {
                this.gameDate = new Date(this.loadedDate);
                return;
            }
        }
        this.loadMatchups();
    }

    async reloadDate() {
        const version = this.requestVersion;
        if (this.hasScoreDrafts() && !await this.confirmAction({
            title: 'Reload game date', message: 'Unsaved score entries will be discarded.',
            action: 'Reload date', tone: 'danger'
        })) return;
        if (version === this.requestVersion && !this.anySaving()) this.loadMatchups();
    }

    loadMatchups() {
        const version = ++this.requestVersion;
        this.matchups = []; this.savedScores = []; this.scheduledCount = 0; this.loadError = '';
        this.bulkError = ''; this.bulkMessage = '';
        this.loadingMatchups = false;
        if (!this.isActionAllowed || !this.leagueID || !this.selectedLeague) return;
        if (!this.gameDate || isNaN(this.gameDate.getTime())) { this.loadError = 'Select a valid game date.'; return; }
        this.loadedDate = new Date(this.gameDate);
        const day = this.dateKey(this.gameDate);
        this.loadingMatchups = true;
        this.subscriptions.add(forkJoin([
            this.statisticsService.GetTeams(this.selectedLeague),
            this.statisticsService.getLeagueSchedule(this.leagueID),
            this.statisticsService.getMatchupScores(this.leagueID, day)
        ]).subscribe(results => {
            if (version !== this.requestVersion) return;
            this.teams = results[0]; this.savedScores = results[2];
            results[1].filter(week => week.date.substring(0, 10) === day).forEach(week => {
                week.matches.forEach(match => {
                    const editor = this.newEditor(false);
                    editor.scheduleId = match.scheduleId;
                    editor.team1Id = match.team1Id; editor.team2Id = match.team2Id;
                    editor.division = match.division; editor.description = match.matchDescription;
                    this.matchups.push(editor);
                });
            });
            this.scheduledCount = this.matchups.length;
            // Include saved unscheduled matches so refresh never hides their saved status.
            if (!this.scheduledNight) this.savedScores.forEach(score => {
                if (!this.matchups.some(m => this.isPair(m, score.teamId, score.opponentsTeamId))) {
                    const editor = this.newEditor(true);
                    editor.team1Id = score.teamId; editor.team2Id = score.opponentsTeamId;
                    this.matchups.push(editor);
                }
            });
            if (!this.scheduledNight && !this.scheduledCount) this.addManualMatchup();
            this.loadingMatchups = false;
        }, error => {
            if (version !== this.requestVersion) return;
            this.loadingMatchups = false;
            this.loadError = error.status === 403 ? 'You do not have permission to enter scores for this league.'
                : 'Could not load matchups and existing scores. Reload before entering scores.';
        }));
    }

    newEditor(manual: boolean): MatchupEditor {
        return { manual: manual, team1Id: null, team2Id: null, saving: false,
            games: Array.from({ length: this.numberOfGames }, () => ({ team1Score: null, team2Score: null })) };
    }
    addManualMatchup() { this.matchups.push(this.newEditor(true)); }
    async changeDefaultGames(count: number, select: MatSelect): Promise<void> {
        if (!this.scheduledNight) {
            this.numberOfGames = count;
            return;
        }
        const eligible = this.matchups.filter(matchup => !matchup.customGameCount && !this.hasSaved(matchup));
        if (eligible.some(matchup => this.removesEnteredScores(matchup, count)) &&
            !await this.confirmAction({title: 'Change the default game count?',
                message: 'This removes entered scores from the extra games in matchups using the default count.',
                action: 'Change game count', tone: 'danger'})) {
            select.writeValue(this.numberOfGames);
            return;
        }
        if (this.anySaving()) {
            select.writeValue(this.numberOfGames);
            return;
        }
        this.numberOfGames = count;
        eligible.forEach(matchup => this.setGameCount(matchup, count));
    }

    private removesEnteredScores(matchup: MatchupEditor, count: number): boolean {
        return matchup.games.slice(count).some(game => game.team1Score !== null || game.team2Score !== null);
    }

    async resizeGames(matchup: MatchupEditor, count: number, select: MatSelect) {
        if (this.removesEnteredScores(matchup, count)) {
            const confirmed = await this.confirmAction({
                title: 'Remove games', message: 'The extra games contain unsaved scores.',
                action: 'Remove extra games', tone: 'danger'
            });
            if (!this.matchups.includes(matchup) || matchup.saving) return;
            if (!confirmed) {
                select.writeValue(matchup.games.length);
                return;
            }
        }
        matchup.customGameCount = true;
        this.setGameCount(matchup, count);
    }

    private setGameCount(matchup: MatchupEditor, count: number): void {
        matchup.games = matchup.games.slice(0, count);
        while (matchup.games.length < count) matchup.games.push({ team1Score: null, team2Score: null });
    }
    teamName(id: number): string {
        const team = this.teams.find(t => t.id === id);
        return team ? team.teamName : 'Team unavailable';
    }
    isPair(matchup: MatchupEditor, one: number, two: number): boolean {
        return (matchup.team1Id === one && matchup.team2Id === two) || (matchup.team1Id === two && matchup.team2Id === one);
    }
    storedRows(matchup: MatchupEditor): SavedScore[] {
        return this.savedScores.filter(s => this.isPair(matchup, s.teamId, s.opponentsTeamId));
    }
    savedTeamResults(matchup: MatchupEditor): any[] {
        return [matchup.team1Id, matchup.team2Id].map(teamId => ({ teamId, name: this.teamName(teamId),
            scores: this.storedRows(matchup).filter(row => row.teamId === teamId) }));
    }
    readonly isUnpairedScore = (score: SavedScore) => score.gameNumber == null;
    hasSaved(matchup: MatchupEditor): boolean { return this.storedRows(matchup).length > 0; }
    valid(matchup: MatchupEditor): boolean {
        const scores = matchup.correction ? this.correctionValues(matchup).map(row => row.score)
            : matchup.games.flatMap(game => [game.team1Score, game.team2Score]);
        return !!matchup.team1Id && !!matchup.team2Id && matchup.team1Id !== matchup.team2Id &&
            scores.every(score => Number.isInteger(score) && score >= 0 && score <= 2147483647);
    }
    anySaving(): boolean { return this.bulkSaving || this.matchups.some(m => m.saving); }
    private scorePayload(matchup: MatchupEditor) {
        return { leagueId: this.leagueID, date: this.dateKey(this.loadedDate),
            scheduleId: matchup.scheduleId, team1Id: matchup.team1Id, team2Id: matchup.team2Id,
            games: matchup.correction ? undefined : matchup.games.map(game => ({...game})),
            corrections: matchup.correction ? this.correctionValues(matchup) : undefined };
    }

    saveMatchup(matchup: MatchupEditor) {
        if (this.scheduledNight) {
            if (this.hasPendingScores(matchup)) void this.saveScheduledMatchups([matchup], matchup);
            return;
        }
        if (this.reviewOnly || !this.valid(matchup) || this.hasSaved(matchup) || matchup.saving || this.loadError || this.loadingMatchups) return;
        const version = this.requestVersion;
        matchup.saving = true; matchup.error = ''; matchup.message = '';
        const payload = this.scorePayload(matchup);
        this.subscriptions.add(this.statisticsService.recordMatchupScores(payload).subscribe(() => {
            if (version !== this.requestVersion) return;
            // Preserve other matchup drafts while refreshing saved state.
            this.statisticsService.getMatchupScores(this.leagueID, payload.date).subscribe(rows => {
                if (version !== this.requestVersion) return;
                this.savedScores = rows; matchup.saving = false;
                matchup.message = 'Scores saved and standings updated.';
            }, () => { matchup.saving = false; matchup.error = 'Save completed, but confirmation could not be loaded. Reload before trying again.'; });
        }, error => {
            if (version !== this.requestVersion) return;
            matchup.saving = false;
            matchup.error = error.status === 409 ? 'Scores already exist. Reload the date to inspect them; no scores were replaced.'
                : 'Scores were not confirmed. Reload to check saved results before retrying.';
        }));
    }
}
