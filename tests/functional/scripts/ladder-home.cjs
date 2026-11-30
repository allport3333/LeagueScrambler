const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const serveAsset = require('./fixture-asset.cjs');

const origin = 'https://localhost:5001';
const league = { id:400, leagueName:'Ladies Ladder', eventTypeId:1, format:3, isActive:true };
const latest = { id:22, weekNumber:3, gameDate:'2026-12-07', finalizedUtc:'2026-12-08T03:00:00Z' };
const upcoming = { id:23, weekNumber:4, gameDate:'2026-12-14', finalizedUtc:null };
const players = Array.from({length:24},(_,index)=>({id:index+1,firstName:'Player',lastName:String(index+1)}));
const court = index => Math.floor(index/6)+1;
const nextCourt = index => index%6<2 && court(index)>1 ? court(index)-1 :
    index%6>=4 && court(index)<4 ? court(index)+1 : court(index);
const standings = players.map((player,index)=>({
    playerId:player.id, name:'Player '+player.id, total:350, lastScore:125, weeksPlayed:3,
    promotions:Number(nextCourt(index)<court(index)), relegations:Number(nextCourt(index)>court(index)), substitutePercent:0,
    history:[{playerId:player.id, weekNumber:3, gameDate:latest.gameDate, court:court(index), nextCourt:nextCourt(index),
        adjustedPoints:125, seasonPoints:125, usedSubstitute:false, movementReason:'Weekly placement'}]
}));
function details(week) {
    const slots = Array.from({length:4},(_,index)=>index+1).flatMap(number =>
        players.filter((_,index)=>(week.id===upcoming.id ? nextCourt(index) : court(index))===number)
            .map((p,index)=>({court:number,seat:index+1,playerId:p.id,playingPlayerId:p.id,deduction:0})));
    return {week,slots,players,rules:{courts:4,playersPerCourt:6,gamesPerCourt:10},games:[],results:null,canManage:false};
}

(async()=>{
    const browser = await chromium.launch({channel:'chrome'});
    try {
        for (const [theme,width,published] of [['classic',1440,true],['soft-light',1024,true],['navy',768,false],['charcoal',390,true]]) {
            const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height:900}});
            await context.addInitScript(theme=>{localStorage.setItem('league-hub-appearance',theme);},theme);
            await context.route('**/*',async route=>{
                if(await serveAsset(route)) return;
                const url = new URL(route.request().url());
                if(url.origin!==origin || route.request().method()!=='GET') return route.abort();
                const endpoint=url.pathname.toLowerCase();
                let json=[];
                const root='/api/leagues/400/ladder';
                if(endpoint.endsWith('/isauthenticated')) json=true;
                else if(endpoint.endsWith('/getusersrole')) json={role:'Player'};
                else if(endpoint.endsWith('/getusersplayer')) json={playerId:1};
                else if(endpoint.endsWith('/getuserleagues') || endpoint.endsWith('/getleagues')) json=[league];
                else if(endpoint==='/api/facilities/event/400') json={venueId:9,name:'Allport Recreation Center',directoryVisible:true,isActive:true};
                else if(endpoint===root) json=published?[upcoming,latest]:[latest];
                else if(endpoint===root+'/standings') json=standings;
                else if(endpoint===root+'/calendar') json={today:'2026-12-08',entries:[
                    {date:upcoming.gameDate,weekNumber:4,weekId:published?23:null,status:published?'Prepared':'Scheduled',courts:4}
                ]};
                else if(endpoint===root+'/22') json=details(latest);
                else if(endpoint===root+'/23') json=details(upcoming);
                return route.fulfill({json});
            });
            const page=await context.newPage();
            await page.goto(origin+'/?leagueId=400');
            await expect(page.getByRole('heading',{name:'Ladies Ladder',exact:true})).toBeVisible();
            await expect(page.getByRole('link',{name:'Allport Recreation Center',exact:true})).toBeVisible();
            await expect(page.locator('.home-date strong')).toHaveText(published?'Week 4':'Week 3');
            await expect(page.locator('.home-date time')).toHaveAttribute('datetime',upcoming.gameDate);
            const movement=page.locator('.latest-movement');
            await expect(movement.getByText('Week 3 finalized · 6 promoted · 6 relegated · 12 stayed')).toBeVisible();
            await expect(movement.getByText('Next courts are pending publication.')).toHaveCount(published?0:1);
            for (const [group,isPromotion] of [['Promoted',true],['Relegated',false]]) {
                const expected=standings.map(row=>row.history[0]).filter(row=>isPromotion?row.nextCourt<row.court:row.nextCourt>row.court);
                const rows=movement.getByRole('region',{name:group,exact:true}).locator('li');
                await expect(rows.getByRole('link')).toHaveText(expected.map(row=>'Player '+row.playerId));
                await expect(rows.locator('.court-change')).toHaveText(expected.map(row=>row.court+' → '+row.nextCourt));
            }
            const courtOne=page.getByRole('region',{name:'Current court 1',exact:true});
            await expect(courtOne.locator('th[scope=col]')).toHaveText(['Player','Roster Slot','Latest Night','Season Total','Weeks','Last Movement','Up','Down','Sub %']);
            await expect(courtOne.getByRole('link',{name:'Player 7',exact:true})).toHaveCount(published?1:0);
            await expect(page.locator('.current-standing-table tbody tr')).toHaveCount(24);
            await expect(page.getByRole('link',{name:'Ladder Workspace',exact:true})).toHaveCount(0);
            await expect(page.getByRole('link',{name:'Ladder Management',exact:true})).toHaveCount(0);
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            fs.mkdirSync(process.env.LEAGUE_TEST_OUT,{recursive:true});
            await page.screenshot({path:path.join(process.env.LEAGUE_TEST_OUT,'ladder-home-'+theme+'.png')});
            if(width>=1024) assert.ok((await courtOne.boundingBox()).y<760, 'First court should be visible on desktop: '+(await courtOne.boundingBox()).y);
            await movement.getByRole('link',{name:'Player 7',exact:true}).click();
            await expect(page.getByRole('heading',{name:'Movement History',exact:true})).toBeVisible();
            await expect(page.getByRole('table',{name:''}).first().getByRole('cell',{name:'Up',exact:true})).toBeVisible();
            await context.close();
        }
    } finally { await browser.close(); }
    console.log('Compact Ladder Home passed in Chrome at four widths and themes with published and pending court assignments.');
})().catch(error=>{console.error(error);process.exitCode=1});
