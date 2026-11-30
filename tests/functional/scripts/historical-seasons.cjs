const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {validateSeason} = require('../../../tools/historical-seasons/validate.cjs');
const expected = validateSeason(require('../../../tools/historical-seasons/wall-warriors-fall-2026.json'));
const origin = process.env.LEAGUE_ARCHIVE_TEST_ORIGIN || 'https://localhost:5001';
assert.match(origin, /^https?:\/\/localhost:\d+$/);
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'historical-standings-'));
const archivePath = '/historical-seasons/' + expected.slug;

(async () => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            viewport: {width: 1440, height: 900}});
        const api = await context.request.get(origin + '/api' + archivePath);
        assert.equal(api.status(), 200);
        const {season, importedUtc} = await api.json();
        assert.ok(importedUtc);
        assert.deepEqual(season.players.map(({playerId, identity, ...row}) => row), expected.players);
        assert.deepEqual(season.teams, expected.teams);
        assert.deepEqual(season.fixtures, expected.fixtures);
        assert.deepEqual(season.events, expected.events);
        const linked = season.players.find(row => row.playerId);
        assert.ok(linked);
        const profileArchive = await context.request.get(origin + '/api/historical-seasons/players/' + linked.playerId);
        assert.ok(profileArchive.ok());
        assert.deepEqual((await profileArchive.json()).find(entry => entry.slug === expected.slug), {
            slug: expected.slug, name: expected.name, division: linked.division, rank: linked.rank, score: linked.score, total: linked.total
        });
        const page = await context.newPage();
        await page.addInitScript(() => {
            window.archiveInk = [];
            const draw = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
                window.archiveInk.push(String(text));
                return draw.call(this, text, ...args);
            };
        });
        await page.goto(origin + '/historical-seasons');
        await expect(page.getByRole('combobox', {name: 'Season'})).toHaveValue(expected.slug);
        const nav = page.getByRole('navigation', {name: 'Historical season views'});
        const playerGrid = page.getByRole('region', {name: 'Historical player standings'});
        for (const division of ['King', 'Queen', 'Team']) {
            await nav.getByRole('link', {name: division + ' Standings'}).click();
            if (division === 'Team') {
                await expect(page.getByRole('table', {name: 'Gold Division standings'}).locator('tbody tr')).toHaveCount(5);
                await expect(page.getByRole('table', {name: 'Silver Division standings'}).locator('tbody tr')).toHaveCount(9);
            } else {
                await expect(playerGrid.locator('tbody tr')).toHaveCount(division === 'King' ? 39 : 17);
                await expect(playerGrid.getByRole('columnheader', {name: 'Week 10'})).toBeVisible();
                const expectedRows = expected.players.filter(row => row.division === division)
                    .map(row => [row.rank, row.name, row.score, ...row.weeks, row.total].map(String));
                assert.deepEqual(await playerGrid.locator('tbody tr').evaluateAll(rows =>
                    rows.map(row => [...row.cells].map(cell => cell.textContent.trim()))), expectedRows);
            }
            for (const width of [1440, 390]) {
                await page.setViewportSize({width, height: 900});
                await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
                await page.screenshot({path: path.join(output, division + '-' + width + '.png'), fullPage: true});
            }
            await page.evaluate(() => { window.archiveInk.length = 0; });
            await page.getByRole('button', {name: 'Share Standings'}).click();
            const dialog = page.getByRole('dialog', {name: 'Share Standings'});
            await expect(dialog.getByRole('img')).toBeVisible();
            const ink = await page.evaluate(() => window.archiveInk);
            const exported = division === 'Team' ? expected.teams : expected.players.filter(row => row.division === division);
            assert.ok(exported.every(row => ink.includes(row.name)));
            assert.ok(ink.includes(division === 'Team' ? 'Silver Division' : 'Week 10'));
            const download = page.waitForEvent('download');
            await dialog.getByRole('link', {name: 'Download Image'}).click();
            const png = path.join(output, division + '-archive.png');
            await (await download).saveAs(png);
            const bytes = fs.readFileSync(png);
            assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
            assert.ok(bytes.readUInt32BE(16) >= 3000);
            await dialog.getByRole('button', {name: 'Close'}).click();
        }
        await nav.getByRole('link', {name: 'Schedule'}).click();
        await expect(page.locator('.archive-fixture li')).toHaveCount(70);
        await expect(page.locator('.archive-events li')).toHaveCount(2);
        await nav.getByRole('link', {name: 'King Standings'}).click();
        await page.getByText('Original standings and corrections').click();
        await expect(page.locator('tr.corrected')).toHaveCount(3);
        await expect(page.locator('tr.corrected').filter({hasText: 'Tom Oery'})).toContainText('662');
        await playerGrid.getByRole('link', {name: linked.name, exact: true}).click();
        await expect(page.getByRole('heading', {name: 'Historical Results'})).toBeVisible();
        console.log('Historical Chrome verification and PNGs:', output);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
