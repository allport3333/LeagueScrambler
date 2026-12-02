const assert = require('node:assert/strict');
const path = require('node:path');
const { expect } = require('@playwright/test');

module.exports = async function season({
  origin,
  page,
  context,
  id,
  token,
  name,
  endpoint,
  output,
  post,
  ok,
  read,
  capture,
  button,
  loginAgain,
}) {
  const goldCount = process.argv.includes('--silver12') ? 16 : 12;
  const withSubs = goldCount === 12;
  const base = origin + '/rotating-pairs/' + id;
  const change = async (action, args = {}) =>
    ok(await post(endpoint, { revision: (await read()).revision, action, ...args }));
  const command = async (action, click) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith(endpoint) &&
          r.request().method() === 'POST' &&
          r.request().postDataJSON().action === action,
      ),
      click(),
    ]);
    await ok(response);
    await expect(page.locator('fieldset:disabled')).toHaveCount(0);
  };
  const dates = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01'];
  const slots = ['19:00', '20:30'];
  const display = {'19:00':'7:00 PM','20:30':'8:30 PM'};
  const goto = (mode, tab, date = dates[0]) =>
    page.goto(base + '/' + mode + '?' + new URLSearchParams({ tab, date }), {
      waitUntil: 'domcontentloaded',
    });
  const next = () => command('progress', () => button('Save and Continue').click());
  await button('Overview').click();
  await page.getByRole('link',{name:'League Settings',exact:true}).click();
  await expect(page.getByRole('tab',{name:'League Settings',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.locator('.route-content')).not.toHaveClass(/route-content-pending/);
  await page.getByLabel('Courts per time slot').fill('7');
  await page.getByLabel('Seeding weeks').fill('4');
  await page.getByLabel('Winning score and cap').fill('19');
  await page.getByLabel('Season start').fill(dates[0]);
  await page.getByLabel('Season end').fill(dates[4]);
  if (withSubs) {
    await page.getByLabel('Allow substitutes').check();
    await page.getByLabel('Enable sign in').check();
  }
  await expect(page.getByLabel('Winning score and cap')).toHaveValue('19');
  await command('settings', () => button('Save Settings').click());
  assert.equal((await read()).season.settings.target, 19);
  await page.getByLabel('Winning score and cap').fill('21');
  await command('settings', () => button('Save Settings').click());
  await capture('league-settings');
  const players = [];
  for (let i = 0; i < 57; i++) {
    players.push(
      (
        await ok(
          await post('/api/ScrambleData/AddPlayer/' + encodeURIComponent(name), {
            firstName: 'RP ' + i,
            lastName: token,
            gender: i % 2 ? 'Female' : 'Male',
            isMale: i % 2 === 0,
          }),
        )
      ).id,
    );
  }
  for (let i = 0; i < 28; i++)
    await change('pair', {
      pair: {
        id: 0,
        name: i === 0 ? 'A long permanent pair name for landscape scorecard verification' : 'Pair ' + (i + 1),
        first: players[2 * i],
        second: players[2 * i + 1],
        active: true,
      },
    });
  await goto('management', 'Pairs');
  await expect(page.getByRole('heading',{name:'Permanent pairs'})).toBeVisible();
  await capture('pairs');
  const exposures = new Map();
  const exposuresByWeek = [];
  for (let index = 0; index < 4; index++) {
    const date = dates[index];
    if (!index) {
      await page.goto(base + '/scheduling?date=' + date);
      await capture('scheduling-1-select-week');
      await command('week',()=>button('Save and Continue').click());
    }
    assert.equal((await read()).season.weeks.find(w=>w.date===date).purpose,'Seeding');
    await change('capacity', { date, openCourts: { '19:00': [1, 2, 3, 4], '20:30': [5, 6, 7] } });
    const availability = { [1 + index]: [slots[0]], [24 + index]: [slots[1]] };
    if (index > 0) availability[28 - index] = [];
    await change('availability', { date, availability });
    if (!index) {
      await page.goto(base + '/scheduling?date=' + date);
      await expect(page.getByRole('heading',{name:/Step 2/})).toBeVisible();
      const limited = page.getByRole('checkbox',{name:'Pair 2 at 8:30 PM',exact:true});
      await limited.uncheck();
      await capture('scheduling-2-availability');
      await command('availability',()=>button('Save and Continue').click());
      await capture('scheduling-3-courts');
      await command('capacity',()=>button('Save and Continue').click());
      await capture('scheduling-4-generate');
      await command('suggest',()=>page.locator('.step-content').getByRole('button',{name:'Generate Suggested Schedule',exact:true}).click());
      const cards = page.locator('.court-grid article');
      await expect(cards).toHaveCount(7);
      const one = cards.nth(0).locator('.position select').nth(3);
      const two = cards.nth(1).locator('.position select').nth(3);
      const first = await one.inputValue(), second = await two.inputValue();
      await one.selectOption(second);
      await expect(two).toHaveValue(first);
      const report = page.getByRole('region',{name:'Updated Pair Encounter Matrix',exact:true});
      await expect(report.locator('tbody tr')).toHaveCount(28);
      await expect(page.getByRole('region',{name:'Scheduling Fairness Review'})).toContainText('42 encounters added');
      await expect(report.locator('td small')).toHaveCount(84);
      const highlighted=report.locator('td.changed button').first();
      await highlighted.click();
      await expect(report.locator('[aria-live]')).toContainText('Proposed');
      await report.getByLabel('Matrix view').selectOption('Before');
      await expect(report.locator('td small')).toHaveCount(0);
      await report.getByLabel('Matrix view').selectOption('Changes');
      await expect(report.locator('td.changed')).toHaveCount(84);
      await capture('encounter-draft');
      await expect(one).toHaveValue(second);
      await command('schedule-draft',()=>button('Save Draft').click());
      await page.reload();
      await expect(page.getByRole('heading',{name:/Step 5/})).toBeVisible();
      await expect(one).toHaveValue(second);
      await capture('scheduling-5-assignments');
      await expect(page.getByLabel('Select court to improve')).toHaveCount(0);
      await expect(page.getByRole('region',{name:'Updated Pair Encounter Matrix'}).locator('td small')).toHaveCount(84);
      await command('schedule-draft',()=>button('Save and Continue').click());
      await capture('scheduling-6-publish');
      await command('publish',()=>button('Publish Schedule').click());
      await page.getByRole('link',{name:'View Published Schedule'}).click();
      await expect(page.getByRole('heading',{name:name,exact:true})).toBeVisible();
    } else {
      await goto('management', 'Schedule', date);
      await command('suggest', () => button('Generate Suggested Schedule').click());
    }
    const week = async () => (await read()).season.weeks.find((w) => w.date === date);
    let courts = (await week()).courts;
    if (index === 0) {
      const [one, two] = courts;
      const a = one.seats.map((s) => s.pairId),
        b = two.seats.map((s) => s.pairId);
      const edit = (c, ids) => change('assignment', { date, court: c.number, slot: c.slot, ids });
      await edit(one, a.slice(0, 3));
      await edit(two, [...b.slice(0, 3), a[3]]);
      await edit(one, [...a.slice(0, 3), b[3]]);
      await goto('management', 'Schedule', date);
      await capture('schedule-builder');
      courts = (await week()).courts;
    }
    assert.equal(courts.length, index === 0 ? 7 : 6);
    const pairs = courts.flatMap((c) => c.seats.map((s) => s.pairId));
    assert.equal(new Set(pairs).size, courts.length * 4);
    for (const c of courts) {
      assert.ok(c.number <= 4 ? c.slot === slots[0] : c.slot === slots[1]);
      for (const seat of c.seats)
        assert.ok(!availability[seat.pairId] || availability[seat.pairId].includes(c.slot));
      for (let a = 0; a < 4; a++)
        for (let b = a + 1; b < 4; b++) {
          const key = [c.seats[a].pairId, c.seats[b].pairId].sort((x, y) => x - y).join('/');
          exposures.set(key, (exposures.get(key) || 0) + 1);
        }
    }
    exposuresByWeek.push(exposures.size);
    await change('publish', { date });
    if (withSubs && index === 1)
      await change('substitute', {
        date,
        court: courts[0].number,
        slot: courts[0].slot,
        replacement: { original: courts[0].seats[0].first, player: players[56], fromGame: 1, throughGame: 6 },
        reason: 'Verified substitute',
      });
    await goto('workspace', 'Week', date);
    if (!index) await capture('select-week');
    await next();
    if (!index) await capture('court-assignments');
    await next();
    if (withSubs) {
      if (!index) await capture('participants');
      await next();
    }
    await page.goto(base + '/workspace?date=' + date);
    await expect(page.getByRole('heading', { name: /Step 4/ })).toBeVisible();
    const entries = page.locator('article').filter({ has: page.locator('.rotations') });
    await expect(entries).toHaveCount(courts.length);
    for (let n = 0; n < courts.length; n++) {
      const inputs = entries.nth(n).locator('.rotation input');
      for (let i = 0; i < 12; i++) await inputs.nth(i).fill(String(i % 4 < 2 ? 21 : (i + n + index) % 20));
      if (!index && !n) {
        await expect(page.getByLabel('I verified the participants')).toHaveCount(0);
        await command('scores', () =>
          entries.nth(0).getByRole('button', { name: 'Save Court Scores' }).click(),
        );
      }
    }
    if (!index) await capture('enter-scores');
    await expect(page.getByLabel('I verified the participants')).toHaveCount(0);
    await command('scores', () => button('Save All Courts').click());
    await next();
    if (!index) {
      await capture('review-results');
      await context.addInitScript(() => {
        window.print = () => {};
      });
      await page.evaluate(() => {
        window.print = () => {};
      });
      for (const [label, selected, filled] of [
        ['seven-blank', '', false],
        ['one-completed', null, true],
        ['seven-completed', '', true],
      ]) {
        const picker = page.getByLabel('Print courts');
        if (selected === null) await picker.selectOption({ index: 1 });
        else await picker.selectOption(selected);
        await page.getByLabel('Include saved scores').setChecked(filled);
        const [popup] = await Promise.all([page.waitForEvent('popup'), button('Print Scorecards').click()]);
        await expect(popup.locator('.rotations')).toHaveCount(selected === null ? 1 : 7);
        assert.equal((await popup.locator('.rotations td').first().innerText()).trim(), filled ? '21' : '');
        await popup.pdf({ path: path.join(output, label + '.pdf'), preferCSSPageSize: true });
        await popup.close();
      }
    }
    await next();
    await command('complete', () =>
      page.locator('.step-content').getByRole('button', { name: 'Complete Week', exact: true }).click(),
    );
    if (!index) await capture('complete');
    assert.equal((await week()).status, 'Complete');
    if (!index) {
      for (const tab of ['Overview', 'Scores', 'Results']) {
        await goto('management', tab, date);
        await expect(page.locator('.step-content')).toBeVisible();
        await capture('management-' + tab.toLowerCase());
      }
    }
    if (index < 3) {
      await goto('workspace','Complete',date);
      await command('week',()=>button('Start Next Week').click());
      await expect(page.getByRole('heading',{name:'Step 1 · Select League Week'})).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading',{name:'Step 1 · Select League Week'})).toBeVisible();
    }
  }
  assert.ok(exposuresByWeek[3] > exposuresByWeek[0] * 2);
  const past = (await read()).season.weeks;
  await goto('management', 'Divisions', dates[3]);
  await page.getByLabel('Effective date').fill(dates[4]);
  await page.getByLabel('Gold pairs').fill('13');
  await button('Suggest Placement').click();
  await button('Preview Split').click();
  await expect(page.getByText(/leave open positions/)).toBeVisible();
  await page.getByLabel('Gold pairs').fill(String(goldCount));
  await button('Suggest Placement').click();
  const picks = page.locator('.allocation input');
  const first = picks.nth(0),
    last = picks.nth(27);
  assert.ok(await first.isChecked());
  await first.uncheck();
  await last.check();
  await button('Preview Split').click();

  await capture('divisions');
  await command('division', () => button('Confirm Division Change').click());
  const split = (await read()).season.divisions[0];
  assert.equal(split.gold.length, goldCount);
  assert.equal(split.silver.length, 28 - goldCount);
  assert.deepEqual((await read()).season.weeks, past);
  await context.clearCookies();
  await loginAgain();
  await page.reload();
  const goldRoster=page.getByRole('table',{name:'Gold Division',exact:true});
  await expect(goldRoster.getByRole('row')).toHaveCount(goldCount);
  await expect(page.getByRole('table',{name:'Silver Division',exact:true}).getByRole('row')).toHaveCount(28-goldCount);
  await expect(page.getByText('4 of 4 seeding weeks complete',{exact:false})).toBeVisible();
  await button('Pairs').click();
  await button('Divisions').click();
  await expect(goldRoster.getByRole('row')).toHaveCount(goldCount);
  const date = dates[4];
  await change('week', { date, purpose: 'Split' });
  await change('availability', { date, availability: { 1: [slots[0]] } });
  await change('suggest', { date });
  const assigned = async () => (await read()).season.weeks.find((w) => w.date === date).courts;
  const courts = await assigned();
  assert.equal(courts.length, 7);
  for (const c of courts) assert.equal(new Set(c.seats.map((s) => s.division)).size, 1);
  await goto('management','Schedule',date);
  await expect(page.getByRole('button',{name:'Improve selected courts'})).toHaveCount(0);
  const c = courts[0],
    ids = c.seats.map((s) => s.pairId);
  await change('availability',{date,availability:{[ids[3]]:[]}});
  const rejected = await post(endpoint, {action:'publish', revision:(await read()).revision, date});
  assert.equal(rejected.status(), 400);
  assert.ok((await rejected.json()).message.includes('unavailable at ' + c.slot));
  assert.deepEqual(await assigned(),courts);
  await goto('management', 'Schedule', date);
  await expect(page.getByRole('alert')).toContainText('unavailable at '+display[c.slot]+' on court '+c.number);
  const manual = page.locator('details').filter({has:page.getByText('Manual court assignments',{exact:true})});
  const editFourth = async (name) => {
    if (await manual.getAttribute('open') === null) await manual.locator('summary').click();
    await manual.getByRole('button',{name:display[c.slot]+' · Court '+c.number,exact:true}).click();
    await manual.getByLabel('Pair 4',{exact:true}).selectOption({label:name});
    await command('assignment',()=>manual.getByRole('button',{name:'Save Draft Court'}).click());
  };
  await editFourth('Open');
  await change('availability', { date, availability: { [ids[3]]: [] } });
  await change('availability', { date, availability: { [ids[3]]: [c.slot] } });
  await goto('management', 'Schedule', date);
  await editFourth((await read()).season.pairs.find(p=>p.id===ids[3]).name);
  await command('publish',()=>button('Publish Schedule').click());
  const publishedConflict=await post(endpoint,{action:'availability',revision:(await read()).revision,date,availability:{[ids[3]]:[]}});
  assert.equal(publishedConflict.status(),400);
  assert.deepEqual(
    (await assigned()).filter((x) => x.number !== c.number || x.slot !== c.slot),
    courts.slice(1).map(court => ({...court,generated:false})),
  );
  await button('View Encounter Matrix').click();
  const matrix = page.getByRole('region',{name:'Pair Encounter Matrix',exact:true});
  await expect(matrix.locator('tbody tr')).toHaveCount(28);
  await matrix.getByLabel('Division',{exact:true}).selectOption('Gold');
  await expect(matrix.locator('tbody tr')).toHaveCount(goldCount);
  await matrix.getByLabel('Weeks',{exact:true}).selectOption('Completed');
  await expect(matrix.getByText('Weeks included',{exact:true}).locator('..').locator('dd')).toHaveText('4');
  await button('Close Encounter Matrix').click();
  await button('Share Schedule').click();
  await expect(page.getByRole('link',{name:'Download Image'})).toBeVisible();
  await button('Close').click();
  const [schedulePrint] = await Promise.all([page.waitForEvent('popup'),button('Print Schedule').click()]);
  await expect(schedulePrint.locator('.schedule-court')).toHaveCount(7);
  await expect(schedulePrint.locator('.schedule-court li')).toHaveCount(28);
  await expect(schedulePrint.locator('.schedule-time-group h4')).toHaveText(['7:00 PM','8:30 PM']);
  await schedulePrint.pdf({path:path.join(output,'published-schedule.pdf'),preferCSSPageSize:true});
  await schedulePrint.close();
  await page.goto(base+'/scheduling?date='+date);
  await expect(page.getByRole('heading',{name:'Published schedule'})).toBeVisible();
  await expect(page.locator('.court-grid article')).toHaveCount(7);
  await page.getByRole('link',{name:'Open Rotating Pairs Workspace'}).click();
  await expect(page.getByRole('navigation',{name:'Rotating Pairs steps'})).toBeVisible();
  await goto('management', 'History', date);
  await expect(page.getByRole('heading',{name:'Season history'})).toBeVisible();
  await capture('history');
  if (withSubs) {
    // Add a future isolated split week with an organizer-authorized shared member.
    const sharedDate = '2027-02-08', original = await read();
    const silver = split.silver.slice(0,4), gold = split.gold.slice(0,4);
    const member = original.season.pairs.find(p=>p.id===silver[0]).second;
    const sharedName = original.players.find(p=>p.id===member).name;
    const secondPair = original.season.pairs.find(p=>p.id===gold[0]);
    await change('pair',{pair:{...secondPair,second:member},reason:'Approved shared player for future weeks'});
    await change('settings',{settings:{...original.season.settings,ends:sharedDate,slots:['19:00','19:45','20:30'],sessionMinutes:90}});
    await change('week',{date:sharedDate,purpose:'Split'});
    await change('capacity',{date:sharedDate,openCourts:{'19:00':[1,2],'19:45':[2],'20:30':[2]}});
    await change('availability',{date:sharedDate,availability:Object.fromEntries(original.season.pairs
      .filter(p=>![...silver,...gold].includes(p.id)).map(p=>[p.id,[]]))});
    await page.goto(base+'/scheduling?date='+sharedDate);
    await command('schedule-progress',()=>button('Save and Continue').click());
    await expect(page.getByText('Shared players',{exact:true})).toBeVisible();
    await expect(page.locator('details').filter({hasText:'Shared players'})).toContainText(sharedName);
    await command('availability',()=>button('Save and Continue').click());
    await command('capacity',()=>button('Save and Continue').click());
    await command('suggest',()=>page.locator('fieldset').getByRole('button',{name:'Generate Suggested Schedule',exact:true}).click());
    const sharedCourts = (await read()).season.weeks.find(w=>w.date===sharedDate).courts;
    assert.deepEqual(sharedCourts.map(c=>c.slot).sort(),['19:00','20:30']);
    const secondCourt = page.locator('.court-grid article').nth(1);
    await secondCourt.getByLabel('Time',{exact:true}).selectOption('19:45');
    await expect(page.getByRole('alert')).toContainText(sharedName);
    await capture('shared-player-conflict');
    const failure = page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
    await button('Save Draft').click();
    assert.equal((await failure).status(),400);
    await expect(page.locator('p[role=alert]')).toContainText(sharedName);
    await secondCourt.getByLabel('Time',{exact:true}).selectOption('20:30');
    await command('schedule-draft',()=>button('Save and Continue').click());
    await command('publish',()=>button('Publish Schedule').click());
    await goto('management','Schedule',sharedDate);
    const editor = page.locator('details').filter({has:page.getByText('Manual court assignments',{exact:true})});
    await editor.locator('summary').click();
    const laterCourt = sharedCourts.find(c=>c.slot==='20:30');
    await editor.getByRole('button',{name:'8:30 PM · Court '+laterCourt.number,exact:true}).click();
    const time = editor.getByRole('combobox',{name:/^Time/});
    await time.selectOption('19:45');
    await expect(editor.getByRole('alert').first()).toContainText(sharedName);
    await expect(editor.getByRole('button',{name:'Save Draft Court'})).toBeDisabled();
    await time.selectOption('20:30');
    await expect(editor.getByRole('button',{name:'Save Draft Court'})).toBeEnabled();
    const finalView = await read();
    assert.deepEqual(finalView.season.weeks.filter(w=>w.date!==sharedDate).map(w=>w.courts.map(c=>[c.seats,c.games])),
      original.season.weeks.map(w=>w.courts.map(c=>[c.seats,c.games])));
  }
  // A later correction is effective only from its chosen date and leaves earlier courts intact.
  const beforeMove=await read();
  await goto('management','Divisions');
  await button('Adjust division assignments').click();
  await page.getByLabel('Effective date').fill('2027-02-09');
  await page.locator('.allocation input:checked').first().uncheck();
  await page.reload();
  await expect(page.getByLabel('Effective date')).toHaveValue('2027-02-09');
  await expect(page.locator('.allocation input:checked')).toHaveCount(goldCount-1);
  await button('Preview Split').click();

  await command('division',()=>button('Confirm Division Change').click());
  const afterMove=await read();
  assert.deepEqual(afterMove.season.weeks,beforeMove.season.weeks);
  assert.deepEqual(afterMove.season.divisions[0],split);
  assert.equal(afterMove.season.divisions[1].gold.length,goldCount-1);
  assert.equal(afterMove.audit[0].action,'division');
  assert.ok(!afterMove.audit[0].reason);
  assert.equal(afterMove.audit[0].revision,beforeMove.revision+1);
  assert.ok(afterMove.audit[0].actorId>0);
  const stale=await post(endpoint,{revision:beforeMove.revision,action:'division',date:'2027-02-10',
    ids:split.gold,reason:'Outdated correction',confirm:true});
  assert.equal(stale.status(),409);
  assert.equal((await read()).revision,afterMove.revision);
  console.log(
    'PASS 28 pairs, four seeding weeks, ' +
      goldCount +
      '/' +
      (28 - goldCount) +
      ' split, week five. Distinct pair exposures: ' +
      exposuresByWeek.join(', ') +
      '. ' +
      output,
  );
};
