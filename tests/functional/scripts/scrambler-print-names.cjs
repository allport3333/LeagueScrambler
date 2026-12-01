const assert = require('node:assert/strict');
const {mkdtempSync, readFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium} = require('@playwright/test');
const client = path.resolve(__dirname, "../../../Allport's League Scrambler/ClientApp");
const ts = require(path.join(client, 'node_modules/typescript'));

require.extensions['.ts'] = (module, filename) => {
    module._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS}
    }).outputText, filename);
};
const {renderLargeMatchupPrint} = require(path.join(client, 'src/app/matchup-large-print.ts'));

async function verifyPrintNames() {
    const output = mkdtempSync(path.join(tmpdir(), 'leaguehub-print-names-'));
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const page = await browser.newPage({viewport: {width: 980, height: 720}});
        await page.emulateMedia({media: 'print'});
        const render = async (longNames, mode) => {
            const teams = Array.from({length: 16}, () => ({
                players: Array.from({length: 5}, (_, index) => ({
                    firstName: 'Alex',
                    lastName: longNames && index > 0 ? 'Long compound surname '.repeat(12).trim() : 'Lee'
                })),
                scores: [{game: 1, points: 21}]
            }));
            let markup = '';
            renderLargeMatchupPrint({document: {open() {}, write(html) { markup = html; }, close() {}}},
                'Matchups & Scores', [{teams, games: 3, byes: []}], mode);
            await page.setContent(markup);
            const cards = await page.locator('.large-matchup').evaluateAll(nodes => nodes.map(card => ({
                height: card.getBoundingClientRect().height,
                scores: card.querySelector('.large-scores').getBoundingClientRect().top - card.getBoundingClientRect().top,
                names: Array.from(card.querySelectorAll('.large-roster td'), cell => ({
                    clipped: cell.scrollWidth > cell.clientWidth,
                    overflow: getComputedStyle(cell).textOverflow
                }))
            })));
            assert.equal(cards.length, 8);
            assert.equal(await page.locator('.large-scores').count(), 8);
            if (longNames && mode === 'landscape-compact') {
                await page.locator('.large-print-page').first().screenshot({path: path.join(output, 'compact-preview.png')});
            }
            const pdf = await page.pdf({
                path: path.join(output, mode + (longNames ? '-long' : '-short') + '.pdf'),
                landscape: true, preferCSSPageSize: true
            });
            const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
            return {cards, pages};
        };
        for (const [mode, expectedPages] of [['landscape-large', 4], ['landscape-balanced', 2], ['landscape-compact', 2]]) {
            const short = await render(false, mode);
            const long = await render(true, mode);
            assert.equal(short.pages, expectedPages, mode);
            assert.equal(long.pages, short.pages, mode);
            long.cards.forEach((card, index) => {
                assert.equal(card.height, short.cards[index].height);
                assert.equal(card.scores, short.cards[index].scores);
                assert.ok(card.names.every(name => name.overflow === 'ellipsis'));
                assert.ok(card.names.slice(0, 2).every(name => !name.clipped));
                assert.ok(card.names.slice(2).every(name => name.clipped));
            });
        }
        console.log('Chrome printed all eight matchups with unchanged heights, score positions and page counts: ' + output);
    } finally {
        await browser.close();
    }
}

verifyPrintNames().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
