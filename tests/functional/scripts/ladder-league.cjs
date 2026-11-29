const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { request, chromium, expect } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

const sql = query => execFileSync('sqlcmd.exe', ['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-h','-1','-W','-Q',
    "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; SET NOCOUNT ON; " + query],
    { encoding:'utf8' }).trim();

withPickupTestHost(async (origin, restart) => {
    const admin = await request.newContext({baseURL:origin,ignoreHTTPSErrors:true,extraHTTPHeaders:{Origin:origin}});
    const visitor = await request.newContext({baseURL:origin,ignoreHTTPSErrors:true,extraHTTPHeaders:{Origin:origin}});
    const token = randomUUID().slice(0,8);
    const name = 'Ladder scoring fixture ' + token;
    const email = 'ladder-admin-' + token + '@example.invalid';
    const password = randomUUID()+'Aa1!';
    const date = index => new Date(Date.UTC(2027,0,4 + 7*index)).toISOString().slice(0,10);
    async function json(response, status = 200) {
        assert.equal(response.status(), status, await response.text());
        return response.json();
    }
    try {
        await json(await admin.post('/api/login/register', {data:{
            email, password, firstName:'Ladder', lastName:token
        }}));
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email=N'" + email + "';");
        const {id: league} = await json(await admin.post('/api/ScrambleData/AddNewLeague/'+name+'?format=3',{data:[]}));
        const ids = [];
        for (let index = 0; index < 24; index++) {
            const player = await json(await admin.post('/api/ScrambleData/AddPlayer/'+name,{data:{
                firstName:'Player '+index, lastName:token, gender:'Female', isMale:false
            }}));
            ids.push(player.id);
        }
        const other = await json(await admin.post('/api/ScrambleData/AddNewLeague/'+'Ladder substitute roster '+token,{data:[]}));
        const {id: substitute} = await json(await admin.post('/api/ScrambleData/AddPlayer/'+'Ladder substitute roster '+token,{data:{
            firstName:'Substitute', lastName:token, gender:'Female', isMale:false
        }}));
        const root = '/api/leagues/'+league+'/ladder';
        const schedule = '/api/ScheduleManagement/'+league;
        const context = await json(await admin.get(schedule));
        const weekly = Array.from({length:8},(_,week)=>({kind:'event',weekNumber:week+1,date:date(week),
            eventType:'Ladder',description:'Ladder Night'}));
        const canceled = new Date(new Date(date(0)).valueOf()+3*86400000).toISOString().slice(0,10);
        weekly.push({kind:'event',weekNumber:1,date:canceled,eventType:'Ladder',description:'Make-up night'},
            {kind:'event',weekNumber:1,date:canceled,eventType:'NoGames',description:'Canceled'});
        await json(await admin.post(schedule,{data:{revision:context.revision,mode:'append',entries:weekly}}));
        const publicSchedule = '/api/Statistics/GetLeagueSchedule/'+league;
        assert.equal((await visitor.get(publicSchedule)).status(),404);
        assert.ok((await admin.get(publicSchedule)).ok());
        const create = {date:date(0),rules:{courts:4,target:15,margin:1,exchanges:2,restrictSubstitutes:true,allowDeductions:true}};
        assert.equal((await visitor.post(root,{data:create})).status(),401);
        let {id,version} = await json(await admin.post(root,{data:create}));
        const preparedCalendar = await json(await admin.get(schedule));
        const protectedNight = preparedCalendar.entries.find(entry=>entry.date===date(0));
        assert.equal((await admin.post(schedule,{data:{revision:preparedCalendar.revision,mode:'edit',entries:[{...protectedNight,date:'2027-01-05'}]}})).status(),409);
        assert.equal((await json(await admin.get(root+'/calendar'))).entries[0].status,'Prepared');
        let savedDraw;
        // Court 4 fixture follows the reported player order: Crissey, Amanda, Aurel, Allie, Alexis, Ellen.
        const court4 = ids.slice(18);
        const rawCourt4 = [150,126,126,126,126,126];
        const court4Nights = [[109,126,120,110,100,99],[150,109,109,107,97,97]];
        for (let week = 0; week < 8; week++) {
            const url = root+'/'+id;
            const before = await json(await admin.get(url));
            let slots = week < 2 ? ids.map((player,index)=>({
                playerId:player, playingPlayerId:player, court:Math.floor(index/6)+1, seat:index%6+1
            })) : before.slots;
            if (week < 2) slots = slots.map(slot => {
                const index = court4.indexOf(slot.playerId);
                return index < 0 ? slot : {...slot,deduction:rawCourt4[index]-court4Nights[week][index],reason:'Court 4 regression fixture'};
            });
            const stay = slots.find(s=>s.court===2);
            slots = slots.map(s=>s.playerId===stay.playerId ? {
                ...s,subPlaying:true,substituteName:"Jamie",deduction:1,reason:'Fixture adjustment'
            } : s);
            const invalid = {...slots[0],playerId:slots[1].playerId};
            assert.equal((await admin.put(url+'/assignments',{data:{version,slots:[invalid,...slots.slice(1)]}})).status(),400);
            version = (await json(await admin.put(url+'/assignments',{data:{version,slots}}))).version;
            assert.equal((await admin.post(url+'/games',{data:{version}})).status(),400);
            if (week===0) {
                // Exercise the legacy relationship without using it for a new substitution in the API.
                sql("UPDATE dbo.LadderWeekSlot SET SubPlaying=0, SubstituteName=NULL, PlayingPlayerId="+substitute+
                    " WHERE WeekId="+id+" AND PlayerId="+stay.playerId+";");
                slots=(await json(await admin.get(url))).slots.map(slot=>({...slot,reason:slot.deductionReason}));
            }
            version = (await json(await admin.put(url+'/assignments',{data:{version,slots,confirmAttendance:true}}))).version;
            const reviewed = await json(await admin.get(url));
            assert.ok(reviewed.week.attendanceReviewedUtc);
            if(week===1) {
                slots = slots.map(slot => slot.playerId===stay.playerId ? {...slot,substituteName:'Rachel'} : slot);
                version=(await json(await admin.put(url+'/assignments',{data:{version,slots}}))).version;
                assert.equal((await admin.post(url+'/games',{data:{version}})).status(),400);
                version=(await json(await admin.put(url+'/assignments',{data:{version,slots,confirmAttendance:true}}))).version;
            }
            version = (await json(await admin.post(url+'/games',{data:{version}}))).version;
            assert.equal((await admin.put(url+'/assignments',{data:{version,slots}})).status(),409);
            assert.equal((await admin.post(url+'/games',{data:{version}})).status(),409);
            const draw = await json(await admin.get(url));
            assert.equal(draw.games.length,40);
            assert.ok(draw.games.every(game=>game.teams.first.length===3 && game.teams.second.length===3));
            if (week===0) {
                savedDraw = draw.games.map(game=>game.teams);
                await restart();
                assert.deepEqual((await json(await admin.get(url))).games.map(game=>game.teams),savedDraw);
            }
            assert.equal((await admin.post(url+'/finalize',{data:{version,confirmed:true}})).status(),400);
            for (const game of draw.games) {
                version = (await json(await admin.put(url+'/games/'+game.court+'/'+game.number,
                    {data:{version,first:15,second:11}}))).version;
            }
            assert.equal((await admin.put(url+'/substitutes',{data:{version,slots:[]}})).status(),409);
            const preview = await json(await admin.post(url+'/movement',{data:{version}}));
            const movement = {version,reviewedMoves:preview.moves,confirmed:true};
            assert.equal(preview.moves.find(move=>move.playerId===stay.playerId).to,2);
            assert.deepEqual([1,2,3,4].map(court=>preview.moves.filter(move=>move.to===court).length),[6,6,6,6]);
            if (week === 1) {
                const nightly = preview.results.find(court=>court.number===4).results;
                assert.deepEqual(court4.map(player=>nightly.find(row=>row.playerId===player).adjustedPoints),court4Nights[1]);
                const prior = await json(await admin.get(root+'/standings'));
                assert.deepEqual(court4.slice(0,3).map(player=>prior.find(row=>row.playerId===player).total),[109,126,120]);
                const moves = court4.map(player=>preview.moves.find(move=>move.playerId===player));
                assert.deepEqual(moves.map(move=>move.to),[3,3,4,4,4,4]);
                assert.equal(moves[1].reason,'Night Total tied at 109. Season Total used as tiebreaker.');
                assert.ok(moves.filter((_,index)=>index!==1).every(move=>move.reason===null));
                const changed = preview.moves.map(move=>move.playerId===court4[1] ? {...move,to:4} : move);
                assert.equal((await admin.post(url+'/finalize',{data:{...movement,reviewedMoves:changed}})).status(),409);
                const invalidOverride = {version,overrides:{[stay.playerId]:1},reason:'Test protected substitute'};
                assert.equal((await admin.post(url+'/movement',{data:invalidOverride})).status(),400);
            }
            const finals = await Promise.all([admin.post(url+'/finalize',{data:movement}),admin.post(url+'/finalize',{data:movement})]);
            assert.deepEqual(finals.map(r=>r.status()).sort(),[200,409]);
            version = (await finals.find(r=>r.ok()).json()).version;
            assert.equal((await admin.put(url+'/games/1/1',{data:{version,first:15,second:8}})).status(),409);
            if (week<7) {
                assert.equal((await json(await admin.get(url))).nextScheduledDate,date(week+1));
                if (week===0) {
                    const upcoming = await json(await admin.get(schedule));
                    const scheduled = upcoming.entries.find(entry=>entry.date===date(1) && entry.eventType==='Ladder');
                    const alternate = new Date(new Date(date(1)).valueOf()+86400000).toISOString().slice(0,10);
                    await json(await admin.post(schedule,{data:{revision:upcoming.revision,mode:'edit',entries:[{...scheduled,date:alternate}]}}));
                    assert.equal((await json(await admin.get(url))).nextScheduledDate,alternate);
                    assert.equal((await admin.post(url+'/next',{data:{version,date:date(1)}})).status(),409);
                    const stale = await admin.post(url+'/next',{data:{version,date:canceled}});
                    assert.equal(stale.status(),409);
                    const published = await Promise.all([1,2].map(()=>admin.post(url+'/next',{data:{version,date:alternate}})));
                    assert.deepEqual(published.map(result=>result.status()).sort(),[200,409]);
                } else await json(await admin.post(url+'/next',{data:{version,date:date(week+1)}}));
                ({id} = (await json(await admin.get(root)))[0]);
                const next = await json(await admin.get(root+'/'+id));
                if (week===0) assert.notEqual(next.week.gameDate,date(1));
                version = next.week.version;
                assert.ok(next.slots.every(s=>s.playingPlayerId===s.playerId));
                assert.ok(preview.moves.every(move=>next.slots.find(slot=>slot.playerId===move.playerId).court===move.to));
                if (week===1) {
                    const historical = await json(await admin.get(root+'/standings'));
                    const find = player => historical.find(row=>row.playerId===player);
                    assert.equal(find(court4[0]).total,259);
                    assert.equal(find(court4[1]).history[1].movementReason,'Night Total tied at 109. Season Total used as tiebreaker.');
                }
            }
        }
        const weeks = await json(await admin.get(root));
        assert.equal(weeks.filter(w=>w.finalizedUtc).length,8);
        assert.equal((await json(await admin.get(root+'/'+weeks[0].id))).nextScheduledDate,null);
        const firstWeek = await json(await admin.get(root+'/'+weeks.at(-1).id));
        const laterWeekUrl = root+'/'+weeks[0].id;
        const laterWeek = await json(await admin.get(laterWeekUrl));
        const correctionUrl = root+'/'+firstWeek.week.id+'/games/1/1/correction';
        const correction = {version:firstWeek.week.version,first:9,second:15,reason:'Fixture corrected the signed score sheet'};
        assert.equal((await visitor.post(correctionUrl,{data:correction})).status(),401);
        const review = await json(await admin.post(correctionUrl+'-preview',{data:correction}));
        assert.equal(review.subsequentWeeks.length,7);
        assert.equal(review.players.length,6);
        assert.ok(review.players.every(player=>player.seasonTotalChange===player.newNightTotal-player.oldNightTotal));
        assert.equal((await admin.post(correctionUrl,{data:correction})).status(),400);
        const browser = await chromium.launch({channel:'chrome'});
        try {
            const context = await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',
                storageState:await admin.storageState()});
            await json(await context.request.post(origin+'/api/login/login',{headers:{Origin:origin},data:{email,password}}));
            const page = await context.newPage();
            await page.goto(origin+'/league-management?leagueId='+league);
            await page.getByRole('tab',{name:'League Setup'}).click();
            const panel = page.getByRole('region',{name:'Finalized ladder score corrections'});
            await expect(page.locator('p.setup-facility').filter({hasText:'Individual Ladder League'})).toBeVisible();
            await page.getByText('Advanced · Correct a Finalized Ladder Score',{exact:true}).click();
            await expect(panel).toBeVisible();
            await expect(panel).toContainText('Week 1', {timeout:5000});
            await panel.locator('select').first().selectOption({label:'Week 1 · '+date(0)});
            await panel.locator('select').nth(1).selectOption({label:'Court 1 · Game 1 · 15–11'});
            await panel.getByLabel('Team A').fill('9');
            await panel.getByLabel('Team B').fill('15');
            await panel.getByLabel('Reason').fill(correction.reason);
            await panel.getByRole('button',{name:'Preview changes'}).click();
            await expect(panel.getByRole('table').getByRole('row')).toHaveCount(7);
            for (const [theme,width] of [['classic',1920],['soft-light',1366],['navy',768],['charcoal',390]]) {
                await page.setViewportSize({width,height:850});
                await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
                await expect(panel.getByRole('button',{name:'Confirm score correction'})).toBeVisible();
            }
            await panel.getByRole('button',{name:'Confirm score correction'}).click();
            await expect(panel.getByRole('status')).toHaveText('Correction saved.');
        } finally { await browser.close(); }
        assert.equal((await admin.post(correctionUrl,{data:{...correction,confirmed:true}})).status(),409);
        const correctedWeek = await json(await admin.get(root+'/'+firstWeek.week.id));
        assert.deepEqual(correctedWeek.slots,firstWeek.slots);
        assert.equal(correctedWeek.games[0].firstScore,9);
        assert.equal(correctedWeek.games[0].secondScore,15);
        assert.deepEqual(await json(await admin.get(laterWeekUrl)),laterWeek);
        assert.equal(sql('SELECT COUNT(*) FROM dbo.LadderScoreCorrection WHERE WeekId='+firstWeek.week.id),'1');
        const standings = await json(await admin.get(root+'/standings'));
        assert.equal(standings.length,24);
        assert.ok(standings.every(row=>row.weeksPlayed===8 && row.history.length===8 && row.total===row.history.reduce((sum, week)=>sum+week.adjustedPoints,0)));
        assert.equal(sql('SELECT COUNT(*) FROM dbo.LadderGame g JOIN dbo.LadderWeek w ON w.Id=g.WeekId WHERE w.LeagueId='+league),'320');
        assert.equal(sql('SELECT COUNT(*) FROM dbo.LadderWeek WHERE LeagueId='+other.id),'0');
        console.log('Ladder SQL/API simulation passed: four courts, eight weeks, 320 scored games, restart, substitutes, ties, finalization and audited historical corrections.');
    } finally { await Promise.all([admin.dispose(),visitor.dispose()]); }
}).catch(error=>{console.error(error);process.exitCode=1;});
