const assert=require('node:assert/strict');
const path=require('node:path');
const {expect}=require('@playwright/test');

module.exports=async function playoffs({page,endpoint,post,read,ok,save,openWeek,playoff,base,capture,output}) {
  const initial=await read();
  const week=v=>v.season.weeks.find(w=>w.date===playoff);
  const legacy=week(initial);
  const wizard=page.locator('app-wizard-steps');
  const postAt=async(action,fields={})=>post(endpoint,{action,revision:(await read()).revision,date:playoff,...fields});
  async function readRevision(revision) {
    return ok(await page.request.get(new URL(endpoint+'?revision='+revision,page.url()).href));
  }
  await openWeek(playoff);
  if(legacy.courts.length){
    assert.equal(legacy.schedulingStep,6);
    assert.equal(legacy.purpose,'Position');
    await wizard.getByRole('button',{name:/Review Courts and Round/}).click();
    const round=page.getByRole('combobox',{name:'Round type'});
    await expect(round).toHaveValue('Position');
    await round.selectOption('Playoff');
    const blocked=await postAt('playoff-format',{formats:initial.playoffDefaults[playoff],openCourts:{}});
    assert.equal(blocked.status(),400);
    assert.match((await blocked.json()).message,/court sessions and shared players/);
    const unchanged=await read();
    assert.equal(unchanged.revision,initial.revision);
    assert.deepEqual(week(unchanged),legacy);
  }else {
    await save('schedule-progress');
    await expect(page.locator('.seed-list li')).toHaveCount(28);
    await save('availability');
  }
  for(const [division, expected] of [['Gold',[12,3,3,1,3]],['Silver',[16,4,4,0,4]]]) {
    const config=page.locator('app-playoff-format .division').filter({has:page.getByRole('heading',{name:division+' Division'})});
    assert.deepEqual((await config.locator('.format-summary dd').allTextContents()).map(Number),expected);
    await expect(config.getByLabel('Stage date').first()).toBeHidden();
    await expect(config.getByLabel('Byes',{exact:true})).toHaveCount(0);
  }
  await capture('playoff-format');
  await expect(page.getByRole('checkbox',{name:/Replace existing unscored draft courts/})).toHaveCount(0);
  const beforeGeneration=await read();
  const requests=[];
  const track=request=>{
    if(request.url().endsWith(endpoint) && request.method()==='POST')requests.push(request.postDataJSON());
  };
  page.on('request',track);
  const matrixResponse=page.waitForResponse(r=>r.url().endsWith(endpoint+'/encounters') && r.request().postDataJSON()?.includeDraft);
  const savedResponse=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' &&
    r.request().postDataJSON().action==='playoff-format');
  await page.getByRole('button',{name:'Save and Continue',exact:true}).evaluate(button=>{
    button.click();
    button.click();
  });
  const response=await savedResponse;
  assert.equal(response.status(),200);
  await ok(response);
  await expect(page.getByRole('heading',{name:/Step 5 .* Review Seeding and Assignments/})).toBeVisible();
  page.off('request',track);
  assert.equal(requests.length,1);
  assert.equal(requests[0].confirm,undefined);
  assert.equal(requests[0].reason,undefined);
  assert.equal((await post(endpoint,requests[0])).status(),409);
  const generated=await read();
  assert.equal(generated.revision,beforeGeneration.revision+1);
  assert.equal(week(generated).purpose,'Playoff');
  assert.equal(week(generated).schedulingStep,5);
  assert.deepEqual(week(await readRevision(beforeGeneration.revision)).courts,legacy.courts);
  const matrixResult=await matrixResponse;
  assert.equal(matrixResult.request().postDataJSON().draft,undefined);
  const encounters=await ok(matrixResult);
  const current=week(generated).courts.map(c=>new Set(c.seats.map(s=>s.pairId)));
  for(const [i,a] of encounters.pairs.entries())for(const [j,b] of encounters.pairs.entries()){
    const expected=i!==j && current.some(c=>c.has(a.id) && c.has(b.id)) ? 1 : 0;
    assert.equal(encounters.counts[i][j]-encounters.previous[i][j],expected);
  }
  assert.equal(encounters.summary.total-encounters.baseline.total,42);
  await page.reload();
  await expect(page.getByRole('heading',{name:/Step 5 .* Review Seeding and Assignments/})).toBeVisible();
  assert.deepEqual(week(await read()).courts,week(generated).courts);
  const bracket=page.locator('app-playoff-bracket');
  await expect(bracket.locator('.court:not(.placeholder)')).toHaveCount(7);
  await expect(bracket.getByRole('heading',{name:'Fourth tier',exact:true})).toBeVisible();
  await capture('playoff-seeding');
  // Change two positions on a Gold court, then persist the pending edit through the wizard footer.
  const gold=bracket.locator('.division').filter({has:page.getByRole('heading',{name:'Gold playoffs',exact:true})});
  await gold.getByRole('button',{name:'Edit opening round courts'}).click();
  const firstPosition=gold.getByRole('combobox',{name:/^Position 1 on court /}).first(), second=gold.getByRole('combobox',{name:/^Position 2 on court /}).first();
  const selected=(await second.locator('option:checked').textContent()).trim();
  await firstPosition.selectOption({label:selected});
  await save('playoff-edit');
  await page.reload();
  await expect(bracket.getByText(selected,{exact:false}).first()).toBeVisible();
  const edited=await read();
  assert(week(edited).courts.some(c=>c.generated===false && c.seats[0].name===selected));
  await wizard.getByRole('button',{name:/Generate Opening Courts/}).click();
  await save('playoff-generate','Generate Opening Playoff Courts');
  await expect(page.getByRole('heading',{name:/Step 5 .* Review Seeding and Assignments/})).toBeVisible();
  const regenerated=await read();
  assert.deepEqual(week(regenerated).bracket,week(generated).bracket);
  assert.deepEqual(week(regenerated).courts,week(generated).courts);
  assert.deepEqual(week(await readRevision(edited.revision)).courts,week(edited).courts);
  await save('schedule-progress');
  await save('playoff-publish','Publish Opening Playoff Schedule');
  async function protectedReplacement(reason,court) {
    const before=await read();
    for(const action of ['playoff-format','playoff-generate']){
      const denied=await postAt(action,{formats:week(before).bracket.map(d=>d.format),schedulingStep:5});
      assert.equal(denied.status(),400);
      const {message}=await denied.json();
      assert(message.includes('Court '+court.number+' at '+court.slot) && message.includes(reason),message);
    }
    const after=await read();
    assert.equal(after.revision,before.revision);
    assert.deepEqual(week(after),week(before));
  }
  const send=async cmd=>ok(await post(endpoint,{revision:(await read()).revision,...cmd}));
  let view=await read();
  const standings=view.standings;
  const importedHistory=view.season.weeks.filter(w=>w.purpose!=='Playoff');
  const courtsAt=(v,date)=>v.season.weeks.find(w=>w.date===date).courts;
  const first=courtsAt(view,playoff);
  await protectedReplacement('(published)',first[0]);
  const slot=id=>first.find(c=>c.seats.some(s=>s.pairId===id)).slot;
  assert.notEqual(slot(1),slot(2));
  async function print(selector,file,contains,click) {
    const popup=page.waitForEvent('popup');
    await (click?click():bracket.getByRole('button',{name:selector,exact:true}).click());
    const document=await popup;
    await expect(document.locator('body')).toContainText(contains);
    await document.emulateMedia({media:'print'});
    const pdf=await document.pdf({path:path.join(output,file+'.pdf'),preferCSSPageSize:true});
    assert(pdf.length>8000);await document.close();
  }
  await page.context().addInitScript(()=>{window.print=()=>{};});
  await print('Print Playoff Schedule','playoff-schedule','Places 13–16');
  await print('Print Playoff Bracket','playoff-bracket-opening','Winner of opening round');
  await print(null,'playoff-scorecards','Rotation 3',()=>bracket.getByRole('link',{name:'Print Playoff Court Scorecards'}).first().click());
  const dates=view.season.weeks.find(w=>w.date===playoff).bracket[0].format.rounds.map(r=>r.date);
  let openingEvidence;
  for(let i=0;i<dates.length;i++) {
    view=await read();
    const courts=courtsAt(view,dates[i]);
    assert.equal(courts.length,7);
    assert.equal(new Set(courts.flatMap(c=>c.seats.map(s=>s.pairId))).size,28);
    assert(courts.every(c=>c.seats.length===4 && new Set(c.seats.map(s=>s.division)).size===1));
    assert.notEqual(...[1,2].map(id=>courts.find(c=>c.seats.some(s=>s.pairId===id)).slot));
    const scores=courts.map((c,n)=>({number:c.number,slot:c.slot,
      games:[[21,n+2],[21,n+3],[21,n+4],[n+11,21],[21,n+7],[n+8,21]].map(([left,right])=>
        ({kind:'Ordinary',left:n%2?right:left,right:n%2?left:right}))}));
    if(i===0){
      await page.goto(base+'/management?tab=Scores&date='+dates[0]);
      await expect.poll(()=>new URL(page.url()).searchParams.get('tab')).toBe('Results');
      const display={'19:00':'7:00 PM','20:30':'8:30 PM'};
      const courtHeading=page.getByRole('heading',{name:new RegExp(display[courts[0].slot]+' .* Court '+courts[0].number+'$')});
      const card=courtHeading.locator('xpath=ancestor::article[1]');
      const scorecards=page.locator('.scorecard');
      await expect(scorecards).toHaveCount(7);
      await expect(scorecards.locator('.rotation input')).toHaveCount(0);
      await expect(card).toContainText('Scores pending');
      await card.getByRole('button',{name:'Enter Scores'}).click();
      const inputs=card.locator('.rotation input[type=number]');
      await expect(inputs).toHaveCount(12);
      await expect(scorecards.locator('.rotation input')).toHaveCount(12);
      const others=scorecards.filter({hasNot:courtHeading});
      for(const n of [0,1,2]){
        const other=others.nth(n);
        await other.getByRole('button',{name:'Enter Scores'}).click();
        await other.locator('.rotation input').nth(0).fill('21');
        await other.locator('.rotation input').nth(2).fill('0');
      }
      await others.nth(2).getByRole('button',{name:'Cancel Editing'}).click();
      for(let rotation=0;rotation<3;rotation++)for(let side=0;side<2;side++)for(let g=0;g<2;g++)
        await inputs.nth(rotation*4+side*2+g).fill(String(scores[0].games[rotation*2+g][side?'right':'left']));
      const response=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
      await card.getByRole('button',{name:'Save Court Scores'}).click();await ok(await response);
      await expect(inputs).toHaveCount(0);
      await expect(card.locator('.court-credits tbody tr')).toHaveCount(4);
      for(const n of [0,1])await expect(others.nth(n).locator('.rotation input').nth(2)).toHaveValue('0');
      const current=await read();
      assert.equal(current.playoffs[playoff][courts[0].seats[0].division][0].courts.filter(c=>c.complete).length,1);
      assert(current.season.weeks.find(w=>w.date===playoff).bracket.every(d=>d.generated===0));
      await protectedReplacement('(saved scores)',courts[0]);
      const bulkResponse=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
      await page.getByRole('button',{name:'Save All Courts',exact:true}).click();
      const bulk=await bulkResponse;
      assert.equal(bulk.request().postDataJSON().scores.length,2);
      await ok(bulk);
      await expect(scorecards.locator('.rotation input')).toHaveCount(0);
      for(const n of [0,1]){
        const other=others.nth(n);
        await expect(other).toContainText('1 of 6 games scored · incomplete');
        await expect(other.locator('.court-credits caption')).toHaveText('Provisional court results');
        await expect(other.locator('.rotation tbody tr').nth(1).locator('td').first()).toHaveText('0');
      }
      scores.shift();
    }
    const staleRevision=(await read()).revision;
    await send({action:'scores',date:dates[i],scores});
    assert.equal((await post(endpoint,{action:'scores',revision:staleRevision,date:dates[i],scores})).status(),409);
    await page.goto(base+'/management?tab=Results&date='+dates[i]);
    await expect(bracket.getByRole('heading',{name:'Gold playoffs'})).toBeVisible();
    const completeAction=i===0?'Complete Opening Round':'Complete Playoffs';
    const completed=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' && r.request().postDataJSON().action==='complete');
    await page.getByRole('button',{name:completeAction,exact:true}).click();
    await ok(await completed);
    await expect(page.getByRole('button',{name:completeAction,exact:true})).toHaveCount(0);
    view=await read();
    assert.equal(view.season.weeks.find(w=>w.date===dates[i]).status,'Complete');
    if(i===1)break;
    await protectedReplacement('(completed or recorded)',courts[0]);
    openingEvidence=courtsAt(view,playoff);
    const proposed=courtsAt(view,dates[1]);
    assert.equal(proposed.length,7);
    assert.equal((await post(endpoint,{revision:view.revision,action:'scores',date:dates[1],
      scores:[{number:proposed[0].number,slot:proposed[0].slot,games:Array(6).fill(null)}]})).status(),400);
    for(const [division, wildcards, tiers] of [['Gold',1,3],['Silver',0,4]]) {
      const [opening, placement]=view.playoffs[playoff][division];
      const {seasonRanks}=view.season.weeks.find(w=>w.date===playoff).bracket.find(d=>d.format.division===division);
      const rank=(a,b)=>b.points-a.points || b.wins-a.wins || seasonRanks[a.id]-seasonRanks[b.id];
      assert.deepEqual(opening.automatic,opening.courts.map(c=>{
        assert.deepEqual(c.places,[...c.places].sort(rank));
        assert(c.places.every((p,i)=>p.rank===i+1 && p.games===6));
        return c.places[0].id;
      }));
      const others=opening.courts.flatMap(c=>c.places.slice(1)).sort(rank).map(p=>p.id);
      assert.deepEqual(opening.wildcards,others.slice(0,wildcards));
      assert.deepEqual(opening.eliminated,[]);
      const expected=[...opening.automatic,...others];
      assert.equal(placement.courts.length,tiers);
      for(const [index,c] of placement.courts.entries()){
        assert.equal(c.tier,index+1);
        assert.deepEqual(c.places.map(p=>p.id).sort(),expected.slice(index*4,index*4+4).sort());
      }
      const section=bracket.locator('.division').filter({has:page.getByRole('heading',{name:division+' playoffs'})});
      const button=section.getByRole('button',{name:'Publish championship and placement courts',exact:true});
      const response=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' && r.request().postDataJSON().action==='playoff-publish');
      await button.click();await ok(await response);
      await expect(button).toHaveCount(0);
    }
    await bracket.locator('a[href*="date='+dates[1]+'"][href$="#court-results"]').first().click();
    await expect(page.getByLabel('League week')).toHaveValue(dates[1]);
    await expect(page.locator('.scorecard').getByRole('button',{name:'Enter Scores'})).toHaveCount(7);
  }
  await expect(bracket.getByRole('heading',{name:'Final division placements'})).toHaveCount(2);
  await print('Print Playoff Schedule','playoff-schedule-assigned','Places 13–16');
  await print('Print Playoff Bracket','playoff-bracket-complete','Final division placements');
  await capture('playoff-placements');
  await page.goto(base+'/workspace?date='+playoff);
  await expect(bracket.getByRole('heading',{name:'Final division placements'})).toHaveCount(2);
  view=await read();assert.deepEqual(view.standings,standings);
  assert.deepEqual(view.season.weeks.filter(w=>w.purpose!=='Playoff'),importedHistory);
  assert.deepEqual(courtsAt(view,playoff),openingEvidence);
  const final=view.playoffs[playoff].Gold[1].placements;
  for(const [division, count] of [['Gold',12],['Silver',16]]){
    const placement=view.playoffs[playoff][division][1];
    assert.equal(placement.placements.length,count);
    assert.deepEqual(placement.placements,placement.courts.flatMap(c=>c.places.map(p=>p.id)));
    assert.deepEqual([...placement.placements].sort(),[...placement.entrants].sort());
  }
  await page.goto(base+'/standings');
  await expect(page.getByRole('heading',{name:'Playoff results'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Regular-season pair standings'})).toBeVisible();
  await page.goto(base+'/stats?pairId='+final[0]);
  await expect(page.getByText(/Gold playoffs.*Champion/)).toBeVisible();
  await page.goto(base+'/stats?pairId='+final.at(-1));
  await expect(page.getByText(/Gold playoffs.*12/)).toBeVisible();
  console.log('PASS isolated Fall-format playoffs, seven opening courts, seven automatic placement courts, all 28 finishes, seven viewport widths and Chrome print output. '+output);
};
