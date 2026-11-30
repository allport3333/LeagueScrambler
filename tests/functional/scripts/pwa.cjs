// Actual production service worker in an isolated loopback static host. All APIs are test fixtures.
// No database, real login, OS installation, or production connections.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {chromium,expect}=require('@playwright/test');
const {createPreview,root}=require('../../../tools/pwa/preview.cjs');
const out=process.env.LEAGUE_TEST_OUT?path.resolve(process.env.LEAGUE_TEST_OUT):path.resolve(__dirname,'../artifacts/pwa');fs.mkdirSync(out,{recursive:true});
const config=JSON.parse(fs.readFileSync(path.join(root,'ngsw.json'))),manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest')));
assert.equal(manifest.name,"Allport's League Hub");assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'/');assert.equal(manifest.start_url,'/');assert.deepEqual(config.dataGroups,[]);
assert(!Object.keys(config.hashTable).some(p=>p.startsWith('/api/')));
for(const icon of manifest.icons){const bytes=fs.readFileSync(path.join(root,icon.src));const [w,h]=icon.sizes.split('x').map(Number);assert.equal(bytes.readUInt32BE(16),w);assert.equal(bytes.readUInt32BE(20),h);}
let browser,server,version2=false,role=null,privateCalls=0,networkDown=false;const calls=[],checks=[],errors=[];
const index2=fs.readFileSync(path.join(root,'index.html'),'utf8').replace('</head>','<meta name="pwa-update-fixture" content="ready"></head>');
const updated={...config,timestamp:config.timestamp+1,hashTable:{...config.hashTable,'/index.html':crypto.createHash('sha1').update(index2).digest('hex')}};
(async()=>{
 server=createPreview({asset:name=>version2&&name==='index.html'?index2:version2&&name==='ngsw.json'?JSON.stringify(updated):undefined,api:(req,res,url)=>{
  if(networkDown){req.socket.destroy();return;}calls.push({path:url.pathname,method:req.method});res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');let data=[];const p=url.pathname.toLowerCase();
  if(req.method==='POST'&&url.pathname.toLowerCase()==='/api/login/login'){req.resume();role='Player';return res.end('{}');}
  if(req.method==='POST'&&url.pathname.toLowerCase()==='/api/login/logout'){req.resume();role=null;return res.end('{}');}
  if(req.method!=='GET'){res.statusCode=503;return res.end(JSON.stringify({message:'Fixture server rejects writes; nothing was saved.'}));}
  if(p.endsWith('/pwacheck'))data={privateMarker:'never-cache-account-fixture',request:++privateCalls};
  else if(p.endsWith('/isauthenticated'))data=!!role;
  else if(p.endsWith('/getusersrole'))data={role:role||'None'};
  else if(p.endsWith('/getusersplayer'))data=role?{playerId:1001}:null;
  else if(p.endsWith('/isadminpasswordauthorized'))data=false;
  else if(p.endsWith('/getuserleagues')||p.endsWith('/getleagues'))data=[{id:101,leagueName:'PWA Fixture League'}];
  else if(p.includes('/getleagueschedule/'))data=[{weekNumber:1,date:new Date().toISOString().slice(0,10)+'T00:00:00',matches:[{scheduleId:1,team1Id:11,team2Id:12,team1Name:'Harbor Aces',team2Name:'Court Rockets',division:'Gold'}]}];
  else if(p.includes('/getallteamswithplayers/'))data=[{id:11,teamName:'Harbor Aces',division:'Gold',players:[{id:1001}]},{id:12,teamName:'Court Rockets',division:'Gold',players:[{id:1002}]}];
  else if(p.includes('/scrambledata/getplayers/'))data=[{id:1001,firstName:'Fixture',lastName:'Player'},{id:1002,firstName:'Fixture',lastName:'Opponent'}];
  else if(p.includes('/getprofile'))data={id:1001,firstName:'Fixture',lastName:'Player',isMale:true};
  else if(p.includes('/getdetailedperformancestats'))data={individualRounds:[],scrambleTotals:[]};
  else if(p.includes('/getbyleague'))data={maxRounds:1,playerScores:[]};
  else if(p.includes('/playerattendance')){res.statusCode=401;data={message:'Unauthenticated fixture'};}
  else if(p.includes('/getsettingvalue'))data='matchup';
  res.end(JSON.stringify(data));
 }});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch(process.env.LEAGUE_BROWSER_CHANNEL ? {channel:process.env.LEAGUE_BROWSER_CHANNEL} : {});
 async function context(options={}){const c=await browser.newContext({viewport:{width:1366,height:900},...options});await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base||['fonts.googleapis.com','fonts.gstatic.com','use.fontawesome.com'].includes(u.hostname)?r.continue():r.abort();});return c;}
 const c=await context(),page=await c.newPage();page.on('pageerror',e=>{errors.push(e.message);console.error('PAGEERROR: '+e.stack)});page.on('console',m=>{if(m.type()==='error'&&m.text().startsWith('ERROR'))errors.push(m.text())});
 await page.goto(base+'/install-locally');await expect(page.getByRole('heading',{name:"Install Allport's League Hub"})).toBeVisible();await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{timeout:20000});
 assert.equal((await c.request.get(base+'/manifest.webmanifest')).headers()['content-type'],'application/manifest+json');assert.equal((await c.request.get(base+'/ngsw.json')).headers()['cache-control'],'no-cache');
 const cdp=await c.newCDPSession(page);const browserManifest=await cdp.send('Page.getAppManifest');assert.deepEqual(browserManifest.errors,[]);const eligibility=await cdp.send('Page.getInstallabilityErrors');
 await page.getByRole('button',{name:'Account',exact:true}).click();await expect(page.getByRole('menuitem',{name:'Install Locally'})).toBeVisible();await page.keyboard.press('Escape');await page.screenshot({path:path.join(out,'install-desktop.png'),fullPage:true});
 checks.push('Valid manifest and icon dimensions, production service worker registration/control, no API data groups, manifest MIME and fresh metadata; Chromium manifest errors empty.');
 const before=await page.evaluate(()=>fetch('/api/PwaCheck').then(r=>r.json())),after=await page.evaluate(()=>fetch('/api/PwaCheck').then(r=>r.json()));assert(after.request>before.request);
 const rejected=await page.evaluate(()=>fetch('/api/score-fixture',{method:'POST',body:'not-a-real-score'}).then(r=>r.status));assert.equal(rejected,503);
 const cacheUrls=await page.evaluate(async()=>{const urls=[];for(const key of await caches.keys()){for(const request of await (await caches.open(key)).keys())urls.push(request.url);}return urls;});assert(!cacheUrls.some(p=>new URL(p).pathname.toLowerCase().startsWith('/api/')));
 networkDown=true;await c.setOffline(true);await expect(page.getByText('You are offline.',{exact:false})).toBeVisible();const apiFailed=()=>page.evaluate(()=>fetch('/api/PwaCheck').then(r=>!r.ok,()=>true));assert(await apiFailed(),'Offline API must fail rather than return cached account data');await page.reload();await expect(page.locator('app-install-locally h1')).toBeVisible();assert(await apiFailed(),'Reloaded offline shell must still fail live API reads');if(!await page.evaluate(()=>navigator.onLine))await expect(page.locator('.pwa-notice')).toContainText('offline');networkDown=false;await c.setOffline(false);await expect(page.locator('.pwa-notice').filter({hasText:'You are offline'})).toHaveCount(0);
 checks.push('Static shell opens offline; API reads remain network-only, offline private read fails, POST returns server failure, no API cache or background write queue.');
 // Synthetic browser install events test application handling, not native/OS installation.
 async function installEvent(outcome){await page.evaluate(outcome=>{window.promptCalls=0;const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>{window.promptCalls++};event.userChoice=Promise.resolve({outcome});window.dispatchEvent(event);},outcome);}
 await installEvent('dismissed');assert.equal(await page.evaluate(()=>window.promptCalls),0);await page.getByRole('button',{name:'Install App',exact:true}).click();await expect(page.locator('.install-status')).toContainText('canceled');assert.equal(await page.evaluate(()=>window.promptCalls),1);await expect(page.getByRole('button',{name:'Install App',exact:true})).toHaveCount(0);
 await installEvent('accepted');await page.getByRole('button',{name:'Install App',exact:true}).click();await expect(page.locator('.install-status')).toContainText('requested');await expect(page.getByText('League Hub is installed',{exact:true})).toHaveCount(0);await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await expect(page.getByText('League Hub is installed',{exact:true})).toBeVisible();
 checks.push('Install prompt is user-triggered only; decline respected; accepted choice does not falsely report success; installed event hides install controls (synthetic event checks).');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Open navigation',exact:true}).click();await expect(page.locator('#navigation-drawer').getByRole('link',{name:'Install Locally'})).toBeVisible();await page.getByRole('button',{name:'Close navigation',exact:true}).click();
 for(const item of [
  {name:'iphone',width:390,ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',text:'On iPhone or iPad'},
  {name:'android',width:375,ua:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',text:'On Android'},
  {name:'unsupported',width:430,ua:'Mozilla/5.0 Firefox/133.0',text:'On your computer'}
 ]){const mobile=await context({viewport:{width:item.width,height:844},userAgent:item.ua});const p=await mobile.newPage();await p.goto(base+'/install-locally');await expect(p.getByRole('heading',{name:item.text})).toBeVisible();if(item.name==='iphone'){await expect(p.locator('.instructions')).toContainText('Add to Home Screen');await expect(p.locator('.instructions')).toContainText('Open as Web App');}assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:path.join(out,'install-'+item.name+'.png'),fullPage:true});await mobile.close();}
 const standalone=await context();await standalone.addInitScript(()=>{const original=window.matchMedia.bind(window);window.matchMedia=q=>q==='(display-mode: standalone)'?{matches:true,media:q,addListener(){},removeListener(){}}:original(q);});const installed=await standalone.newPage();await installed.goto(base+'/install-locally');await expect(installed.getByText('League Hub is installed',{exact:true})).toBeVisible();await expect(installed.getByRole('button',{name:'Install App',exact:true})).toHaveCount(0);await standalone.close();checks.push('Desktop/mobile navigation, iPhone Safari guidance, Android fallback, unsupported-browser guidance, simulated standalone detection; 375/390/430px no overflow.');
 // Same API fetches must not retain an earlier role/session response in the SW cache.
 role='Player';await page.reload();await expect(page.locator('app-nav-menu')).toContainText('League Dashboard');assert(!await page.locator('app-nav-menu .desktop-navigation').getByRole('link',{name:'King Queen Management',exact:true}).count());role='Admin';await page.reload();await expect(page.locator('app-nav-menu')).toContainText('King Queen Management');role=null;await page.reload();await expect(page.locator('app-nav-menu')).not.toContainText('Logout');
 checks.push('Role/session fixture changes are fetched afresh through the active worker; no cached identity after simulated expiration. Real login/logout and standalone cookie sharing remain unverified.');
 await page.setViewportSize({width:1366,height:900});await page.goto(base+'/');await page.getByRole('button',{name:'Login',exact:true}).click();await page.locator('#loginEmail').fill('pwa-fixture@example.invalid');await page.locator('#loginPassword').fill('not-a-real-password');await page.getByRole('button',{name:'Submit',exact:true}).click();await expect(page.getByRole('button',{name:'Account',exact:true})).toBeVisible();await page.getByRole('button',{name:'Account',exact:true}).click();await page.getByRole('menuitem',{name:'Logout',exact:true}).click();await expect(page.locator('#leagueDropdown')).toHaveCount(0);await expect(page.getByRole('button',{name:'Account',exact:true})).toBeVisible();checks.push('Existing login and logout UI operate through network-only fixture endpoints with active production worker. Fixture-only success; no real accounts or credentials involved.');
 await page.goto(base+'/league-dashboard?leagueId=101&tab=schedule');await page.getByRole('button',{name:'View roster for Harbor Aces',exact:true}).first().click();await expect(page.getByRole('dialog')).toContainText('Fixture');await page.keyboard.press('Escape');await page.getByRole('button',{name:'Full Schedule',exact:true}).click();await expect(page.getByRole('dialog').locator('.season-match')).toHaveCount(1);
 await page.evaluate(()=>{const open=window.open.bind(window);window.open=(...args)=>{const popup=open(...args);if(popup){popup.print=()=>{};popup.close=()=>{};}return popup;};});
 const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'Print Full Schedule'}).click();const printed=await popupPromise;await expect(printed.locator('.season-week td.season-versus')).toHaveCount(1);await expect(printed.locator('button,app-team-roster-button')).toHaveCount(0);await printed.pdf({path:path.join(out,'schedule-print.pdf'),preferCSSPageSize:true,printBackground:true});await printed.close();checks.push('Production schedule and shared roster load through worker; existing Full Schedule popup output retains matchup, excludes controls and generates PDF. Native installed printing still needs device testing.');
 await page.setViewportSize({width:1366,height:900});await page.goto(base+'/');await page.getByRole('button',{name:'Login',exact:true}).click();await page.locator('#loginEmail').fill('unfinished@example.invalid');
 await page.getByRole('button',{name:'Account',exact:true}).click();await page.getByRole('menuitem',{name:'Appearance',exact:true}).click();
 await page.getByRole('radio',{name:'Dark Navy',exact:true}).check();
 await page.getByRole('button',{name:'Done',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','navy');
 await c.setOffline(true);version2=true;await c.setOffline(false);
 await expect(page.getByText('An update is ready.',{exact:false})).toBeVisible({timeout:25000});
 await expect(page.locator('#loginEmail')).toHaveValue('unfinished@example.invalid');
 await page.getByRole('button',{name:'Dismiss',exact:true}).click();
 await expect(page.locator('#loginEmail')).toHaveValue('unfinished@example.invalid');
 await page.screenshot({path:path.join(out,'update-confirmation.png')});
 await page.goto(base+'/install-locally');
 await expect(page.locator('meta[name="pwa-update-fixture"]')).toHaveAttribute('content','ready');
 await expect(page.locator('html')).toHaveAttribute('data-theme','navy');
 checks.push('The selected appearance survives navigation to the updated service-worker version.');
 checks.push('Actual Angular SW keeps the login draft through update readiness and dismissal. A new navigation uses the complete version.');
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({checks,errors,installability:eligibility,cacheUrls,apiCalls:calls,limitations:['Device UAs/standalone/install events were simulated; no real Android/iOS/desktop installation or authenticated cookie flow tested.','Static preview has fixture APIs only, no database.','Production hosting/IIS/CDN routing must be checked before deployment.']},null,2));console.log(checks.join('\n'));
 await browser.close();await new Promise(r=>server.close(r));
})().catch(async e=>{console.error(e.stack);if(browser){const page=browser.contexts()[0]&&browser.contexts()[0].pages()[0];if(page)await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});await browser.close();}if(server)server.close();process.exitCode=1;});
