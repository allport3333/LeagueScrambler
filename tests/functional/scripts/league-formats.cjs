const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium, expect } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel:'chrome'});
    let watchdog;
    let page;
    try {
        const context = await browser.newContext({viewport:{width:1920,height:900},ignoreHTTPSErrors:true,serviceWorkers:'block'});
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        page = await context.newPage();
        page.setDefaultTimeout(12000);
        page.setDefaultNavigationTimeout(30000);
        const token = randomUUID().slice(0,8);
        const email = 'formats-'+token+'@example.invalid';
        const password = randomUUID()+'Aa1!';
        const phase = (label) => {
            console.log('[league formats]', label);
            clearTimeout(watchdog);
            watchdog = setTimeout(() => {
                console.error('League format phase stalled:', label, page.url());
                void browser.close();
            }, 90000);
        };
        const post = (url,data) => context.request.post(origin+url,{headers:{Origin:origin},data});
        const put = (url,data) => context.request.put(origin+url,{headers:{Origin:origin},data});
        assert.equal((await post('/api/login/register',{email,password,firstName:'Format',lastName:'Fixture'})).status(),200);
        const sql = query => execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-Q',
            "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + query]);
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"';");
        assert.equal((await post('/api/login/login',{email,password})).status(),200);
        const button = name => page.getByRole('button',{name,exact:true});
        const tab = name => page.getByRole('tab',{name,exact:true});
        const pick = async (label, option, scope = page) => {
            await scope.getByRole('combobox',{name:label,exact:true}).click();
            await page.getByRole('option',{name:option,exact:true}).click();
        };
        async function save(path,action) {
            const [response] = await Promise.all([page.waitForResponse(response => response.request().method() !== 'GET' &&
                new URL(response.url()).pathname.toLowerCase().includes(path.toLowerCase())),action()]);
            assert.ok(response.ok(), await response.text());
            return response;
        }
        async function create(label, format) {
            phase('create '+label);
            const name = label+' '+token;
            await page.goto(origin+'/league-management?view=create');
            await page.getByLabel('Event Name',{exact:true}).fill(name);
            const picker = page.locator('select').filter({has:page.getByRole('option',{name:'Team Play Only',exact:true})});
            await expect(picker.locator('option:disabled')).toHaveText([/Casual League/]);
            await picker.selectOption({label});
            const response = await save('/addnewleague/',()=>button('Create League').click());
            const league = await response.json();
            assert.equal(league.format,format);
            return league;
        }
        const team = await create('Team Play Only',1);
        const kq = await create('King/Queen Only',2);
        assert.equal((await post('/api/ScrambleData/GenerateScramble/'+encodeURIComponent(team.leagueName),
            {kingQueenTeams:[]})).status(),409);
        assert.equal((await post('/api/Statistics/RecordMatchupScores',
            {leagueId:kq.id,team1Id:1,team2Id:2,date:'2026-11-27',games:[{team1Score:15,team2Score:10}]})).status(),409);
        await create('Team Play + King/Queen',0);
        await create('Individual Ladder League',3);
        await create('Rotating Pairs League',5);
        for (const league of [team,kq]) {
            phase('settings and responsive format controls for '+league.leagueName);
            await page.goto(origin+'/league-management?leagueId='+league.id);
            await tab('League Setup').click();
            await expect(page.getByText(league.format===1 ? 'Team Play Only' : 'King/Queen Only',{exact:false}).first()).toBeVisible();
            for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
                phase(league.leagueName+' at '+width+'px');
                const responsive=await browser.newContext({viewport:{width,height:850},ignoreHTTPSErrors:true,storageState:await context.storageState()});
                try {
                    await responsive.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
                    const view=await responsive.newPage();
                    await view.addInitScript(id=>localStorage.setItem('league-hub-appearance',id),theme);
                    await view.goto(origin+'/league-management?leagueId='+league.id+'&view=setup',{waitUntil:'domcontentloaded'});
                    await expect(view.getByRole('button',{name:'Save League Format',exact:true})).toBeVisible({timeout:20000});
                } finally {await responsive.close();}
            }
        }
        phase('format guards and configuration changes');
        await page.goto(origin+'/standings?leagueId='+team.id);
        await expect(page).toHaveURL(origin+'/?leagueId='+team.id);
        await page.goto(origin+'/team-scores?leagueId='+kq.id);
        await expect(page).toHaveURL(origin+'/?leagueId='+kq.id);
        await page.goto(origin+'/league-management?leagueId='+team.id);
        await tab('League Setup').click();
        const picker = page.locator('select').filter({has:page.getByRole('option',{name:'Team Play Only',exact:true})});
        await picker.selectOption({label:'Team Play + King/Queen'});
        await save('/updateleagueformat/',()=>button('Save League Format').click());
        await page.reload();
        await tab('League Setup').click();
        await expect(picker.locator('option:checked')).toHaveText('Team Play + King/Queen');
        await picker.selectOption({label:'Team Play Only'});
        await save('/updateleagueformat/',()=>button('Save League Format').click());
        await tab('League Setup').click();
        const division = page.locator('.division-setup-form');
        await division.locator('input[formControlName=code]').fill('FT');
        await division.locator('input[formControlName=name]').fill('Format Division');
        await division.locator('input[type=number]').fill('1');
        await save('/leaguedivision/add',()=>button('Add Division').click());
        async function addPlayer(league, firstName) {
            await page.goto(origin+'/league-management?leagueId='+league.id);
            await tab('Add Players').click();
            await button('Create New Player').click();
            const form = page.locator('.new-player-form');
            await form.getByPlaceholder('Player First Name').fill(firstName);
            await form.getByPlaceholder('Player Last Name').fill(token);
            await form.locator('mat-select').last().click();
            await page.getByRole('option',{name:'Male',exact:true}).click();
            const response = await save('/addplayer/',()=>form.getByRole('button',{name:'Submit'}).click());
            return (await response.json()).id;
        }
        phase('team and player registrations');
        const teamPlayer = await addPlayer(team,'Team Player A');
        await addPlayer(team,'Team Player B');
        const kqPlayer = await addPlayer(kq,'Format Player 0');
        for (let index=1; index<8; index++) {
            const reply = await post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(kq.leagueName),
                {firstName:'Format Player '+index,lastName:token,gender:index<4?'Male':'Female',isMale:index<4});
            assert.ok(reply.ok(),await reply.text());
        }
        await page.goto(origin+'/league-dashboard?leagueId='+team.id,{waitUntil:'domcontentloaded'});
        await page.getByRole('link',{name:'Teams & Scores'}).click();
        await tab('Team Management').click();
        for (const [name,player] of [['Format A','Team Player A'],['Format B','Team Player B']]) {
            await button('New Team').click();
            await page.getByLabel('Team name').fill(name);
            await pick('Division','Format Division',page.getByRole('dialog'));
            await button('Create Team').click();
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await button('Add League Players').click();
            await button('Add '+player+' '+token+' to '+name).click();
            await button('Close player browser').click();
            await expect(page.getByRole('link',{name:player+' '+token})).toBeVisible();
        }
        phase('regular league schedule and scoring');
        await page.goto(origin+'/league-management?leagueId='+team.id+'&view=schedule');
        await button('Create Schedule').click();
        const today = new Intl.DateTimeFormat('en-US',{month:'numeric',day:'numeric',year:'numeric'}).format(new Date());
        await page.locator('#schedule-first-game-date').fill(today);
        await page.locator('#schedule-first-game-date').press('Tab');
        await page.locator('#schedule-number-of-weeks').fill('1');
        await button('Generate Schedule Preview').click();
        await button('Save Schedule').click();
        await save('/schedulemanagement/',()=>page.getByRole('alertdialog').getByRole('button',{name:'Save Schedule',exact:true}).click());
        await page.getByRole('link',{name:'League Play Workspace',exact:true}).click();
        await expect(page.getByRole('heading',{name:'Step 1 · Select League Night'})).toBeVisible();
        await button('Save and Continue').click();
        await expect(page.getByRole('heading',{name:'Step 2 · Review Matchups'})).toBeVisible();
        await page.reload();
        await expect(page.getByRole('heading',{name:'Step 2 · Review Matchups'})).toBeVisible();
        await button('Save and Continue').click();
        await expect(page.getByRole('heading',{name:'Step 3 · Enter Scores'})).toBeVisible();
        const card = page.locator('.matchup-card').first();
        await expect(card).toContainText('Format A');
        await expect(card).toContainText('Format B');
        const scores = card.locator('input[type=number]');
        for (let index=0; index<await scores.count(); index++) await scores.nth(index).fill(index%2===0?'21':'16');
        await save('/recordnightmatchupscores',()=>card.getByRole('button',{name:'Save Matchup',exact:true}).click());
        await expect(page.getByRole('region',{name:'Saved Matchup Results'})).toBeVisible();
        await button('Save and Continue').click();
        await expect(page.getByRole('heading',{name:'Step 4 · Review Night Results'})).toBeVisible();
        await button('Save and Continue').click();
        await expect(page.getByRole('heading',{name:'Step 5 · Standings and Complete'})).toBeVisible();
        await button('Complete and View Standings').click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Complete Night',exact:true}).click();
        await expect(page).toHaveURL(/league-dashboard/);
        await page.getByRole('link',{name:'League Play Workspace',exact:true}).click();
        await expect(page.getByText('This league night is complete.')).toBeVisible();
        assert.equal((await put('/api/ScrambleData/UpdateLeagueFormat/'+team.id,{format:2})).status(),409);
        await page.goto(origin+'/league-dashboard?leagueId='+team.id);
        await expect(page.getByText('Format A',{exact:true}).first()).toBeVisible();
        await page.goto(origin+'/player-stats-tabs/'+teamPlayer+'?leagueId='+team.id+'&tab=kq');
        await expect(tab('League Team Stats')).toBeVisible();
        await expect(tab('King/Queen Stats')).toHaveCount(0);
        await page.locator('#leagueDropdown').click();
        const leagueSection = page.getByRole('group',{name:'Leagues',exact:true});
        if ((await leagueSection.locator('.event-category').getAttribute('aria-expanded')) !== 'true') {
            await leagueSection.locator('.event-category').click();
        }
        await leagueSection.getByRole('button',{name:kq.leagueName,exact:true}).click();
        await expect(page).toHaveURL(origin+'/?leagueId='+kq.id);
        phase('King Queen attendance, generation and scoring');
        await page.getByRole('link',{name:'Sign In Sheet',exact:true}).click();
        await button('Unlock Sign In').click();
        await expect(page.getByRole('region',{name:'Sign-in availability'})).toContainText('Manually Opened');
        await button('Sign In Everyone').click();
        await button('Confirm Sign In Everyone').click();
        await expect(page.getByText(/Format Player 0/).first()).toBeVisible();
        const attendanceDate=await page.getByLabel('Attendance date',{exact:true}).inputValue();
        await page.getByRole('link',{name:'King Queen Management',exact:true}).click();
        await expect(tab('Create Teams and Scores')).toHaveCount(0);
        await button('Choose Another Date').click();
        await page.locator('#management-night-date').fill(attendanceDate);
        await button('Start Night').click();
        await expect(page.locator('.management-night-status')).toHaveText('In Progress');
        await button('Fetch Signed In Players').click();
        await expect(page.locator('.selection-summary')).toContainText('8 selected');
        await page.getByLabel('Maximum Courts Available').fill('1');
        await page.getByText('Number of Teams',{exact:true}).first().click();
        await page.getByRole('combobox',{name:'Number of Teams'}).click();
        await page.getByRole('option',{name:'2',exact:true}).click();
        await button('Scramble Players').click();
        await expect(button('Save Scramble')).toBeEnabled();
        await save('/scrambles',()=>button('Save Scramble').click());
        await expect(button('Print Matchups')).toBeEnabled();
        assert.equal((await put('/api/ScrambleData/UpdateLeagueFormat/'+kq.id,{format:1})).status(),409);
        await button('View Night Scores').click();
        const rounds = page.locator('.desktop-round-input');
        await expect(rounds.first()).toBeVisible();
        for (let index=0; index<await rounds.count(); index++) await rounds.nth(index).fill(index%2===0?'15':'11');
        await save('/savekingqueenroundscores/',()=>button('Save Round Scores').filter({visible:true}).click());
        await page.reload();
        await button('View Night Scores').click();
        await expect(rounds.first()).toHaveValue(/^(15|11)$/);
        await page.goto(origin+'/standings?leagueId='+kq.id);
        await expect(page.getByText(/Format Player/).filter({visible:true}).first()).toBeVisible();
        await page.goto(origin+'/player-stats-tabs/'+kqPlayer+'?leagueId='+kq.id+'&tab=team');
        await expect(tab('King/Queen Stats')).toBeVisible();
        await expect(tab('League Team Stats')).toHaveCount(0);
        for (const [league,playerId] of [[team,teamPlayer],[kq,kqPlayer]]) {
            const member = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
            const memberEmail = 'format-player-'+league.id+'-'+token+'@example.invalid';
            const signup = await member.request.post(origin+'/api/login/register',{headers:{Origin:origin},
                data:{email:memberEmail,password,firstName:'Format',lastName:'Member'}});
            assert.equal(signup.status(),200);
            sql("INSERT INTO dbo.UsersPlayer (UserId,PlayerId) SELECT UserId,"+playerId+" FROM dbo.[User] WHERE Email='"+memberEmail+"';");
            const forbidden = await member.request.put(origin+'/api/ScrambleData/UpdateLeagueFormat/'+league.id,
                {headers:{Origin:origin},data:{format:0}});
            assert.equal(forbidden.status(),403);
            const home = await member.newPage();
            await home.goto(origin+'/?leagueId='+league.id);
            await expect(home.getByRole('heading',{name:league.id===team.id?'Your Team Standings':'Latest King/Queen Score'})).toBeVisible();
            await expect(home.getByRole('heading',{name:league.id===team.id?'Latest King/Queen Score':'Your Team Standings'})).toHaveCount(0);
            await member.close();
        }
        console.log('League format browser checks passed through traditional team scoring and King/Queen scoring and standings.');
    } catch (error) {
        if (page && !page.isClosed()) console.error('Failed route',page.url(),'Feedback:',
            await page.locator('[role=alert]:visible,mat-snack-bar-container:visible,.management-night-status:visible').allTextContents());
        throw error;
    } finally { clearTimeout(watchdog); await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1;});
