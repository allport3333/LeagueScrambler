const assert=require('node:assert/strict');
const path=require('node:path');
const {expect}=require('@playwright/test');

module.exports=async function playoffs({page,endpoint,post,read,ok,save,openWeek,playoff,base,capture,output}) {
  const initial=await read();
  const legacy=initial.season.weeks.find(w=>w.date===playoff);
  await openWeek(playoff);
  if(legacy.courts.length){
    assert.equal(legacy.schedulingStep,6);
    await expect(page.getByRole('heading',{name:/Step 2 .* Review Qualified Pairs/})).toBeVisible();
    assert.equal((await read()).revision,initial.revision);
  }else await save('schedule-progress');
  await expect(page.getByRole('heading',{name:'Gold Division',exact:true})).toBeVisible();
  await expect(page.locator('.seed-list li')).toHaveCount(28);
  await save('availability');
  for(const division of ['Gold','Silver']) {
    const config=page.locator('app-playoff-format .division').filter({has:page.getByRole('heading',{name:division+' Division'})});
    await config.getByLabel('Tied points and wins').selectOption('Seed');
    await config.getByLabel('Stage date').nth(1).fill('2027-04-07');
    await config.getByLabel('Stage date').nth(2).fill('2027-04-14');
  }
  if(legacy.courts.length){
    const response=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
    await page.getByRole('button',{name:'Save and Continue',exact:true}).click();
    assert.equal((await response).status(),400);
    await expect(page.getByRole('alert').filter({hasText:'Confirm replacement'})).toBeVisible();
    assert.deepEqual((await read()).season.weeks.find(w=>w.date===playoff).courts,legacy.courts);
    await page.getByLabel('Replace existing unscored draft courts with playoff seeding').check();
  }
  await save('playoff-format');
  await save('playoff-generate','Generate Opening Playoff Courts');
  const bracket=page.locator('app-playoff-bracket');
  await expect(bracket.locator('.court:not(.placeholder)')).toHaveCount(7);
  await expect(bracket.getByText(/Highest eligible season seeds/).first()).toBeVisible();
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
  assert((await read()).season.weeks.find(w=>w.date===playoff).courts.some(c=>c.generated===false && c.seats[0].name===selected));
  await save('playoff-publish','Publish Opening Playoff Schedule');
  const send=async cmd=>ok(await post(endpoint,{revision:(await read()).revision,...cmd}));
  let view=await read();
  const standings=view.standings;
  const courtsAt=(v,date)=>v.season.weeks.find(w=>w.date===date).courts;
  const first=courtsAt(view,playoff);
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
  await print('Print Playoff Schedule','playoff-schedule','Gold playoffs');
  await print('Print Playoff Bracket','playoff-bracket-opening','Highest eligible season seeds');
  await print(null,'playoff-scorecards','Rotation 3',()=>bracket.getByRole('link',{name:'Print Playoff Court Scorecards'}).first().click());
  const dates=[playoff,'2027-04-07','2027-04-14'];
  for(let i=0;i<dates.length;i++) {
    view=await read();
    const courts=courtsAt(view,dates[i]);
    assert.equal(courts.length,[7,5,2][i]);
    const scores=courts.map((c,n)=>({number:c.number,slot:c.slot,games:Array.from({length:6},(_,g)=>
      ({kind:'Ordinary',left:g%2?6+n:21,right:g%2?21:9+g}))}));
    if(i===0){
      await page.goto(base+'/management?tab=Scores&date='+dates[0]);
      const card=page.getByRole('heading',{name:new RegExp(courts[0].slot+' .* Court '+courts[0].number+'$')}).locator('xpath=ancestor::article[1]');
      const inputs=card.locator('.rotation input[type=number]');
      await expect(inputs).toHaveCount(12);
      for(let rotation=0;rotation<3;rotation++)for(let side=0;side<2;side++)for(let g=0;g<2;g++)
        await inputs.nth(rotation*4+side*2+g).fill(String(scores[0].games[rotation*2+g][side?'right':'left']));
      const response=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
      await card.getByRole('button',{name:'Save Court Scores'}).click();await ok(await response);
      const current=await read();
      assert.equal(current.playoffs[playoff][courts[0].seats[0].division][0].courts.filter(c=>c.complete).length,1);
      scores.shift();
    }
    await send({action:'scores',date:dates[i],scores});
    await page.goto(base+'/management?tab=Results&date='+dates[i]);
    await expect(bracket.getByRole('heading',{name:'Gold playoffs'})).toBeVisible();
    if(i===2)break;
    const next=i===0?'semifinals':'championship';
    for(const division of ['Gold','Silver']) {
      const section=bracket.locator('.division').filter({has:page.getByRole('heading',{name:division+' playoffs'})});
      const button=section.getByRole('button',{name:'Publish '+next,exact:true});
      const response=page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' && r.request().postDataJSON().action==='playoff-publish');
      await button.click();await ok(await response);
      await expect(button).toHaveCount(0);
    }
  }
  await expect(bracket.getByRole('heading',{name:'Championship placements'})).toHaveCount(2);
  await print('Print Playoff Bracket','playoff-bracket-complete','Runner-up');
  await capture('playoff-championships');
  await page.goto(base+'/workspace?date='+playoff);
  await expect(bracket.getByRole('heading',{name:'Championship placements'})).toHaveCount(2);
  view=await read();assert.deepEqual(view.standings,standings);
  const final=view.playoffs[playoff].Gold[2].placements;
  await page.goto(base+'/standings');
  await expect(page.getByRole('heading',{name:'Playoff results'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Regular-season pair standings'})).toBeVisible();
  await page.goto(base+'/stats?pairId='+final[0]);
  await expect(page.getByText(/Gold playoffs.*Champion/)).toBeVisible();
  console.log('PASS isolated playoff setup, seven opening courts, automatic semifinal and final drafts, score publication, both champions, Profile stats, seven viewport widths and three Chrome print formats. '+output);
};
