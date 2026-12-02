const assert = require('node:assert/strict');
const { expect } = require('@playwright/test');

// Exercise the import-only nullable roster shape inside the isolated browser fixture.
module.exports = async function importedScheduling({origin,page,id,token,name,endpoint,output,post,ok,read,capture,button,sql}) {
  const date = '2027-03-03', playoff = '2027-03-10', slots = ['19:00','20:30'];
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
  const season={Settings:{Courts:7,Slots:slots,Starts:date,Ends:playoff,Target:21},Pairs:pairs,ImportedRoster:source,
    Divisions:[{Effective:date,Gold:gold,Silver:pairs.filter(p=>!gold.includes(p.Id)).map(p=>p.Id)}],
    Weeks:[{Date:date,Purpose:'Split',Target:21,OpenCourts:courtTimes},{Date:playoff,Purpose:'Playoff',Target:21}]};
  const initial=await read();
  assert.equal(initial.season.pairs.length,0);
  const document=Buffer.from(JSON.stringify(season),'utf16le').toString('hex');
  sql("IF DB_NAME()<>'LeagueScramblerPickupTest' OR NOT EXISTS(SELECT 1 FROM dbo.LeagueType WHERE ID="+id+" AND LeagueName='"+name+"' AND Format=5) THROW 51000,'Wrong fixture',1; "+
    "INSERT dbo.RotatingPairsRevision(LeagueId,Revision,ActorId,Action,Season) VALUES("+id+","+(initial.revision+1)+","+initial.viewerId+",'source-import',COMPRESS(0x"+document+"));");
  const base=origin+'/rotating-pairs/'+id;
  const openWeek=day=>page.goto(base+'/scheduling?date='+day);
  const save=async(action,label='Save and Continue')=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST' &&
      r.request().postDataJSON().action===action),page.locator('.step-content').getByRole('button',{name:label,exact:true}).click()]);
    await ok(response);
    await expect(page.locator('fieldset:disabled')).toHaveCount(0);
  };
  const available=n=>page.getByText(new RegExp('^'+n+' of 28 pairs available'));
  const box=(pair,slot)=>page.getByRole('checkbox',{name:pair+' at '+slot,exact:true});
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
  const late=page.locator('article').filter({has:page.getByRole('heading',{name:slots[1],exact:true})});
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
  await expect(review).toContainText(/Nick appears on Pair (8|9) \(20:30\) and Pair (8|9) \(20:30\)/);
  const wizard=page.locator('app-wizard-steps');
  await wizard.getByRole('button',{name:/Review Pair Availability/}).click();
  await box('Todd/Crissey',slots[0]).uncheck();
  await expect(available(27)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Todd/Crissey is unavailable at 19:00');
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
  await expect(page.locator('.weekly-courts tbody tr')).toHaveCount(7);
  const saved=(await read()).season.weeks.find(w=>w.date===date);
  assert.equal(saved.status,'Published');
  await openWeek(playoff);
  await save('schedule-progress');
  await expect(page.getByText('Playoff court assignments are chosen manually.')).toBeVisible();
  await save('availability'); await save('capacity');
  await expect(page.locator('.step-content').getByRole('button',{name:'Generate Suggested Schedule',exact:true})).toHaveCount(0);
  const denied=await post(endpoint,{revision:(await read()).revision,date:playoff,action:'suggest'});
  assert.equal(denied.status(),400);
  assert.deepEqual((await read()).season.weeks.find(w=>w.date===date),saved);
  console.log('PASS imported roster: 6 fully linked, 28 available, 44 raw positions, 7 full courts, shared players, refresh, publish, Management and manual playoffs. '+output);
};
