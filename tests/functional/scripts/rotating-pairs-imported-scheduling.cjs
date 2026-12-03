const assert = require('node:assert/strict');
const { expect } = require('@playwright/test');

// Exercise the import-only nullable roster shape inside the isolated browser fixture.
module.exports = async function importedScheduling({origin,page,id,token,name,endpoint,output,post,ok,read,capture,button,sql}) {
  const date = '2027-03-03', playoff = '2027-03-10', slots = ['19:00','20:30'];
  const display = {'19:00':'7:00 PM','20:30':'8:30 PM'};
  const players = [];
  for (let i=0;i<13;i++) {
    const person=await ok(await post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(name),{
      firstName:'RP '+i,lastName:token,gender:i%2?'Female':'Male',isMale:i%2===0
    }));
    players.push(person.id);
  }
  const pairs=Array.from({length:28},(_,i)=>({
    Id:i+1, Name:i===0?'Todd/Crissey':i===1?'Brett/Crissey':'Pair '+(i+1),
    First:i===0?players[0]:i>=2 && i<=6?players[2*i-2]:null,
    Second:i<=1?players[1]:i<=6?players[2*i-1]:null, Active:true
  }));
  assert.equal(pairs.filter(p=>p.First && p.Second).length,6);
  const source=Object.fromEntries(pairs.map(p=>[p.Id,{FirstName:p.Id===8 || p.Id===9?'Nick':'Player '+p.Id,
    SecondName:p.Id<=2?'Crissey':'Partner '+p.Id,First:p.First,Second:p.Second}]));
  const courtTimes={'19:00':[1,2,3,4],'20:30':[1,2,3,4,5,6,7]};
  const gold=pairs.slice(1,13).map(p=>p.Id);
  const legacyDate='2027-03-17';
  const mixedGroups=[[2,3,14,15],[4,5,16,17],[6,7,18,19],[8,9,20,21],[10,11,22,23],[12,1,24,25],[13,26,27,28]];
  const legacyCourts=mixedGroups.map((ids,i)=>({
    Number:i%4+1,Slot:slots[i<4?0:1],Generated:i!==0,
    Seats:ids.map(id=>({PairId:id,First:pairs[id-1].First,Second:pairs[id-1].Second,Name:pairs[id-1].Name,Division:gold.includes(id)?'Gold':'Silver'}))
  }));
  const season={Settings:{Courts:7,Slots:slots,Starts:date,Ends:legacyDate,Target:21},Pairs:pairs,ImportedRoster:source,
    Divisions:[{Effective:date,Gold:gold,Silver:pairs.filter(p=>!gold.includes(p.Id)).map(p=>p.Id)}],
    Weeks:[{Date:date,Purpose:'Split',Target:21,OpenCourts:courtTimes},{Date:playoff,Purpose:'Playoff',Target:21},
      {Date:legacyDate,Purpose:'Position',SchedulingStep:5,Target:21,OpenCourts:courtTimes,Courts:legacyCourts}]};
  if(process.argv.includes('--playoffs')){
    const names=['Todd/Crissey','Brett/Crissey','Matt/Casey','Hemory/Tara','Andrew/Andrea','Sean/Stephany',
      'Chris/Erika','Nick/Jamie','Kabir/Katrina','Nick/Lauren','Mark/Danielle','Tom/Stefanie','James/Jenny',
      'Ryan/Nicole','Alan/Ellen','Dave/Chloe','Zac/Sami','Mike S/Traci','Terry/Rebecca','Steve/Ashley',
      'Brian/Sev','Aaron/Danielle','Mike T/Alana','Julian/Jenny','Flori/Lisa','Jeffrey/Donni','Connor/Alexis','Andrew/Claire'];
    pairs.forEach((p,i)=>{p.Name=names[i];[source[p.Id].FirstName,source[p.Id].SecondName]=p.Name.split('/');});
    Object.assign(season.Weeks.find(w=>w.Date===playoff),{Purpose:'Position',SchedulingStep:6,PreviouslyPublished:false,Courts:legacyCourts});
    season.Settings.Starts='2027-02-24';
    season.Weeks.push({Date:season.Settings.Starts,Purpose:'Seeding',Status:'Complete',Target:21,
      OfficialPoints:Object.fromEntries([[3,1237],[4,1147],[5,1129],[6,1109],[7,1102]].map(([id,points])=>
        [id,{Points:points,Source:'Synthetic totals matching the reported production comparison'}])),
      Courts:mixedGroups.map((group,i)=>({Number:i%4+1,Slot:slots[i<4?0:1],
        Seats:group.map(id=>({PairId:id,First:pairs[id-1].First,Second:pairs[id-1].Second,Division:'',Name:pairs[id-1].Name})),
        Games:Array.from({length:6},(_,n)=>({Kind:'Ordinary',Left:n%2?15-i:21,Right:n%2?21:i+9}))}))});
  }
  const initial=await read();
  assert.equal(initial.season.pairs.length,0);
  const document=require('node:zlib').gzipSync(Buffer.from(JSON.stringify(season),'utf16le')).toString('hex');
  sql("IF DB_NAME()<>'LeagueScramblerPickupTest' OR NOT EXISTS(SELECT 1 FROM dbo.LeagueType WHERE ID="+id+" AND LeagueName='"+name+"' AND Format=5) THROW 51000,'Wrong fixture',1; "+
    "INSERT dbo.RotatingPairsRevision(LeagueId,Revision,ActorId,Action,Season) VALUES("+id+","+(initial.revision+1)+","+initial.viewerId+",'source-import',0x"+document+");");
  const base=origin+'/rotating-pairs/'+id;
  const openWeek=day=>page.goto(base+'/scheduling?date='+day);
  const save=async(action,label='Save and Continue')=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' &&
      r.request().postDataJSON().action===action),page.locator('.step-content').getByRole('button',{name:label,exact:true}).click()]);
    await ok(response);
    await expect(page.locator('fieldset:disabled')).toHaveCount(0);
  };
  const verifyPlayoffs=()=>require('./rotating-pairs-playoffs.cjs')({page,endpoint,post,read,ok,save,openWeek,playoff,base,capture,output,sql,id,name});
  if(process.argv.includes('--playoffs'))return await verifyPlayoffs();
  const available=n=>page.getByText(new RegExp('^'+n+' of 28 pairs available'));
  const box=(pair,slot)=>page.getByRole('checkbox',{name:pair+' at '+display[slot],exact:true});
  await openWeek(date);
  await save('schedule-progress');
  await expect(available(28)).toContainText('11 court openings (44 pair positions)');
  await expect(page.locator('.roster input:checked')).toHaveCount(56);
  await expect(page.getByRole('status').filter({hasText:'28 pairs fit'})).toBeVisible();
  for(const slot of slots) await box('Pair 28',slot).uncheck();
  await expect(available(27)).toBeVisible();
  await save('availability','Save Draft');
  await page.reload();
  await expect(available(27)).toBeVisible();
  for(const slot of slots) await expect(box('Pair 28',slot)).not.toBeChecked();
  await box('Pair 28',slots[1]).check();
  await box('Todd/Crissey',slots[1]).uncheck();
  await box('Brett/Crissey',slots[0]).uncheck();
  for (const pair of ['Pair 8','Pair 9']) await box(pair,slots[0]).uncheck();
  await expect(available(28)).toBeVisible();
  await expect(page.getByRole('status').filter({hasText:'28 pairs fit'})).toBeVisible();
  await capture('imported-availability');
  await save('availability');
  const late=page.locator('article').filter({has:page.getByRole('heading',{name:display[slots[1]],exact:true})});
  for(const n of [4,5,6,7])await late.getByLabel('Court '+n,{exact:true}).uncheck();
  await save('capacity');
  await save('suggest','Generate Suggested Schedule');
  const courts=page.locator('.court-grid article');
  await expect(courts).toHaveCount(7);
  const before=(await read()).season.weeks[0].courts;
  const slotFor=pid=>before.find(c=>c.seats.some(s=>s.pairId===pid)).slot;
  assert.equal(slotFor(1),slots[0]); assert.equal(slotFor(2),slots[1]); assert.equal(slotFor(28),slots[1]);
  assert.equal(new Set(before.flatMap(c=>c.seats.map(s=>s.pairId))).size,28);
  assert(before.every(c=>c.seats.length===4 && new Set(c.seats.map(s=>s.division)).size===1));
  const review=page.locator('details').filter({has:page.getByText(/possible shared-player overlaps/)});
  await review.locator('summary').click();
  await expect(review).toContainText(/Nick appears on Pair (8|9) \(8:30 PM\) and Pair (8|9) \(8:30 PM\)/);
  const wizard=page.locator('app-wizard-steps');
  await wizard.getByRole('button',{name:/Review Pair Availability/}).click();
  await box('Todd/Crissey',slots[0]).uncheck();
  await expect(available(27)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Todd/Crissey is unavailable at 7:00 PM');
  await save('availability','Save Draft');
  const invalid=await post(endpoint,{revision:(await read()).revision,date,action:'publish'});
  assert.equal(invalid.status(),400);
  await box('Todd/Crissey',slots[0]).check();
  await save('availability','Save Draft');
  assert.deepEqual((await read()).season.weeks[0].courts,before);
  await wizard.getByRole('button',{name:/Review Assignments/}).click();
  // Exchange the order of two pairs on the same court without changing any bookings.
  const picker=courts.first().locator('.position select'), a=await picker.nth(0).inputValue(), b=await picker.nth(1).inputValue();
  await picker.nth(0).selectOption(b);
  await expect(picker.nth(1)).toHaveValue(a);
  await save('schedule-draft','Save Draft');
  await page.reload();
  await expect(picker.nth(0)).toHaveValue(b);
  await capture('imported-full-courts');
  await save('schedule-draft');
  await save('publish','Publish Schedule');
  await expect(page.getByText('7 courts · 28 scheduled pairs')).toBeVisible();
  await page.getByRole('link',{name:'Manage Schedule',exact:true}).click();
  await expect(page.locator('.schedule-court')).toHaveCount(7);
  const saved=(await read()).season.weeks.find(w=>w.date===date);
  assert.equal(saved.status,'Published');
  const revision=async()=> (await read()).revision;
  const publishedAttempt=await post(endpoint,{revision:await revision(),date,action:'suggest'});
  assert.equal(publishedAttempt.status(),400);

  await openWeek(legacyDate);
  const stage=n=>wizard.getByRole('button',{name:n});
  const config=stage(/Review Courts and Round/);
  const generate=page.locator('.step-content').getByRole('button',{name:'Generate Suggested Schedule',exact:true});
  const stored=async()=> (await read()).season.weeks.find(w=>w.date===legacyDate);
  const assertFull=week=>{
    assert.equal(week.courts.length,7);
    assert.deepEqual(week.courts.flatMap(c=>c.seats.map(s=>s.pairId)).sort((a,b)=>a-b),pairs.map(p=>p.Id));
    assert(week.courts.every(c=>c.seats.length===4));
    const timeOf=id=>week.courts.find(c=>c.seats.some(s=>s.pairId===id)).slot;
    assert.notEqual(timeOf(1),timeOf(2));
  };
  const divisionCourts=week=>{
    assertFull(week);
    assert(week.courts.every(c=>new Set(c.seats.map(s=>gold.includes(s.pairId))).size===1));
    assert.equal(week.courts.filter(c=>gold.includes(c.seats[0].pairId)).length,3);
  };
  await config.click();
  const round=page.getByRole('combobox',{name:/^Round type/});
  await expect(round).toHaveValue('Position');await round.selectOption('Split');
  await save('capacity');const old=await stored();
  assert.equal(old.purpose,'Split');assert.equal(old.courts.length,7);
  assert(old.courts.every(c=>new Set(c.seats.map(s=>s.division)).size===2));
  const beforeFailed=await revision();
  const [blocked]=await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='POST'),generate.click()]);
  assert.equal(blocked.status(),400);
  await expect(page.getByRole('alert').filter({hasText:'Select this held court for replacement'})).toContainText('7:00 PM');
  assert.equal(await revision(),beforeFailed);
  assert.deepEqual(await stored(),old);
  await capture('held-court-regeneration');
  await page.getByRole('checkbox',{name:'Court 1 at 7:00 PM'}).check();
  await save('suggest','Generate Suggested Schedule');
  await expect(page.getByText('Suggested schedule saved.',{exact:true})).toBeVisible();
  await expect(courts).toHaveCount(7);
  await expect(page.getByText(/mixes Gold and Silver/)).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Updated Pair Encounter Matrix'})).toBeVisible();
  await capture('regenerated-split');
  const regenerated=await stored();divisionCourts(regenerated);
  assert(regenerated.courts.every(c=>c.generated===true));
  const matrix=page.getByRole('region',{name:'Scrollable court encounter counts'});
  const increased=matrix.getByRole('button',{name:/Change \+1/});
  await expect(increased).toHaveCount(84); // Both axes show the 42 new court encounters.
  const labels=await increased.evaluateAll(cells=>cells.map(cell=>cell.getAttribute('aria-label')));
  for(const court of regenerated.courts){
    for(const a of court.seats) for(const b of court.seats) if(a.pairId!==b.pairId)
      assert(labels.some(label=>label.startsWith(a.name+' and '+b.name+' ·') && label.endsWith('Court '+court.number+' at '+display[court.slot])));
  }
  await page.goto(base+'/management?tab=Schedule&date='+legacyDate);
  await expect(page.locator('.schedule-court')).toHaveCount(7);
  for(const court of regenerated.courts){
    const group=page.locator('.schedule-time-group').filter({has:page.getByRole('heading',{name:display[court.slot],exact:true})});
    const card=group.locator('.schedule-court').filter({has:page.getByRole('heading',{name:'Court '+court.number,exact:true})});
    await expect(card.locator('li')).toHaveText(court.seats.map(seat=>seat.name));
  }
  await openWeek(legacyDate);
  await page.reload();await expect(courts).toHaveCount(7);assert.deepEqual(await stored(),regenerated);
  await page.setViewportSize({width:390,height:844});
  await wizard.getByRole('combobox',{name:'Scheduling steps'}).selectOption('4');
  const priorRevision=await revision();
  const failReadback=route=>route.request().method()==='GET' ? route.abort('failed') : route.continue();
  await page.route('**'+endpoint,failReadback);
  await generate.click();
  await expect(page.getByRole('alert').filter({hasText:'Changes were saved.'})).toBeVisible();
  await page.unroute('**'+endpoint,failReadback);
  await page.getByRole('button',{name:'Reload saved draft'}).click();
  await expect(page.getByRole('heading',{name:/Step 5 .* Review Assignments/})).toBeVisible();
  assert.equal(await revision(),priorRevision+1);
  await expect(page.getByText('7 courts · 28 scheduled pairs · 3 Gold courts · 4 Silver courts')).toBeVisible();
  divisionCourts(await stored());
  await page.setViewportSize({width:1440,height:900});
  const first=courts.first().locator('.position select'), swap=await first.nth(1).inputValue();
  await first.nth(0).selectOption(swap);await save('schedule-draft','Save Draft');
  const manual=(await stored()).courts.find(c=>c.generated===false);assert.ok(manual);
  await config.click();await round.selectOption('Position');await save('capacity');
  await save('suggest','Generate Suggested Schedule');const position=await stored();divisionCourts(position);
  assert.deepEqual(position.courts.find(c=>c.number===manual.number&&c.slot===manual.slot),manual);
  const displayed=await courts.first().locator('.position select').first().inputValue();
  const firstName=await courts.first().locator('.position select').first().locator('option:checked').textContent();
  const opposite=pairs.find(p=>gold.includes(p.Id)!==gold.includes(pairs.find(pair=>pair.Name===firstName).Id));
  await courts.first().locator('.position select').first().selectOption({label:opposite.Name});
  await expect(page.getByRole('alert').filter({hasText:/mixes Gold and Silver/})).toBeVisible();
  const [mixedSave]=await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='POST'),
    page.getByRole('button',{name:'Save Draft',exact:true}).click()]);
  assert.equal(mixedSave.status(),400);assert.deepEqual(await stored(),position);
  await page.getByRole('button',{name:'Discard edits'}).click();
  await expect(courts.first().locator('.position select').first()).toHaveValue(displayed);
  await config.click();await round.selectOption('Interdivision');await save('capacity');
  await save('suggest','Generate Suggested Schedule');const cross=await stored();assertFull(cross);
  assert(cross.courts.some(c=>new Set(c.seats.map(s=>s.division)).size===2));
  await config.click();await round.selectOption('Split');await save('capacity');
  await save('suggest','Generate Suggested Schedule');
  const reviewed=(await stored()).courts.map(c=>[c.number,c.slot,c.seats.map(s=>s.pairId)]);
  await save('schedule-draft');await save('publish','Publish Schedule');
  const published=await stored();divisionCourts(published);assert.equal(published.status,'Published');
  assert.deepEqual(published.courts.map(c=>[c.number,c.slot,c.seats.map(s=>s.pairId)]),reviewed);
  assert.deepEqual((await read()).season.weeks.find(w=>w.date===date),saved);
  await verifyPlayoffs();
  const denied=await post(endpoint,{revision:(await read()).revision,date:playoff,action:'suggest'});
  assert.equal(denied.status(),400);
  assert.deepEqual((await read()).season.weeks.find(w=>w.date===date),saved);
  console.log('PASS seven mixed draft courts regenerated on desktop and mobile, 28 pairs, 3 Gold and 4 Silver courts, held court consent, separate shared-player times, explicit Interdivision, refresh, publish, Management and seeded playoffs. '+output);
};
