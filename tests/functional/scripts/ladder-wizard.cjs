const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async (origin,restart) => {
    const browser = await chromium.launch({channel:'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1440,height:900}});
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        page.on('dialog',dialog => dialog.accept());
        page.on('pageerror',error=>console.error('Browser error: '+error.message));
        page.on('response',response=>{ if (response.url().includes('/ladder') && response.status()>=500) console.error(response.status()+' '+response.url()); });
        const token = randomUUID().slice(0,8);
        const screenshots = fs.mkdtempSync(path.join(os.tmpdir(),'leaguehub-ladder-wizard-'));
        const email = 'wizard-'+token+'@example.invalid';
        const password = randomUUID()+'Aa1!';
        const post = (url,data) => context.request.post(origin+url,{headers:{Origin:origin},data});
        const open = async (url) => {
            const result = await context.request.get(origin+url);
            assert.ok(result.ok(),await result.text());
            return result.json();
        };
        const button = (name) => page.getByRole('button',{name,exact:true});
        const stageButton = (name) => page.locator('.wizard-stage').getByRole('button',{name,exact:true});
        const stage = async title => {
            await expect(page.locator('#ladder-step-heading')).toHaveText(title);
            await expect(page.getByRole('navigation',{name:'Ladder sections'})).toHaveCount(0);
        };
        const go = async (number,title) => {
            const sidebar = page.locator('app-wizard-steps ol');
            await sidebar.getByRole('button').nth(number-1).click();
            await stage(title);
        };
        const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
        const next = new Date(date+'T12:00:00Z');
        next.setUTCDate(next.getUTCDate()+7);
        const skippedDate = next.toISOString().slice(0,10);
        next.setUTCDate(next.getUTCDate()+7);
        const nextDate = next.toISOString().slice(0,10);
        assert.equal((await post('/api/login/register',{email,password,firstName:'Wizard',lastName:'Organizer'})).status(),200);
        execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-Q',
            "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"';"]);
        assert.equal((await post('/api/login/login',{email,password})).status(),200);
        await page.goto(origin+'/league-management?view=create');
        const name = 'Ladder Wizard '+token;
        await page.getByLabel('Event Name').fill(name);
        await page.getByLabel('Competition format').selectOption({label:'Individual Ladder League'});
        const created = page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/AddNewLeague/'));
        await button('Create League').click();
        const id = (await (await created).json()).id;
        await expect(page.getByRole('button',{name:'Save League Format',exact:true})).toBeVisible();
        const root = '/api/leagues/'+id+'/ladder';
        await page.goto(origin+'/league-management?leagueId='+id+'&view=schedule');
        await expect(page.locator('.route-content')).not.toHaveClass(/route-content-pending/,{timeout:48000});
        await expect(page.getByRole('tab',{name:'Manage Schedule'})).toHaveAttribute('aria-selected','true')
            .catch(async error => {console.error('Schedule deep link',page.url(),await page.getByRole('tab',{selected:true}).allTextContents()); throw error;});
        await button('Create Schedule').click();
        const schedule = page.locator('app-manage-schedule');
        await expect(schedule.getByRole('heading',{name:'Plan Ladder nights'})).toBeVisible();
        await schedule.getByLabel('First Ladder date').fill(date);
        await schedule.getByLabel('Number of calendar weeks').fill('10');
        await schedule.getByLabel('Excluded dates (YYYY-MM-DD)').fill(skippedDate);
        await button('Generate Ladder Schedule Preview').click();
        await button('Save Schedule').click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Save Schedule',exact:true}).click();
        await expect(page.getByRole('status').filter({hasText:'Schedule saved successfully.'})).toBeVisible();
        const calendar = await open('/api/ScheduleManagement/'+id);
        const savedDates = calendar.entries.filter(entry=>entry.eventType==='Ladder').map(entry=>entry.date).sort();
        assert.equal(calendar.entries.find(entry=>entry.date===skippedDate).eventType,'NoGames');
        assert.equal(savedDates.length,9);
        assert.deepEqual(savedDates.slice(0,2),[date,nextDate]);
        await page.goto(origin+'/ladder/'+id);
        await page.getByRole('link',{name:'Start Ladder Workspace'}).click();
        await expect(page).toHaveURL(new RegExp('/ladder/'+id+'/wizard(?:\\?|$)'));
        await stage('League Details');
        await button('Continue').click();
        await stage('Ladder Season Rules');
        await page.getByRole('link',{name:'Open Ladder Rules in League Settings'}).click();
        await expect(page.locator('app-ladder-setup input[name=courts]')).toHaveValue('4');
        await button('Review Rule Changes').click();
        await button('Save Ladder Rules').click();
        await expect(page.getByText('Ladder rules saved.',{exact:true})).toBeVisible();
        await page.goto(origin+'/ladder/'+id+'/wizard?step=2&setup=1');
        await stage('Ladder Season Rules');
        await button('Continue').click();
        await stage('Register Players');
        await expect(button('Continue')).toBeDisabled();
        await expect(page.getByText('0 registered · 24 playing positions.',{exact:false})).toBeVisible();
        await expect(page.getByRole('region',{name:'Court assignment editor'})).toHaveCount(0);
        await button('Create New Player').click();
        await page.getByLabel('First name').fill('Wizard Player 00');
        await page.getByLabel('Last name').fill(token);
        await button('Add Player').click();
        await expect(page.getByText('1 registered · 24 playing positions.',{exact:false})).toBeVisible();
        for (let index=1; index<=24; index++) {
            const response = await post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(name),{
                firstName:'Wizard Player '+String(index).padStart(2,'0')+(index===23?' Alexander Maximilian':''),lastName:token,gender:'Female',isMale:false
            });
            assert.ok(response.ok(),await response.text());
        }
        await button('Refresh Registration').click();
        await expect(button('Continue')).toBeEnabled();
        await button('Continue').click();
        await stage('Choose First Date');
        await expect(page.getByText(/First scheduled date/)).toBeVisible();
        await button('Save & Continue').click();
        await stage('Initial Court Placement');
        await button('Assign Remaining Players').click();
        await expect(page.getByText('24 of 24 positions filled',{exact:true})).toBeVisible();
        const assignmentWrite = new RegExp('/api/leagues/'+id+'/ladder/\\d+/assignments$');
        await page.route(assignmentWrite, route=>route.fulfill({status:409,json:{message:'Fixture rejected the save.'}}));
        await button('Save & Continue').click();
        await expect(page.getByRole('alert')).toHaveText('Fixture rejected the save.');
        await stage('Initial Court Placement');
        await page.unroute(assignmentWrite);
        await button('Save & Continue').click();
        await stage('Review Setup');
        await button('Begin Week 1').click();
        await stage('Attendance and Substitutes');
        await expect(page.getByRole('region',{name:'Court assignment editor'})).toHaveCount(0);
        await expect(page.getByText('Review each registered position and its substitutes. Sign-in is optional for game generation.')).toBeVisible();
        if (await button('Unlock Sign In').isVisible()) await button('Unlock Sign In').click();
        await button('Sign in Wizard Player 00 '+token).click();
        await expect(page.getByText('1 signed in · 24 / 24 positions saved.')).toBeVisible();
        const sub = page.getByRole('checkbox',{name:'Sub playing tonight for Wizard Player 06 '+token});
        await sub.check();
        await button('Confirm Attendance and Continue').click();
        await stage('Generate Games');
        await page.reload();
        await stage('Generate Games');
        await go(3,'Attendance and Substitutes');
        await expect(sub).toBeChecked();
        const substituteName = page.getByLabel('Substitute name (optional) for Wizard Player 06 '+token,{exact:true});
        await expect(substituteName).toHaveValue('');
        await substituteName.fill('Jamie');
        await expect(page.locator('app-wizard-steps ol button').nth(3)).toBeDisabled();
        for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
            await page.setViewportSize({width,height:900});
            await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            if (width<=790) await expect(page.getByRole('combobox',{name:'Weekly Ladder steps'})).toHaveValue('3');
            await page.evaluate(()=>window.scrollTo(0,0));
            await page.screenshot({path:path.join(screenshots,'courts-'+theme+'.png')});
        }
        await page.setViewportSize({width:1440,height:900});
        let firstId;
        for (let week=1; week<=2; week++) {
            await button('Confirm Attendance and Continue').click();
            await stage('Generate Games');
            await expect(button('Continue')).toBeDisabled();
            await stageButton('Generate Games').click();
            await expect(button('Continue')).toBeEnabled();
            await button('Continue').click();
            await stage('Review and Print Matchups');
            await expect(page.getByRole('spinbutton')).toHaveCount(0);
            await expect(page.getByRole('list',{name:/Court [0-9]+ matchups/})).toHaveCount(1);
            await expect(page.getByRole('list',{name:'Court 1 matchups'})).toBeVisible();
            if (week===1) {
                const popupPromise = page.waitForEvent('popup');
                await button('Print Score Sheets').click();
                const print = await popupPromise;
                await expect(print.locator('.sheet')).toHaveCount(4);
                await expect(print.locator('.score-box')).toHaveCount(80);
                await expect(print.locator('tbody').filter({hasText:'Wizard Player 06 '+token+' (Sub: Jamie)'})).toHaveCount(1);
                assert.ok((await print.locator('.score-box').allTextContents()).every(value=>value===''));
                await print.emulateMedia({media:'print'});
                const pdf = await print.pdf({path:path.join(screenshots,'four-courts.pdf'),preferCSSPageSize:true});
                const body = pdf.toString('latin1');
                assert.equal((body.match(/\/Type\s*\/Page\b/g)||[]).length,4);
                assert.match(body,/\/MediaBox\s*\[0 0 792 612\]/);
                await print.screenshot({path:path.join(screenshots,'score-sheets-preview.png'),fullPage:true});
                await print.close();
            }
            await button('Continue').click();
            await stage('Enter Scores');
            await expect(page.getByRole('list',{name:/Court [0-9]+ matchups/})).toHaveCount(1);
            for (let court=1; court<=4; court++) {
                await page.getByLabel('Show court').selectOption({label:'Court '+court+' · 0 of 10 scored'});
                for (let game=1; game<=10; game++) {
                    const key = 'Court '+court+' game '+game;
                    const teamA = page.getByLabel(key+' team A score',{exact:true});
                    const teamB = page.getByLabel(key+' team B score',{exact:true});
                    await teamA.fill('15');
                    if (week===1 && court===1 && game===9) {
                        await teamA.press('Tab');
                        await expect(teamB).toBeFocused();
                        const footer = await page.locator('.wizard-actions').boundingBox();
                        const input = await teamB.boundingBox();
                        assert.ok(input.y>=0 && input.y+input.height<=footer.y);
                    }
                    await teamB.fill('11');
                    if (week===1 && court===1 && game===9) {
                        await teamB.press('Tab');
                        await expect(button('Save court 1 game 9')).toBeFocused();
                    }
                    const viaContinue = (week===1 && court===1 && game===1) || (court===4 && game===10);
                    const save = page.waitForResponse(r=>r.request().method()==='PUT' &&
                        r.url().endsWith(viaContinue ? '/scores' : '/games/'+court+'/'+game));
                    await button(viaContinue ? 'Save & Continue' : 'Save court '+court+' game '+game).click();
                    assert.ok((await save).ok());
                    if (week===1 && court===1 && game===1) {
                        await expect(page.getByText('1 of 40 scores saved.',{exact:false})).toBeVisible();
                        await page.getByLabel('Court 1 game 2 team A score',{exact:true}).fill('13');
                        await button('Back').click();
                        const discard = page.getByRole('alertdialog');
                        await expect(discard).toBeVisible();
                        await discard.getByRole('button',{name:'Cancel'}).click();
                        await stage('Enter Scores');
                        await expect(page.getByLabel('Court 1 game 2 team A score',{exact:true})).toHaveValue('13');
                        await page.getByLabel('Court 1 game 2 team A score',{exact:true}).clear();
                        await page.getByRole('link',{name:'Return to Ladder Management'}).click();
                        await expect(page.getByText('Scores in progress',{exact:true})).toBeVisible();
                        await expect(page.getByRole('link',{name:'Resume Week 1'})).toBeVisible();
                        await page.getByRole('link',{name:'Ladder Workspace',exact:true}).click();
                        await stage('Enter Scores');
                        await page.reload();
                        await stage('Enter Scores');
                        await expect(page.getByLabel('Court 1 game 1 team A score',{exact:true})).toHaveValue('15');
                    }
                }
                if (court<4) {
                    await button('Continue to Next Unscored Game').click();
                    await expect(page.getByLabel('Court '+(court+1)+' game 1 team A score',{exact:true})).toBeFocused();
                }
            }
            await stage('Review Weekly Results');
            await expect(page.getByRole('table')).toHaveCount(4);
            await expect(page.locator('.court-table h3')).toHaveText(['Ladder Court 1','Ladder Court 2','Ladder Court 3','Ladder Court 4']);
            if (week===1) {
                await page.locator('.wizard-actions').scrollIntoViewIfNeeded();
                const finalRow = await page.locator('.desktop-results tbody tr').last().boundingBox();
                const footer = await page.locator('.wizard-actions').boundingBox();
                assert.ok(finalRow.y+finalRow.height<=footer.y);
                await page.emulateMedia({media:'print'});
                await expect(page.getByRole('table')).toHaveCount(4);
                await page.emulateMedia({media:'screen'});
                for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
                    await page.setViewportSize({width,height:900});
                    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
                    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
                }
                await expect(page.locator('.mobile-results summary:visible')).toHaveCount(24);
                await page.locator('.mobile-results summary:visible').last().click();
                await expect(page.locator('.game-breakdown dd:visible')).toHaveCount(10);
                await page.setViewportSize({width:1440,height:900});
            }
            await page.getByLabel('Show court').selectOption({label:'Court 2'});
            await expect(page.getByRole('table')).toHaveCount(1);
            await button('Back').click();
            await button('Review Weekly Results').click();
            await expect(page.getByRole('table')).toHaveCount(1);
            await page.getByLabel('Show court').selectOption({label:'All courts'});
            await expect(page.getByRole('table')).toHaveCount(4);
            await button('Continue').click();
            await stage('Preview Movement');
            await stageButton('Preview Movement').click();
            await expect(page.getByRole('region',{name:'Movement for Court 4'})).toBeVisible();
            await expect(page.getByRole('spinbutton',{name:/Tie rank/})).toHaveCount(0);
            await expect(stageButton('Finalize Week')).toHaveCount(0);
            await button('Continue').click();
            await stage('Finalize Week');
            await stageButton('Finalize Week').click();
            const confirmation = page.getByRole('alertdialog');
            await expect(confirmation).toContainText('40 / 40');
            if (week===1) {
                await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
                await stage('Finalize Week');
                const currentWeek = (await open(root))[0];
                assert.equal(currentWeek.finalizedUtc,null);
                await stageButton('Finalize Week').click();
                const finalWrite = '**'+root+'/*/finalize';
                await page.route(finalWrite,route=>route.fulfill({status:409,json:{message:'Fixture rejected finalization.'}}));
                await confirmation.getByRole('button',{name:'Finalize Week',exact:true}).click();
                await expect(page.getByRole('alert')).toHaveText('Fixture rejected finalization.');
                await stage('Finalize Week');
                await page.unroute(finalWrite);
                await go(8,'Preview Movement');
                await stageButton('Preview Movement').click();
                await button('Continue').click();
                await stageButton('Finalize Week').click();
            }
            await confirmation.getByRole('button',{name:'Finalize Week',exact:true}).click();
            await stage('Publish Next Week');
            if (week===1) {
                firstId = (await open(root))[0].id;
                await expect(page.getByText('Next scheduled week',{exact:true})).toBeVisible();
                await stageButton('Publish Next Week').click();
                await expect(page.getByRole('heading',{name:'Week 2 published'})).toBeVisible();
                await button('Open Next Week').click();
                await stage('Attendance and Substitutes');
                await restart();
                await page.reload();
                await stage('Attendance and Substitutes');
                const schedule = await open('/api/ScheduleManagement/'+id);
                const canceled = schedule.entries.filter(entry=>entry.date>nextDate).map(entry=>({...entry,eventType:'NoGames',description:'Canceled test night'}));
                assert.ok((await post('/api/ScheduleManagement/'+id,{revision:schedule.revision,mode:'edit',entries:canceled})).ok());
                const entries = (await open(root+'/calendar')).entries;
                assert.equal(entries.filter(entry=>entry.status==='Canceled').length,7);
                assert.equal(entries.find(entry=>entry.status==='Skipped').date,skippedDate);
                assert.equal(entries.find(entry=>entry.date===nextDate).weekNumber,2);
            } else {
                await expect(page.getByText(/No upcoming league date is configured/)).toBeVisible();
                await expect(stageButton('Publish Next Week')).toHaveCount(0);
                await expect(page.getByRole('link',{name:'Manage League Schedule'})).toHaveAttribute('href',/view=schedule/);
            }
        }
        await go(1,'Select or Prepare Week');
        await page.getByLabel('League week',{exact:true}).selectOption({label:'Week 1 · '+date+' · Finalized'});
        await stage('Publish Next Week');
        await go(7,'Review Weekly Results');
        await button('Correct Finalized Score').click();
        await expect(page.getByRole('region',{name:'Finalized ladder score corrections'})).toBeVisible();
        const weeks = await open(root);
        assert.equal(weeks.length,2);
        for (const week of weeks) {
            const detail = await open(root+'/'+week.id);
            assert.ok(detail.week.finalizedUtc);
            assert.equal(detail.slots.length,24);
            assert.equal(new Set(detail.slots.map(slot=>slot.playerId)).size,24);
            assert.equal(detail.games.length,40);
        }
        const other = await post('/api/ScrambleData/AddNewLeague/'+encodeURIComponent('Other Ladder '+token)+'?format=3',[]);
        const otherId = (await other.json()).id;
        await page.goto(origin+'/ladder/'+otherId+'/wizard');
        await stage('League Details');
        await page.goto(origin+'/ladder/'+id+'/wizard?week='+firstId+'&step=5');
        await stage('Review and Print Matchups');
        await expect(page.getByRole('list',{name:/Court [0-9]+ matchups/})).toHaveCount(1);
        await page.getByLabel('Show court').selectOption({label:'All courts'});
        await expect(page.getByRole('list',{name:/Court [0-9]+ matchups/})).toHaveCount(4);
        assert.equal((await open(root+'/'+firstId)).games.length,40);
        await page.getByLabel('Print courts').selectOption({label:'Court 4'});
        await page.getByLabel('Include saved scores').check();
        await page.getByLabel('Include player tally').check();
        const popup = page.waitForEvent('popup');
        await button('Print Score Sheets').click();
        const historicalPrint = await popup;
        await expect(historicalPrint.locator('.sheet')).toHaveCount(2);
        await expect(historicalPrint.locator('.score-box').first()).toHaveText('15');
        await expect(historicalPrint.locator('.tally tbody tr')).toHaveCount(6);
        const historicalPdf = await historicalPrint.pdf({path:path.join(screenshots,'historical-court-with-tally.pdf'),preferCSSPageSize:true});
        assert.equal((historicalPdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,2);
        await historicalPrint.close();
        console.log('Ladder wizard Chrome passed: zero roster, protected saves, 80 scores, two weeks, resume, historical review and isolation.');
        console.log('Wizard screenshots: '+screenshots);
    } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1;});
