import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LeagueFormat } from './data-models/league-format';
import { PlayerScoresResponse } from './data-models/playerScoresResponse';
import { SavedTeamStanding } from './league-team-standings/team-standings-order';
import { StandingsShareDialogComponent } from './league-standings/standings-share-dialog.component';
import { StandingsImageData } from './league-standings/standings-image';
import { rankKingQueenResults, rankSavedTeamDivision, RankedTournamentPlayer } from './tournament-results-standings';

interface ResultTeam {
    id: number;
    name?: string;
    players: { id: number; name: string; top: boolean }[];
    scores: { game: number | null; points: number; won: boolean | null }[];
}

interface ResultMatchup {
    round?: number; number?: number; date?: string; first: ResultTeam; second: ResultTeam;
    winnerId?: number; status: string; guided: boolean;
}

export interface TournamentResults {
    activityType: 2;
    name: string;
    format: LeagueFormat;
    status: string;
    date?: string;
    dates: string[];
    dateConflict: boolean;
    standingsSettings: Record<string, string>;
    hasFixedTeams: boolean;
    teamIds: number[];
    standings?: PlayerScoresResponse;
    teamStandings?: SavedTeamStanding[];
    teamScoresByPlayer: Record<number, number>;
    participants: number;
    recordedRounds: number;
    recordedGames: number;
    legacyScoreCount: number;
    fixedScoreCount: number;
    partial: boolean;
    matchups: ResultMatchup[];
    historicalDraws: { scrambleNumber: number; date: string; matchups: ResultMatchup[] }[];
    drawHistory: { scrambleNumber: number; dateOfTeam: string; team: ResultTeam; reason: string }[];
}

interface StandingRow {
    id: number;
    rank: number;
    name: string;
    score: number;
    wins: number;
    losses?: number;
    games?: number;
    selected: boolean;
}

@Component({
    selector: 'app-tournament-results',
    imports: [DatePipe, DecimalPipe, NgTemplateOutlet, MatButtonModule],
    templateUrl: './tournament-results.component.html',
    styleUrls: ['./historical-seasons.component.css', './tournament-results.component.css']
})
export class TournamentResultsComponent {
    readonly data = input.required<TournamentResults>();
    readonly playerId = input.required<number>();
    private readonly dialog = inject(MatDialog);

    readonly final = computed(() => this.data().status === 'Completed' && !this.data().partial && !this.data().dateConflict && !this.data().hasFixedTeams);
    readonly standingsLabel = computed(() => this.final() ? 'Final Standings'
        : ['Ended', 'Completed', 'Review required'].includes(this.data().status)
            ? this.data().partial ? 'Partial Recorded Results' : 'Recorded Standings'
            : 'Current Standings');
    readonly placementLabel = computed(() => this.final() ? 'Final placement'
        : this.data().status === 'In Progress' ? 'Current placement' : 'Recorded placement');
    readonly matchupMode = computed(() => this.data().standingsSettings['standingsType'] === 'matchup');
    readonly showWins = computed(() => !!this.data().standings?.matchupWins);
    readonly columns = computed(() => this.data().hasFixedTeams
        ? ['Rank', 'Team', 'Points', 'Wins', 'Losses']
        : ['Rank', 'Player', 'Score', 'Games', ...(this.showWins()
            ? ['Matchup wins'] : [])]);

    readonly divisions = computed(() => {
        const results = this.data();
        if (results.hasFixedTeams) {
            const standings = results.teamStandings ?? [];
            return Array.from(new Set(standings.map(row => row.division))).map(division => ({
                label: division || 'Teams', champion: null as string | null,
                rows: rankSavedTeamDivision(standings, division).filter(row => row.wins + row.losses > 0)
                    .map((row): StandingRow => ({
                        id: row.teamId, rank: row.rank, name: row.teamName, score: row.totalPoints,
                        wins: row.wins, losses: row.losses, selected: results.teamIds.includes(row.teamId)
                    }))
            })).filter(division => division.rows.length);
        }
        if (!results.standings) return [];
        return [true, false].map(isMale => {
            const ranked = rankKingQueenResults(results.standings, results.standingsSettings, isMale, results.status === 'Ended');
            const [leader, runnerUp] = ranked;
            return {
                label: isMale ? 'King' : 'Queen',
                champion: this.final() && leader && (!runnerUp || !this.tied(leader, runnerUp)) ? leader.playerName : null,
                rows: ranked.map((row): StandingRow => ({
                    id: row.playerId, rank: row.rank, name: row.playerName, score: row.totalScore,
                    wins: row.totalWins, games: results.teamScoresByPlayer[row.playerId] ?? 0, selected: row.playerId === this.playerId()
                }))
            };
        }).filter(division => division.rows.length);
    });

    gameScores(first: ResultTeam, second: ResultTeam) {
        const games = new Set([...first.scores, ...second.scores].map(score => score.game));
        return Array.from(games).sort((a, b) => a - b).map(game => {
            const left = first.scores.filter(score => score.game === game);
            const right = second.scores.filter(score => score.game === game);
            // A saved win must agree with both scores and the other team's saved result.
            let winner = 0;
            if (left.length === 1 && right.length === 1) {
                if (left[0].won === true && right[0].won === false && left[0].points > right[0].points) winner = 1;
                if (right[0].won === true && left[0].won === false && right[0].points > left[0].points) winner = 2;
            }
            return { game, winner, first: left.map(score => score.points).join(', '),
                second: right.map(score => score.points).join(', ') };
        });
    }

    share() {
        let start = 0;
        const standings = this.divisions();
        const data: StandingsImageData = {
            title: this.data().name,
            subtitle: this.standingsLabel(),
            columns: this.columns(),
            rows: standings.flatMap(division => division.rows.map(row =>
                [row.rank, row.name, row.score, row.games, ...(this.showWins() ? [row.wins] : [])]
                    .map(value => ({ text: String(value) })))),
            groups: standings.map(division => {
                const group = { start, label: division.label, background: '#e7eef6', foreground: '#192e48' };
                start += division.rows.length;
                return group;
            })
        };
        this.dialog.open(StandingsShareDialogComponent, {
            data, width: '98dvw', maxWidth: '98dvw', height: '94dvh', maxHeight: '94dvh', ariaLabel: 'Share Standings'
        });
    }

    private tied(first: RankedTournamentPlayer, second: RankedTournamentPlayer) {
        return first.totalScore === second.totalScore && first.totalWins === second.totalWins
            && (!this.matchupMode() || first.totalScoreBeforeReduction === second.totalScoreBeforeReduction);
    }
}
