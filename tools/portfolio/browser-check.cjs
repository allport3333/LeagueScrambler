'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
let playwright;
for (const directory of [path.resolve(__dirname, '../../tests/functional'), process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES]) {
  if (!directory) continue;
  try { playwright = createRequire(path.join(directory, 'package.json'))('playwright'); break; } catch (_) { }
}
if (!playwright) throw new Error('Install the existing tests/functional dependencies to make Playwright available.');

const site = path.resolve(__dirname, '../../portfolio');
const screenshots = process.env.PORTFOLIO_SCREENSHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-check-'));
fs.mkdirSync(screenshots, { recursive: true });
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = path.resolve(site, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
  if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404); response.end('Not found'); return;
  }
  response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});

(async function () {
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await playwright.chromium.launch({
      headless: true,
      executablePath: process.env.PORTFOLIO_BROWSER_EXECUTABLE || undefined,
      args: process.env.PORTFOLIO_BROWSER_ARGS ? JSON.parse(process.env.PORTFOLIO_BROWSER_ARGS) : []
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const external = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!request.url().startsWith(origin)) external.push(request.url()); });

    await page.goto(origin + '/projects/questionnaire.html');
    assert.match(await page.locator('#questionnaire-result').innerText(), /needs attention/);
    await page.locator('#valid-sample').click();
    assert.match(await page.locator('#questionnaire-result').innerText(), /passes/);
    await page.locator('#minimum-hours').selectOption('4');
    assert.match(await page.locator('#learning-hours-error').innerText(), /at least 4/);
    await page.locator('#learning-hours').fill('4');
    assert.match(await page.locator('#questionnaire-result').innerText(), /passes/);
    await page.locator('#end-date').fill('2026-05-13');
    assert.match(await page.locator('#end-date-error').innerText(), /must follow/);
    await page.locator('#compare-dates').uncheck();
    assert.equal(await page.locator('#end-date-error').innerText(), '');
    await page.locator('#workshop-title').fill('');
    await page.locator('#validate-questionnaire').click();
    assert.equal(await page.locator('#workshop-title').evaluate(element => element === document.activeElement), true);
    await page.locator('#reset-questionnaire').click();
    assert.equal(await page.locator('#minimum-hours').inputValue(), '2');
    assert.equal(await page.locator('#compare-dates').isChecked(), true);
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'questionnaire-example.png'), style: '.site-header { visibility: hidden; }' });

    await page.goto(origin + '/projects/identity.html');
    await page.locator('#run-identity').click();
    assert.match(await page.locator('#identity-result').innerText(), /Existing profile reached/);
    await page.locator('input[name="identity-scenario"][value="new"]').check();
    assert.match(await page.locator('#identity-result').innerText(), /Ready to explore/);
    await page.locator('#run-identity').click();
    assert.match(await page.locator('#identity-result').innerText(), /account linking/);
    assert.match(await page.locator('#identity-steps').innerText(), /matching email alone does not/);
    await page.locator('input[name="identity-scenario"][value="invalid"]').check();
    await page.locator('#run-identity').click();
    assert.match(await page.locator('#identity-result').innerText(), /blocked/);
    await page.locator('#reset-identity').click();
    await page.locator('#run-identity').click();
    assert.equal(await page.locator('input[type="password"]').count(), 0);
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'identity-example.png'), style: '.site-header { visibility: hidden; }' });

    await page.goto(origin + '/projects/firstlook.html');
    await page.locator('#review-sample').click();
    assert.match(await page.locator('#review-heading').innerText(), /fields found/);
    await page.locator('#document-sample').selectOption('missing');
    assert.equal(await page.locator('#review-result').isVisible(), false);
    await page.locator('#review-sample').click();
    assert.match(await page.locator('#review-heading').innerText(), /date is missing/);
    await page.locator('#specialist-review').click();
    assert.match(await page.locator('#review-status').innerText(), /Marked for specialist review in this demo/);
    assert.equal(await page.locator('#specialist-review').isDisabled(), true);
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'firstlook-example.png'), style: '.site-header { visibility: hidden; }' });
    await page.locator('#document-sample').selectOption('unreadable');
    await page.locator('#review-sample').click();
    assert.match(await page.locator('#review-heading').innerText(), /clearer copy/);
    assert.equal(await page.locator('#specialist-review').isEnabled(), true);
    await page.locator('#reset-review').click();
    assert.equal(await page.locator('#document-sample').inputValue(), 'complete');
    assert.equal(await page.locator('#review-result').isVisible(), false);

    await page.goto(origin + '/projects/leaguehub.html');
    const pairs = new Set();
    for (let round = 1; round <= 3; round++) {
      assert.match(await page.locator('#sample-round-heading').innerText(), new RegExp('round ' + round + ' of 3'));
      const teams = await page.locator('.team-list').evaluateAll(lists => lists.map(list => Array.from(list.querySelectorAll('strong')).map(element => element.textContent)));
      assert.equal(teams.length, 4);
      assert.equal(new Set(teams.flat()).size, 8);
      for (const team of teams) {
        const pair = team.slice().sort().join('|');
        assert.equal(pairs.has(pair), false, 'Unexpected repeated sample teammate');
        pairs.add(pair);
      }
      if (round < 3) await page.locator('#next-sample-round').click();
    }
    assert.equal(await page.locator('#next-sample-round').isDisabled(), true);
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'leaguehub-example.png'), style: '.site-header { visibility: hidden; }' });
    await page.locator('#reset-sample-rounds').click();
    assert.match(await page.locator('#sample-round-heading').innerText(), /round 1 of 3/);
    assert.equal(await page.locator('#reset-sample-rounds').isDisabled(), true);

    await page.goto(origin + '/projects/stipends.html');
    assert.equal(await page.locator('#stipend-hours').innerText(), '15');
    assert.equal(await page.locator('#stipend-records tr').count(), 6);
    assert.equal(await page.locator('#stipend-records .record-counted').count(), 3);
    assert.match(await page.locator('#stipend-records').innerText(), /Duplicate record/);
    await page.locator('#stipend-threshold').selectOption('18');
    assert.match(await page.locator('#stipend-result').innerText(), /3 hours short/);
    await page.locator('#stipend-window').selectOption('12');
    assert.equal(await page.locator('#stipend-hours').innerText(), '18');
    assert.equal(await page.locator('#stipend-records .record-counted').count(), 4);
    assert.match(await page.locator('#stipend-result').innerText(), /meets the 18 hour requirement/);
    assert.match(await page.locator('#stipend-records').innerText(), /After the cutoff/);
    await page.locator('#stipend-reset').click();
    assert.equal(await page.locator('#stipend-window').inputValue(), '6');
    assert.equal(await page.locator('#stipend-threshold').inputValue(), '12');
    assert.equal(await page.locator('#stipend-hours').innerText(), '15');
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'stipends-example.png'), style: '.site-header { visibility: hidden; }' });

    await page.goto(origin + '/projects/logistics.html');
    assert.equal(await page.locator('#logistics-preview li').count(), 3);
    await page.locator('#logistics-help').check();
    assert.equal(await page.locator('#logistics-preview li').count(), 4);
    await page.locator('#logistics-help-up').click();
    await page.locator('#logistics-help-up').click();
    assert.equal(await page.locator('#logistics-help-up').isDisabled(), true);
    assert.deepEqual(await page.locator('#logistics-preview strong').allTextContents(), ['Dispatch overview', 'Help and contacts', 'Equipment check', 'Document checklist']);
    await page.locator('#logistics-equipment').uncheck();
    assert.equal(await page.locator('#logistics-preview li').count(), 3);
    await page.locator('#reset-logistics').click();
    assert.deepEqual(await page.locator('#logistics-preview strong').allTextContents(), ['Dispatch overview', 'Equipment check', 'Document checklist']);
    assert.equal(await page.locator('#logistics-help').isChecked(), false);
    await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, 'logistics-example.png'), style: '.site-header { visibility: hidden; }' });

    for (const name of ['scholarship', 'professionaldevelopment']) {
      await page.goto(origin + '/projects/' + name + '.html');
      assert.match(await page.locator('.demo-caption').innerText(), /fictional data/);
      await page.locator('.demo-panel').screenshot({ path: path.join(screenshots, name + '-example.png'), style: '.site-header { visibility: hidden; }' });
    }

    // Existing PDF links and bookmarks should still reach the renamed project.
    await page.goto(origin + '/projects/devcommand.html#workers');
    await page.waitForURL(origin + '/projects/codeworks.html#workers');
    assert.equal(await page.locator('h1').innerText(), 'Allport Codeworks');
    await page.goto(origin + '/projects/codeworks.html');
    const viewer = page.getByRole('dialog');
    const links = page.locator('.capture a');
    assert.equal(await links.count(), 4);
    for (let n = 0; n < 4; n++) {
      const link = links.nth(n);
      await link.click();
      assert.ok(await viewer.isVisible());
      const image = viewer.locator('img');
      await image.evaluate(element => element.decode());
      assert.equal(await image.getAttribute('src'), await link.evaluate(element => element.href));
      const start = await image.boundingBox();
      await page.locator('#capture-zoom').click();
      assert.ok((await image.boundingBox()).width > start.width);
      await page.locator('#capture-zoom').click();
      if (n % 2) await page.keyboard.press('Escape');
      else await page.locator('#capture-close').click();
      assert.equal(await viewer.isVisible(), false);
      assert.ok(await link.evaluate(element => element === document.activeElement));
    }
    await page.setViewportSize({ width: 390, height: 840 });
    const caption = page.locator('.capture figcaption span:last-child').nth(2);
    await caption.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const enlarge = await caption.boundingBox();
    await page.mouse.click(enlarge.x + enlarge.width / 2, enlarge.y + enlarge.height / 2);
    assert.ok(await viewer.isVisible());
    await page.locator('#capture-zoom').click();
    assert.ok(await page.locator('.capture-frame').evaluate(el => el.scrollWidth > el.clientWidth));
    await page.locator('#next-capture').click();
    assert.equal(await page.locator('#capture-count').innerText(), '4 of 4');
    assert.equal(await page.locator('#capture-zoom').innerText(), 'Zoom in');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#capture-count').innerText(), '1 of 4');
    await page.locator('#previous-capture').click();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await viewer.locator('img').getAttribute('src'), await links.nth(2).evaluate(el => el.href));
    await page.locator('#capture-close').click();
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.goto(origin + '/projects/fairturn.html');
    const calculate = page.getByRole('button', { name: 'Calculate split' });
    const balance = page.locator('#balance');
    assert.equal(await balance.innerText(), 'Sam owes Jordan $42.00');
    await page.locator('#payer').selectOption('Sam');
    assert.equal(await balance.isVisible(), false);
    await calculate.click();
    assert.equal(await balance.innerText(), 'Jordan owes Sam $42.01');
    await page.locator('#split').selectOption('60');
    await page.locator('#total').fill('100.05');
    await calculate.click();
    assert.equal(await balance.innerText(), 'Jordan owes Sam $60.03');
    assert.equal(await page.locator('#sam-share').innerText(), '$40.02');
    for (const bad of ['0', '3.456', '10000', '', '1e3']) {
      await page.locator('#total').fill(bad);
      await calculate.click();
      assert.equal(await page.locator('#amount-error').isVisible(), true);
      assert.equal(await balance.isVisible(), false);
    }
    await page.getByRole('button', { name: 'Reset example' }).click();
    await balance.waitFor();
    assert.equal(await balance.innerText(), 'Sam owes Jordan $42.00');

    await page.goto(origin + '/index.html');
    assert.equal(await page.locator('.project-card, .history-project').count(), 10);
    assert.equal(await page.locator('.employer-card').count(), 2);
    assert.equal(await page.locator('.team-grid article').count(), 3);
    await page.locator('.visual-command img').evaluate(el => el.decode());
    const resumeResponse = await page.request.get(origin + '/assets/Christopher_Allport_Resume.pdf');
    assert.equal(resumeResponse.status(), 200);
    assert.match(resumeResponse.headers()['content-type'], /application\/pdf/);

    const pages = ['index', 'codeworks', 'fairturn', 'questionnaire', 'identity', 'firstlook', 'leaguehub', 'scholarship', 'stipends', 'professionaldevelopment', 'logistics'];
    const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 1000 });
      for (const name of pages) {
        const url = origin + (name === 'index' ? '/index.html' : '/projects/' + name + '.html');
        const response = await page.goto(url);
        assert.equal(response.status(), 200);
        const dimensions = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
        assert.ok(dimensions.page <= dimensions.viewport + 1, `Horizontal overflow: ${name} at ${width}`);
        await page.screenshot({ path: path.join(screenshots, name + '-' + width + '.png'), fullPage: true });
      }
    }

    const noScript = await browser.newPage({ javaScriptEnabled: false });
    await noScript.goto(origin + '/projects/questionnaire.html');
    assert.equal(await noScript.locator('#validate-questionnaire').isDisabled(), true);
    assert.ok(await noScript.getByRole('heading', { level: 1 }).isVisible());
    await noScript.goto(origin + '/projects/stipends.html');
    assert.equal(await noScript.locator('#stipend-window').isDisabled(), true);
    assert.equal(await noScript.locator('#stipend-hours').innerText(), '15');
    await noScript.goto(origin + '/projects/logistics.html');
    assert.equal(await noScript.locator('#logistics-help').isDisabled(), true);
    assert.equal(await noScript.locator('#logistics-preview li').count(), 3);
    await noScript.goto(origin + '/projects/devcommand.html');
    await noScript.waitForURL(origin + '/projects/codeworks.html');
    await noScript.locator('.capture a').first().click();
    assert.ok(noScript.url().endsWith('/assets/devcommand/overview.png'));
    await noScript.locator('img').evaluate(el => el.decode());
    await noScript.goto(origin + '/projects/fairturn.html');
    assert.equal(await noScript.locator('#total').isDisabled(), true);
    assert.equal(await noScript.locator('#balance').innerText(), 'Sam owes Jordan $42.00');
    await noScript.close();
    assert.deepEqual(errors, [], 'Browser console errors');
    assert.deepEqual(external, [], 'Unexpected external requests');
    console.log('PASS: seven interactive demos, four real screenshots, zoom and keyboard controls, state reset, validation, fictional draw invariants, training exclusions, page configuration, eleven pages at seven widths, no script fallbacks, resume download, no external requests, no browser errors.');
    console.log('Screenshots: ' + screenshots);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}()).catch(error => { console.error(error); process.exitCode = 1; });
