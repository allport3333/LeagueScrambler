// Called by PipelineChecks after it creates and verifies a private, empty WSR catalog.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const catalog = process.argv[2];
assert.match(catalog,/^LeagueHubWsrFixture_[a-f0-9]{32}$/);
assert(process.env.LEAGUESCRAMBLER_DB_CONNECTION.includes(catalog));
const cwd=path.resolve(__dirname,"../../../Allport's League Scrambler");

(async()=>{
    const child=spawn('dotnet',[path.join(cwd,'bin/Release/net10.0/ASP.NET Core 2.2 with Angular 7.dll')],{
        cwd,windowsHide:true,env:{...process.env,ASPNETCORE_ENVIRONMENT:'Testing',DOTNET_ENVIRONMENT:'Testing',
            ASPNETCORE_URLS:'https://127.0.0.1:0',SMTP_MODE:'pickup',SMTP_PICKUP_DIRECTORY:tmpdir(),LEAGUE_HUB_PICKUP_DISPOSABLE_TEST:''}
    });
    let output='',browser;
    const exited=new Promise(resolve=>child.once('exit',resolve));
    for(const stream of [child.stdout,child.stderr])stream.on('data',b=>output=(output+b).slice(-16000));
    try{
        await expect.poll(()=>output.includes('Now listening on: https://'),{timeout:15000}).toBe(true);
        const origin=output.match(/Now listening on: (https:\/\/127\.0\.0\.1:\d+)/)[1];
        browser=await chromium.launch({channel:'chrome'});
        const ctx=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',extraHTTPHeaders:{Origin:origin}});
        const email=randomUUID()+'@example.invalid', password=randomUUID()+'Aa1!';
        const registered=await ctx.request.post(origin+'/api/login/register',{data:{email,password,firstName:'Initial',lastName:'Administrator'}});
        assert(registered.ok(),'Fixture registration '+registered.status());
        execFileSync('sqlcmd.exe',['-S','lpc:localhost','-d',catalog,'-E','-C','-b','-Q',
            "IF DB_NAME()<>'"+catalog+"' THROW 51000,'Wrong fixture',1; UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='"+email+"'"]);
        const login=await ctx.request.post(origin+'/api/login/login',{data:{email,password}});
        assert(login.ok(),'Fixture login '+login.status());
        const page=await ctx.newPage();await page.goto(origin+'/overall-wallyball-standings');
        await page.getByRole('checkbox',{name:/confirm that existing events/}).check();
        const accepted=page.waitForResponse(r=>r.url().endsWith('/initial')&&r.status()===202);
        await page.getByRole('button',{name:'Calculate Initial Ratings'}).click();await accepted;
        await page.close();
        const status=async()=> (await ctx.request.get(origin+'/api/wallyball-standings/status')).json();
        await expect.poll(async()=>(await status()).freshness,{timeout:35000}).toBe('Current');
        const result=await status();
        assert.equal(result.summary.Current.eligible,2);assert.equal(result.summary.Career.eligible,2);
        const back=await ctx.newPage();await back.goto(origin+'/overall-wallyball-standings');
        await expect(back.getByRole('heading',{name:'Current Skill rankings'})).toBeVisible();
        await expect(back.getByRole('button',{name:'Recalculate Ratings'})).toBeVisible();
    } finally {
        try{await browser?.close();}finally{child.kill();await exited;}
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
