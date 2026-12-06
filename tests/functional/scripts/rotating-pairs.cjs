const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium, expect } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

async function run(origin, database) {
  const dev = database === 'LeagueScramblerDev';
  assert.ok(
    dev
      ? origin === 'https://localhost:5027'
      : database === 'LeagueScramblerPickupTest' && origin === 'https://localhost:5003',
  );
  const token = randomUUID().slice(0, 12);
  const name = 'RP verification ' + token,
    email = 'rp-' + token + '@example.invalid',
    password = randomUUID() + 'Aa1!';
  const memberEmail = 'rp-member-' + token + '@example.invalid';
  const output = path.join(os.tmpdir(), 'LeagueHub-RotatingPairs-' + token);
  mkdirSync(output, { recursive: true });
  const sql = (query) =>
    execFileSync(
      'sqlcmd.exe',
      [
        '-I',
        '-S',
        'lpc:localhost',
        '-E',
        '-C',
        '-d',
        database,
        '-b',
        '-Q',
        "IF DB_NAME() <> '" + database + "' THROW 51000,'Wrong database',1; " + query,
      ],
      { encoding: 'utf8' },
    );
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const inflight = new Set();
    page.on('request', request => inflight.add(new URL(request.url()).pathname));
    for (const event of ['requestfinished','requestfailed']) page.on(event, request => inflight.delete(new URL(request.url()).pathname));
    page.on('response', response => { if (response.status() >= 500) console.error('HTTP',response.status(),new URL(response.url()).pathname); });
    page.on('close', () => { if (inflight.size) console.log('Outstanding requests', [...inflight]); });
    page.on('pageerror', e=>console.error('Browser error',e.message));
    const button = (n) => page.getByRole('button', { name: n, exact: true });
    const post = (url, data, ctx = context) =>
      ctx.request.post(origin + url, { headers: { Origin: origin }, data });
    const ok = async (response) => {
      assert.ok(response.ok(), response.status() + ' ' + (await response.text()).slice(0, 280));
      return response.json();
    };
    await ok(await post('/api/login/register', { email, password, firstName: 'Pairs', lastName: token }));
    sql(
      "UPDATE dbo.[User] SET UserRoleId=2 WHERE Email='" +
        email +
        "' AND LastName='" +
        token +
        "'; IF @@ROWCOUNT<>1 THROW 51000,'Debug target mismatch',1;",
    );
    await ok(await post('/api/login/login', { email, password }));
    await page.goto(origin + '/league-management?view=create');
    await page.getByLabel('Event Name', { exact: true }).fill(name);
    await page
      .locator('select')
      .filter({ has: page.getByRole('option', { name: 'Rotating Pairs League', exact: true }) })
      .selectOption({ label: 'Rotating Pairs League' });
    const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
    async function capture(view) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
            timeout: 3000,
            message: view + ' at ' + width,
          })
          .toBeLessThanOrEqual(width)
          .catch(async (error) => {
            console.log(
              await page.evaluate(() =>
                [...document.querySelectorAll('main *,nav *')]
                  .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
                  .slice(0, 20)
                  .map((e) => [e.tagName, e.className, e.clientWidth]),
              ),
            );
            throw error;
          });
        await page.screenshot({ path: path.join(output, view + '-' + width + '.png'), fullPage: true });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await capture('creation');
    const created = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().toLowerCase().includes('/addnewleague/'),
    );
    await button('Create League').click();
    const league = await ok(await created);
    const id = league.id;
    await expect(page).toHaveURL(new RegExp('/rotating-pairs/' + id + '/management'));
    await expect(page.getByRole('heading', { name: 'Season overview', exact: true })).toBeVisible();
    await button('Pairs').click();
    const endpoint = '/api/leagues/' + id + '/rotating-pairs';
    const read = async () => ok(await context.request.get(origin + endpoint));
    let revision = (await read()).revision;
    if (process.argv.includes('--review-attendance')) {
      assert.equal(database, 'LeagueScramblerPickupTest');
      return await require('./rotating-pairs-attendance-review.cjs')({origin, page, id, token, name, endpoint, post, ok, read, capture, button, sql});
    }
    if (process.argv.includes('--imported-scheduling')) {
      assert.equal(database,'LeagueScramblerPickupTest');
      return await require('./rotating-pairs-imported-scheduling.cjs')({origin,page,id,token,name,endpoint,output,post,ok,read,capture,button,sql});
    }
    const change = async (action, fields = {}) => {
      const res = await ok(await post(endpoint, { revision, action, ...fields }));
      revision = res.revision;
    };
    if (process.argv.includes('--season')) {
      return await require('./rotating-pairs-season.cjs')({origin, page, context, id, token, name, endpoint, output, post, ok, read, capture, button,
        loginAgain: () => post('/api/login/login',{email,password}).then(ok)});
    }
    const members = [];
    for (let i = 0; i < 10; i++) {
      const player = await ok(
        await post('/api/ScrambleData/AddPlayer/' + encodeURIComponent(name), {
          firstName: 'RP ' + String(i + 1),
          lastName: token,
          gender: i % 2 ? 'Female' : 'Male',
          isMale: i % 2 === 0,
        }),
      );
      members.push(player.id);
    }
    const names = ['Zac / Sami', 'Todd / Crissey', 'Aaron / Danielle', 'Mike T / Alana'];
    await page.reload();
    const submit = async (action, name) => {
      const [response] = await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint) &&
        r.request().method()==='POST' && r.request().postDataJSON().action===action),button(name).click()]);
      revision = (await ok(response)).revision;
      await expect(page.locator('fieldset:disabled')).toHaveCount(0);
    };
    const choose = async (label, member) => {
      const player = 'RP ' + member + ' ' + token;
      await page.getByLabel('Find roster players').fill(player);
      await page.getByLabel(label).selectOption({label:player});
    };
    await choose('First player',1);
    await choose('Second player',10);
    await page.getByLabel('Pair name').fill(names[0]);
    await submit('pair','Save Pair');
    await expect(page.getByLabel('First player').locator('option:checked')).toHaveText('RP 1 '+token);
    await page.reload();
    await expect(page.getByLabel('Pair name')).toHaveValue(names[0]);
    await page.getByLabel('Pair name').fill('Pending edit');
    await page.route('**'+endpoint, route=>route.abort('failed'), {times:1});
    await button('Save Pair').click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(page.getByLabel('Pair name')).toHaveValue('Pending edit');
    await page.reload();
    await expect(page.getByLabel('Pair name')).toHaveValue(names[0]);
    const firstPair=(await read()).season.pairs[0];
    const invalidPair=await post(endpoint,{revision,action:'pair',pair:{...firstPair,first:2147483647}});
    assert.equal(invalidPair.status(),400);
    assert.equal((await read()).revision,revision);
    await choose('Second player',2);
    await submit('pair','Save Pair');
    assert.equal((await read()).season.pairs[0].second,members[1]);
    for (let i = 1; i < 4; i++)
      await change('pair', {
        pair: { id: 0, name: names[i], first: members[2 * i], second: members[2 * i + 1], active: true },
      });
    let state = await read();
    await page.goto(origin+'/league-management?leagueId='+id+'&view=settings');
    const settingsForm=page.getByRole('form',{name:'Rotating Pairs league settings'});
    const labels=[
      ['Season start','starts','2027-01-01'], ['Season end','ends','2027-03-31'],
      ['Recurring play day','playDay','Thursday'], ['Courts per time slot','courts','5'],
      ['Playing time per court (minutes)','sessionMinutes','80'], ['Seeding weeks','seedingWeeks','2'],
      ['Winning score and cap','target','25'], [/^Default time slots/,'slots','7:00 PM, 8:30 PM, 10:00 PM'],
      ['Season-specific rules','guidelines','Fixture rule: report shared-player availability.'],
    ];
    const options=[['Enable sign in','signIn'],['Allow pair availability reporting','reportAvailability'],['Allow substitutes','substitutes']];
    const field=label=>settingsForm.getByLabel(label);
    const original=state.season.settings;
    for(const [label,prop] of labels){
      const value=prop==='playDay' ? state.playDay : original[prop] ?? (prop==='sessionMinutes'?90:'');
      const clock = new Intl.DateTimeFormat('en-US', {hour:'numeric',minute:'2-digit',timeZone:'UTC'});
      await expect(field(label)).toHaveValue(Array.isArray(value)?value.map(slot=>clock.format(new Date('2000-01-01T'+slot+'Z'))).join(', '):String(value));
    }
    const managementTabs=page.locator('.management-tabs [role=tab]');
    const tabs=await managementTabs.allTextContents();
    for(const [label,flag] of options) await expect(field(label)).toBeChecked({checked:original[flag]});
    for(const [label,prop,value] of labels)
      if(prop==='playDay')await field(label).selectOption(value);else await field(label).fill(value);
    for(const [label] of options) await field(label).check();
    await field(/^Default time slots/).fill('invalid slot');
    await button('Save Settings').click();
    await expect(settingsForm.getByRole('alert')).toContainText('Enter start times such as 7:00 PM or 8:30 PM');
    await expect(field(/^Default time slots/)).toHaveValue('invalid slot');
    await expect(field('Season-specific rules')).toHaveValue(labels.at(-1)[2]);
    assert.equal((await read()).revision,revision);
    await field(/^Default time slots/).fill(labels.find(([,prop])=>prop==='slots')[2]);
    await submit('settings','Save Settings');
    await expect(settingsForm.getByRole('status')).toHaveText('League settings saved.');
    await page.reload();
    for(const [label,,value] of labels) await expect(field(label)).toHaveValue(value);
    for(const [label] of options) await expect(field(label)).toBeChecked();
    await capture('league-settings');
    assert.deepEqual(await managementTabs.allTextContents(),tabs);
    state=await read();
    assert.deepEqual(state.season.settings.slots,['19:00','20:30','22:00']);
    assert.equal(state.calendar.filter(w=>w.purpose==='Seeding').length,2);
    assert.equal(state.calendar[2].purpose,'Position');
    // Later score checks use the original scoring target and one seeding week.
    await field('Winning score and cap').fill('21');
    await field('Seeding weeks').fill('1');
    await submit('settings','Save Settings');
    const date = '2027-01-04';
    await change('week', { date, purpose: 'Seeding' });
    await page.goto(origin+'/rotating-pairs/'+id+'/scheduling?date='+date);
    await button('Save and Continue').click();
    await expect(page.locator('.roster thead').getByText('10:00 PM',{exact:true})).toBeVisible();
    await button('Save and Continue').click();
    await expect(page.getByRole('checkbox',{name:'Court 5',exact:true})).toHaveCount(3);
    if(process.argv.includes('--settings')){
      console.log('PASS all Rotating Pairs settings, rejected-save retention, seven Chrome widths and Scheduling Workspace capacity. '+output);
      return;
    }
    revision=(await read()).revision;
    await change('capacity', { date, openCourts: { '19:00': [1], '20:30': [], '22:00': [] } });
    await change('suggest', { date });
    const scheduled = await read();
    assert.equal(scheduled.season.weeks.find(week=>week.date===date).courts[0].slot,'19:00');
    await page.goto(origin+'/league-management?leagueId='+id+'&view=settings');
    await expect(field(/^Default time slots/)).toHaveValue('7:00 PM, 8:30 PM, 10:00 PM');
    await submit('settings','Save Settings');
    const unchanged=await read();
    assert.deepEqual(unchanged.season.settings,scheduled.season.settings);
    assert.deepEqual(unchanged.season.weeks,scheduled.season.weeks);
    await page.goto(origin+'/rotating-pairs/'+id+'/management?tab=Pairs&date='+date);
    await capture('roster');
    await button('Schedule').click();
    await capture('builder');
    await page.setViewportSize({width:1920,height:1080});
    await button('Fullscreen').click();
    await expect.poll(()=>page.evaluate(()=>Boolean(document.fullscreenElement))).toBe(true);
    await page.screenshot({path:path.join(output,'schedule-tv-1080p.png')});
    await page.evaluate(()=>document.exitFullscreen());
    await page.goto(origin+'/rotating-pairs/'+id+'/dashboard');
    await expect(page.getByRole('heading',{name:'Season overview'})).toBeVisible();
    const race = { revision, action: 'publish', date };
    const attempts = await Promise.all([post(endpoint, race), post(endpoint, race)]);
    assert.deepEqual(attempts.map((r) => r.status()).sort(), [200, 409]);
    revision++;
    await page.goto(origin+'/rotating-pairs/'+id+'/management?tab=Schedule&date='+date);
    await change('substitute', {
      date, court: 1, slot: '19:00', reason: 'Approved split on the same court for game 2',
      replacement: { original: members[4], player: members[2], fromGame: 2, throughGame: 2, split: true },
    });
    const member = await browser.newContext({ ignoreHTTPSErrors: true });
    await ok(
      await post(
        '/api/login/register',
        { email: memberEmail, password, firstName: 'Member', lastName: token },
        member,
      ),
    );
    assert.equal((await member.request.get(origin + endpoint)).status(), 403);
    const memberPage = await member.newPage();
    await memberPage.goto(origin+'/rotating-pairs/'+id+'/standings');
    await expect(memberPage.getByText('You do not have access to this league.')).toBeVisible();
    sql(
      'INSERT dbo.UsersPlayer(UserId,PlayerId) SELECT UserId,' +
        members[0] +
        " FROM dbo.[User] WHERE Email='" +
        memberEmail +
        "'",
    );
    assert.equal((await member.request.get(origin + endpoint)).status(), 200);
    await memberPage.reload();
    await expect(memberPage.getByRole('heading',{name:'Pair standings'})).toBeVisible();
    await expect(memberPage.getByRole('link',{name:'Rotating Pairs Management',exact:true})).toHaveCount(0);
    assert.equal((await post(endpoint, race, member)).status(), 403);
    assert.equal((await post(endpoint,{revision,date,action:'playoff-format',formats:[]},member)).status(),403);
    assert.equal((await post(endpoint,{revision,date,action:'availability',availability:{},playoffSeeds:{Gold:[]}},member)).status(),403);
    assert.equal((await post(endpoint+'/encounters', {revision,date}, member)).status(),403);
    assert.equal((await post(endpoint, {revision,action:'improve-encounters',date,assignments:[],improveCourts:[]}, member)).status(),403);
    assert.equal(
      (
        await post(endpoint, { revision, action: 'availability', date, availability: { 2: ['19:00'] } }, member)
      ).status(),
      403,
    );
    revision = (
      await ok(
        await post(endpoint, { revision, action: 'availability', date, availability: { 1: ['19:00'] } }, member),
      )
    ).revision;
    const attendance = await ok(
      await context.request.get(origin + '/api/login/LeagueAttendanceAvailability/' + id + '?date=' + date),
    );
    assert.equal(attendance.locked, false);
    assert.equal(
      (await context.request.get(origin + endpoint + '/guidelines')).headers()['content-type'],
      'application/pdf',
    );
    await page.goto(origin + '/rotating-pairs/' + id + '/workspace?date=' + date);
    await expect(page.getByRole('heading', { name: name })).toBeVisible();
    await capture('workspace');
    await page.getByRole('navigation',{name:'Rotating Pairs steps'}).getByRole('button',{name:/Review Participants/}).click();
    await expect(page.getByText(/\(split pair\)/)).toBeVisible();
    await page.getByRole('link', {name:'Open Sign In Mode'}).click();
    await button('Exit Sign In Mode').click();
    await expect(page).toHaveURL(new RegExp('/workspace.*date='+date));
    await page.getByRole('navigation',{name:'Rotating Pairs steps'}).getByRole('button',{name:/Enter Scores/}).click();
    await page.getByText('Player Attendance / Subs', {exact:true}).click();
    const playerRow = page.getByRole('row').filter({has:page.getByLabel('RP 1 '+token+' attendance')});
    await page.getByLabel('RP 1 '+token+' attendance').selectOption('Some games');
    await playerRow.getByRole('checkbox',{name:'6',exact:true}).check();
    const inputs = page.locator('.rotation input');
    const scores = [21, 21, 9, 12, 20, 16, 21, 21, 8, 14, 21, 21];
    for (let i = 0; i < scores.length; i++) await inputs.nth(i).fill(String(scores[i]));
    await expect(page.getByLabel('I verified the participants')).toHaveCount(0);
    await expect(page.getByLabel('Protected correction reason')).toHaveCount(0);
    await capture('scores');
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(endpoint));
    await button('Save and Continue').click();
    revision = (await ok(await saved)).revision;
    await expect(page.getByRole('heading', { name: 'Court results' })).toBeVisible();
    await capture('results');
    await expect(page.locator('.court-credits tbody tr')).toHaveCount(4);
    for (const [pair,points,wins,losses] of [[1,126,6,0],[0,100,2,4],[2,99,2,4],[3,85,2,4]]) {
      const row=page.locator('.court-credits tr').filter({has:page.getByRole('rowheader',{name:names[pair],exact:true})});
      await expect(row.locator('td')).toHaveText([points,wins,losses].map(String));
    }
    state = await read();
    assert.deepEqual(
      state.standings.map((r) => [r.name, r.points, r.wins, r.losses]),
      [
        [names[1], 126, 6, 0],
        [names[0], 100, 2, 4],
        [names[2], 99, 2, 4],
        [names[3], 85, 2, 4],
      ],
    );
    for (const pair of state.standings) {
      assert.equal(pair.games,6);
      assert.equal(pair.average,pair.points/6);
      assert.equal(pair.winPercent,100*pair.wins/6);
      assert.equal(pair.sessionAverage,pair.points);
      assert.equal(pair.best,pair.points);
      assert.equal(pair.history[0].date,date);
    }
    await page.goto(origin+'/rotating-pairs/'+id+'/management?tab=Scores&date='+date);
    await expect.poll(()=>new URL(page.url()).searchParams.get('tab')).toBe('Results');
    await expect(page.getByRole('navigation',{name:'Rotating Pairs sections'}).getByRole('button')).toHaveText([
      'Overview','Pairs','Schedule','Divisions','Results','History',
    ]);
    await expect(page.locator('.rotation input')).toHaveCount(0);
    const processed=async click=>{
      const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST'),click()]);
      revision=(await ok(response)).revision;
      await expect(page.locator('fieldset:disabled')).toHaveCount(0);
    };
    const score=page.locator('.rotation input').nth(2);
    for(const value of ['10','9']){
      await button('Edit Scores').click();
      await score.fill(value);
      await capture('management-score-edit');
      await processed(()=>button('Save Court Scores').click());
      await expect(page.locator('.rotation input')).toHaveCount(0);
      assert.equal((await read()).season.weeks[0].courts[0].games[0].right,Number(value));
    }
    await button('Edit Scores').click();
    await score.fill('12');
    await button('Cancel Editing').click();
    await expect(page.locator('.rotation input')).toHaveCount(0);
    assert.equal((await read()).revision,revision);
    await button('Edit Scores').click();
    await page.getByText('Player Attendance / Subs',{exact:true}).click();
    const regular=page.getByLabel('RP 1 '+token+' attendance');
    await regular.selectOption('Subbed Out');
    await processed(()=>button('Save Court Scores').click());
    await page.reload();
    await button('Edit Scores').click();
    await page.getByText('Player Attendance / Subs',{exact:true}).click();
    await expect(regular).toHaveValue('Subbed Out');
    assert.deepEqual((await read()).standings,state.standings);
    await regular.selectOption('Played');
    await regular.selectOption('Some games');
    await regular.locator('xpath=ancestor::td').getByRole('checkbox',{name:'6',exact:true}).check();
    await processed(()=>button('Save All Courts').click());
    await page.goto(origin+'/rotating-pairs/'+id+'/management?tab=Results&date='+date);
    await context.addInitScript(() => {
      window.print = () => {};
    });
    for(const includeSaved of [false,true]){
      await page.getByLabel('Include saved scores').setChecked(includeSaved);
      const popupEvent = page.waitForEvent('popup');
      await button('Print Scorecards').click();
      const popup = await popupEvent;
      await popup.emulateMedia({ media: 'print' });
      await expect(popup.locator('.rotations table')).toHaveCount(3);
      await expect(popup.locator('.rotations td').first()).toHaveText(includeSaved?'21':'');
      await popup.pdf({ path: path.join(output, includeSaved?'scorecard-completed.pdf':'scorecard.pdf'), preferCSSPageSize: true });
      await popup.close();
    }
    await change('complete', { date });
    const originalRevision = revision;
    await page.goto(origin + '/rotating-pairs/' + id + '/workspace?tab=Week&date=' + date);
    await expect(page.getByText('6 games scored this season', {exact:true})).toBeVisible();
    await page.goto(origin + '/rotating-pairs/' + id + '/management?tab=Results');
    await expect(page.getByLabel('League week')).toHaveValue(date);
    await expect(page.locator('#court-results')).toContainText('6 of 6 games scored for this week');
    await page.goto(origin + '/rotating-pairs/' + id + '/management?tab=Scores&date=' + date);
    await button('Edit Scores').click();
    await page.getByText('Player Attendance / Subs',{exact:true}).click();
    await expect(page.getByLabel('RP 1 '+token+' attendance')).toHaveValue('Some games');
    await page.locator('.rotation input').nth(2).fill('10');
    await expect(page.getByText('Correction note (optional)',{exact:true})).toBeVisible();
    const corrected = page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
    await button('Save Court Scores').click();
    const correctionResponse=await corrected;
    revision=(await ok(correctionResponse)).revision;
    const correctedSeason=await read();
    assert.deepEqual([...correctedSeason.standings].sort((a,b)=>a.id-b.id).map(r=>[r.points,r.wins,r.losses]),[[100,2,4],[126,6,0],[100,2,4],[86,2,4]]);
    assert.ok(!correctedSeason.audit[0].reason);
    assert.ok(correctedSeason.audit[0].actorId > 0);
    const beforeCorrection=await ok(await context.request.get(origin+endpoint+'?revision='+originalRevision));
    assert.equal(beforeCorrection.season.weeks[0].courts[0].games[0].right,9);
    const concurrent=correctionResponse.request().postDataJSON();
    concurrent.revision=revision;
    concurrent.reason='Second scorecard review';
    concurrent.scores[0].games[0].right=11;
    const responses=await Promise.all([post(endpoint,concurrent),post(endpoint,concurrent)]);
    assert.deepEqual(responses.map(r=>r.status()).sort(),[200,409]);
    revision=(await ok(responses.find(r=>r.ok()))).revision;
    assert.equal((await read()).season.weeks[0].courts[0].games[0].right,11);
    concurrent.scores[0].games[0].right=10;
    await change('scores',{date,scores:concurrent.scores,confirm:true,reason:'Confirmed against original paper correction'});
    assert.deepEqual((await read()).standings,correctedSeason.standings);
    await page.goto(origin + '/rotating-pairs/' + id + '/management?tab=Divisions');
    await page.getByLabel('Effective date').fill('2027-01-11');
    await page.getByLabel('Gold pairs').fill('2');
    await button('Suggest Placement').click();
    await button('Preview Split').click();
    await capture('division-preview');
    await change('division', { date: '2027-01-11', ids: [1, 2], reason: 'Reviewed seeding', confirm: true });
    await page.goto(origin + '/rotating-pairs/' + id + '/standings');
    await expect(page.getByRole('heading', { name: 'Gold' })).toBeVisible();
    await capture('standings');
    await button('Share Standings').click();
    await expect(page.getByRole('link', { name: 'Download Image' })).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await button(names[0]).click();
    await capture('pair-stats');
    const profile = await ok(
      await context.request.get(origin + '/api/player-activity/' + members[0] + '?category=1&performance=true'),
    );
    assert.equal(profile.pairs[id].played, 5);
    assert.equal(profile.activities.find(event=>event.id===id).participated, true);
    assert.equal(profile.pairs[id].teams[0].points, 100);
    await page.goto(origin + '/profile/' + members[0]);
    await expect(page.getByText('5 personally verified games',{exact:false})).toBeVisible();
    await page.getByRole('link',{name:'View Games',exact:true}).click();
    await expect(page.getByRole('region',{name:'Game history'}).locator('details[open] .game')).toHaveCount(6);
    const stats=await ok(await context.request.get(origin+endpoint+'/statistics?pairId=1&playerId='+members[0]));
    assert.equal(stats.standing.points,100);
    assert.equal(stats.personalGames,5);
    assert.equal(stats.attendanceKnown,6);
    const partner=await ok(await context.request.get(origin+endpoint+'/statistics?pairId=1&playerId='+members[1]));
    assert.deepEqual(partner.courts,stats.courts);
    sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+memberEmail+"' AND LastName='"+token+"'; IF @@ROWCOUNT<>1 THROW 51000,'Expected fixture account',1;");
    await ok(await post('/api/login/login',{email:memberEmail,password},member));
    await memberPage.goto(origin+'/rotating-pairs/'+id+'/management');
    await expect(memberPage.getByRole('heading',{name:'Season overview'})).toBeVisible();
    await member.close();
    const anonymous=await browser.newContext({ignoreHTTPSErrors:true});
    const deniedEdit=await post(endpoint,{revision,action:'pair',pair:firstPair},anonymous);
    assert.ok([401,403].includes(deniedEdit.status()));
    const denied=await anonymous.request.get(origin+endpoint+'/statistics?pairId=1');
    assert.ok([401,403].includes(denied.status()));
    await anonymous.close();
    sql("UPDATE dbo.LeagueType SET IsActive=0 WHERE ID="+id+" AND LeagueName='"+name+"' AND Format=5; IF @@ROWCOUNT<>1 THROW 51000,'Expected isolated league',1;");
    const ended=await ok(await context.request.get(origin+endpoint+'/statistics?pairId=1&playerId='+members[0]));
    assert.equal(ended.isActive,false);
    assert.deepEqual(ended.courts,stats.courts);
    await page.goto(origin+'/profile/'+members[0]);
    await page.getByRole('link',{name:'View League Stats',exact:true}).click();
    await expect(page.getByRole('region',{name:'Season performance'})).toContainText('Recorded rank');
    const pairPicker=page.getByRole('combobox',{name:'Permanent pair',exact:true});
    await expect(pairPicker).toHaveValue(String(firstPair.id));
    await page.goto(origin+'/rotating-pairs/'+id+'/stats?player='+members[0]);
    await expect(pairPicker).toHaveValue(String(firstPair.id));
    await expect.poll(()=>new URL(page.url()).searchParams.get('pairId')).toBe(String(firstPair.id));
    await page.goto(origin+'/rotating-pairs/'+id+'/stats?pairId=2147483647');
    await expect(page.getByText(/This permanent pair is unavailable/)).toBeVisible();
    await expect(page.getByRole('region',{name:'League standings'}).locator('tbody tr')).toHaveCount(4);
    console.log(
      'PASS ' +
        database +
        ' · scorecard, partial participation, correction, completion, revision race, permissions, split, Profile, Chrome and print. Evidence ' +
        output,
    );
  } catch (error) {
    const page=browser.contexts()[0]?.pages()[0];
    if(page) {
      console.error('Failed view',page.url(),(await page.locator('body').innerText()).slice(0,1800));
      await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});
    }
    console.error('Workflow failed', error);
    throw error;
  } finally {
    await browser.close();
    sql(
      "SET XACT_ABORT ON; BEGIN TRAN; DECLARE @id int=(SELECT ID FROM dbo.LeagueType WHERE LeagueName='" +
        name +
        "' AND Format=5); " +
        'DELETE FROM dbo.RotatingPairsRevision WHERE LeagueId=@id; DELETE FROM dbo.PlayersLeague WHERE LeagueID=@id; ' +
        'DELETE FROM dbo.LeagueSettings WHERE LeagueId=@id; DELETE FROM dbo.UserLeague WHERE LeagueTypeId=@id; DELETE FROM dbo.LeagueType WHERE ID=@id; ' +
        "DELETE FROM dbo.UsersPlayer WHERE UserId IN (SELECT UserId FROM dbo.[User] WHERE Email IN ('" +
        email +
        "','" +
        memberEmail +
        "') AND LastName='" +
        token +
        "'); " +
        "DELETE FROM dbo.Player WHERE LastName='" +
        token +
        "' AND FirstName LIKE 'RP %'; DELETE FROM dbo.[User] WHERE Email IN ('" +
        email +
        "','" +
        memberEmail +
        "') AND LastName='" +
        token +
        "'; COMMIT;",
    );
  }
}
if (require.main === module) {
  const task = process.argv.includes('--verified-development')
    ? run('https://localhost:5027', 'LeagueScramblerDev')
    : withPickupTestHost((origin) => run(origin, 'LeagueScramblerPickupTest'));
  task.catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
