// Render the built Angular pages with the controller response read from the isolated Development review.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const directory = path.resolve(process.argv[2]);
  const view = JSON.parse(fs.readFileSync(path.join(directory, 'development-view.json'), 'utf8'));
  const evidence = JSON.parse(fs.readFileSync(path.join(directory, 'development-readback.json'), 'utf8'));
  const matrixEvidence = process.argv.slice(3).find(arg => !arg.startsWith('--'));
  const scheduleOnly = process.argv.includes('--schedule-only');
  const timezoneId = process.env.RP_BROWSER_TIME_ZONE || 'America/New_York';
  const app = path.resolve(__dirname, "../../../Allport's League Scrambler/ClientApp/dist/browser");
  const origin = 'http://localhost:42189';
  const routeBase = '/rotating-pairs/' + evidence.leagueId + '/';
  const output = path.join(directory, 'chrome');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', timezoneId });
    // Application requests are fulfilled from local files or in-memory read-only fixtures.
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.resourceType() === 'font' && url.hostname === 'fonts.gstatic.com') return route.continue();
      if (req.resourceType() === 'stylesheet' && url.hostname === 'fonts.googleapis.com') return route.continue();
      if (url.origin !== origin) return route.abort();
      if (matrixEvidence && req.method()==='POST' && url.pathname===('/api/leagues/'+evidence.leagueId+'/rotating-pairs/encounters')) {
        const {scope,division,includeDraft,revision}=req.postDataJSON();
        assert.equal(revision,evidence.revision);
        assert.equal(includeDraft,false);
        assert(['All','Completed','Through'].includes(scope) && ['All','Gold','Silver'].includes(division));
        return route.fulfill({path:path.join(matrixEvidence,scope+'-'+division+'.json'),contentType:'application/json'});
      }
      if (req.method() !== 'GET') return route.abort();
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
    await context.addInitScript(() => { window.print = () => {}; });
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
    if (!process.argv.includes('--matrix-only')) {
      await verifySchedule(page, origin + routeBase, view, output, timezoneId);
    }
    for (const [label, route, check] of scheduleOnly || process.argv.includes('--matrix-only') ? [] : screens) {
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
        await main.getByRole('button', { name: 'Edit Scores', exact: true }).first().click();
        await expect(main.getByText('Correction note (optional)',{exact:true})).toBeVisible();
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
        const court=main.locator('.scorecard').first();
        const savedScores=await court.locator('.rotation td').allTextContents();
        await court.getByRole('button',{name:'Edit Scores',exact:true}).click();
        await expect(main.locator('.rotation input')).toHaveCount(12);
        assert.deepEqual(await court.locator('.rotation input').evaluateAll(inputs=>inputs.map(input=>input.value)),
          savedScores.map(score=>score.trim()));
        await court.locator('.rotation input').first().fill(savedScores[0].trim()==='0'?'1':'0');
        await court.getByRole('button',{name:'Cancel Editing'}).click();
        await expect(main.locator('.rotation input')).toHaveCount(0);
        assert.deepEqual(await court.locator('.rotation td').allTextContents(),savedScores);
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
    if(matrixEvidence){
      await page.goto(origin+routeBase+'management?date=2026-12-02&tab=Schedule');
      await page.getByRole('button',{name:'View Encounter Matrix'}).click();
      const m=page.getByRole('region',{name:'Pair Encounter Matrix',exact:true});
      await expect(m.locator('tbody tr')).toHaveCount(28);
      const names=await m.getByRole('rowheader').allTextContents();
      await expect(m.getByRole('columnheader')).toHaveText(['Permanent pair',...names,'Total']);
      await expect(m.locator('tbody tr th').filter({hasText:'Matt/Casey'}).locator('..').locator('td').last()).toHaveText('33');
      await expect(m.getByText('Total pair encounters',{exact:true}).locator('..').locator('dd')).toHaveText('462');
      for(const width of [390,430,768,1024,1440,1920,2560]){
        await page.setViewportSize({width,height:900});
        await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:'Matrix page width at '+width}).toBeLessThanOrEqual(width);
        const scroll=m.getByRole('region',{name:'Scrollable court encounter counts'});
        await scroll.evaluate(e=>{e.scrollIntoView({block:'center'});e.scrollTop=100;e.scrollLeft=160;});
        const geometry=await scroll.evaluate(e=>{
          const box=el=>el.getBoundingClientRect(), table=e.querySelector('table'), bounds=box(e);
          const headers=Array.from(table.tHead.rows[0].cells), data=table.tBodies[0].rows[10].cells;
          return {
            stickyTop:Math.abs(box(headers[0]).top-bounds.top), stickyLeft:e.scrollLeft?Math.abs(box(data[0]).left-bounds.left):0,
            align:headers.slice(1).every((h,i)=>Math.abs(box(h).left-box(data[i+1]).left)<1 && Math.abs(box(h).width-box(data[i+1]).width)<1),
            labels:headers.slice(1).every(h=>{const label=h.querySelector('span'), b=box(label), cell=box(h);
              return getComputedStyle(label).writingMode==='vertical-rl' && b.left>=cell.left-1 && b.right<=cell.right+1 && b.top>=cell.top-1 && b.bottom<=cell.bottom+1;})
          };
        });
        assert(geometry.stickyTop<3 && geometry.stickyLeft<3 && geometry.align && geometry.labels, JSON.stringify({width,geometry}));
        await page.screenshot({path:path.join(matrixEvidence,'matrix-'+width+'.png')});
        await scroll.evaluate(e=>{e.scrollTop=0;e.scrollLeft=0;});
      }
      for(const paper of ['Letter','Tabloid','A3']){
        await m.getByLabel('Print paper').selectOption(paper);
        const [print]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Print Encounter Matrix'}).click()]);
        const sections=print.locator('section');
        await expect(sections).toHaveCount(paper==='Letter'?4:1);
        const cells=await print.locator('tbody tr').evaluateAll(rows=>rows.reduce((sum,tr)=>sum+tr.querySelectorAll('td').length-1,0));
        assert.equal(cells,28*28);
        for (const [index,panel] of (await sections.all()).entries()) {
          const columns=paper==='Letter'?names.slice(index%2*14,index%2*14+14):names;
          await expect(panel.getByRole('columnheader')).toHaveText(['Permanent pair',...columns,'Total']);
          assert(await panel.locator('th.pair-heading').evaluateAll(headers=>headers.every(th=>{
            const span=th.querySelector('span'), rect=span.getBoundingClientRect(), cell=th.getBoundingClientRect();
            return getComputedStyle(span).writingMode==='vertical-rl' && rect.left>=cell.left-1 && rect.right<=cell.right+1;
          })));
        }
        await print.pdf({path:path.join(matrixEvidence,'pairs-matrix-'+paper+'.pdf'),printBackground:true,preferCSSPageSize:true});
        await print.close();
      }
      await m.getByLabel('Weeks',{exact:true}).selectOption('Completed');
      await expect(m.getByText('Weeks included',{exact:true}).locator('..').locator('dd')).toHaveText('10');
      await m.getByLabel('Division',{exact:true}).selectOption('Gold');
      await expect(m.getByRole('rowheader')).toHaveCount(12);
      await expect(m.getByRole('columnheader')).toHaveText(['Permanent pair',...await m.getByRole('rowheader').allTextContents(),'Total']);
      console.log('Fall matrix: 28 pairs, 462 encounters, seven Chrome widths, Letter/Tabloid/A3 PDFs.');
      await require('./rotating-pairs-review-pages.cjs')(context,page,origin,matrixEvidence);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

