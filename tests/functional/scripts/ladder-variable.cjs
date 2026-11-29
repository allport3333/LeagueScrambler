const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium, expect } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async origin => {
    const browser=await chromium.launch({channel:'chrome'});
    const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1440,height:900}});
    const page=await context.newPage();
    const token=randomUUID().slice(0,8);
    const email='multicourt-'+token+'@example.invalid';
    const password=randomUUID()+'Aa1!';
    const request=(method,path,data)=>context.request[method](origin+path,{headers:{Origin:origin},data});
    const post=(path,data)=>request('post',path,data);
    const put=(path,data)=>request('put',path,data);
    const get=path=>request('get',path);
    const btn=name=>page.getByRole('button',{name,exact:true});
    async function json(pending,status=200) {
        const response=await pending;
        assert.equal(response.status(),status,await response.text());
        return await response.json();
    }
    async function saveRules(root,rules,applyPrepared=false) {
        const impact=await json(post(root+'/setup/preview',{rules,applyPrepared}));
        assert.equal((await put(root+'/setup',{rules,applyPrepared,revision:impact.revision})).status(),204);
        return impact;
    }
    const date=week=>new Date(Date.UTC(2027,1,1+7*(week-1))).toISOString().slice(0,10);
    async function league(size,number) {
        const title='Variable ladder '+number+' '+token;
        const {id}=await json(post('/api/ScrambleData/AddNewLeague/'+encodeURIComponent(title)+'?format=3',[]));
        const players=[];
        for(let i=0;i<size;i++) {
            players.push((await json(post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(title),{
                firstName:'Rotation Player '+i,lastName:token,gender:'Female',isMale:false
            }))).id);
        }
        const schedule='/api/ScheduleManagement/'+id;
        const {revision}=await json(get(schedule));
        await json(post(schedule,{revision,mode:'append',entries:[1,2,3,4,5].map(week=>({
            kind:'event',weekNumber:week,date:date(week),eventType:'Ladder',description:'Ladder night'
        }))}));
        return {id,root:'/api/leagues/'+id+'/ladder',players};
    }
    const roster=(players,size)=>players.map((playerId,index)=>({
        playerId,playingPlayerId:playerId,court:Math.floor(index/size)+1,seat:index%size+1
    }));
    async function assign(url,slots,confirmAttendance=true) {
        const saved=await json(get(url));
        return json(put(url+'/assignments',{version:saved.week.version,slots,confirmAttendance}));
    }
    async function generate(url) {
        const saved=await json(get(url));
        return json(post(url+'/games',{version:saved.week.version}));
    }
    async function enterFirstScore(first,second) {
        const stage=page.locator('.wizard-stage');
        for (const title of ['Review and Print Matchups','Enter Scores']) {
            if (await stage.locator('#ladder-step-heading').textContent() !== title)
                await stage.getByRole('button',{name:'Continue',exact:true}).click();
            await expect(stage.locator('#ladder-step-heading')).toHaveText(title);
        }
        await page.getByLabel('Court 1 game 1 team A score',{exact:true}).fill(String(first));
        const teamB=page.getByLabel('Court 1 game 1 team B score',{exact:true});
        await teamB.fill(String(second));
        const saved=page.waitForResponse(response=>response.request().method()==='PUT' && response.url().endsWith('/games/1/1'));
        await teamB.press('Enter');
        assert.ok((await saved).ok());
    }
    async function scoreAndFinalize(url) {
        let saved=await json(get(url));
        const rows=saved.games.map(g=>({court:g.court,game:g.number,first:saved.rules.target,second:saved.rules.target-saved.rules.margin}));
        await json(put(url+'/scores',{version:saved.week.version,scores:rows}));
        saved=await json(get(url));
        const totals=saved.results.flatMap(c=>c.results);
        assert.equal(totals.length,saved.rules.courts*saved.rules.playersPerCourt);
        assert.equal(totals.reduce((sum,row)=>sum+row.rawPoints,0),
            saved.games.length*saved.rules.playersPerCourt/2*(2*saved.rules.target-saved.rules.margin));
        const preview=await json(post(url+'/movement',{version:saved.week.version}));
        for(let court=1;court<=saved.rules.courts;court++)
            assert.equal(preview.moves.filter(move=>move.to===court).length,saved.rules.playersPerCourt);
        await json(post(url+'/finalize',{version:saved.week.version,confirmed:true,reviewedMoves:preview.moves}));
        return await json(get(url));
    }
    async function next(url,week,allowChange=false) {
        const saved=await json(get(url));
        await json(post(url+'/next',{version:saved.week.version,date:date(week),reassign:allowChange,reviewedRules:saved.nextRules}));
        const weeks=await json(get(url.slice(0,url.lastIndexOf('/'))));
        return weeks.find(candidate=>candidate.weekNumber===week);
    }
    try {
        await json(post('/api/login/register',{email,password,firstName:'Ladder',lastName:'Organizer'}));
        execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-Q',
            "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"';"]);
        await json(post('/api/login/login',{email,password}));
        const small=await league(8,'four');
        await page.goto(origin+'/league-management?leagueId='+small.id+'&view=settings');
        await page.getByLabel('Number of courts',{exact:true}).fill('2');
        await page.getByLabel('Players per court',{exact:true}).selectOption({label:'4 · Two versus two'});
        await page.getByLabel('Players moving each way per boundary').fill('1');
        await btn('Review Rule Changes').click();
        await expect(page.getByRole('region',{name:'Rule change impact'})).toContainText('6 total games');
        await btn('Save Ladder Rules').click();
        await expect(page.getByText('Ladder rules saved.',{exact:true})).toBeVisible();
        const smallFirst=await json(post(small.root,{date:date(1)}));
        const smallUrl=small.root+'/'+smallFirst.id;
        await assign(smallUrl,roster(small.players,4),false);
        await page.goto(origin+'/ladder/'+small.id+'/wizard?week='+smallFirst.id+'&step=3');
        await expect(page.getByRole('checkbox',{name:/Sub playing tonight for/})).toHaveCount(8);
        await btn('Confirm Attendance and Continue').click();
        await page.locator('.wizard-stage').getByRole('button',{name:'Generate Games',exact:true}).click();
        await expect(page.getByText('6 matchups are saved. Continue to review the full draw.')).toBeVisible();
        const smallDraw=await json(get(smallUrl));
        assert.equal(smallDraw.games.length,6);
        assert.ok(smallDraw.games.every(game=>game.teams.first.length===2 && game.teams.second.length===2));
        await enterFirstScore(15,14);
        await scoreAndFinalize(smallUrl);
        const smallSecond=await next(smallUrl,2);
        const smallSecondUrl=small.root+'/'+smallSecond.id;
        const originalNext=await json(get(smallSecondUrl));
        const moreCourts={...originalNext.rules,courts:3};
        const courtImpact=await saveRules(small.root,moreCourts,true);
        assert.equal(courtImpact.slotsToReplace,8);
        assert.equal(courtImpact.capacityChange,4);
        assert.equal((await json(get(smallSecondUrl))).slots.length,0);
        assert.equal((await json(get(small.root+'/roster'))).players.length,8);
        assert.equal((await json(get(smallUrl))).slots.length,8);

        const mixed=await league(16,'mixed');
        const six={courts:2,playersPerCourt:6,gamesPerCourt:10,target:15,margin:1,exchanges:2};
        const eight={courts:2,playersPerCourt:8,gamesPerCourt:12,target:17,margin:2,exchanges:1,
            restrictSubstitutes:false,allowDeductions:true,creditSubstitutePoints:false};
        assert.equal((await post(mixed.root+'/setup/preview',{rules:{...six,playersPerCourt:4,gamesPerCourt:4}})).status(),400);
        await saveRules(mixed.root,six);
        let prepared=await json(post(mixed.root,{date:date(1)}));
        const history=[];
        for(let week=1;week<=3;week++) {
            const url=mixed.root+'/'+prepared.id;
            await assign(url,roster(mixed.players.slice(0,12),6));
            await generate(url);
            const saved=await scoreAndFinalize(url);
            history.push([url,saved]);
            if(week<3) prepared=await next(url,week+1);
        }
        const last=history.at(-1)[0];
        await page.goto(origin+'/league-management?leagueId='+mixed.id+'&view=settings');
        await page.getByLabel('Players per court',{exact:true}).selectOption({label:'8 · Four versus four'});
        await page.getByLabel('Games per court',{exact:true}).selectOption({label:'12'});
        await page.getByLabel('Rally scoring target').fill('17');
        await page.getByLabel('Winning margin').fill('2');
        await page.getByLabel('Players moving each way per boundary').fill('1');
        await page.getByLabel('Keep substituted slots on their court').uncheck();
        await page.getByLabel('Allow nightly point deductions with a reason').check();
        await page.getByLabel('Credit substitute points to season totals').uncheck();
        await btn('Review Rule Changes').click();
        await expect(page.getByRole('region',{name:'Rule change impact'})).toContainText('4 additional playing positions required.');
        await btn('Save Ladder Rules').click();
        await expect(page.getByText('Ladder rules saved.',{exact:true})).toBeVisible();
        assert.equal((await post(last+'/next',{version:(await json(get(last))).week.version,date:date(4)})).status(),400);
        await page.goto(origin+'/ladder/'+mixed.id+'/wizard?week='+prepared.id+'&step=10');
        await btn('Prepare Week for Placement').click();
        await btn('Open Next Week').click();
        const week4=(await json(get(mixed.root)))[0];
        const url=mixed.root+'/'+week4.id;
        const empty=await json(get(url));
        assert.equal(empty.slots.length,0);
        for (const [key,value] of Object.entries(eight)) assert.equal(empty.rules[key],value,key);
        await btn('Assign Remaining Players').click();
        await btn('Save & Continue').click();
        await expect(page.getByRole('checkbox',{name:/Sub playing tonight for/})).toHaveCount(16);
        await btn('Confirm Attendance and Continue').click();
        await page.locator('.wizard-stage').getByRole('button',{name:'Generate Games',exact:true}).click();
        await expect(page.getByText('24 matchups are saved. Continue to review the full draw.')).toBeVisible();
        const preview=await json(post(mixed.root+'/setup/preview',{rules:{...eight,gamesPerCourt:35},applyPrepared:true}));
        assert.equal(preview.gamesToReplace,24);
        const stale=await json(post(mixed.root+'/setup/preview',{rules:{...eight,gamesPerCourt:35},applyPrepared:false}));
        assert.equal((await put(mixed.root+'/setup',{rules:{...eight,gamesPerCourt:35},applyPrepared:true,revision:preview.revision})).status(),204);
        assert.equal((await put(mixed.root+'/setup',{rules:{...eight,gamesPerCourt:35},applyPrepared:false,revision:stale.revision})).status(),409);
        const regenerated=await json(get(url));
        assert.equal(regenerated.slots.length,16);
        assert.equal(regenerated.games.length,0);
        assert.equal(regenerated.week.attendanceReviewedUtc,null);
        await assign(url,regenerated.slots);
        await generate(url);
        const full=await json(get(url));
        assert.equal(full.games.length,70);
        assert.ok(full.games.every(g=>g.teams.first.length===4 && g.teams.second.length===4));
        await page.goto(origin+'/ladder/'+mixed.id+'/wizard?week='+week4.id+'&step=5');
        await page.getByLabel('Print courts').selectOption({label:'Court 1'});
        const popup=page.waitForEvent('popup');
        await btn('Print Score Sheets').click();
        const printed=await popup;
        await expect(printed.locator('.sheet')).toHaveCount(4);
        await expect(printed.locator('tbody tr')).toHaveCount(35);
        const pdf=await printed.pdf({preferCSSPageSize:true});
        assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,4);
        await printed.close();
        await enterFirstScore(17,15);
        assert.equal((await post(mixed.root+'/setup/preview',{rules:eight,applyPrepared:true})).status(),409);
        await scoreAndFinalize(url);
        assert.equal((await post(mixed.root+'/setup/preview',{rules:eight,applyPrepared:true})).status(),400);
        for(const [historical,saved] of history) {
            const live=await json(get(historical));
            assert.deepEqual(live.rules,saved.rules);
            assert.deepEqual(live.games,saved.games);
            assert.deepEqual(live.slots,saved.slots);
            assert.deepEqual(live.results,saved.results);
        }
        await page.goto(origin+'/ladder/'+mixed.id+'/wizard?week='+week4.id+'&step=7');
        await page.getByLabel('Game columns').selectOption({label:'Games 25–35'});
        await expect(page.getByRole('columnheader',{name:'G35',exact:true}).first()).toBeVisible();
        await expect(page.getByRole('columnheader',{name:'G1',exact:true})).toHaveCount(0);
        await saveRules(mixed.root,eight);
        const fifth=await next(url,5);
        const shortUrl=mixed.root+'/'+fifth.id;
        const inherited=await json(get(shortUrl));
        assert.equal(inherited.slots.length,16);
        assert.equal(inherited.rules.gamesPerCourt,12);
        await assign(shortUrl,inherited.slots);
        await generate(shortUrl);
        await scoreAndFinalize(shortUrl);
        console.log('Variable Ladder Chrome passed four-player competition, three historical six-player weeks, eight-player transition, reviewed regeneration, 35-game paging and printing.');
    } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1});
