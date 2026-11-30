const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async (origin, restart) => {
    const browser = await chromium.launch({channel:'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1366,height:900}});
        await context.route('**/*', route => [origin,'https://fonts.googleapis.com','https://fonts.gstatic.com'].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.setDefaultNavigationTimeout(30000);
        page.on('pageerror',error=>console.error('Browser error: '+error.message));
        page.on('response',response=>{ if (response.url().includes('/ladder') && response.status()>=500) console.error(response.status()+' '+response.url()); });
        const token = randomUUID().slice(0,8);
        const screenshots = fs.mkdtempSync(path.join(os.tmpdir(),'leaguehub-ladder-'));
        const password = randomUUID()+'Aa1!';
        const email = 'ladder-browser-'+token+'@example.invalid';
        const post = (path,data) => context.request.post(origin+path,{headers:{Origin:origin},data});
        const sql = statement => execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-Q',
            "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement]);
        const button = name => page.getByRole('button',{name,exact:true});
        const choose = (name, label) => page.getByLabel(name,{exact:true}).selectOption({label});
        const localDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
        const next = new Date(localDate+'T12:00:00Z');
        next.setUTCDate(next.getUTCDate()+7);
        const nextDate = next.toISOString().slice(0,10);
        page.on('dialog', dialog => dialog.accept());
        assert.equal((await post('/api/login/register',{email,password,firstName:'Ladder',lastName:'Organizer'})).status(),200);
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"';");
        assert.equal((await post('/api/login/login',{email,password})).status(),200);
        await page.goto(origin+'/league-management?view=create',{waitUntil:'domcontentloaded'});
        const name = 'Ladder Browser '+token;
        await page.getByLabel('Event Name',{exact:true}).fill(name);
        await choose('Competition format','Individual Ladder League');
        const create = page.waitForResponse(r => r.request().method()==='POST' && r.url().includes('/AddNewLeague/'));
        await button('Create League').click();
        const event = await (await create).json();
        assert.equal(event.format,3);
        const id = event.id;
        const root = '/api/leagues/'+id+'/ladder';
        const schedule = '/api/ScheduleManagement/'+id;
        const calendar = await (await context.request.get(origin+schedule)).json();
        assert.ok((await post(schedule,{revision:calendar.revision,mode:'append',entries:[
            {kind:'event',weekNumber:1,date:localDate,eventType:'Ladder',description:'Ladder Night'},
            {kind:'event',weekNumber:2,date:nextDate,eventType:'Ladder',description:'Ladder Night'}
        ]})).ok());
        await page.goto(origin+'/ladder/'+id);
        await expect(button('Prepare Week 1')).toBeDisabled();
        await expect(page.getByText('Save your Ladder Season Rules before preparing Week 1.')).toBeVisible();
        await page.screenshot({path:path.join(screenshots,'setup-empty-desktop.png')});
        await page.getByRole('link',{name:'Configure Ladder Rules',exact:true}).click();
        await page.getByLabel('Rally scoring target').fill('15');
        for (const [theme,width] of [['classic',1366],['soft-light',1920],['navy',2560],['charcoal',390]]) {
            await page.setViewportSize({width,height:900});
            await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await page.screenshot({path:path.join(screenshots,'season-rules-'+theme+'.png')});
        }
        await page.setViewportSize({width:1366,height:900});
        await page.getByLabel(/Allow nightly point deductions/).check();
        await page.getByLabel(/Credit substitute points to season totals/).uncheck();
        await button('Review Rule Changes').click();
        await button('Save Ladder Rules').click();
        await expect(page.getByText('Ladder rules saved.')).toBeVisible();
        await page.reload();
        await page.getByRole('tab',{name:'League Settings',exact:true}).click();
        await expect(page.getByLabel(/Allow nightly point deductions/)).toBeChecked();
        await expect(page.getByLabel(/Credit substitute points to season totals/)).not.toBeChecked();
        await page.goto(origin+'/ladder/'+id);
        await expect(page.getByText(/First scheduled date/)).toBeVisible();
        await page.screenshot({path:path.join(screenshots,'setup-dated-desktop.png')});
        await button('Prepare Week 1').click();
        await expect(page.getByText('Week 1 prepared.')).toBeVisible();
        await expect(page.getByText('Awaiting player registration')).toBeVisible();
        await expect(page.getByText(/24 playing positions.*Sign-in is separate/)).toBeVisible();
        await expect(button('Random Initial Placement')).toHaveCount(0);
        await expect(page.getByRole('combobox',{name:/Registered player/})).toHaveCount(0);
        await page.setViewportSize({width:390,height:900});
        await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await page.screenshot({path:path.join(screenshots,'prepared-empty-mobile.png')});
        await page.setViewportSize({width:1366,height:900});
        // Add the first member through the existing organizer UI, then seed the remaining roster through the same API.
        await page.getByRole('link',{name:'Add Players',exact:true}).click();
        await button('Create New Player').click();
        const form = page.locator('.new-player-form');
        await form.getByPlaceholder('Player First Name').fill('Ladder Player 00');
        await form.getByPlaceholder('Player Last Name').fill(token);
        await form.locator('mat-select').last().click();
        await page.getByRole('option',{name:'Male',exact:true}).click();
        const add = page.waitForResponse(r => r.request().method()==='POST' && r.url().includes('/AddPlayer/'));
        await form.getByRole('button',{name:'Submit'}).click();
        const firstPlayer = await (await add).json();
        for (let index=1; index<25; index++) {
            const reply = await post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(name),
                {firstName:'Ladder Player '+String(index).padStart(2,'0'),lastName:token,gender:'Male',isMale:true});
            assert.ok(reply.ok(),await reply.text());
        }
        await page.getByRole('link',{name:'Ladder Management',exact:true}).click();
        await expect(page.getByText('Court assignments incomplete')).toBeVisible();
        const metric = label => page.locator('.week-metrics > div')
            .filter({has:page.locator('dt').filter({hasText:new RegExp('^'+label+'$')})}).locator('dd');
        await expect(metric('Registered players')).toHaveText('25');
        await expect(metric('Signed in')).toHaveText('0');
        const editor = page.getByRole('region',{name:'Court assignment editor'});
        const roster = editor.locator('.roster-grid');
        const player0 = 'Ladder Player 00 '+token;
        await expect(roster.getByRole('button')).toHaveCount(25);
        await button('Random Initial Placement').click();
        await expect(editor.getByText('24 of 24 positions filled')).toBeVisible();
        await button('Clear Unfinalized Assignments').click();
        await expect(editor.getByText('0 of 24 positions filled')).toBeVisible();
        await choose('Target court','Court 2');
        await editor.getByLabel('Search registered players').fill('Player 00');
        await roster.getByRole('button',{name:new RegExp(player0)}).click();
        await expect(page.getByRole('region',{name:'Court 2',exact:true})).toContainText(player0);
        await choose('Target court','Court 1');
        await choose('Player assignment filter','Assigned');
        await roster.getByRole('button',{name:new RegExp(player0)}).click();
        await expect(page.getByRole('region',{name:'Court 1',exact:true})).toContainText(player0);
        await expect(page.getByRole('region',{name:'Court 2',exact:true})).not.toContainText(player0);
        await button('Remove '+player0).click();
        await expect(editor.getByText('0 of 24 positions filled')).toBeVisible();
        await choose('Player assignment filter','Unassigned');
        await roster.getByRole('button',{name:new RegExp(player0)}).click();
        await expect(page.getByRole('region',{name:'Court 1',exact:true})).toContainText(player0);
        await editor.getByLabel('Search registered players').clear();
        await button('Assign Remaining Players').click();
        await expect(editor.getByText('24 of 24 positions filled')).toBeVisible();
        await page.screenshot({path:path.join(screenshots,'assignment-editor-desktop.png'),fullPage:true});
        await button('Save Court Assignments').click();
        await expect(page.getByText('Court assignments saved.')).toBeVisible();
        await expect(button('Review Attendance and Substitutes')).toBeVisible();
        await page.reload();
        await expect(button('Review Attendance and Substitutes')).toBeVisible();
        await expect(button('Review Attendance and Substitutes')).toBeVisible();
        const assignedWeek = (await (await context.request.get(origin+root)).json())[0];
        const savedCourts = (await (await context.request.get(origin+root+'/'+assignedWeek.id)).json()).slots;
        assert.equal(new Set(savedCourts.map(slot=>slot.playerId)).size,24);
        assert.deepEqual([1,2,3,4].map(court=>savedCourts.filter(slot=>slot.court===court).length),[6,6,6,6]);
        await page.getByRole('link',{name:'Manage Attendance',exact:true}).click();
        await button('Unlock Sign In').click();
        await expect(page.getByText('Manually Opened',{exact:false})).toBeVisible();
        await button('Sign In Everyone').click();
        await button('Confirm Sign In Everyone').click();
        await page.getByRole('link',{name:'Ladder Management',exact:true}).click();
        await expect(metric('Signed in')).toHaveText('25');
        await expect(page.getByText('Signed in 25 players.',{exact:true})).toBeHidden({timeout:10000});
        let printCalled=false;
        await page.exposeFunction('recordCourtPrint',()=>{ printCalled=true; });
        await page.evaluate(()=>{ window.print=()=>window.recordCourtPrint(); });
        await button('Print Courts').focus();
        await expect(button('Print Courts')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect.poll(()=>printCalled).toBe(true);
        await page.emulateMedia({media:'print'});
        await expect(page.locator('.managed-courts .ladder-card')).toHaveCount(4);
        await expect(button('Print Courts')).toBeHidden();
        await page.emulateMedia({media:'screen'});
        for (const width of [390,430,768,1024,1440,1920,2560]) {
            await page.setViewportSize({width,height:920});
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            const toolbar=page.locator('.management-court-toolbar');
            await expect(toolbar.locator('button,a')).toHaveCount(4);
            await expect(button('Save Substitute Changes')).toBeDisabled();
            await expect.poll(()=>toolbar.evaluate(element=>{
                const items=[...element.children].map(item=>item.getBoundingClientRect());
                const box=element.getBoundingClientRect(), left=Math.min(...items.map(item=>item.left)), right=Math.max(...items.map(item=>item.right));
                return Math.abs((left+right)/2-(box.left+box.right)/2)<2 &&
                    items.every(item=>item.left>=box.left && item.right<=box.right+1) &&
                    new Set(items.map(item=>item.top)).size===(innerWidth<768?2:1);
            })).toBe(true);
            const columns=width<768?1:width<1280?2:4;
            await expect.poll(()=>page.locator('.managed-courts').evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(columns);
            await page.screenshot({path:path.join(screenshots,'management-'+width+'.png'),fullPage:true});
        }
        for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
            await page.setViewportSize({width,height:900});
            await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await page.screenshot({path:path.join(screenshots,'courts-'+theme+'.png'),fullPage:true});
        }
        await page.setViewportSize({width:1366,height:900});
        for (let week=1; week<=2; week++) {
            await button('Review Attendance and Substitutes').click();
            await expect(button('Generate Games')).toHaveCount(0);
            if (week===1) {
                await page.getByRole('checkbox',{name:'Sub playing tonight for Ladder Player 06 '+token}).check();
                await button('Save Substitute Changes').click();
                await expect(page.getByText('Substitute changes saved.',{exact:true})).toBeVisible();
                await page.reload();
                await expect(page.getByRole('tab',{name:'Attendance',exact:true,selected:true})).toBeVisible();
                await expect(page.getByRole('checkbox',{name:'Sub playing tonight for Ladder Player 06 '+token})).toBeChecked();

            }
            await button('Confirm Attendance and Continue').click();
            await button('Generate Games').click();
            await expect(page.getByRole('button',{name:/^Save court /})).toHaveCount(10);
            if (week===1) {
                const url=origin+root+'/'+assignedWeek.id;
                const generated=await (await context.request.get(url)).json();
                await page.getByRole('tab',{name:'Courts',exact:true}).click();
                await expect(page.getByRole('checkbox',{name:/Sub playing tonight for/})).toHaveCount(24);
                const name=page.getByLabel('Substitute name (optional) for Ladder Player 06 '+token,{exact:true});
                await name.fill('Jamie');
                await button('Save Substitute Changes').click();
                await expect(page.getByText('Substitute changes saved.',{exact:true})).toBeVisible();
                const changed=await (await context.request.get(url)).json();
                assert.deepEqual(changed.games,generated.games);
                assert.equal(changed.slots.find(slot=>slot.subPlaying).substituteName,'Jamie');
                await page.reload();
                await expect(name).toHaveValue('Jamie');
                const mobile=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',
                    isMobile:true,hasTouch:true,viewport:{width:390,height:900},storageState:await context.storageState()});
                try {
                    const phone=await mobile.newPage();
                    await phone.goto(origin+'/ladder/'+id+'?view=courts');
                    const phoneSection=phone.getByLabel('Manage section');
                    await expect(phoneSection).toHaveValue('courts');
                    await expect(phone.getByRole('button',{name:'Save Substitute Changes',exact:true})).toBeDisabled();
                    const firstPlayer='Ladder Player 06 '+token, secondPlayer='Ladder Player 07 '+token;
                    const firstSub=phone.getByRole('checkbox',{name:'Sub playing tonight for '+firstPlayer,exact:true});
                    await expect(firstSub).toBeHidden();
                    await phone.getByRole('button',{name:'Show details for '+firstPlayer,exact:true}).tap();
                    await expect(firstSub).toBeChecked();
                    await phone.getByLabel('Substitute name (optional) for '+firstPlayer,{exact:true}).fill('Jamie phone');
                    await phone.getByRole('button',{name:'Show details for '+secondPlayer,exact:true}).tap();
                    await phone.getByRole('checkbox',{name:'Sub playing tonight for '+secondPlayer,exact:true}).check();
                    await expect(phone.getByRole('button',{name:'Hide details for '+firstPlayer,exact:true})).toBeDisabled();
                    await expect(phone.getByRole('button',{name:'Hide details for '+secondPlayer,exact:true})).toBeDisabled();
                    await phoneSection.selectOption('games');
                    await expect(phoneSection).toHaveValue('courts');
                    await expect(phone.getByRole('link',{name:'Manage Attendance',exact:true})).toBeVisible();
                    await expect(phone.getByRole('button',{name:'Refresh Attendance',exact:true})).toBeVisible();
                    await phone.getByRole('button',{name:'Refresh Attendance',exact:true}).tap();
                    await expect(phone.getByText('Attendance refreshed.',{exact:true})).toBeVisible();
                    await expect(phone.getByLabel('Substitute name (optional) for '+firstPlayer,{exact:true})).toHaveValue('Jamie phone');
                    await expect(phone.getByRole('button',{name:'Print Courts',exact:true})).toBeVisible();
                    await phone.screenshot({path:path.join(screenshots,'management-expanded-phone.png'),fullPage:true});
                    await phone.setViewportSize({width:430,height:900});
                    await expect(phone.getByLabel('Substitute name (optional) for '+firstPlayer,{exact:true})).toHaveValue('Jamie phone');
                    await expect(phone.getByRole('checkbox',{name:'Sub playing tonight for '+secondPlayer,exact:true})).toBeChecked();
                    await phone.screenshot({path:path.join(screenshots,'management-expanded-phone-430.png'),fullPage:true});
                    await phone.setViewportSize({width:1440,height:900});
                    await expect(phone.getByRole('tab',{name:'Courts',exact:true,selected:true})).toBeVisible();
                    await expect(phone.getByLabel('Substitute name (optional) for '+firstPlayer,{exact:true})).toHaveValue('Jamie phone');
                    await phone.setViewportSize({width:390,height:900});
                    await expect(phoneSection).toHaveValue('courts');
                    await phone.getByRole('button',{name:'Save Substitute Changes',exact:true}).tap();
                    await expect(phone.getByText('Substitute changes saved.',{exact:true})).toBeVisible();
                    await phone.reload();
                    await phone.getByRole('button',{name:'Show details for '+firstPlayer,exact:true}).tap();
                    const phoneName=phone.getByLabel('Substitute name (optional) for '+firstPlayer,{exact:true});
                    await expect(phoneName).toHaveValue('Jamie phone');
                    await phoneName.fill('Jamie');
                    await phone.getByRole('button',{name:'Show details for '+secondPlayer,exact:true}).tap();
                    const secondSub=phone.getByRole('checkbox',{name:'Sub playing tonight for '+secondPlayer,exact:true});
                    await expect(secondSub).toBeChecked();
                    await secondSub.uncheck();
                    await phone.getByRole('button',{name:'Save Substitute Changes',exact:true}).tap();
                    await expect(phone.getByText('Substitute changes saved.',{exact:true})).toBeVisible();
                    await expect(phone.getByRole('button',{name:'Save Substitute Changes',exact:true})).toBeDisabled();
                    await phoneSection.selectOption('games');
                    await expect(phone.getByRole('heading',{name:'Weekly Games',exact:true})).toBeVisible();
                    await expect.poll(()=>phone.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
                } finally { await mobile.close(); }
                await page.reload();
                await page.getByRole('tab',{name:'Games',exact:true}).click();
                await choose('Print courts','Court 2');
                const popup = page.waitForEvent('popup');
                await button('Print Score Sheets').click();
                const printed = await popup;
                await expect(printed.locator('.sheet')).toHaveCount(1);
                await expect(printed.locator('tbody tr').filter({hasText:'Ladder Player 06 '+token+' (Sub: Jamie)'})).toHaveCount(10);
                await printed.close();
            }
            await choose('Show court','All courts');
            const previouslySaved = new Set();
            if (week === 1) {
                const scoreFor = (court,game,team) => page.getByLabel('Court '+court+' game '+game+' team '+team+' score',{exact:true});
                const enter = async (court,game) => {
                    await scoreFor(court,game,'A').fill('15');
                    await scoreFor(court,game,'B').fill('11');
                };
                const read = async () => (await context.request.get(origin+root+'/'+assignedWeek.id)).json();
                const scoreBatch = () => page.waitForResponse(r => r.request().method()==='PUT' && r.url().endsWith('/scores'));
                for (let game=2;game<=6;game++) await enter(1,game);
                await scoreFor(1,6,'B').clear();
                await button('Save Court 1 Scores').click();
                await expect(page.getByRole('alert')).toContainText('Court 1, game 6');
                assert.equal((await read()).games.filter(game=>game.firstScore!=null).length,0);
                const invalid = await context.request.put(origin+root+'/'+assignedWeek.id+'/scores',{headers:{Origin:origin},data:{
                    version:(await read()).week.version,scores:[{court:1,game:2,first:15,second:11},{court:1,game:6,first:15}]
                }});
                assert.equal(invalid.status(),400);
                assert.equal((await read()).games.filter(game=>game.firstScore!=null).length,0);
                await scoreFor(1,6,'B').fill('11');
                const firstBatch = scoreBatch();
                await button('Save Court 1 Scores').click();
                assert.ok((await firstBatch).ok());
                await expect(page.getByText('5 games saved.',{exact:true})).toBeVisible();
                assert.deepEqual((await read()).games.filter(game=>game.firstScore!=null).map(game=>game.number).sort((a,b)=>a-b),[2,3,4,5,6]);
                for (let game=2;game<=6;game++) previouslySaved.add('1:'+game);

                await enter(3,1);
                await page.getByRole('link',{name:'Ladder Workspace',exact:true}).click();
                const discard = page.getByRole('alertdialog');
                await expect(discard).toBeVisible();
                await discard.getByRole('button',{name:'Cancel',exact:true}).click();
                await expect(scoreFor(3,1,'B')).toHaveValue('11');
                const before = await read();
                assert.ok((await context.request.put(origin+root+'/'+assignedWeek.id+'/games/4/10',{headers:{Origin:origin},data:{
                    version:before.week.version, first:15, second:11
                }})).ok());
                const stale = scoreBatch();
                await button('Save All Courts (1 game)').click();
                assert.equal((await stale).status(),409);
                await expect(scoreFor(3,1,'B')).toHaveValue('11');
                let actual = await read();
                assert.equal(actual.games.find(game=>game.court===3 && game.number===1).firstScore,null);
                assert.equal(actual.games.find(game=>game.court===4 && game.number===10).firstScore,15);
                previouslySaved.add('4:10');
                await button('Reload Week').click();
                await expect(button('Reload Week')).toBeEnabled();
                await choose('Show court','Court 3 · 0 of 10 scored');
                await enter(3,1);
                await choose('Show court','Court 2 · 0 of 10 scored');
                await enter(2,1);
                const scoreUrl = '**'+root+'/*/scores';
                await page.route(scoreUrl,route=>route.abort('failed'));
                await button('Save All Courts (2 games)').click();
                await expect(page.getByText('Save failed',{exact:true})).toBeVisible();
                await page.unroute(scoreUrl);
                const all = scoreBatch();
                await button('Save All Courts (2 games)').click();
                assert.ok((await all).ok());
                await expect(page.getByText('2 games saved.',{exact:true})).toBeVisible();
                actual = await read();
                assert.equal(actual.games.filter(game=>game.firstScore!=null).length,8);
                assert.equal(actual.week.finalizedUtc,null);
                previouslySaved.add('2:1');
                previouslySaved.add('3:1');
                await page.reload();
                await expect(page.getByRole('tab',{name:'Games',exact:true}), 'Management after score reload: '+page.url()).toBeVisible().catch(async error=>{ console.error((await page.locator('app-ladder').innerText().catch(()=>'' )).slice(0,1500)); throw error; });
                await page.getByRole('tab',{name:'Games',exact:true}).click();
                await choose('Show court','All courts');
                await expect(scoreFor(3,1,'B')).toHaveValue('11');
            } else {
                for (let game=1;game<=10;game++) {
                    const key = 'Court 1 game '+game;
                    await page.getByLabel(key+' team A score',{exact:true}).fill('15');
                    await page.getByLabel(key+' team B score',{exact:true}).fill('11');
                    previouslySaved.add('1:'+game);
                }
                const courtBatch = page.waitForResponse(r => r.request().method()==='PUT' && r.url().endsWith('/scores'));
                await button('Save Court 1 Scores').click();
                assert.ok((await courtBatch).ok());
                await expect(page.getByText('10 games saved.',{exact:true})).toBeVisible();
            }
            for (let court=1; court<=4; court++) for (let game=1; game<=10; game++) {
                if (previouslySaved.has(court+':'+game)) continue;
                const key = 'Court '+court+' game '+game;
                await page.getByLabel(key+' team A score',{exact:true}).fill('15');
                await page.getByLabel(key+' team B score',{exact:true}).fill('11');
                if (week===1 && court===1 && game===1) {
                    const scoreUrl = '**'+root+'/*/games/1/1';
                    await page.route(scoreUrl,route=>route.fulfill({status:409,json:{message:'Fixture rejected score'}}));
                    await button('Save court 1 game 1').click();
                    await expect(page.getByText('Save failed',{exact:true})).toBeVisible();
                    await page.unroute(scoreUrl);
                    await choose('Show court','Court 2 · 1 of 10 scored');
                    await choose('Show court','Court 1 · 5 of 10 scored');
                    await expect(page.getByLabel(key+' team B score',{exact:true})).toHaveValue('11');
                }
                const saved = page.waitForResponse(r => r.request().method()==='PUT' && r.url().endsWith('/games/'+court+'/'+game));
                if (game===1) await page.getByLabel(key+' team B score',{exact:true}).press('Enter');
                else await button('Save court '+court+' game '+game).click();
                assert.ok((await saved).ok());
                if (week===1 && court===1 && game===1) {
                    await expect(page.getByText('Scores in progress',{exact:true})).toBeVisible();
                    await choose('Print courts','Court 1');
                    await page.getByLabel('Include saved scores').check();
                    const popup = page.waitForEvent('popup');
                    await button('Print Score Sheets').click();
                    const printed = await popup;
                    await expect(printed.locator('.sheet')).toHaveCount(1);
                    await expect(printed.locator('.score-box').first()).toHaveText('15');
                    await expect(printed.locator('.score-box').last()).toHaveText('');
                    const pdf = await printed.pdf({path:path.join(screenshots,'partial-court.pdf'),preferCSSPageSize:true});
                    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
                    await printed.close();
                    await page.evaluate(()=>window.scrollTo(0,0));
                    await page.screenshot({path:path.join(screenshots,'partial-scores-desktop.png')});
                    await page.getByRole('tab',{name:'Courts',exact:true}).click();
                    await expect(button('Edit Court Assignments')).toHaveCount(0);
                    await expect(page.getByRole('checkbox',{name:/Sub playing tonight for/})).toHaveCount(0);
                    await page.getByRole('region',{name:'Court 1',exact:true}).getByRole('button',{name:'Enter Scores',exact:true}).click();
                    await expect(page.getByRole('button',{name:/^Save court /})).toHaveCount(10);
                    await choose('Show court','All courts');
                    await expect(page.getByRole('button',{name:/^Save court /})).toHaveCount(40);
                }
            }
            await page.getByRole('tab',{name:'Results',exact:true}).click();
            await expect(page.getByText('Ready for movement review',{exact:true})).toBeVisible();
            if (week===1) {
                await page.evaluate(()=>window.scrollTo(0,0));
                await page.screenshot({path:path.join(screenshots,'ready-for-movement-desktop.png')});
            }
            await expect(page.getByRole('table').first()).toContainText('Night Total');
            if (week===1) {
                await page.setViewportSize({width:390,height:850});
                await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
                await choose('Show court','Court 2');
                const mobileRow = page.locator('.mobile-results summary').first();
                await expect(mobileRow).toContainText('Current Season Total');
                await mobileRow.focus();
                await mobileRow.press('Enter');
                await expect(page.locator('.game-breakdown dd:visible')).toHaveCount(10);
                await expect(page.locator('.mobile-result-detail:visible')).toContainText('Pending Season Total');
                await page.emulateMedia({media:'print'});
                await expect(button('Print Results')).toBeHidden();
                await expect(page.getByRole('table').first()).toBeVisible();
                await page.emulateMedia({media:'screen'});
                await page.setViewportSize({width:1366,height:900});
            }
            await button('Preview Movement').click();
            await expect(page.getByRole('region',{name:'Movement for Court 4'})).toBeVisible();
            await expect(page.getByText(/used as tiebreaker/).first()).toBeVisible();
            await expect(page.getByRole('spinbutton',{name:/Tie rank/})).toHaveCount(0);
            await button('Finalize Week').click();
            await page.getByRole('alertdialog').getByRole('button',{name:'Finalize Week',exact:true}).click();
            await expect(page.getByText('Week finalized.')).toBeVisible();
            if (week===1) await page.screenshot({path:path.join(screenshots,'finalized-week-desktop.png')});
            if (week===1) {
                await button('Publish Next Week').click();
                await expect(page.getByText('Next week’s courts are ready.')).toBeVisible();
                await button('Open Next Week').click();
                await expect(page.getByRole('heading',{name:'Week 2',exact:true})).toBeVisible();
                const weeks = await (await context.request.get(origin+root)).json();
                const first = await (await context.request.get(origin+root+'/'+weeks[1].id)).json();
                const second = await (await context.request.get(origin+root+'/'+weeks[0].id)).json();
                for (const slot of first.slots) {
                    const moved = second.slots.find(row=>row.playerId===slot.playerId);
                    assert.equal(moved.court,slot.nextCourt);
                    assert.equal(moved.playingPlayerId,slot.playerId);
                }
                assert.equal(first.slots.find(s=>s.subPlaying).nextCourt,2);
                const standings = await (await context.request.get(origin+root+'/standings')).json();
                const sub = standings.find(row=>row.playerId===first.slots.find(slot=>slot.subPlaying).playerId);
                assert.ok(sub.history[0].adjustedPoints>0);
                assert.equal(sub.total,0);
                await choose('League week','Week 1 · '+localDate+' · Finalized');
                await expect(button('View Next Week')).toBeVisible();
                await page.evaluate(()=>window.scrollTo(0,0));
                await page.screenshot({path:path.join(screenshots,'finalized-with-next-week.png')});
                await button('View Next Week').click();
                await expect(page.getByRole('heading',{name:'Week 2',exact:true})).toBeVisible();
                await restart();
                await page.reload();
                await expect(page.getByRole('heading',{name:'Week 2',exact:true})).toBeVisible();
            }
        }
        await page.getByRole('tab',{name:'Results',exact:true}).click();
        await choose('League week','Week 1 · '+localDate+' · Finalized');
        await expect(page.getByRole('heading',{name:'Week 1',exact:true})).toBeVisible();
        await expect(page.locator('.court-table')).toHaveCount(4);
        const firstResults = await (await context.request.get(origin+root+'/'+assignedWeek.id)).json();
        const promoted = firstResults.slots.find(slot=>slot.nextCourt<slot.court);
        const promotedPlayer = firstResults.players.find(player=>player.id===promoted.playerId);
        const promotedName = promotedPlayer.firstName+' '+promotedPlayer.lastName;
        const resultCourt = page.getByRole('region',{name:'Results for court '+promoted.court,exact:true});
        await expect(resultCourt.getByRole('columnheader',{name:'G10',exact:true})).toBeVisible();
        await expect(resultCourt.locator('tr.move-up').filter({hasText:promotedName})).toBeVisible();
        const band = await page.locator('.court-table h3').first().evaluate(element=>getComputedStyle(element).backgroundColor);
        assert.notEqual(band,'rgba(0, 0, 0, 0)');
        await page.emulateMedia({media:'print'});
        await expect(resultCourt.getByRole('columnheader',{name:'Sub %',exact:true})).toBeVisible();
        await page.emulateMedia({media:'screen'});
        await page.getByRole('tab',{name:'Standings',exact:true}).click();
        await expect(page.locator('.court-table tbody tr')).toHaveCount(24);
        await expect(page.getByRole('region',{name:'Current court '+promoted.nextCourt,exact:true})
            .getByRole('link',{name:promotedName,exact:true})).toBeVisible();
        await expect(page.getByText('Current assignments · Week 2',{exact:true})).toBeVisible();
        const savedRoster = await page.locator('.court-table tbody th a').allTextContents();
        await choose('Standings view','Season Statistics');
        await choose('Sort by','Latest night score');
        await expect(page.getByLabel('Season statistics',{exact:true})).toBeVisible();
        await choose('Standings view','Current Court Rosters');
        assert.deepEqual(await page.locator('.current-roster a').allTextContents(),savedRoster);
        await page.emulateMedia({media:'print'});
        await expect(page.locator('.current-roster a')).toHaveCount(24);
        await expect(button('Print Current Courts')).toBeHidden();
        await page.emulateMedia({media:'screen'});
        for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
            await page.setViewportSize({width,height:900});
            await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await page.screenshot({path:path.join(screenshots,'standings-'+theme+'.png'),fullPage:true});
        }
        await page.setViewportSize({width:1366,height:900});
        await page.getByRole('link',{name:'Ladder Player 00 '+token,exact:true}).click();
        await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);
        await page.getByRole('tab',{name:'Results',exact:true}).click();
        await button('Correct Finalized Score').click();
        const panel = page.getByRole('region',{name:'Finalized ladder score corrections'});
        await panel.locator('select').first().selectOption({label:'Week 1 · '+localDate});
        await panel.locator('select').nth(1).selectOption({label:'Court 1 · Game 1 · 15–11'});
        await panel.getByLabel('Team A').fill('9');
        await panel.getByLabel('Team B').fill('15');
        await panel.getByLabel('Reason').fill('Fixture corrected recorded scores');
        await page.getByRole('tab',{name:'Courts',exact:true}).click();
        await expect(page.getByRole('tab',{name:'Corrections',selected:true})).toBeVisible();
        await expect(panel.getByLabel('Reason')).toHaveValue('Fixture corrected recorded scores');
        await panel.getByRole('button',{name:'Preview changes'}).click();
        await expect(panel.getByText(/Week 2 ·/).filter({visible:true}).last()).toBeVisible();
        await panel.getByRole('button',{name:'Confirm score correction'}).click();
        await expect(panel.getByRole('status')).toHaveText('Correction saved.');
        const lockedSetup = await context.newPage();
        await lockedSetup.goto(origin+'/league-management?leagueId='+id);
        await lockedSetup.getByRole('tab',{name:'League Setup',exact:true}).click();
        await expect(lockedSetup.getByRole('region',{name:'Ladder Rules',exact:true})).toHaveCount(0);
        await lockedSetup.getByRole('button',{name:'Configure Ladder Rules in League Settings'}).click();
        const rules = lockedSetup.getByRole('region',{name:'Ladder Rules',exact:true});
        await expect(rules.getByLabel('Rally scoring target')).toHaveValue('15');
        await expect(rules.getByLabel('Number of courts')).toBeEnabled();
        await lockedSetup.setViewportSize({width:768,height:900});
        await expect.poll(()=>lockedSetup.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
        await lockedSetup.screenshot({path:path.join(screenshots,'midseason-rules-tablet.png')});
        await lockedSetup.getByRole('tab',{name:'League Setup',exact:true}).click();
        await expect(lockedSetup.getByRole('region',{name:'Finalized ladder score corrections'})).toHaveCount(0);
        await lockedSetup.getByRole('tab',{name:'Manage Schedule',exact:true}).click();
        await expect(lockedSetup.getByRole('tab',{name:'Schedule',exact:false})).toHaveAttribute('aria-selected','true');
        await lockedSetup.close();
        const member = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
        const memberEmail = 'ladder-member-'+token+'@example.invalid';
        assert.equal((await member.request.post(origin+'/api/login/register',{headers:{Origin:origin},data:{
            email:memberEmail,password,firstName:'Ladder',lastName:'Member'
        }})).status(),200);
        sql("INSERT INTO dbo.UsersPlayer (UserId,PlayerId) SELECT UserId,"+firstPlayer.id+
            " FROM dbo.[User] WHERE Email='"+memberEmail+"';");
        const home = await member.newPage();
        await home.goto(origin+'/?leagueId='+id);
        await expect(home.getByRole('heading',{name:/Your Court/})).toBeVisible();
        await expect(home.getByRole('link',{name:'View Season Schedule'})).toBeVisible();
        await expect(home.getByText(/Latest Night .* Season Total/)).toBeVisible();
        await expect(home.getByRole('heading',{name:'Latest Court Movement'})).toBeVisible();
        await expect(home.locator('.current-standing-table')).toHaveCount(4);
        await expect(home.locator('.current-standing-table tbody tr')).toHaveCount(24);
        await expect(home.getByRole('columnheader',{name:'G10',exact:true})).toHaveCount(0);
        await expect(home.getByText('Unentered scores',{exact:true})).toHaveCount(0);
        await expect(home.getByRole('link',{name:'Ladder Management',exact:true})).toHaveCount(0);
        await home.getByRole('link',{name:'View Latest Results'}).click();
        await expect(home.getByRole('heading',{name:'Finalized Weekly Results'})).toBeVisible();
        await expect(home.getByRole('columnheader',{name:'G10',exact:true}).first()).toBeVisible();
        await expect(home.getByRole('button',{name:'Correct Finalized Score'})).toHaveCount(0);
        await home.goto(origin+'/?leagueId='+id);
        for (const [theme,width] of [['classic',1366],['soft-light',1024],['navy',768],['charcoal',390]]) {
            await home.setViewportSize({width,height:900});
            await expect(home.getByRole('heading',{name:/Your Court/})).toBeVisible();
            await home.evaluate(value=>document.documentElement.dataset.theme=value,theme);
            await expect.poll(()=>home.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await home.screenshot({path:path.join(screenshots,'player-home-'+theme+'.png'),fullPage:true});
        }
        await home.getByRole('link',{name:'View Season Schedule'}).click();
        await expect(home.getByRole('heading',{name:'Season Schedule'})).toBeVisible();
        await expect(home.getByRole('link',{name:'Manage League Schedule'})).toHaveCount(0);
        await home.goto(origin+'/?leagueId='+id);
        await expect(home.getByRole('heading',{name:/King\/Queen/})).toHaveCount(0);
        await home.getByRole('link',{name:'View My Movement History'}).click();
        await expect(home.getByRole('table').getByRole('row')).toHaveCount(3);
        await home.goto(origin+'/ladder/'+id);
        await expect(home).toHaveURL(origin+'/ladder/'+id+'/play');
        await home.goto(origin+'/ladder/'+id+'/wizard');
        await expect(home).toHaveURL(origin+'/ladder/'+id+'/play');
        const guest = await browser.newContext({ignoreHTTPSErrors:true});
        assert.equal((await guest.request.get(origin+root+'/standings')).status(),401);
        await guest.close();
        const manager = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1366,height:900}});
        const managerEmail = 'ladder-manager-'+token+'@example.invalid';
        assert.equal((await manager.request.post(origin+'/api/login/register',{headers:{Origin:origin},data:{
            email:managerEmail,password,firstName:'Ladder',lastName:'Manager'
        }})).status(),200);
        assert.equal((await manager.request.get(origin+root+'/standings')).status(),404);
        sql("UPDATE dbo.[User] SET UserRoleId=2 WHERE Email='"+managerEmail+"';");
        assert.equal((await manager.request.post(origin+'/api/login/login',{headers:{Origin:origin},data:{email:managerEmail,password}})).status(),200);
        const managerPage = await manager.newPage();
        await managerPage.goto(origin+'/ladder/'+id+'/wizard');
        await expect(managerPage).toHaveURL(origin+'/ladder/'+id+'/play');
        assert.equal((await manager.request.put(origin+root+'/setup',{headers:{Origin:origin},data:{rules:{courts:4}}})).status(),403);
        sql("INSERT INTO dbo.UserLeague (UserId,LeagueTypeId) SELECT UserId,"+id+
            " FROM dbo.[User] WHERE Email='"+managerEmail+"';");
        await managerPage.goto(origin+'/?leagueId='+id);
        await expect(managerPage.locator('.current-standing-table')).toHaveCount(4);
        await expect(managerPage.getByRole('heading',{name:/Your Court/})).toHaveCount(0);
        await expect(managerPage.getByRole('link',{name:'Ladder Workspace',exact:true})).toBeVisible();
        await expect(managerPage.getByRole('link',{name:'Ladder Management',exact:true})).toBeVisible();
        await managerPage.getByRole('link',{name:'Ladder Workspace',exact:true}).click();
        await expect(managerPage.locator('.wizard-layout')).toBeVisible();
        await managerPage.goto(origin+'/ladder/'+id);
        await expect(managerPage.getByRole('tab',{name:'Games',exact:true})).toBeVisible();
        await manager.close();
        await expect(home.getByRole('link',{name:'Ladder Workspace',exact:true})).toHaveCount(0);
        await expect(home.locator('.wizard-layout')).toHaveCount(0);
        assert.equal((await member.request.put(origin+root+'/'+assignedWeek.id+'/scores',{headers:{Origin:origin},data:{
            version:'00000000-0000-0000-0000-000000000000',scores:[{court:1,game:1,first:15,second:11}]
        }})).status(),403);
        assert.equal((await member.request.put(origin+root+'/'+assignedWeek.id+'/substitutes',{headers:{Origin:origin},data:{
            version:'00000000-0000-0000-0000-000000000000',slots:[]
        }})).status(),403);
        assert.equal((await member.request.put(origin+root+'/setup',{headers:{Origin:origin},data:{courts:4}})).status(),403);
        assert.equal((await context.request.put(origin+'/api/ScrambleData/UpdateLeagueFormat/'+id,
            {headers:{Origin:origin},data:{format:0}})).status(),409);
        console.log('Ladder browser passed: creation, setup, attendance, four courts, 80 scored games, two finalized weeks, restart, correction and player Home.');
        console.log('Dashboard screenshots: '+screenshots);
    } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1;});
