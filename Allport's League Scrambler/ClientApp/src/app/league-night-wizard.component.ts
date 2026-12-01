import { PageReadiness } from './page-readiness';
import { ChangeDetectionStrategy, Component, inject, OnInit, ViewChild } from '@angular/core';
import { Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { injectConfirmation } from './confirmation-dialog';
import { LeagueService } from './services/league.service';
import { StatisticsService } from './services/statistics.service';
import { TeamScoresComponent } from './team-scores/team-scores.component';

interface NightProgress {
    date: string;
    step: number;
    version: string;
    completedUtc?: string;
}

@Component({
    standalone: false,
    changeDetection: ChangeDetectionStrategy.Eager,
    selector: 'app-league-night-wizard',
    templateUrl: './league-night-wizard.component.html',
    styleUrl: './league-night-wizard.css'
})
export class LeagueNightWizardComponent implements OnInit {
    private readonly http = inject(HttpClient);
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly route = inject(ActivatedRoute);
    private readonly leagues = inject(LeagueService);
    private readonly statistics = inject(StatisticsService);
    private readonly confirm = injectConfirmation();
    readonly leagueId = Number(this.route.snapshot.paramMap.get('leagueId'));
    readonly titles = ['Select League Night', 'Review Matchups', 'Enter Scores', 'Review Night Results', 'Standings and Complete'];
    private readonly api = '/api/leagues/' + this.leagueId + '/night-workflows/team';
    private progress: NightProgress[] = [];
    readonly counts = new Map<string, number>();
    dates: string[] = [];
    night?: { leagueId: number; leagueName: string; date: string };
    step = 1;
    busy = false;
    error = '';
    @ViewChild(TeamScoresComponent) editor?: TeamScoresComponent;

    get leagueName(): string { return this.leagues.leaguesAvailable.find(league => league.id === this.leagueId)?.leagueName ?? ''; }
    get saved(): NightProgress | undefined { return this.progress.find(row => row.date.slice(0, 10) === this.night?.date); }
    isComplete(date: string): boolean { return this.progress.some(row => row.date.slice(0, 10) === date && !!row.completedUtc); }
    get steps() {
        return this.titles.map((title, index) => ({
            title,
            available: index === 0 || !!this.saved && index + 1 <= (this.saved.completedUtc ? 5 : Math.max(this.step, this.saved.step)),
            complete: !!this.saved && (!!this.saved.completedUtc || index < 2 && index + 1 < this.saved.step ||
                index === 2 && this.total > 0 && this.scored === this.total || index === 3 && this.saved.step === 5)
        }));
    }
    get scored(): number { return this.editor?.completedMatchups ?? 0; }
    get total(): number { return this.night ? this.counts.get(this.night.date) ?? 0 : 0; }

    async ngOnInit(): Promise<void> {
        await this.run(async () => {
            await firstValueFrom(this.leagues.selectNavigationLeague(this.leagueId));
            const schedule = await firstValueFrom(this.statistics.getLeagueSchedule(this.leagueId));
            for (const row of schedule) {
                const day = row.date.slice(0, 10);
                this.counts.set(day, (this.counts.get(day) ?? 0) + row.matches.length);
            }
            this.dates = [...this.counts.keys()].filter(day => this.counts.get(day) > 0).sort();
            this.progress = await firstValueFrom(this.http.get<NightProgress[]>(this.api));
            const requested = this.route.snapshot.queryParamMap.get('date');
            const latestActive = this.progress.find(row => !row.completedUtc && this.dates.includes(row.date.slice(0, 10)));
            const today = new Date();
            const localDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
            const date = this.dates.includes(requested ?? '') ? requested : latestActive?.date.slice(0, 10) ??
                this.dates.find(day => day >= localDate && !this.isComplete(day)) ?? this.dates.at(-1);
            if (date) this.selectNight(date, true);
        });
    }
    selectNight(date: string, resume = false): void {
        if (!this.dates.includes(date)) return;
        this.night = { leagueId: this.leagueId, leagueName: this.leagueName, date };
        const [path, search] = this.location.path().split('?');
        const params = new URLSearchParams(search);
        params.set('date', date);
        this.location.replaceState(path, params.toString(), this.location.getState());
        this.step = resume ? this.saved?.step ?? 1 : 1;
    }
    async canLeave(): Promise<boolean> {
        return !this.busy && !this.editor?.anySaving() && (!this.editor?.hasScoreDrafts() ||
            await this.confirm({ title: 'Discard unsaved scores?', message: 'Saved matchup results will be kept.', action: 'Discard unsaved scores', tone: 'danger' }));
    }
    private readonly pageReadiness = inject(PageReadiness);

    async changeNight(date: string, control: HTMLSelectElement): Promise<void> {
        if (await this.canLeave()) await this.pageReadiness.rebuild(async () => this.selectNight(date, true));
        control.value = this.night.date;
    }
    move(step: number): void {
        if (this.busy || this.editor?.anySaving() || !this.steps[step - 1]?.available) return;
        this.step = step;
    }
    async save(destination?: "standings" | "home"): Promise<void> {
        const complete = !!destination;
        if (!this.night || this.busy || this.editor?.anySaving()) return;
        if (this.step !== 3 && this.editor?.hasScoreDrafts()) { this.error = 'Return to Enter Scores to save or clear the pending matchup scores.'; return; }
        await this.run(async () => {
            if (this.step === 3 && !await this.editor?.saveAllMatchups()) return;
            if (complete && !await this.confirm({ title: 'Complete league night?',
                message: 'The scheduled matchups and scores will be kept as recorded.', action: 'Complete Night' })) return;
            const step = Math.min(this.step + 1, 5);
            const saved = await firstValueFrom(this.http.put<NightProgress>(this.api + '/' + this.night.date,
                { version: this.saved?.version ?? null, step, complete }));
            this.progress = [saved, ...this.progress.filter(row => row.date.slice(0, 10) !== this.night.date)];
            this.step = saved.step;
        });
        if (destination && this.saved?.completedUtc) await this.finishAt(destination);
    }
    finishAt(destination: "standings" | "home"): Promise<boolean> {
        return this.router.navigate([destination === "standings" ? "/league-dashboard" : "/"], {queryParams: {leagueId: this.leagueId}});
    }
    private async run(work: () => Promise<void>): Promise<void> {
        this.error = '';
        this.busy = true;
        try { await work(); }
        catch (error) { this.error = typeof error?.error?.message === 'string' ? error.error.message : 'Could not load or save this league night. Check your access or reload and try again.'; }
        finally { this.busy = false; }
    }
}
