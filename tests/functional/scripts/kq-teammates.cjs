const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');

const origin = 'https://localhost:5199';
const statsPath = '/api/Statistics/GetDetailedPerformanceStats?playerId=1&leagueId=33';
const profilePath = '/player-stats-tabs/1?seasonLeague=33&tab=kq';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'leaguehub-kq-teammates-'));

(async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
        const response = await context.request.get(origin + statsPath);
        assert.equal(response.status(), 200);
        const data = await response.json();
        assert.ok(data.teammateCounts.length > 0 && data.teammateCounts.length <= 25);
        const page = await context.newPage();
        const section = page.locator('.teammate-statistics');
        const rows = section.locator('tbody tr');
        const heading = name => section.getByRole('columnheader', { name, exact: true });
        const expected = list => list.map(member => [member.playerName, String(member.count), String(member.winsTogether)]);
        const actual = () => rows.evaluateAll(items => items.map(row => [...row.cells].map(cell => cell.textContent.trim())));
        const byCount = (a, b) => b.count - a.count || b.winsTogether - a.winsTogether || a.playerId - b.playerId;
        await page.goto(origin + profilePath);
        await expect(section).toBeVisible();
        await expect(section).not.toHaveAttribute('open', '');
        await section.locator('summary').click();
        assert.deepEqual(await actual(), expected([...data.teammateCounts].sort(byCount)));
        await expect(heading('Times Together')).toHaveAttribute('aria-sort', 'descending');

        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({ width, height: 950 });
            const layout = await section.evaluate(element => {
                const t = element.querySelector('table');
                const [name, together, wins] = Array.from(t.tHead.rows[0].cells, cell => cell.getBoundingClientRect().width);
                const row = t.tBodies[0].rows[0].getBoundingClientRect();
                const bounds = element.getBoundingClientRect();
                return { name, together, wins, row: row.height, width: bounds.width, centered: Math.abs(bounds.left - (innerWidth - bounds.right)),
                    overflow: document.documentElement.scrollWidth > innerWidth };
            });
            assert.ok(!layout.overflow && layout.centered < 3 && layout.width <= 901, JSON.stringify(layout));
            assert.ok(layout.name > layout.together && Math.abs(layout.together - layout.wins) < 1);
            assert.ok(width <= 540 ? layout.row >= 44 : layout.row >= 36 && layout.row <= 40, JSON.stringify(layout));
            await section.screenshot({ path: path.join(output, 'teammates-' + width + '.png') });
        }

        await heading('Wins Together').getByRole('button').click();
        await expect(heading('Wins Together')).toHaveAttribute('aria-sort', 'descending');
        assert.deepEqual(await actual(), expected([...data.teammateCounts].sort((a, b) => b.winsTogether - a.winsTogether || a.playerId - b.playerId)));
        await heading('Teammate').getByRole('button').click();
        await expect(heading('Teammate')).toHaveAttribute('aria-sort', 'ascending');
        assert.deepEqual(await actual(), expected([...data.teammateCounts].sort((a, b) => a.playerName.localeCompare(b.playerName) || a.playerId - b.playerId)));
        await heading('Teammate').getByRole('button').click();
        await expect(heading('Teammate')).toHaveAttribute('aria-sort', 'descending');
        const link = rows.first().getByRole('link');
        const href = await link.getAttribute('href');
        await link.click();
        await expect(page).toHaveURL(new URL(href, origin).href);

        const longList = Array.from({ length: 120 }, (_, index) => ({
            playerId: 90000 + index, playerName: 'Teammate ' + (index + 1), count: 1 + index % 7, winsTogether: index % 5
        }));
        await context.route(url => url.pathname.endsWith('/GetDetailedPerformanceStats'), route =>
            route.fulfill({ json: { ...data, teammateCounts: longList } }));
        await page.goto(origin + profilePath);
        await section.locator('summary').click();
        await expect(rows).toHaveCount(25);
        while (await section.getByRole('button', { name: 'Show more' }).count())
            await section.getByRole('button', { name: 'Show more' }).click();
        assert.deepEqual(await actual(), expected([...longList].sort(byCount)));
        console.log('Verified ' + data.teammateCounts.length + ' saved teammates and 120 synthetic records. Screenshots: ' + output);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
