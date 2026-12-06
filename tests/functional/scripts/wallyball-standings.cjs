const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtempSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');
const tag = randomUUID().slice(0,8);
const title = 'Saturday WSR ' + tag;
const email = tag + '@example.invalid';
const password = randomUUID()+'Aa1!';
const dbArgs = ['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-I'];
const sql = q => execFileSync('sqlcmd.exe',[...dbArgs,'-W','-h','-1','-Q',
    "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 50000,'Wrong fixture catalog',1; "+q],{encoding:'utf8'}).trim();
const shots = mkdtempSync(path.join(os.tmpdir(),'wsr-'));
withPickupTestHost(async (origin,restart)=>{
    const browser=await chromium.launch({channel:'chrome'});
    let league=0,rotatingLeague=0;
    try {
        for (const file of ['tools/pickup/015-HistoricalSeason.sql','tools/wallyball-standings/001-rating-publication.sql','tools/wallyball-standings/002-rating-source-revisions.sql'])
            execFileSync('sqlcmd.exe',[...dbArgs,'-i',path.resolve(__dirname,'../../..',file)]);
        const ctx=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',extraHTTPHeaders:{Origin:origin}});
        const api='/api/wallyball-standings';
        const get=async u=>{const r=await ctx.request.get(origin+u);assert(r.ok(),(await r.text()).slice(0,800));return r.json();};
        const post=async (u,data)=>{const r=await ctx.request.post(origin+u,{data});assert(r.ok(),(await r.text()).slice(0,800));return r;};
        for(const url of ['/status','/players?run=1','/players/1?run=1','/players/1/games?run=1','/issues?run=1','/king-queen/1/1/priorities'])
            assert.equal((await ctx.request.get(origin+api+url)).status(),401);
        await post('/api/login/register',{email,password,firstName:'Standings',lastName:tag});
        assert.equal((await ctx.request.get(origin+api+'/status')).status(),403);
        assert.equal((await ctx.request.get(origin+api+'/king-queen/1/1/priorities')).status(),403);
        assert.equal((await ctx.request.get(origin+api+'/players?run=1&gender=Female')).status(),403);
        assert.equal((await ctx.request.post(origin+api+'/initial',{data:{}})).status(),403);
        sql("UPDATE dbo.[User] SET UserRoleId=2 WHERE Email='"+email+"'");
        await post('/api/login/login',{email,password});
        assert.equal((await ctx.request.post(origin+api+'/recalculate',{data:{}})).status(),403);
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"'");
        await post('/api/login/login',{email,password});
        league=Number(sql(`INSERT dbo.LeagueType(LeagueName,Format,IsActive,EventTypeId) OUTPUT inserted.ID VALUES ('${title}',0,1,1)`));
        const names=['Sam','Jordan','Morgan','Avery','Cameron','Riley','Alex','Robin'];
        const genders=['Male','Female','Unspecified','Male','Female',null,'Male','Female'];
        const ids=sql(`INSERT dbo.Player(FirstName,LastName,IsMale,Gender) OUTPUT inserted.Id VALUES `+
            names.map((name,i)=>`('${name}','WSR ${tag}',${genders[i]==='Male'?1:0},${genders[i]===null?'NULL':"'"+genders[i]+"'"})`).join(',')).split(/\s+/).map(Number);
        sql(`INSERT dbo.WsrSportReview(LeagueId,Sport,Evidence) VALUES(${league},'Wallyball','Synthetic verification')`);
        const playingDates=['2026-01-02','2026-01-09','2026-01-16','2026-02-06','2026-10-09','2026-10-16'];
        for(let night=0;night<playingDates.length;night++){
            const day=playingDates[night];
            const teams=sql(`INSERT dbo.KingQueenTeam(LeagueId,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved)
                OUTPUT inserted.Id VALUES (${league},'${day}',${night+1},1),(${league},'${day}',${night+1},1)`).split(/\s+/).map(Number);
            sql(`INSERT dbo.KingQueenPlayer(KingQueenTeamId,PlayerId,isSubScore) VALUES `+ids.map((id,i)=>'('+teams[(Math.floor((i+night)%8/4))]+','+id+',0)').join(',')+
                '; INSERT dbo.KingQueenRoundScores(KingQueenTeamId,RoundId,RoundScore,RoundWon) VALUES '+
                teams.flatMap((team,i)=>Array.from({length:5},(_,k)=>'('+team+','+(k+1)+','+(i===0?21:17)+','+(i===0?1:0)+')')).join(','));
        }
        const landing=await ctx.newPage();
        await landing.goto(origin+'/overall-wallyball-standings');
        const initial=await get(api+'/status');
        if(!initial.enabled) {
            await landing.getByRole('button',{name:'Calculate Initial Ratings',exact:true}).click();
            await landing.close(); // Browser departure must not cancel the queued initial job.
        } else {
            await post(api+'/recalculate',{});
            await landing.close();
        }
        let run;
        await expect.poll(async()=>{const s=await get(api+'/status');run=s.publishedRun;return run&&sql(`SELECT COUNT(*) FROM dbo.WsrGame WHERE RunId=${run} AND JSON_VALUE(Document,'$.event.name')='${title}'`);},{timeout:45000}).toBe('30');
        const page=await ctx.newPage();await page.goto(origin+'/administration');
        await page.getByRole('link',{name:'Open Overall Wallyball Standings'}).click();
        await page.getByLabel('Player search').fill('WSR '+tag);
        await expect(page.getByRole('link',{name:'Sam WSR '+tag})).toBeVisible();
        const gender=page.getByLabel('Gender',{exact:true});
        await expect(gender).toHaveValue('All');
        for(const mode of ['Current Skill','All Time Career']){
            await page.getByRole('button',{name:mode,exact:true}).click();
            for(const choice of ['All','Male','Unspecified','Female']){
                await gender.selectOption(choice);
                const expected=names.filter((_,i)=>choice==='All'||(genders[i]??'Unspecified')===choice);
                await expect(page.getByText(expected.length+' matching players',{exact:true})).toBeVisible();
                const table=page.locator('section').filter({has:gender}).getByRole('table');
                const sortBy=page.getByLabel('Sort by');
                await sortBy.selectOption('Rank');
                await expect(table.locator('thead th').first()).toHaveText('Official rank');
                await expect(table.getByRole('link')).toHaveCount(expected.length);
                for(const name of expected) await expect(table.getByRole('link',{name:name+' WSR '+tag,exact:true})).toBeVisible();
                for(const row of await table.locator('tbody tr').all()){
                    if((await row.locator('td').nth(4).innerText()).includes('Provisional'))
                        await expect(row.locator('td').first()).toHaveText('Provisional');
                }
                await sortBy.selectOption('Rating');
                const heading={Male:"Men's rank",Female:"Women's rank"}[choice]??'WSR rank';
                await expect(table.locator('thead th').first()).toHaveText(heading);
                const positions=await table.locator('tbody tr td:first-child').allTextContents();
                assert(positions.every(p=>/^\d+$/.test(p.trim())));
                const numbers=positions.map(Number);
                assert.deepEqual(numbers,[...new Set(numbers)].sort((a,b)=>a-b));
                await expect(table.getByText(/Overall #/)).toHaveCount(0);
                if(choice==='Female'){
                    const last=await table.getByRole('link').last().innerText();
                    await page.getByLabel('Player search').fill(last);
                    await expect(table.getByRole('link')).toHaveCount(1);
                    await expect(table.locator('tbody tr td').first()).toHaveText(positions.at(-1).trim());
                    await page.getByLabel('Player search').fill('WSR '+tag);
                    await expect(table.getByRole('link')).toHaveCount(expected.length);
                }
            }
        }
        await page.getByLabel('Sort by').selectOption('Conservative');
        await expect(page.getByRole('columnheader',{name:'Position',exact:true})).toBeVisible();
        await expect(page.getByRole('columnheader',{name:'Conservative score'})).toBeVisible();
        await expect(page.getByRole('columnheader',{name:'Estimated WSR'})).toBeVisible();
        await page.getByLabel('Sort by').selectOption('Name');
        await page.getByLabel('Activity').selectOption('Inactive');
        await expect(page.getByText('No players match these filters.')).toBeVisible();
        await page.getByLabel('Activity').selectOption('Active');
        await expect(page.getByText('3 matching players',{exact:true})).toBeVisible();
        await page.getByLabel('Sort by').selectOption('Rating');
        await expect(page.getByRole('columnheader',{name:"Women's rank"})).toBeVisible();
        for(const theme of ['soft-light','navy']){
            await page.evaluate(t=>{document.documentElement.dataset.theme=t;localStorage.setItem('league-hub-appearance',t);},theme);
            for(const width of [390,430,768,1024,1366,1440,1920,2560]){
                await page.setViewportSize({width,height:width===1366?768:width>=1920?1080:880});
                await page.screenshot({path:path.join(shots,theme+'-'+width+'.png')});
                await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:shots+' width '+width}).toBeLessThanOrEqual(width);
            }
        }
        await gender.selectOption('All');
        await expect(page.getByRole('heading',{name:'All Time Career rankings'})).toBeVisible();
        await page.getByRole('button',{name:/Rating Data Coverage/}).click();
        await expect(page.getByRole('heading',{name:'Source issues'})).toBeVisible();
        await expect(page.getByRole('columnheader',{name:'Rated games',exact:true})).toBeVisible();
        await page.getByRole('link',{name:'Sam WSR '+tag}).click();
        await expect(page.getByRole('heading',{name:'Rated performance'})).toBeVisible();
        await expect(page.getByText(/^30 rated games/)).toBeVisible();
        const profileLink=page.getByRole('link',{name:'View the Player Profile'});
        await expect(profileLink).toHaveAttribute('href','/profile/'+ids[0]);
        await profileLink.click();
        await expect(page).toHaveURL(origin+'/profile/'+ids[0]);
        await page.goBack();
        await expect(page.getByRole('heading',{name:'Game evidence'})).toBeVisible();
        await expect(page.getByRole('img',{name:'Rating history'})).toBeVisible();
        await page.reload();await expect(page.getByRole('heading',{name:'Sam WSR '+tag})).toBeVisible();
        const oldDetail=await get(api+'/players/'+ids[0]+'?run='+run);
        function verifyPeak(detail) {
            const current=detail.find(d=>d.standing.model==='Current');
            const maximum=current.history.reduce((a,b)=>b.rating>a.rating?b:a);
            assert.equal(current.peak.highest.rating,maximum.rating);
            assert.equal(current.peak.highest.date,maximum.date);
            assert.equal(current.peak.difference,maximum.rating-current.standing.rating);
            return current.peak;
        }
        const peak=verifyPeak(oldDetail);
        assert.deepEqual(oldDetail.find(d=>d.standing.model==='Current').playingDates,playingDates);
        const card=page.getByRole('region',{name:'Peak Skill Rating'});
        await page.getByRole('button',{name:'All Time Career',exact:true}).click();
        await expect(card.locator('time')).toHaveAttribute('datetime',peak.highest.date);
        await expect(page.locator('.peak-marker')).toHaveCount(0);
        const careerPoint=page.locator('.history-panel circle.observation');
        await expect(careerPoint).toHaveCount(1);
        const cutoff=oldDetail.find(d=>d.standing.model==='Career').history[0].date;
        await expect(careerPoint.locator('title')).toContainText('Career fit through '+cutoff);
        await page.getByRole('button',{name:'Calendar Time',exact:true}).click();
        await expect(careerPoint).toHaveAttribute('cx','50%');
        await page.getByRole('button',{name:'Playing Dates',exact:true}).click();
        await page.getByRole('button',{name:'Current Skill',exact:true}).click();
        await expect(page.locator('.peak-marker title')).toContainText(peak.highest.date);
        const playing=page.getByRole('button',{name:'Playing Dates',exact:true});
        const calendar=page.getByRole('button',{name:'Calendar Time',exact:true});
        const panel=page.locator('.history-panel');
        const observations=panel.locator('circle.observation');
        await expect(playing).toHaveAttribute('aria-pressed','true');
        await expect(observations).toHaveCount(6);
        const coordinates=()=>observations.evaluateAll(els=>els.map(el=>parseFloat(el.getAttribute('cx'))));
        const x=await coordinates();
        assert(x.slice(1).every((v,i)=>Math.abs(v-x[i]-19.2)<1e-8));
        await calendar.click();
        const elapsed=await coordinates();
        assert(elapsed[4]-elapsed[3]>70);
        await expect(panel.locator('line.break-span')).toHaveCount(1);
        for(let i=0;i<playingDates.length;i++) await expect(observations.nth(i).locator('title')).toContainText(playingDates[i]);
        await page.getByRole('img',{name:'Rating history'}).press('ArrowRight');
        await expect(panel.locator('small')).toContainText(playingDates[0]);
        await panel.screenshot({path:path.join(shots,'calendar-time.png')});
        await playing.click();
        await expect(card).toContainText(peak.highest.reliability);
        await expect(card).toContainText(peak.difference===0?'Personal Best':'points below peak');
        for(const theme of ['soft-light','navy']){
            await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
            for(const width of [390,430,768,1024,1366,1440,1920,2560]){
                await page.setViewportSize({width,height:width===1366?768:width>=1920?1080:880});
                const cards=page.locator('.comparison');
                await cards.screenshot({path:path.join(shots,'peak-'+theme+'-'+width+'.png')});
                await panel.screenshot({path:path.join(shots,'history-'+theme+'-'+width+'.png')});
                const boxes=await cards.locator('section').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top));
                assert.equal(new Set(boxes).size,width<700?3:1);
                assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=width);
            }
        }
        await page.getByRole('img',{name:'Rating history'}).screenshot({path:path.join(shots,'peak-chart.png')});
        const game=await get(api+'/players/'+ids[0]+'/games?run='+run);
        const example=page.locator('article').filter({hasText:title}).first();
        await example.getByText('Draw priorities',{exact:true}).click();
        await expect(example).toContainText('Unresolved. This scramble has no verified record');
        for(const width of [390,1440]){
            await page.setViewportSize({width,height:900});
            await example.screenshot({path:path.join(shots,'draw-priorities-'+width+'.png')});
        }
        assert.equal(game.count,30);assert.equal(Object.keys(game.names).length,8);
        const other=await ctx.newPage();await other.goto(origin+'/overall-wallyball-standings');
        await expect(other.getByRole('heading',{name:'Current Skill rankings'})).toBeVisible({timeout:18000});
        const published=async p=>(await p.locator('.fresh').innerText()).match(/Published (.+?) UTC/)[1];
        const oldTime=await published(other);
        await page.getByLabel('Through',{exact:true}).fill('2026-01-02');
        await expect(page.locator('article')).toHaveCount(5);
        const scores=sql(`SELECT TOP 1 r.Id,t.Id FROM KingQueenRoundScores r JOIN KingQueenTeam t ON t.Id=r.KingQueenTeamId WHERE t.LeagueId=${league} AND r.RoundScore=17 ORDER BY r.Id`).split(/\s+/).map(Number);
        await post('/api/ScrambleData/SaveKingQueenRoundScores/'+encodeURIComponent(title),{roundScores:[{id:scores[0],kingQueenTeamId:scores[1],roundId:1,roundScore:18,roundWon:false}]});
        // Let the normal worker detect the authorized correction without a manual recalculation.
        await expect.poll(async()=>{const s=await get(api+'/status');return Number(s.publishedRun);},{timeout:155000,intervals:[1500]}).toBeGreaterThan(Number(run));
        const status=await get(api+'/status'); const revised=await get(api+'/players/'+ids[0]+'/games?run='+status.publishedRun+'&from=2026-01-02&to=2026-01-02');
        assert.equal(revised.count,5);assert(revised.rows.some(g=>g.scoreB===18||g.scoreA===18));
        assert.equal((await get(api+'/players/'+ids[0]+'/games?run='+run)).count,30);
        await expect(page.getByRole('heading',{name:'Game evidence'})).toBeVisible();
        await expect(page.locator('article').filter({hasText:/21 . 18|18 . 21/}).first()).toBeVisible({timeout:18000});
        await expect.poll(()=>published(other),{timeout:18000}).not.toBe(oldTime);
        const newDetail=await get(api+'/players/'+ids[0]+'?run='+status.publishedRun);
        const correctedPeak=verifyPeak(newDetail);
        assert.notEqual(correctedPeak.highest.rating,peak.highest.rating);
        await expect(card.locator('strong')).toHaveText(Math.round(correctedPeak.highest.rating).toLocaleString('en-US'));
        for (const previous of oldDetail) assert.notEqual(previous.standing.rating,newDetail.find(d=>d.standing.model===previous.standing.model).standing.rating);
        await other.close();
        const noGame='New '+tag;
        sql("INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('"+noGame+"','WSR "+tag+"',1,'Male');"+
            "UPDATE dbo.[User] SET LastName='Standings' WHERE Email='"+email+"'");
        await expect.poll(async()=>(await get(api+'/status')).freshness,{timeout:30000}).toBe('Current');
        const unrated=await get(api+'/players?run='+status.publishedRun+'&reliability=Unrated&search='+encodeURIComponent(noGame));
        assert.equal(unrated.count,1);
        assert.equal((await get(api+'/status')).publishedRun,status.publishedRun);
        // A committed change pending on shutdown must be visible after restarting the owned host.
        sql(`UPDATE dbo.KingQueenTeam SET ScrambleWithScoresToBeSaved=0 WHERE LeagueID=${league} AND ScrambleNumber=2`);
        await restart();
        const countGames=async expected=>{
            let current;
            await expect.poll(async()=>{current=await get(api+'/status');return sql(`SELECT COUNT(*) FROM WsrGame WHERE RunId=${current.publishedRun} AND JSON_VALUE(Document,'$.event.name')='${title}'`);},{timeout:35000}).toBe(String(expected));
            return current.publishedRun;
        };
        await countGames(25);
        sql(`UPDATE dbo.KingQueenTeam SET ScrambleWithScoresToBeSaved=1 WHERE LeagueID=${league} AND ScrambleNumber=2`);
        await countGames(30);
        rotatingLeague=Number(sql(`INSERT dbo.LeagueType(LeagueName,Format,IsActive,EventTypeId) OUTPUT inserted.ID
            VALUES ('${title} pairs',5,1,1)`));
        const pairs=Array.from({length:4},(_,i)=>({Id:i+1,Name:'Fixture pair '+(i+1),First:ids[2*i],Second:ids[2*i+1],Active:true}));
        const season=JSON.stringify({Pairs:pairs,Weeks:[{Date:playingDates[0],Status:'Recorded',Target:21,
            Courts:[{Number:1,Slot:'19:00',SourceSheet:'Fixture scorecard',Seats:pairs.map(p=>({PairId:p.Id,Name:p.Name})),
                Games:Array.from({length:6},()=>({Left:21,Right:12,Kind:'Ordinary'}))}]}]});
        const seasonUtf16Hex=Buffer.from(season,'utf16le').toString('hex');
        sql(`INSERT dbo.WsrSportReview(LeagueId,Sport,Evidence) VALUES(${rotatingLeague},'Wallyball','Synthetic verification');
            INSERT dbo.RotatingPairsRevision(LeagueId,Revision,ActorId,Action,Reason,Season)
            VALUES(${rotatingLeague},1,0,'source-import','Browser fixture',COMPRESS(CONVERT(nvarchar(max),0x${seasonUtf16Hex})))`);
        await expect.poll(async ()=>{
            const s=await get(api+'/status');
            return s.coverage.find(row=>row.format==='Rotating Pairs')?.participation?.inferred;
        },{timeout:45000}).toBe(6);
        await page.goto(origin+'/overall-wallyball-standings');
        await page.getByRole('button',{name:/Rating Data Coverage/}).click();
        await expect(page.getByText('WSR sources 2',{exact:false})).toBeVisible();
        const participationHeading=page.getByRole('heading',{name:'Rotating Pairs participation'});
        await expect(participationHeading).toBeVisible();
        await expect(page.getByText(/6 inferred from registered pairs/)).toBeVisible();
        for(const width of [390,430,768,1024,1440,1920,2560]){
            await page.setViewportSize({width,height:880});
            await participationHeading.scrollIntoViewIfNeeded();
            await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await page.screenshot({path:path.join(shots,'participation-'+width+'.png')});
        }
        await page.goto(origin+'/overall-wallyball-standings/'+ids[0]);
        const ratedGames=page.locator('section').filter({has:page.getByRole('heading',{name:'Game evidence'})});
        await expect(ratedGames).toBeVisible();
        await ratedGames.getByRole('combobox').selectOption({label:'Rotating Pairs'});
        await expect(ratedGames.getByText('Inferred from registered pair',{exact:true})).toHaveCount(6);
        console.log('PASS queue, permissions, searches, game evidence, score corrections, restart, and Rotating Pairs inference coverage. Screenshots '+shots);
    } finally {
        await browser.close();
        sql(`SET XACT_ABORT ON;BEGIN TRAN; DELETE r FROM KingQueenRoundScores r JOIN KingQueenTeam t ON t.Id=r.KingQueenTeamId WHERE t.LeagueID=${league};
        DELETE p FROM KingQueenPlayer p JOIN KingQueenTeam t ON t.Id=p.KingQueenTeamId WHERE t.LeagueID=${league};
        DELETE FROM KingQueenTeam WHERE LeagueID=${league}; DELETE FROM WsrSportReview WHERE LeagueId=${league};
        DELETE FROM RotatingPairsRevision WHERE LeagueId=${rotatingLeague};DELETE FROM WsrSportReview WHERE LeagueId=${rotatingLeague};
        DELETE FROM LeagueType WHERE ID=${rotatingLeague} AND LeagueName='${title} pairs';
        DELETE FROM LeagueType WHERE ID=${league} AND LeagueName='${title}';DELETE FROM Player WHERE LastName='WSR ${tag}';
        DELETE FROM dbo.[User] WHERE Email='${email}';COMMIT`);
        assert.equal(sql(`SELECT COUNT(*) FROM Player WHERE LastName='WSR ${tag}'`),'0');
    }
}).catch(e=>{console.error(e);process.exitCode=1;});
