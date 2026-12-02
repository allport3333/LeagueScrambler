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
        const rulesPanel=page.getByRole('region',{name:'Ladder Rules',exact:true});
        await rulesPanel.locator('input[name=courts]').waitFor({state:'visible'});
        await expect.poll(async()=>Math.round((await rulesPanel.boundingBox())?.width ?? 0)).toBeGreaterThan(1100);
        await rulesPanel.getByLabel('Players per court',{exact:true}).selectOption({label:'4 · Two versus two'});
        await rulesPanel.getByLabel('Players moving each way per boundary').fill('1');
        await rulesPanel.locator('input[name=courts]').fill('2');
        await rulesPanel.locator('input[name=courts]').press('Tab');
        await expect(rulesPanel.locator('input[name=courts]')).toHaveValue('2');
        await expect(rulesPanel).toContainText('8 positions');
        await btn('Review Rule Changes').click();
        await expect(page.getByRole('region',{name:'Rule change impact'})).toContainText('6 total games');
        await btn('Save Ladder Rules').click();
        await expect(page.getByText('Ladder rules saved.',{exact:true})).toBeVisible();
        const smallFirst=await json(post(small.root,{date:date(1)}));
        const smallUrl=small.root+'/'+smallFirst.id;
        await assign(smallUrl,roster(small.players,4),false);
        await page.goto(origin+'/league-management?leagueId='+small.id);
        await page.locator('.route-content:not(.route-content-pending)').waitFor({state:'visible'});
        await expect(page.getByRole('tab',{name:'League Setup',exact:true})).toBeVisible();
        await expect(page.getByRole('tab',{name:'Ladder Weeks',exact:true})).toHaveCount(0);
        await page.goto(origin+'/ladder/'+small.id+'?week='+smallFirst.id+'&view=Corrections');
        const strip=page.getByRole('tablist',{name:'Ladder Management sections'});
        const tabs=strip.getByRole('tab');
        const tab=name=>strip.getByRole('tab',{name,exact:true});
        const expectSelectedTab=name=>expect(tab(name)).toHaveAttribute('aria-selected','true');
        await expectSelectedTab('Corrections');
        expect(await tabs.allTextContents()).toEqual(['Courts','Attendance','Games','Schedule','Results','Standings','Movement','Corrections']);
        const screenshots=require('fs').mkdtempSync(require('path').join(require('os').tmpdir(),'leaguehub-ladder-layout-'));
        console.log('Ladder layout screenshots '+screenshots);
        for(const width of [2560,1920,1440,1024,768,430,390]) {
            await page.setViewportSize({width,height:900});
            try { await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width); }
            catch(error) {
                console.error('Overflow at '+width,await page.evaluate(() => [...document.querySelectorAll('body *')]
                    .map(el=>({tag:el.tagName,className:typeof el.className==='string'?el.className:'',right:Math.round(el.getBoundingClientRect().right)}))
                    .filter(el=>el.right>innerWidth+1).sort((a,b)=>b.right-a.right).slice(0,12)));
                throw error;
            }
            if (width < 768) {
                await expect(strip).toBeHidden();
                await expect(page.getByLabel('Manage section')).toHaveValue('corrections');
                await expect(page.getByLabel('Manage section').locator('option')).toHaveCount(8);
            } else {
                await expect.poll(()=>strip.evaluate(element=>{
                    const viewport=element.getBoundingClientRect();
                    const items=[...element.querySelectorAll('[role="tab"]')];
                    const first=items[0].getBoundingClientRect(), last=items.at(-1).getBoundingClientRect();
                    return items.every(item=>item.getBoundingClientRect().top===first.top) &&
                        first.left>=viewport.left && last.right<=viewport.right &&
                        Math.abs((first.left+last.right)/2-(viewport.left+viewport.right)/2)<2;
                })).toBe(true);
            }
            await expect(page.locator('.correction-editor')).toBeVisible();
            if(width >= 1440) {
                const bounds=await page.locator('.correction-editor').boundingBox();
                assert.ok(bounds.width >= 950 && bounds.width <= 1100);
            }
            await page.screenshot({path:require('path').join(screenshots,'corrections-'+width+'.png'),fullPage:true});
        }
        await page.getByLabel('Manage section').selectOption('attendance');
        await expect(page.getByRole('tabpanel').getByRole('heading',{name:'Attendance and Substitutes'})).toBeVisible();
        await page.getByLabel('Manage section').selectOption('corrections');
        await page.setViewportSize({width:1440,height:900});
        await expectSelectedTab('Corrections');
        await tab('Corrections').focus();
        await page.keyboard.press('Home');
        await expect(tab('Courts')).toBeFocused();
        await expectSelectedTab('Corrections');
        await page.keyboard.press('ArrowRight');
        await expect(tab('Attendance')).toBeFocused();
        await page.keyboard.press('Enter');
        await expectSelectedTab('Attendance');
        await expect(page.getByRole('tabpanel').getByRole('heading',{name:'Attendance and Substitutes'})).toBeVisible();
        await page.reload();
        await expectSelectedTab('Attendance');
        await tab('Schedule').click();
        await expect(page.getByRole('tabpanel').getByRole('heading',{name:'Season Schedule'})).toBeVisible();
        await tab('Movement').click();
        await expect(page.getByRole('tabpanel').getByRole('heading',{name:'Movement History'})).toBeVisible();
        await tab('Movement').focus();
        await page.keyboard.press('End');
        await expect(tab('Corrections')).toBeFocused();
        await page.keyboard.press('Space');
        await expectSelectedTab('Corrections');
        await page.setViewportSize({width:1440,height:900});
        await page.getByLabel('Correction',{exact:true}).selectOption('placement');
        const playerSelect=page.getByLabel('Correction player',{exact:true});
        await playerSelect.selectOption({index:1});
        await page.getByLabel('Exchange with',{exact:true}).selectOption({index:4});
        await page.getByLabel('Correction reason').fill('Exchange positions before play');
        await tab('Courts').click();
        await expectSelectedTab('Corrections');
        await expect(page.getByLabel('Correction reason')).toHaveValue('Exchange positions before play');
        const reviewed=page.waitForResponse(r=>r.url().endsWith('/review-preview'));
        await btn('Preview Correction').click();
        const response=await reviewed;
        assert.equal(response.status(),200,(await response.text()).slice(0,500));
        await expect(page.getByRole('region',{name:'Correction preview'})).toContainText('Court 1 / 1 → 2 / 1');
        await btn('Apply Reviewed Correction').click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Apply Correction',exact:true}).click();
        await expect(page.getByRole('region',{name:'Correction history'})).toContainText('Swapped court positions');
        const swapped=await json(get(smallUrl));
        assert.equal(swapped.slots.find(slot=>slot.playerId===small.players[0]).court,2);
        const audits=await json(get(smallUrl+'/review-history'));
        const reversalInput={version:swapped.week.version,kind:'reverse',reason:'Restore the original placement',reverseId:audits.entries[0].id};
        assert.equal((await put(smallUrl+'/review',{...reversalInput,confirmed:true,previewToken:'reversalInput'})).status(),409);
        await expect(btn('Review Reversal')).toBeEnabled();
        await page.screenshot({path:require('path').join(screenshots,'correction-history.png'),fullPage:true});
        await btn('Review Reversal').click();
        await page.getByLabel('Correction reason').fill(reversalInput.reason);
        await btn('Preview Reversal').click();
        await expect(page.getByRole('region',{name:'Correction preview'})).toBeVisible();
        await btn('Apply Reviewed Correction').click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Apply Correction',exact:true}).click();
        await expect(page.getByRole('region',{name:'Correction history'})).toContainText('Reversed prior correction');
        assert.equal((await json(get(smallUrl))).slots.find(slot=>slot.playerId===small.players[0]).court,1);
        await page.goto(origin+'/ladder/'+small.id+'/wizard?week='+smallFirst.id+'&step=3');
        await expect(page.getByRole('checkbox',{name:/Sub playing tonight for/})).toHaveCount(8);
        await btn('Confirm Attendance and Continue').click();
        await page.locator('.wizard-stage').getByRole('button',{name:'Generate Games',exact:true}).click();
        await expect(page.getByText('6 matchups are saved. Continue to review the full draw.')).toBeVisible();
        const smallDraw=await json(get(smallUrl));
        assert.equal(smallDraw.games.length,6);
        assert.ok(smallDraw.games.every(game=>game.teams.first.length===2 && game.teams.second.length===2));
        const redrawInput={version:smallDraw.week.version,kind:'placement',reason:'Move players before scoring',
            playerId:small.players[0],otherPlayerId:small.players[4]};
        const redraw=await json(post(smallUrl+'/review-preview',redrawInput));
        assert.deepEqual(redraw.regeneratedCourts,[1,2]);
        const redrawn=await json(put(smallUrl+'/review',{...redrawInput,confirmed:true,previewToken:redraw.previewToken}));
        const beforeUndo=await json(get(smallUrl));
        assert.notDeepEqual(beforeUndo.games,smallDraw.games);
        const lastAudit=(await json(get(smallUrl+'/review-history'))).entries[0];
        const restoreDraw={version:redrawn.version,kind:'reverse',reason:'Restore the original printed draw',reverseId:lastAudit.id};
        const drawUndo=await json(post(smallUrl+'/review-preview',restoreDraw));
        await json(put(smallUrl+'/review',{...restoreDraw,confirmed:true,previewToken:drawUndo.previewToken}));
        assert.deepEqual((await json(get(smallUrl))).games,smallDraw.games);
        await page.goto(origin+'/ladder/'+small.id+'/wizard?week='+smallFirst.id+'&step=5');
        await enterFirstScore(15,14);
        const scoredSmall=await json(get(smallUrl));
        assert.equal((await post(smallUrl+'/review-preview',{...redrawInput,version:scoredSmall.week.version})).status(),409);
        await scoreAndFinalize(smallUrl);
        const smallSecond=await next(smallUrl,2);
        const smallSecondUrl=small.root+'/'+smallSecond.id;
        const originalNext=await json(get(smallSecondUrl));
        const official=await json(get(smallUrl));
        const officials=official.slots.filter(slot=>slot.court===1).slice(0,2);
        const rankInput={version:official.week.version,kind:'standing',reason:'Reviewed placement ruling',
            playerId:officials[0].playerId,otherPlayerId:officials[1].playerId};
        const rankPreview=await json(post(smallUrl+'/review-preview',rankInput));
        assert.equal(rankPreview.downstream[0].weekNumber,2);
        await json(put(smallUrl+'/review',{...rankInput,confirmed:true,previewToken:rankPreview.previewToken}));
        assert.equal(Object.keys((await json(get(smallUrl))).standingOverrides).length,2);
        assert.deepEqual((await json(get(smallSecondUrl))).slots,originalNext.slots);
        assert.equal((await put(smallUrl+'/review',{...rankInput,confirmed:true,previewToken:rankPreview.previewToken})).status(),409);
        const clearRank={...rankInput,kind:'restore-standing',version:(await json(get(smallUrl))).week.version};
        const clearRankPreview=await json(post(smallUrl+'/review-preview',clearRank));
        await json(put(smallUrl+'/review',{...clearRank,confirmed:true,previewToken:clearRankPreview.previewToken}));
        assert.deepEqual((await json(get(smallUrl))).standingOverrides,{});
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
        await rulesPanel.getByLabel('Players per court',{exact:true}).selectOption({label:'8 · Four versus four'});
        await rulesPanel.getByLabel('Games per court',{exact:true}).selectOption({label:'12'});
        await rulesPanel.getByLabel('Rally scoring target').fill('17');
        await rulesPanel.getByLabel('Winning margin').fill('2');
        await rulesPanel.getByLabel('Players moving each way per boundary').fill('1');
        await rulesPanel.getByLabel('Keep substituted slots on their court').uncheck();
        await rulesPanel.getByLabel('Allow nightly point deductions with a reason').check();
        await rulesPanel.getByLabel('Credit substitute points to season totals').uncheck();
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
        const preservedFuture=await scoreAndFinalize(shortUrl);
        const selected=await json(get(url));
        const slot=selected.slots[0];
        const participation={version:selected.week.version,kind:'participation',reason:'Correction after reviewing the score sheet',
            playerId:slot.playerId,deduction:3,subPlaying:true,substituteName:'Jamie'};
        const participationPreview=await json(post(url+'/review-preview',participation));
        assert.equal(participationPreview.downstream[0].finalizedUtc!=null,true);
        assert.equal(participationPreview.differences[0].beforeNight-participationPreview.differences[0].afterNight,3);
        await json(put(url+'/review',{...participation,confirmed:true,previewToken:participationPreview.previewToken}));
        const corrected=await json(get(url));
        assert.equal(corrected.week.finalizedUtc,selected.week.finalizedUtc);
        assert.deepEqual(corrected.games,selected.games);
        const pair=corrected.slots.find(other=>other.nextCourt!==slot.nextCourt);
        assert.ok(pair);
        const movementInput={version:corrected.week.version,kind:'movement',reason:'Approved movement exchange',
            playerId:slot.playerId,otherPlayerId:pair.playerId};
        const movementPreview=await json(post(url+'/review-preview',movementInput));
        const concurrent=await Promise.all([1,2].map(()=>put(url+'/review',{...movementInput,confirmed:true,previewToken:movementPreview.previewToken})));
        assert.deepEqual(concurrent.map(response=>response.status()).sort(),[200,409]);
        const future=await json(get(shortUrl));
        assert.deepEqual(future.slots,preservedFuture.slots);
        assert.deepEqual(future.games,preservedFuture.games);
        assert.deepEqual(future.results,preservedFuture.results);
        await page.goto(origin+'/ladder/'+mixed.id+'?week='+week4.id+'&view=Weekly%20Standings');
        const weekSelector=page.getByLabel('League week');
        const selectedWeek=week=>expect(page.getByRole('region',{name:'Selected week'}).getByRole('heading',{level:2})).toHaveText('Week '+week);
        await selectedWeek(4);
        await btn('Open Current Week').click();
        await selectedWeek(5);
        await expectSelectedTab('Standings');
        await page.reload();
        await selectedWeek(5);
        await expectSelectedTab('Standings');
        await weekSelector.selectOption({index:1});
        await selectedWeek(4);
        await page.goto(origin+'/ladder/'+mixed.id);
        await selectedWeek(4);
        await tab('Standings').click();
        await btn('Weekly Standings & Movement').click();
        await expect(page.getByRole('region',{name:'Weekly standings and movement'}).getByText('Administrative override',{exact:false})).toHaveCount(2);
        const latestOfficial=await json(get(url));
        const recalculate={version:latestOfficial.week.version,kind:'restore-movement',reason:'Use the calculated outcomes'};
        const recalculation=await json(post(url+'/review-preview',recalculate));
        await json(put(url+'/review',{...recalculate,confirmed:true,previewToken:recalculation.previewToken}));
        const visitor=await browser.newContext({ignoreHTTPSErrors:true});
        assert.equal((await visitor.request.get(origin+url+'/review-history')).status(),401);
        await visitor.close();
        const scoped=await browser.newContext({ignoreHTTPSErrors:true});
        const scopeEmail='ladder-review-manager-'+token+'@example.invalid';
        const credentials={email:scopeEmail,password,firstName:'Audit',lastName:'Manager'};
        const options={headers:{Origin:origin},data:credentials};
        await json(scoped.request.post(origin+'/api/login/register',options));
        assert.equal((await scoped.request.get(origin+smallUrl+'/review-history')).status(),403);
        execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-Q',
            "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; "+
            "UPDATE dbo.[User] SET UserRoleId=2 WHERE Email='"+scopeEmail+"'; "+
            "INSERT dbo.UserLeague(UserId,LeagueTypeId) SELECT UserId,"+small.id+" FROM dbo.[User] WHERE Email='"+scopeEmail+"';"]);
        await json(scoped.request.post(origin+'/api/login/login',options));
        assert.equal((await scoped.request.get(origin+smallUrl+'/review-history')).status(),200);
        assert.equal((await scoped.request.get(origin+url+'/review-history')).status(),403);
        assert.equal((await scoped.request.post(origin+url+'/review-preview',{
            headers:{Origin:origin},data:recalculate
        })).status(),403);
        await scoped.close();
        assert.deepEqual((await json(get(shortUrl))).slots,preservedFuture.slots);
        console.log('Variable Ladder Chrome passed four-player competition, three historical six-player weeks, eight-player transition, reviewed regeneration, 35-game paging and printing.');
    } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1});
