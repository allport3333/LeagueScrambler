const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');

const origin = process.env.LEAGUE_TOURNAMENT_RESULTS_ORIGIN || 'https://localhost:5001';
assert.match(origin, /^https:\/\/localhost:\d+$/);
const fixtures = process.env.LEAGUE_TOURNAMENT_RESULTS_FIXTURES;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tournament-results-chrome-'));
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
const legacyUrl = '/profile/1/event/30';

async function screenshots(page, name) {
    for (const width of widths) {
        await page.setViewportSize({width, height: 950});
        await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:name+' page fits at '+width}).toBeLessThanOrEqual(width);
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
        const draw12 = page.locator('.historical-draw').filter({has: page.getByRole('heading', {name: 'Draw 12', exact: true})});
        await expect(draw12.locator('.matchup-card')).toHaveCount(2);
        assert.deepEqual(await draw12.locator('.players li:first-child').allTextContents(),
            ['Dan Knapchuck', 'Jeffrey Watson', 'Larry Campbell', 'Dale Halpin']);
        const draw = draw12.getByRole('article').filter({hasText: 'Chris Allport'});
        await expect(draw.locator('tbody tr')).toHaveCount(2);
        for (const game of await draw.locator('tbody tr').all())
            await expect(game.getByRole('cell', {name: /15/})).toBeVisible();
        await expect(page.getByText('Tournament Champion')).toHaveCount(0);
        await expect(page.getByRole('button', {name: 'Share Standings'})).toHaveCount(0);
        assert.ok(await page.evaluate(() =>
            document.querySelector('#tournament-standings').compareDocumentPosition(document.querySelector('#matchup-history'))
            & Node.DOCUMENT_POSITION_FOLLOWING));
        await screenshots(page, 'advanced-3s');
        await draw12.evaluate(draw => draw.scrollIntoView());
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
                await expect(page.getByRole('heading', {name: 'Matchup History'})).toBeVisible();
                await expect(page.getByRole('heading', {name: 'Matchups', exact: true})).toHaveCount(0);
                await expect(page.getByText(id === 31 ? 'Recorded Standings' : 'Partial Recorded Results', {exact: true})).toBeVisible();
            }

            const draw19 = page.locator('.historical-draw').filter({has: page.getByRole('heading', {name: 'Draw 19', exact: true})});
            await expect(page.locator('.historical-draw').first()).toHaveText(/Draw 19/);
            const cards = draw19.locator('.matchup-card');
            await expect(cards).toHaveCount(2);
            const teams = await cards.locator('.players li:first-child').allTextContents();
            assert.deepEqual(teams, ['Mike Thornton', 'Terry Schneff', 'Todd Wolfe', 'Robbie Durie']);
            const numbers = await cards.locator('tbody').evaluateAll(bodies =>
                bodies.map(body => [...body.rows].map(row => [...row.cells].map(cell => cell.innerText.replace(/Winning score ?/, '').trim()))));
            assert.deepEqual(numbers, [['1,19,21', '2,21,16'], ['1,21,16', '2,21,18']].map(rows => rows.map(row => row.split(','))));
            await expect(draw19.locator('.winning-score')).toHaveCount(4);
            const draw15 = page.locator('.historical-draw').filter({has: page.getByRole('heading', {name: 'Draw 15', exact: true})});
            await expect(draw15.getByText('Scores not recorded')).toHaveCount(2);
            await expect(draw15.locator('.winning-score')).toHaveCount(0);
            await draw19.locator('summary').click();
            await expect(cards.first()).toBeHidden();
            await draw19.locator('summary').click();
            await expect(cards.first()).toBeVisible();
            for (const width of widths) {
                await page.setViewportSize({width, height: 950});
                await draw19.evaluate(draw => draw.scrollIntoView());
                const boxes = await cards.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().top));
                assert.equal(boxes[0] === boxes[1], width > 800, 'Historical cards wrap at ' + width);
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
                await page.screenshot({path: path.join(out, '419-matchups-' + width + '.png')});
            }

            const sample = fixture(32);
            const [first, second] = sample.historicalDraws[0].matchups;
            first.first.scores = [{game: 1, points: 21, won: true}, {game: 2, points: 15, won: true}];
            first.second.scores = [{game: 2, points: 15, won: false}];
            first.status = 'Partially scored';
            sample.historicalDraws = [{...sample.historicalDraws[0], matchups: [first]}];
            sample.drawHistory = [{scrambleNumber: 15, dateOfTeam: '2025-04-19', team: second.first,
                reason: 'Original team ordering could not be verified for this draw.'}];
            await openFixture(99832, sample);
            await expect(page.getByRole('heading', {name: 'Incomplete Historical Records'})).toBeVisible();
            await expect(page.getByText('Original team ordering could not be verified for this draw.')).toBeVisible();
            await expect(page.locator('.historical-draw .winning-score')).toHaveCount(0);
            await expect(page.locator('.historical-draw tbody tr').first()).toContainText('—');

            await openFixture(99833, fixture('odd'));
            await expect(page.locator('.historical-draw .matchup-card')).toHaveCount(2);
            const partialGame = page.locator('.historical-draw tbody tr').first();
            await expect(partialGame.getByRole('cell', {name: '0', exact: true})).toBeVisible();
            await expect(partialGame.getByRole('cell', {name: '—', exact: true})).toBeVisible();
            await expect(page.getByText('Scores not recorded', {exact: true}).first()).toBeVisible();
            await expect(page.getByText('These players were recorded as byes for this draw.')).toBeVisible();

            const partial = fixture(240);
            await openFixture(240, partial);
            await expect(page.getByRole('heading', {name: 'Matchups', exact: true})).toBeVisible();
            await expect(page.getByRole('heading', {name: 'Incomplete Historical Records'})).toHaveCount(0);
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
