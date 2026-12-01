const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            extraHTTPHeaders: {Origin: origin}, viewport: {width: 1440, height: 900}});
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const token = randomUUID().slice(0, 8);
        const login = {email: 'page-loading-' + token + '@example.invalid', password: randomUUID() + 'Aa1!'};
        async function post(url, data) {
            const response = await context.request.post(origin + url, {data});
            assert.ok(response.ok(), await response.text());
            return response.json();
        }
        await post('/api/login/register', {...login, firstName: 'Loading', lastName: 'Organizer'});
        execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b',
            '-Q', "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " +
                "UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='" + login.email + "';"]);
        await post('/api/login/login', login);
        const create = suffix => post('/api/ScrambleData/AddNewLeague/Loading-' + token + '-' + suffix);
        const league = await create('combined?format=0');
        const ladder = await create('ladder?format=3');
        const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/New_York'}).format(new Date());
        const tournament = await create('tournament?eventTypeId=2&eventDate=' + day);
        const page = await context.newPage();
        const loading = page.locator('app-page-loading.route-loading');
        const outlet = page.locator('.route-content');
        const error = page.locator('.route-load-error');
        const select = '?leagueId=' + league.id;
        const routes = [
            ['/league-dashboard' + select, /\/api\/statistics\/.*standings/i, 'app-league-dashboard'],
            ['/standings' + select, /\/api\/scrambledata\/getbyleague/i, 'app-league-standings'],
            ['/scrambler' + select, /\/night-workflows\/kq(?:\?|$)/i, 'app-scrambler-component'],
            ['/king-queen/' + league.id + '/wizard', /\/night-workflows\/kq(?:\?|$)/i, 'app-king-queen-night-wizard'],
            ['/league-play/' + league.id + '/wizard', /\/night-workflows\/team(?:\?|$)/i, 'app-league-night-wizard'],
            ['/tournament/' + tournament.id, /\/api\/tournaments\/\d+(?:\/home|\/configuration)?(?:\?|$)/i, 'app-tournament-center'],
            ['/ladder/' + ladder.id + '/wizard', /\/api\/leagues\/\d+\/ladder/i, 'app-ladder'],
            ['/pickup/find', /\/api\/pickup\/sessions(?:\?|$)/i, 'app-pickup'],
            ['/historical-seasons', /\/api\/historical-seasons(?:\?|$)/i, 'app-historical-seasons'],
            ['/league-management' + select, /\/api\/login\/getuserleagues/i, 'app-scrambler-component'],
            ['/league-management' + select + '&view=players', /\/api\/scrambledata\/availableleagueplayers/i, 'app-scrambler-component'],
            ['/facilities', /\/api\/facilities(?:\?|$)/i, 'ng-component']
        ];

        for (const [url, endpoint, selector] of routes) {
            console.log('Checking', url);
            let release;
            const waiting = new Promise(resolve => { release = resolve; });
            await context.route(endpoint, async route => { await waiting; await route.continue(); }, {times: 1});
            try {
                const requested = page.waitForRequest(endpoint, {timeout: 12000});
                await page.goto(origin + url, {waitUntil: 'domcontentloaded'});
                await requested;
                await expect(loading).toBeVisible();
                await expect(outlet).toHaveAttribute('inert', '');
                await expect(outlet.locator(selector)).toBeHidden();
            } finally {
                release();
            }
            await expect(error).toHaveCount(0);
            await expect(loading).toHaveCount(0, {timeout: 15000});
            await expect(outlet.locator(selector)).toBeVisible();
        }

        const archive = /\/api\/historical-seasons(?:\?|$)/i;
        await context.route(archive, route => route.fulfill({status: 503}), {times: 1});
        await page.goto(origin + '/historical-seasons');
        await expect(error).toBeVisible();
        await expect(loading).toHaveCount(0);
        await expect(outlet.locator('app-historical-seasons')).toBeHidden();
        await error.getByRole('button', {name: 'Retry'}).click();
        await expect(outlet.locator('app-historical-seasons')).toBeVisible();

        let release;
        const waiting = new Promise(resolve => { release = resolve; });
        await context.route(archive, async route => {
            await waiting;
            await route.fulfill({status: 503}).catch(() => {});
        }, {times: 1});
        const requested = page.waitForRequest(archive);
        try {
            await page.reload({waitUntil: 'domcontentloaded'});
            await requested;
            await expect(loading).toBeVisible();
            await page.getByRole('link', {name: 'Privacy Policy', exact: true}).click();
            await expect(outlet.getByRole('heading', {name: 'Privacy Policy'})).toBeVisible();
        } finally {
            release();
        }
        await expect(error).toHaveCount(0);
        await expect(loading).toHaveCount(0);
        await page.goBack();
        await expect(outlet.locator('app-historical-seasons')).toBeVisible();
        await page.clock.install();
        let releaseTimeout;
        const stalled = new Promise(resolve => { releaseTimeout = resolve; });
        await context.route(archive, async route => {
            await stalled;
            await route.continue().catch(() => {});
        }, {times: 1});
        try {
            const pending = page.waitForRequest(archive);
            await page.reload({waitUntil: 'domcontentloaded'});
            await pending;
            await expect(loading).toBeVisible();
            await page.clock.fastForward(36000);
            await page.clock.runFor(50);
            await expect(error).toBeVisible();
            await expect(loading).toHaveCount(0);
        } finally {
            releaseTimeout();
        }
        console.log('Page readiness, timeout and navigation verified');
    } finally {
        await browser.close();
    }
}).catch(error => { console.error(error); process.exitCode = 1; });
