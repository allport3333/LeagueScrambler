import { formatDate } from '@angular/common';
import { renderMatchupPrint } from '../matchup-print';
import { LadderDetails, LadderGame } from './ladder-api';

interface ScoreSheetOptions {
    court: number | null;
    savedScores: boolean;
    tally: boolean;
}

const styles = `
    @page { size: letter landscape; margin: .4in; }
    * { box-sizing: border-box; }
    body { line-height: 1.18; color: #111; background: white; }
    .sheet { max-width: 10.2in; margin: auto; }
    header { break-after: avoid; }
    h1 { margin: 0 0 3pt; font-size: 17pt; overflow-wrap: anywhere; }
    p { margin: 0 0 7pt; }
    .brand { font-size: 9pt; font-weight: bold; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 10pt; }
    .sheet :is(th,td) { border: 1px solid #222; padding: 1.5pt 4pt; text-align: center; }
    .sheet .players { text-align: left; line-height: 1.08; overflow-wrap: anywhere; }
    .game { width: 7%; }
    .score { width: 10%; }
    .score-box { display: grid; place-items: center; min-height: 24pt; border: 1px solid #444; font-weight: bold; }
    .tally td { height: 27pt; }
    .tally col:first-child { width: 26%; }
    tr { break-inside: avoid; }
    @media screen {
        .print-tools { display: flex; gap: .5rem; margin-bottom: 1rem; }
        .sheet + .sheet { margin-top: 2rem; }
    }
    @media print {
        body { margin: 0; padding: 0; }
        .print-tools { display: none; }
        .sheet + .sheet { break-before: page; }
    }
`;

function escape(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function openLadderScoreSheets(details: LadderDetails, league: string,
    name: (player: number) => string, options: ScoreSheetOptions): boolean {
    const courts = [...new Set(details.games.map(game => game.court))]
        .filter(court => options.court == null || court === options.court).sort((a,b) => a-b);
    if (!courts.length) return false;
    const popup = window.open('', '_blank');
    if (!popup) return false;
    const date = formatDate(details.week.gameDate+'T12:00:00Z', 'longDate', 'en-US', 'UTC');
    const heading = (court: number, title: string) => `<header><p class="brand">League Hub</p>
        <h1>${escape(league)} — ${title}</h1><p>Week ${details.week.weekNumber} · ${date} · Court ${court}
        · Rally scoring to ${details.rules.target}, win by ${details.rules.margin}</p></header>`;
    const players = (ids: number[]) => ids.map(id => escape(name(id))).join(' · ');
    const score = (value: number | null) => `<span class="score-box">${options.savedScores ? value ?? '' : ''}</span>`;
    const rows = (games: LadderGame[]) => games.map(game => `<tr><th scope="row">${game.number}</th>
        <td class="players">${players(game.teams.first)}</td><td>${score(game.firstScore)}</td>
        <td class="players">${players(game.teams.second)}</td><td>${score(game.secondScore)}</td></tr>`).join('');
    const sheets = courts.flatMap(court => {
        const games = details.games.filter(game => game.court === court).sort((a,b) => a.number-b.number);
        const pageSize = details.rules.playersPerCourt === 8 ? 9 : 10;
        const pages = Math.ceil(games.length / pageSize);
        const slots = options.tally ? details.slots.filter(slot => slot.court === court).sort((a,b) => a.seat-b.seat) : [];
        return Array.from({length:pages},(_,page) => {
            const pageGames = games.slice(page * pageSize,(page+1) * pageSize);
            const pageLabel = pages > 1 ? ' · Page '+(page+1)+' of '+pages : '';
            const matchup = `<section class="sheet">${heading(court, 'Score Sheet'+pageLabel)}
                <table><colgroup><col class="game"><col><col class="score"><col><col class="score"></colgroup>
                <thead><tr><th>Game</th><th>Team A Players</th><th>Team A Score</th><th>Team B Players</th><th>Team B Score</th></tr></thead>
                <tbody>${rows(pageGames)}</tbody></table></section>`;
            if (!options.tally) return matchup;
            const tally = slots.map(slot => `<tr><th class="players" scope="row">${escape(name(slot.playerId))}</th>
                ${pageGames.map(game => `<td>${options.savedScores ?
                    (game.teams.first.includes(slot.playerId) ? game.firstScore : game.secondScore) ?? '' : ''}</td>`).join('')}
                <td></td></tr>`).join('');
            return matchup + `<section class="sheet tally">${heading(court, 'Player Point Tally'+pageLabel)}
                <table><colgroup><col><col span="${pageGames.length+1}"></colgroup><thead><tr><th>Player</th>
                ${pageGames.map(game => `<th>G${game.number}</th>`).join('')}<th>Total</th></tr></thead><tbody>${tally}</tbody></table></section>`;
        });
    });
    renderMatchupPrint(popup, 'Ladder Score Sheets', '<div class="print-tools"><button type="button" id="print">Print</button><button type="button" id="close">Close preview</button></div>'+sheets.join(''), styles);
    popup.document.getElementById('print')?.addEventListener('click', () => popup.print());
    popup.document.getElementById('close')?.addEventListener('click', () => popup.close());
    return true;
}