async function verifySchedule(page, base, view, output, timezoneId) {
  const week = view.season.weeks.find(w => w.date === '2026-12-02');
  assert.equal(week.status, 'Published');
  assert.equal(new Set(week.courts.flatMap(court => court.seats.map(seat => seat.pairId))).size, 28);
  const expectedTimes = [['19:00', '7:00 PM', 4], ['20:30', '8:30 PM', 3]];
  const checkCards = async root => {
    await expect(root.locator('.schedule-time-group h4')).toHaveText(expectedTimes.map(([, heading]) => heading));
    await expect(root.locator('.schedule-court')).toHaveCount(7);
    for (const [slot, heading, count] of expectedTimes) {
      const group = root.locator('.schedule-time-group').filter({ hasText: heading });
      const cards = group.locator('.schedule-court');
      const source = week.courts.filter(court => court.slot === slot).sort((a, b) => a.number - b.number);
      assert.equal(source.length, count);
      await expect(cards).toHaveCount(count);
      for (const [index, court] of source.entries()) {
        const card = cards.nth(index);
        await expect(card.locator('h5')).toHaveText((court.scheduleColumn ? 'Assignment ' : 'Court ') + court.number);
        await expect(card.locator('li')).toHaveText(court.seats.map(seat => seat.name));
      }
    }
  };
  await page.goto(base + 'dashboard?date=' + week.date + '&tab=Schedule');
  await expect(page.locator('.dashboard-context time')).toHaveText(/Dec 2, 2026/);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('.dashboard-context')).toContainText(week.purpose);
  await expect(page.locator('.dashboard-context')).toContainText('Published');
  const schedule = page.locator('.weekly-schedule');
  await checkCards(schedule);
  await expect(schedule.locator('.schedule-time-group').first()).toContainText('Brett/Crissey');
  await expect(schedule.locator('.schedule-time-group').last()).toContainText('Todd/Crissey');
  const suffix = timezoneId.replaceAll('/', '-');
  for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const columns = await schedule.locator('.schedule-courts').first()
      .evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    assert.equal(columns === 1, width <= 430);
    await page.screenshot({ path: path.join(output, 'schedule-' + suffix + '-' + width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const [print] = await Promise.all([page.waitForEvent('popup'), schedule.getByRole('button', { name: 'Print Schedule' }).click()]);
  await checkCards(print.locator('body'));
  await print.pdf({ path: path.join(output, 'schedule-' + suffix + '.pdf'), printBackground: true, preferCSSPageSize: true });
  await print.screenshot({ path: path.join(output, 'schedule-print-' + suffix + '.png') });
  await print.close();
  await schedule.getByRole('button', { name: 'Share Schedule' }).click();
  const share = page.getByRole('dialog');
  await expect(share.getByRole('button', { name: 'Fit Entire Schedule' })).toBeVisible();
  await expect.poll(() => share.getByRole('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(1000);
  await share.getByRole('button', { name: 'Readable Size' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), share.getByRole('link', { name: 'Download Image' }).click()]);
  await download.saveAs(path.join(output, 'schedule-share-' + suffix + '.png'));
  await share.getByRole('button', { name: 'Close' }).click();
  await schedule.getByRole('checkbox', { name: 'Season overview' }).check();
  await expect(schedule.locator('.schedule-week')).not.toHaveCount(1);
  await schedule.getByRole('checkbox', { name: 'Season overview' }).uncheck();
  await checkCards(schedule);
  await page.goto(base + 'management?tab=History&date=' + week.date);
  await page.getByText('Revision history', { exact: true }).click();
  const audit = view.audit[0];
  const timestamp = /Z$|[+-]\d{2}:\d{2}$/.test(audit.changedUtc) ? audit.changedUtc : audit.changedUtc + 'Z';
  const eastern = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  await expect(page.locator('main').getByText(new RegExp('Revision ' + audit.revision + ' .*' + eastern.format(new Date(timestamp)) + ' · Organizer'))).toBeVisible();
  console.log('Dec. 2 schedule in ' + timezoneId + ': seven widths, seven assignments, 28 pairs, split shared-player times, print, share, season overview, and UTC audit display.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
