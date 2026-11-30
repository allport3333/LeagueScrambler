import { onLeagueResume } from '../pwa/pending-work.service';
import { Component, Input, OnChanges, OnDestroy, ChangeDetectionStrategy, ElementRef, SimpleChanges, inject } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { StatisticsService } from '../services/statistics.service';
import { StandingsShareDialogComponent } from '../league-standings/standings-share-dialog.component';
import { StandingsImageData } from '../league-standings/standings-image';

@Component({
    selector: 'app-league-team-standings',
    templateUrl: './league-team-standings.component.html',
    styleUrls: ['../responsive-standings.css', './league-team-standings.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class LeagueTeamStandingsComponent implements OnChanges, OnDestroy {
    @Input() leagueId!: number; // Input from the dashboard
    @Input() leagueName: string | null = null;
    standings: any[] = [];
    divisions: { [key: string]: any[] } = {}; // To group standings by division

    loading = false;
    error = '';
    private request: Subscription;
    private loadedLeague: number | null = null;
    private readonly dialog = inject(MatDialog);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private shareDialogRef?: MatDialogRef<StandingsShareDialogComponent>;
    constructor(private statisticsService: StatisticsService) {
        onLeagueResume(() => { if (this.leagueId && !this.loading) this.loadStandings(); });
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['leagueId']) {
            this.shareDialogRef?.close();
            this.loadStandings();
        } else if (changes['leagueName']) {
            this.updateSharePreview();
        }
    }
    ngOnDestroy(): void {
        this.request?.unsubscribe();
        this.shareDialogRef?.close();
    }

    loadStandings(): void {
        this.request?.unsubscribe();
        if (this.loadedLeague !== this.leagueId) {
            this.standings = [];
            this.divisions = {};
        }
        this.loadedLeague = this.leagueId;
        this.error = '';
        this.loading = !!this.leagueId && !this.standings.length;
        if (!this.leagueId) return;
        const failed = () => {
            this.loading = false;
            this.error = 'Unable to load standings.';
        };
        this.request = this.statisticsService.getLeagueStandings(this.leagueId).subscribe({
            next: data => {
                if (!Array.isArray(data)) { failed(); return; }
                this.standings = data;
                this.processDivisions();
                this.loading = false;
                this.updateSharePreview();
            },
            error: failed
        });
    }

    shareStandings(): void {
        if (!this.standings.length || this.shareDialogRef) return;
        const ref = this.dialog.open(StandingsShareDialogComponent, {
            data: this.getStandingsImageData(), width: '98dvw', maxWidth: '98dvw', height: '94dvh',
            maxHeight: '94dvh', ariaLabel: 'Share Standings'
        });
        this.shareDialogRef = ref;
        ref.afterClosed().subscribe(() => { this.shareDialogRef = undefined; });
    }

    private updateSharePreview(): void {
        this.shareDialogRef?.componentInstance?.setData(this.getStandingsImageData());
    }

    private getStandingsImageData(): StandingsImageData {
        const rows: StandingsImageData['rows'] = [];
        const groups: NonNullable<StandingsImageData['groups']> = [];
        const styles = getComputedStyle(this.host.nativeElement);
        const color = (property: string, fallback: string) => styles.getPropertyValue(property).trim() || fallback;
        const divisionColors = {
            'gold-division-header': color('--hub-gold', '#f4cf66'),
            'silver-division-header': color('--hub-silver', '#dde3eb'),
            'bronze-division-header': color('--hub-bronze', '#cd7f32'),
            'default-header': color('--hub-silver', '#e0e0e0')
        };
        for (const division of Object.keys(this.divisions).sort()) {
            const teams = this.divisions[division];
            if (!teams.length) continue;
            const header = this.getDivisionHeaderClass(division);
            const label = /^(Gold|Silver|Bronze)$/i.test(division) ? division + ' Division' : division;
            groups.push({start: rows.length, label, background: divisionColors[header],
                foreground: color('--hub-text', '#192e48')});
            for (const team of teams) {
                rows.push([team.rank, team.teamName, team.wins, team.losses, team.totalPoints]
                    .map(value => ({text: String(value ?? '')})));
            }
        }
        return {
            title: [this.leagueName, 'League Standings'].filter(Boolean).join(' '),
            subtitle: '',
            columns: ['Rank', 'Team Name', 'Wins', 'Losses', 'Total Points'],
            rows, groups, rankedItemLabel: 'teams'
        };
    }

    getDivisionHeaderClass(divisionName: string): string {
        if (divisionName.toLowerCase().includes('gold')) {
            return 'gold-division-header';
        } else if (divisionName.toLowerCase().includes('silver')) {
            return 'silver-division-header';
        } else if (divisionName.toLowerCase().includes('bronze')) {
            return 'bronze-division-header';
        } else {
            return 'default-header';
        }
    }


    processDivisions() {
        if (!this.standings.length) {
            this.divisions = { general: [] }; // Default to an empty "general" group if no data
            return;
        }

        // Group standings by division
        this.divisions = this.standings.reduce((result: { [key: string]: any[] }, team) => {
            const division = team.division ? team.division : 'General'; // Default to "general" if division is null or empty
            if (!result[division]) {
                result[division] = [];
            }
            result[division].push(team);
            return result;
        }, {});

        // Sort each division by wins (desc), then totalPoints (desc), and assign ranks
        Object.keys(this.divisions).forEach(division => {

            // Sorting logic: First by wins (desc), then by totalPoints (desc)
            this.divisions[division] = this.divisions[division]
                .sort((a, b) => {

                    if (b.wins !== a.wins) {
                        return b.wins - a.wins; // Primary sort by wins (desc)
                    }
                    if (b.totalPoints !== a.totalPoints) {
                        return b.totalPoints - a.totalPoints; // Secondary sort by totalPoints (desc)
                    }
                    return 0; // If wins and totalPoints are equal, maintain current order
                })
                .map((team, index) => {
                    return {
                        ...team,
                        rank: index + 1 // Assign rank based on sorted position
                    };
                });

        });

    }



}
