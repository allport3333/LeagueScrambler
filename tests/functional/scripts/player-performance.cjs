const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');

const origin = process.env.LEAGUE_PERFORMANCE_ORIGIN || 'https://localhost:5199';
const baseline = process.env.LEAGUE_PERFORMANCE_BASELINE;
for (const url of [origin, baseline].filter(Boolean)) assert.match(url, /^https:\/\/localhost:\d+$/);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'leaguehub-player-performance-'));
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
const seasonRoute = '/player-stats-tabs/1?seasonLeague=33&tab=kq';
const metric = (page, name) => page.locator('app-performance-metrics dt').filter({hasText: new RegExp('^' + name + '$')})
    .locator('..').locator('dd').first();

(async () => {
    const chrome = await chromium.launch({channel: 'chrome'});
    try {
        async function measure(host, expectCareer) {
            const runs = [];
            for (let i = 0; i < 4; i++) {
                const context = await chrome.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block'});
                const page = await context.newPage();
                const calls = [];
                page.on('request', req => {
                    if (req.url().startsWith(host + '/api/')) calls.push(new URL(req.url()).pathname);
                });
                const start = performance.now();
                await page.goto(host + '/profile/1', {waitUntil: 'domcontentloaded'});
                await expect(page.getByRole('heading', {name: 'Chris Allport', exact: true})).toBeVisible({timeout: 20000});
                if (expectCareer) await expect(page.getByRole('heading', {name: 'Career Performance', exact: true})).toBeVisible();
                if (i) runs.push({ms: Math.round(performance.now() - start), requests: calls.length});
                await context.close();
            }
            return runs;
        }
        const timings = {after: await measure(origin, true)};
        if (baseline) {
            timings.before = await measure(baseline, false);
            assert.equal(Math.max(...timings.after.map(run => run.requests)), Math.max(...timings.before.map(run => run.requests)));
        }
        const context = await chrome.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block'});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));

        const detailed = await context.request.get(origin + '/api/Statistics/GetDetailedPerformanceStats?playerId=1&leagueId=33');
        assert.equal(detailed.status(), 200);
        const raw = (await detailed.json()).seasonPerformance;
        assert.deepEqual([raw.points, raw.wins, raw.matchups.length, raw.completedRounds, raw.nights], [876, 30, 10, 50, 10]);
        await page.goto(origin + seasonRoute);
        await expect(metric(page, 'Average matchup points')).toHaveText('87.6');
        await expect(metric(page, 'Average round wins per matchup')).toHaveText('3');
        await expect(metric(page, 'Average round wins per night')).toHaveText('3');
        await expect(metric(page, 'Round win percentage')).toHaveText('60%');
        await expect(metric(page, 'Official K/Q score')).toHaveText('759');
        await page.getByText('Detailed performance statistics', {exact: true}).click();
        await expect(page.locator('app-king-queen-season-performance details').first().locator('dt')).toHaveText([
            'Recorded points', 'Credited points before drops', 'Round wins', 'Scored matchups', 'Recorded rounds',
            'Average recorded game score', 'Lowest matchup points', 'Average points per scored night',
            'Matchup score standard deviation', 'Matchups above average'
        ]);
        await expect(metric(page, 'Average recorded game score')).toHaveText('17.52');
        await expect(metric(page, 'Lowest matchup points')).toHaveText('51');
        await page.getByLabel('Round wins by').selectOption('night');
        const expansion = page.locator('.kq-history .history-entry').first();
        await expansion.locator(':scope > summary').click();
        await expect(expansion.locator('.round-score-value')).toHaveText(['9', '16', '16', '9', '16']);
        await expect(expansion.locator('.round-score-result')).toHaveText(Array(5).fill('Lost'));

        const assertFit = async () => {
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        };
        for (const width of widths) {
            await page.setViewportSize({width, height: 950});
            await assertFit();
            await page.locator('app-king-queen-season-performance').screenshot({path: path.join(out, 'season-' + width + '.png')});
            await expansion.screenshot({path: path.join(out, 'matchup-' + width + '.png')});
        }
        await page.goto(origin + '/profile/1');
        const career = page.locator('app-career-performance');
        await expect(career.getByRole('heading', {name: 'Career Performance'})).toBeVisible();
        const originalCareer = await metric(page, 'Career average matchup points').innerText();
        await page.evaluate(() => sessionStorage.setItem('league-hub-selected-league', '133'));
        await page.reload();
        await expect(metric(page, 'Career average matchup points')).toHaveText(originalCareer);
        await career.getByText('King/Queen career totals', {exact: true}).click();
        await expect(career.locator('details').first().locator('dt')).toHaveText([
            'Verified round wins', 'Scored matchups', 'Scored league nights', 'Best final K/Q rank'
        ]);
        await career.getByText('Performance by season', {exact: true}).click();
        await career.getByText('Career trends', {exact: true}).click();
        await career.getByText('Regular league career', {exact: true}).click();
        const archive = career.getByRole('row').filter({hasText: 'Wall Warriors Fall 2026'});
        await expect(archive).toContainText('Avg 86.15');
        await expect(archive.getByRole('cell', {name: '—', exact: true})).toHaveCount(4);
        const season = career.getByRole('row').filter({hasText: 'WW Fall 2025'});
        await expect(season).toContainText('87.6');
        await expect(season).toContainText('Provisional');
        await expect(career.getByRole('row').filter({hasText: 'WW Winter 2025'})).toContainText('Final');
        for (const width of widths) {
            await page.setViewportSize({width, height: 950});
            await assertFit();
            await career.screenshot({path: path.join(out, 'career-' + width + '.png')});
        }
        await season.getByRole('link').click();
        await expect(page).toHaveURL(/seasonLeague=33/);
        await expect(metric(page, 'Average matchup points')).toHaveText('87.6');
        await page.goBack();
        await expect(career).toBeVisible();
        await career.getByText('Performance by season', {exact: true}).click();
        await archive.getByRole('link').click();
        await expect(page).toHaveURL(/past-leagues\/player\/1\?season=wall-warriors-fall-2026/);
        await expect(page.getByRole('region', {name: 'Historical weekly scores'})).toBeVisible();
        assert.deepEqual(errors, []);
        fs.writeFileSync(path.join(out, 'timings.json'), JSON.stringify(timings, null, 2));
        console.log('Player performance Chrome checks passed. Screenshots:', out);
        console.log(JSON.stringify(timings));
    } finally {
        await chrome.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
