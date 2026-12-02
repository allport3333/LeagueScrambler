// Render the built Angular pages with the controller response read from the isolated Development review.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const directory = path.resolve(process.argv[2]);
  const view = JSON.parse(fs.readFileSync(path.join(directory, 'development-view.json'), 'utf8'));
  const evidence = JSON.parse(fs.readFileSync(path.join(directory, 'development-readback.json'), 'utf8'));
  const app = path.resolve(__dirname, "../../../Allport's League Scrambler/ClientApp/dist/browser");
  const origin = 'http://localhost:42189';
  const routeBase = '/rotating-pairs/' + evidence.leagueId + '/';
  const output = path.join(directory, 'chrome');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    // All requests are fulfilled from local files or in-memory read-only fixtures. No server receives any credentials or requests.
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin || req.method() !== 'GET') return route.abort();
      const key = url.pathname.toLowerCase();
      if (key.startsWith('/api/')) {
        const json = key === '/api/leagues/' + evidence.leagueId + '/rotating-pairs' ? view :
          key.endsWith('/getusersrole') ? { role: 'Admin' } : key.endsWith('/isauthenticated') ? true :
          key.endsWith('/getuserinfo') ? { firstName: 'Review', lastName: 'Fixture' } : [];
        return route.fulfill({ json });
      }
      const file = path.resolve(app, '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(app + path.sep)) return route.abort();
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      if (req.isNavigationRequest()) return route.fulfill({ path: path.join(app, 'index.html') });
      return route.fulfill({ status: 404 });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const screens = [
      ['current-week', 'workspace?date=2026-12-02&tab=Week', '2026-12-02'],
      ['october-scorecard', 'management?date=2026-10-14&tab=Scores', 'Rotation 3'],
      ['november-results', 'management?date=2026-11-04&tab=Results', 'Pair standings'],
      ['missing-sixth-game', 'management?date=2026-11-11&tab=Scores', 'Rotation 3'],
      ['week-ten', 'management?date=2026-11-18&tab=Results', 'Rotation 3'],
      ['division-standings', 'standings', 'Silver'],
      ['roster', 'management?tab=Pairs', 'Matt/Casey'],
      ['history', 'management?tab=History', 'History'],
      ['playoff-schedule', 'management?date=2026-12-09&tab=Schedule', '2026-12-09']
    ];
    for (const [label, route, check] of screens) {
      await page.goto(origin + routeBase + route);
      await expect(page.getByRole('heading', { name: view.leagueName, exact: true })).toBeVisible();
      const main = page.locator('main').filter({ has: page.getByRole('heading', { name: view.leagueName, exact: true }) }).last();
      await expect(main).toContainText(check);
      if (label === 'division-standings') {
        const rows = page.locator('tr').filter({ has: page.getByRole('button', { name: 'Mark/Danielle', exact: true }) });
        await expect(rows).toContainText('1061');
      }
      for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: path.join(output, label + '-' + width + '.png') });
      }
      if (label === 'october-scorecard') {
        await main.getByRole('button', { name: 'Edit Scores', exact: true }).click();
        await expect(main.getByLabel('I verified the source and corrected scores')).toBeVisible();
        await expect(main.getByRole('spinbutton').first()).toBeVisible();
      }
      if (label === 'missing-sixth-game') {
        const court = main.locator('article').filter({ has: page.getByRole('heading', { name: /Assignment 5$/ }) });
        const lastRotation = court.locator('.rotation').nth(2);
        await expect(lastRotation.locator('tbody tr').first().locator('td').last()).toHaveText('—');
        await expect(lastRotation.locator('tbody tr').last().locator('td').last()).toHaveText('—');
      }
      if (label === 'week-ten') {
        await expect(main.locator('article .rotation')).toHaveCount(21);
        const rows = main.locator('table.court-credits tbody tr');
        await expect(rows).toHaveCount(28);
        for (const pair of evidence.standings) {
          const record = pair.history.find(h => h.date === '2026-11-18');
          assert.equal(record.games, 6);
          assert.equal(record.wins + record.losses, 6);
          assert.equal(record.outcomeSource, null);
          assert.equal(record.pointsSource, null);
          await expect(rows.filter({ has: page.getByRole('rowheader', { name: pair.name, exact: true }) }).locator('td'))
            .toHaveText([String(record.points), String(record.wins), String(record.losses)]);
        }
      }
      if (label === 'playoff-schedule') await expect(main.getByRole('heading', { name: /^Assignment \d/ })).toHaveCount(0);
      console.log(label + ': 7 widths');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
