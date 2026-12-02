const { expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Read-only browser replay of controller responses exported by the Development verification.
module.exports = async function reviewPages(context,page,origin,directory) {
  const read = name => JSON.parse(fs.readFileSync(path.join(directory,name+'.json'),'utf8'));
  const saved=read('current-season'), proposal=read('December-review');
  const output=path.join(directory,'review');
  fs.mkdirSync(output,{recursive:true});
  const base='/rotating-pairs/521/', api='/api/leagues/521/rotating-pairs';
  let replayProposal=false;
  await context.route('**/api/**',async route=>{
    const req=route.request(), url=new URL(req.url()), p=url.pathname.toLowerCase();
    if(url.origin!==origin)return route.abort();
    let data;
    if(p===api+'/encounters' && replayProposal && req.method()==='POST'){
      const options=req.postDataJSON();
      assert(options.includeDraft && options.date==='2026-12-09' && options.revision===proposal.revision);
      data=proposal.report;
    }else if(req.method()!=='GET')return route.abort();
    else if(p===api)data=replayProposal?{...saved,revision:proposal.revision,season:proposal.season}:saved;
    else if(p===api+'/statistics'){
      const pair=url.searchParams.get('pairId') || '0', player=url.searchParams.get('playerId');
      data=read('stats-'+pair+(player?'-'+player:''));
    }else if(p==='/api/statistics/getprofile')data=read('identity-'+url.searchParams.get('playerId'));
    else if(p.startsWith('/api/player-activity/')){
      data=url.searchParams.get('category')==='1'?read('profile-'+p.split('/').pop()):{activities:[],legacyPickupDates:0};
    }else return route.fallback();
    return route.fulfill({json:data});
  });
  const capture=async (label,locator)=>{
    for(const width of [390,430,768,1024,1440,1920,2560]){
      await page.setViewportSize({width,height:900});
      if(locator)await locator.evaluate(el=>el.scrollIntoView({block:'start'}));
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:label+' overflow at '+width}).toBeLessThanOrEqual(width);
      await page.screenshot({path:path.join(output,label+'-'+width+'.png')});
    }
  };
  await page.goto(origin+base+'management?tab=Divisions');
  const gold=page.getByRole('table',{name:'Gold Division',exact:true}),silver=page.getByRole('table',{name:'Silver Division',exact:true});
  await expect(gold.getByRole('row')).toHaveCount(12);
  await expect(silver.getByRole('row')).toHaveCount(16);
  await expect(gold).toContainText('Chris/Erika');
  await expect(silver).toContainText('Ryan/Nicole');
  await expect(page.getByText(/4 of 4 seeding weeks complete/)).toContainText('2026-10-21');
  await capture('confirmed-divisions',page.getByRole('heading',{name:'Confirmed division split'}));
  await page.reload();
  await expect(gold.getByRole('row')).toHaveCount(12);
  await page.getByRole('button',{name:'History',exact:true}).click();
  await page.getByRole('button',{name:'Divisions',exact:true}).click();
  await expect(silver.getByRole('row')).toHaveCount(16);
  for(const player of [1,11,1021]){
    await page.goto(origin+'/profile/'+player);
    const card=page.locator('article').filter({has:page.getByRole('heading',{name:saved.leagueName,exact:true})});
    await expect(card).toBeVisible();
    const teams=read('profile-'+player).pairs[521].teams;
    await expect(card.getByRole('link',{name:'View League Stats'})).toHaveCount(teams.length || 1);
    await expect(card.getByText(/0 verified individual games/)).toHaveCount(0);
    if(player===1 && !teams.length){
      await expect(card).toContainText('Permanent pair membership has not been linked.');
      await card.getByRole('link',{name:'Browse League Games'}).click();
      await expect.poll(()=>new URL(page.url()).searchParams.get('view')).toBe('games');
      await expect(page.getByRole('heading',{name:saved.leagueName,exact:true})).toBeVisible();
      await page.getByLabel('Permanent pair',{exact:true}).selectOption({label:'Chris/Erika'});
      await expect(page.getByRole('region',{name:'Game history'}).locator('details[open] .game')).toHaveCount(6);
    }
    if(player===11 || player===1 && teams.some(t=>t.name==='Chris/Erika')){
      await expect(card).toContainText('1102 pair points');
      await expect(card).toContainText('60 pair games recorded');
      await expect(card).toContainText('Personal attendance not recorded.');
      if(player===11)await capture('erika-profile',card);
      await card.getByRole('link',{name:'View League Stats'}).click();
      await expect(page.getByLabel('Permanent pair',{exact:true})).toHaveValue(String(teams.find(t=>t.name==='Chris/Erika').id));
      await expect(page.getByRole('region',{name:'Season performance'})).toContainText('Current rank 5');
      await page.goBack();
      await card.getByRole('link',{name:'View Games'}).click();
      const history=page.getByRole('region',{name:'Game history'});
      await expect(history.locator('details')).toHaveCount(10);
      await expect(history.locator('.game')).toHaveCount(60);
      const first=read('stats-8-11').courts[0].games[0];
      await expect(history.locator('.game').first()).toContainText(first.score+' – '+first.opponentScore);
      await page.getByRole('link',{name:'Week 10',exact:true}).click();
      await expect(history.locator('details[open] summary')).toContainText('2026-11-18');
      await capture('pair-game-history',history.locator('details[open]'));
    }
    if(player===1021){
      for(const [index,pair] of teams.entries()){
        await card.getByRole('link',{name:'View League Stats'}).nth(index).click();
        await expect(page.getByLabel('Permanent pair',{exact:true})).toHaveValue(String(pair.id));
        await expect(page.getByRole('region',{name:'Season performance'})).toContainText(pair.name);
        await page.goBack();
      }
    }
  }
  await page.goto(origin+base+'management?tab=Scores&date=2026-11-11');
  const court=page.locator('article').filter({has:page.getByRole('heading',{name:/Assignment 5$/})});
  await court.getByRole('button',{name:'Edit Scores',exact:true}).click();
  await court.locator('summary').filter({hasText:'Player Attendance / Subs'}).click();
  await expect(court.getByRole('combobox')).toHaveCount(8);
  assert.deepEqual(await court.getByRole('combobox').evaluateAll(nodes=>nodes.map(el=>el.value)),Array(8).fill('Unknown'));
  await expect(court.locator('.rotation input')).toHaveCount(12);
  await expect(page.getByText('Correction note (optional)',{exact:true})).toBeVisible();
  await capture('historical-scorecard',court.locator('details'));
  replayProposal=true;
  await page.goto(origin+base+'scheduling?date=2026-12-09');
  const fair=page.getByRole('region',{name:'Scheduling Fairness Review',exact:true});
  await expect(page.locator('.court-grid article')).toHaveCount(7);
  await expect(fair).toContainText('42 encounters added');
  const repeat=proposal.report.repeats[0];
  assert.ok(repeat.tested>0);
  await expect(fair.locator('.repetitions tbody tr').first()).toContainText(repeat.reason);
  await capture('fairness-review',fair);
  const matrix=page.getByRole('region',{name:'Updated Pair Encounter Matrix',exact:true});
  await expect(matrix.locator('tbody tr')).toHaveCount(28);
  const names=proposal.report.pairs.filter(p=>[repeat.first,repeat.second].includes(p.id)).map(p=>p.name);
  const cells=matrix.getByRole('button',{name:names.join(' and ')+' · Before '+repeat.previous+' · Proposed '+repeat.proposed,exact:false});
  await cells.click();
  await expect(matrix.locator('[aria-live]')).toContainText('Proposed '+repeat.proposed);
  await matrix.getByLabel('Matrix view').selectOption('Before');
  await expect(cells).toHaveText(String(repeat.previous));
  await matrix.getByLabel('Matrix view').selectOption('Changes');
  await expect(cells).toHaveText(repeat.proposed+'+1');
  await capture('proposed-matrix',matrix);
  for(const paper of ['Letter','Tabloid','A3']){
    await matrix.getByLabel('Print paper').selectOption(paper);
    const [popup]=await Promise.all([page.waitForEvent('popup'),matrix.getByRole('button',{name:'Print Encounter Matrix'}).click()]);
    await expect(popup.locator('section.analysis')).toContainText('Proposed');
    await expect(popup.locator('section:not(.analysis)')).toHaveCount(paper==='Letter'?4:1);
    await popup.pdf({path:path.join(output,'pairs-proposed-'+paper+'.pdf'),printBackground:true,preferCSSPageSize:true});
    await popup.close();
  }
  console.log('PASS Fall 521 confirmed divisions, Profiles 1/11/1021, pair game history, historical attendance, December draft review, seven Chrome widths and three proposed reports.');
};
