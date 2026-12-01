const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');

const origin = 'https://localhost:5001';
const fixtures = process.env.LEAGUE_TOURNAMENT_RESULTS_FIXTURES;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tournament-results-chrome-'));
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
const legacyUrl = '/profile/1/event/30';

async function screenshots(page, name) {
    for (const width of widths) {
        await page.setViewportSize({width, height: 950});
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' page fits at ' + width);
        assert.ok(await page.locator('.archive-scroll').evaluateAll(elements =>
            elements.every(element => element.scrollWidth <= element.clientWidth)), name + ' tables fit at ' + width);
        assert.ok(await page.locator('.standings-card tbody td').evaluateAll(cells => cells.every(cell => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return range.getClientRects().length === 1;
        })), name + ' standings numbers stay on one line at ' + width);
        await page.screenshot({path: path.join(out, name + '-' + width + '.png')});
    }
}

(async () => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block'});
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin});
        const page = await context.newPage();
        const resultsEndpoint = '**/api/player-activity/1/events/30';
        await page.route(resultsEndpoint, async route => {
            await route.fulfill({status: 503});
        }, {times: 1});
        await page.goto(origin + legacyUrl);
        await expect(page.getByRole('alert').filter({hasText: 'These results are unavailable.'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Tournament Standings'})).toHaveCount(0);
        let releaseRequest;
        const pending = new Promise(resolve => { releaseRequest = resolve; });
        await page.route(resultsEndpoint, async route => { await pending; await route.continue(); }, {times: 1});
        await page.getByRole('button', {name: 'Retry', exact: true}).click();
        await expect(page.getByRole('status').filter({hasText: 'Loading results'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Tournament Standings'})).toHaveCount(0);
        releaseRequest();

        await expect(page.getByRole('heading', {name: 'Advanced 3s Tourney Jan 2025'})).toBeVisible();
        const standings = page.getByRole('table', {name: 'King Partial Recorded Results'});
        await expect(standings.locator('tbody tr')).toHaveCount(12);
        const selected = standings.locator('tr.selected');
        await expect(selected.getByRole('rowheader')).toContainText('Chris Allport');
        await expect(selected.getByRole('cell', {name: '206', exact: true})).toBeVisible();
        await expect(page.getByText('Chris Allport · Recorded placement 5 of 12')).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Matchups', exact: true})).toHaveCount(0);
        await expect(page.getByText('Opponent pairings were not recorded for this historical tournament.')).toHaveCount(1);
        const draw = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Draw 12', exact: true})})
            .filter({hasText: 'Chris Allport'});
        await expect(draw).toContainText('Game 1 · 15 points');
        await expect(draw).toContainText('Game 2 · 15 points');
        await expect(page.getByText('Tournament Champion')).toHaveCount(0);
        await expect(page.getByRole('button', {name: 'Share Standings'})).toHaveCount(0);
        assert.ok(await page.evaluate(() =>
            document.querySelector('#tournament-standings').compareDocumentPosition(document.querySelector('#draw-history'))
            & Node.DOCUMENT_POSITION_FOLLOWING));
        await screenshots(page, 'advanced-3s');
        await page.locator('#draw-history').scrollIntoViewIfNeeded();
        await page.screenshot({path: path.join(out, 'advanced-3s-draws-2560.png')});
        await page.reload();
        await expect(selected).toContainText('Chris Allport');
        await page.getByRole('link', {name: 'Back to Profile'}).click();
        const profileEntry = page.getByRole('region', {name: 'Tournament History'}).getByRole('article')
            .filter({hasText: 'Advanced 3s Tourney Jan 2025'});
        await expect(profileEntry).toContainText('Recorded placement 5 of 12');
        await expect(profileEntry).toContainText('206');
        await profileEntry.getByRole('link', {name: 'View Tournament Results'}).click();
        await expect(page).toHaveURL(origin + legacyUrl);
        await expect(selected).toContainText('Chris Allport');

        async function openFixture(id, body) {
            await page.route('**/api/player-activity/1/events/' + id, route => route.fulfill({json: body}), {times: 1});
            await page.goto(origin + '/profile/1/event/' + id);
            await expect(page.getByRole('heading', {name: body.name, exact: true})).toBeVisible();
        }

        if (fixtures) {
            const fixture = key => JSON.parse(fs.readFileSync(path.join(fixtures, 'tournament-' + key + '.json')));
            for (const id of [31, 32]) {
                const data = fixture(id);
                await openFixture(id, data);
                await expect(page.getByRole('heading', {name: 'Draw History'})).toBeVisible();
                await expect(page.getByRole('heading', {name: 'Matchups', exact: true})).toHaveCount(0);
                await expect(page.getByText(id === 31 ? 'Recorded Standings' : 'Partial Recorded Results', {exact: true})).toBeVisible();
            }

            const partial = fixture(240);
            await openFixture(240, partial);
            await expect(page.getByRole('heading', {name: 'Matchups', exact: true})).toBeVisible();
            await expect(page.getByRole('heading', {name: 'Draw History'})).toHaveCount(0);
            await expect(page.getByText('Tournament Champion')).toHaveCount(0);
            await expect(page.getByText('Unplayed', {exact: true}).first()).toBeVisible();
            await expect(page.locator('.matchup-card').first()).toContainText(/Completed.*won/);

            const unfinished = fixture('partial');
            await openFixture(242, unfinished);
            await expect(page.locator('.matchup-card')).toContainText('Partially scored');
            await expect(page.getByRole('table', {name: 'Matchup game scores'})).toContainText('—');
            await expect(page.getByText('Tournament Champion')).toHaveCount(0);

            const complete = fixture('completed');
            await openFixture(241, complete);
            await expect(page.getByText('Final Standings', {exact: true})).toBeVisible();
            await expect(page.getByText('Tournament Champion').first()).toBeVisible();
            await expect(page.getByRole('table', {name: 'King Final Standings'})).toBeVisible();
            await expect(page.getByRole('table', {name: 'Queen Final Standings'})).toBeVisible();
            await expect(page.getByRole('img', {name: 'Top player'})).toBeVisible();
            await screenshots(page, 'completed-king-queen');
            await page.setViewportSize({width: 390, height: 950});
            await page.locator('#tournament-matchups').scrollIntoViewIfNeeded();
            await page.screenshot({path: path.join(out, 'completed-matchups-390.png')});
            await page.getByRole('button', {name: 'Share Standings'}).click();
            const dialog = page.getByRole('dialog');
            await expect(dialog.getByRole('img')).toBeVisible();
            await dialog.getByRole('button', {name: 'Copy Image'}).click();
            await expect(dialog.getByText('Standings image copied.')).toBeVisible();
            const download = page.waitForEvent('download');
            await dialog.getByRole('link', {name: 'Download Image'}).click();
            assert.match((await download).suggestedFilename(), /\.png$/);
            await dialog.getByRole('button', {name: 'Close', exact: true}).click();

            const fixed = fixture('fixed');
            await openFixture(999901, fixed);
            await expect(page.getByRole('table', {name: 'Gold Recorded Standings'}).locator('tr.selected')).toContainText('North Court');
            await expect(page.locator('.matchup-card')).toContainText('15 points · Win');
            await expect(page.getByText('Tournament Champion')).toHaveCount(0);
            await screenshots(page, 'fixed-team');
        }
        console.log('Tournament results passed in Chrome. Screenshots: ' + out);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
