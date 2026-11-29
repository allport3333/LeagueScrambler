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
        await context.addInitScript(() => { window.print = () => { window.__ladderPrintRequested = true; }; });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        page.on('dialog',dialog => dialog.accept());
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
        const root = '/api/leagues/'+id+'/ladder';
        await page.goto(origin+'/ladder/'+id);
        await page.getByRole('link',{name:'Start Ladder Wizard'}).click();
        await expect(page).toHaveURL(new RegExp('/ladder/'+id+'/wizard(?:\\?|$)'));
        await stage('League Details');
        await button('Continue').click();
        await stage('Ladder Season Rules');
        await expect(page.getByLabel('Number of courts')).toHaveValue('4');
        await button('Save & Continue').click();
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
                firstName:'Wizard Player '+String(index).padStart(2,'0'),lastName:token,gender:'Female',isMale:false
            });
            assert.ok(response.ok(),await response.text());
        }
        await button('Refresh Registration').click();
        await expect(button('Continue')).toBeEnabled();
        await button('Continue').click();
        await stage('Choose First Date');
        await page.getByLabel('First league date').fill(date);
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
        await expect(page.getByText('Attendance is recorded for reference. Sign-in is optional for game generation.')).toBeVisible();
        if (await button('Unlock Sign In').isVisible()) await button('Unlock Sign In').click();
        await button('Sign in Wizard Player 00 '+token).click();
        await expect(page.getByText('1 signed in · 24 / 24 court positions saved.')).toBeVisible();
        await button('Edit Wizard Player 06 '+token).click();
        await page.getByLabel('Playing participant',{exact:true}).selectOption({label:'Wizard Player 24 '+token});
        await button('Save & Continue').click();
        await stage('Court Assignments');
        await expect(page.getByText(/Sub Wizard Player 24.*Stays on this court/)).toBeVisible();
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
            if (week===1) await button('Continue').click();
            await stage('Generate Games');
            await expect(button('Continue')).toBeDisabled();
            await stageButton('Generate Games').click();
            await expect(button('Continue')).toBeEnabled();
            await button('Continue').click();
            await stage('Review and Print Matchups');
            await expect(page.getByRole('spinbutton')).toHaveCount(0);
            await expect(page.getByRole('list',{name:/Court [0-9]+ matchups/})).toHaveCount(1);
            await expect(page.getByRole('list',{name:'Court 1 matchups'})).toBeVisible();
            await button('Print Matchups').click();
            assert.ok(await page.evaluate(()=>window.__ladderPrintRequested));
            if (week===1) {
                await page.emulateMedia({media:'print'});
                await expect(page.getByRole('list',{name:'Court 1 matchups'})).toBeVisible();
                await expect(page.locator('.wizard-sidebar')).toBeHidden();
                await page.emulateMedia({media:'screen'});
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
                        await page.getByRole('link',{name:'Ladder Wizard',exact:true}).click();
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
            await stage('Publish Next Week');
            if (week===1) {
                firstId = (await open(root))[0].id;
                await page.getByLabel('Next league date').fill(nextDate);
                await stageButton('Publish Next Week').click();
                await expect(page.getByText('Week 2 has been prepared and published for '+nextDate+'.')).toBeVisible();
                await button('Begin Week 2').click();
                await stage('Generate Games');
                await restart();
                await page.reload();
                await stage('Generate Games');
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
        console.log('Ladder wizard Chrome passed: zero roster, protected saves, 80 scores, two weeks, resume, historical review and isolation.');
        console.log('Wizard screenshots: '+screenshots);
    } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1;});
