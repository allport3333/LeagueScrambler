const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q',
    "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
    {encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    const output = mkdtempSync(path.join(tmpdir(), 'pickup-sign-in-layout-'));
    const email = 'sign-in-layout-' + randomUUID() + '@example.invalid';
    let ids = [];
    try {
        const page = await browser.newPage({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            extraHTTPHeaders: {Origin: origin}, viewport: {width: 1366, height: 768}});
        const account = await page.request.post(origin + '/api/login/register',
            {data: {email, password: randomUUID() + 'Aa1!', firstName: 'Layout', lastName: 'Organizer'}});
        assert(account.ok(), await account.text());
        const firstNames = ['Alexandria', 'Avery', 'Blake', 'Cameron', 'Dakota', 'Elliot', 'Emery', 'Finley',
            'Harper', 'Jamie', 'Jordan', 'Morgan', 'Reese', 'Taylor'];
        const lastNames = ['Bennett', 'Brooks', 'Chen', 'Garcia', 'Montgomery-Wainwright', 'Reed', 'Rivera'];
        const records = firstNames.flatMap((first, index) => lastNames.map((last, column) => {
            const male = (index + column) % 2;
            return `(N'${first}',N'${last}',${male},N'${male ? 'Male' : 'Female'}')`;
        }));
        ids = sql(`DECLARE @inserted table (Id int);
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) OUTPUT inserted.Id INTO @inserted VALUES ${records.join(',')};
            SELECT Id FROM @inserted ORDER BY Id;`).split(/\s+/).map(Number);
        assert.equal(ids.length, 98);
        assert(ids.every(Number.isSafeInteger));
        async function api(method, route, data) {
            const response = await page.request[method](origin + '/api/pickup/' + route, {data});
            assert(response.ok(), await response.text());
            return response.status() === 204 ? undefined : response.json();
        }
        const settings = {name: 'Saturday Pickup', sport: 'Wallyball', weekday: 6, timeZone: 'America/Detroit',
            startTime: '18:00:00', durationMinutes: 120, status: 'Active', registrationEnabled: true,
            defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2, history: 'none', games: 1}};
        const series = 'series/' + (await api('post', 'series', settings)).id;
        await api('put', series + '/players', {version: 1, playerIds: ids});
        const earlier = (await api('post', series + '/occurrences', {date: '2026-12-12'})).id;
        const later = (await api('post', series + '/occurrences', {date: '2026-12-19'})).id;
        const occurrence = 'sessions/' + later;
        await page.goto(origin + '/pickup/' + later + '/sign-in');
        await expect(page.getByRole('heading', {name: 'Saturday Pickup'})).toBeVisible();
        await expect(page.getByText(/Saturday, December 19, 2026/)).toBeVisible();
        const refresh = page.getByRole('button', {name: 'Refresh Attendance'});
        const available = page.getByRole('searchbox', {name: 'Search available players'});
        const signedIn = page.getByRole('region', {name: /Signed-In Players/});
        const signedSearch = signedIn.getByRole('searchbox');
        const signedNames = signedIn.getByRole('list', {name: 'Signed-in names'});
        const roster = page.getByRole('region', {name: 'Available players'});
        const tiles = roster.locator('.roster-tile');
        const tile = tiles.first();
        const pages = roster.getByRole('navigation', {name: 'Available player pages'});
        const qr = page.locator('.pickup-sign-in-qr');
        const code = qr.getByRole('img');
        const next = pages.getByRole('button', {name: 'Next'});
        const previous = pages.getByRole('button', {name: 'Previous'});
        const top = async element => (await element.boundingBox()).y;
        const assertAligned = async element => assert(Math.abs(await top(roster) - await top(element)) <= 1);
        const checkQr = async () => {
            await expect(code).toBeVisible();
            const {x, width, height} = await code.boundingBox();
            assert(Math.abs(width - height) <= 1 && width >= 150);
            assert(x >= 0 && x + width <= page.viewportSize().width);
            assert(await top(signedIn) > (await top(qr)) + (await qr.boundingBox()).height);
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        };
        await expect(signedIn).toHaveText(/No players signed in yet/);
        await expect(next).toBeEnabled();
        await checkQr();
        await assertAligned(qr);
        assert(await top(tile) < (await top(code)) + (await code.boundingBox()).height);
        const laptopCapacity = await tiles.count();
        await next.click();
        await expect(pages).toContainText('Page 2');
        await previous.click();
        await expect(pages).toContainText('Page 1');

        await page.setViewportSize({width: 1920, height: 1080});
        await expect.poll(() => tiles.count()).toBeGreaterThan(laptopCapacity);
        const desktopCapacity = await tiles.count();
        const desktopTops = [await top(available), await top(tile)];
        await api('put', series, {...settings, registrationEnabled: false, version: (await api('get', series)).version});
        await refresh.click();
        await expect(qr).toHaveCount(0);
        await assertAligned(signedIn);
        for (const [index, element] of [available, tile].entries())
            assert(Math.abs(await top(element) - desktopTops[index]) <= 1);
        await page.screenshot({path: path.join(output, 'desktop-invitations-closed.png')});
        await api('put', series, {...settings, version: (await api('get', series)).version});
        await refresh.click();
        await checkQr();
        await page.screenshot({path: path.join(output, 'desktop-invitations-open.png')});

        const attendance = await api('get', occurrence + '/sign-in');
        const present = attendance.players.slice(-40).map(player => player.id);
        await api('put', occurrence + '/dated-attendance', {version: attendance.attendanceVersion, present});
        await refresh.click();
        await expect(signedNames.getByRole('listitem')).toHaveCount(40);
        assert(Math.abs(await top(available) - desktopTops[0]) <= 1);
        assert(await signedNames.evaluate(list => list.scrollHeight > list.clientHeight));
        await signedNames.evaluate(list => { list.scrollTop = list.scrollHeight; });
        assert(await signedNames.evaluate(list => list.scrollTop > 0));
        await signedSearch.fill(attendance.players.at(-1).name);
        await expect(signedNames.getByRole('listitem')).toHaveCount(1);
        await signedSearch.fill('');
        await page.setViewportSize({width: 1366, height: 768});
        await available.fill('Alexandria Montgomery-Wainwright');
        await expect(tiles).toHaveCount(1);
        assert(await tile.evaluate(button => {
            const label = button.querySelector('span');
            const text = label.getBoundingClientRect();
            const rect = button.getBoundingClientRect();
            return parseFloat(getComputedStyle(label).fontSize) >= 14 && text.left >= rect.left &&
                text.right <= rect.right && text.top >= rect.top && text.bottom <= rect.bottom;
        }));
        await available.fill('');
        await assertAligned(qr);
        await page.screenshot({path: path.join(output, 'laptop-1366x768.png'), animations: 'disabled'});

        const populatedLaptopCapacity = await tiles.count();
        await page.getByRole('button', {name: 'Fullscreen', exact: true}).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await page.setViewportSize({width: 1920, height: 1080});
        await expect.poll(() => tiles.count()).toBeGreaterThan(populatedLaptopCapacity);
        await page.evaluate(() => document.exitFullscreen());
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
        await page.setViewportSize({width: 1366, height: 768});
        await expect(tiles).toHaveCount(populatedLaptopCapacity);

        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560, 844]) {
            const height = width === 844 ? 390 : width < 650 ? 844 : 1080;
            await page.setViewportSize({width, height});
            await checkQr();
            assert(await top(tile) < height);
            assert(await signedNames.getByRole('listitem').evaluateAll(rows => rows.every(row =>
                row.querySelector('span').getBoundingClientRect().height <= row.getBoundingClientRect().height)));
            if (width < 650 || height === 390) {
                await expect(next).toBeEnabled();
                assert((await pages.boundingBox()).y + (await pages.boundingBox()).height <= await top(qr));
                await signedSearch.scrollIntoViewIfNeeded();
                await expect(signedSearch).toBeInViewport();
                await page.evaluate(() => window.scrollTo(0, 0));
            } else {
                await assertAligned(qr);
            }
            await page.screenshot({path: path.join(output, 'layout-' + width + 'x' + height + '.png'),
                fullPage: true, animations: 'disabled'});
        }
        assert.equal((await api('get', 'sessions/' + earlier + '/workspace')).playing, 0);
        console.log(`Pickup Sign In layout passed. ${laptopCapacity} laptop and ${desktopCapacity} desktop tiles before check-in. Screenshots: ${output}`);
    } finally {
        await browser.close();
        sql(`SET XACT_ABORT ON;
            BEGIN TRANSACTION;
            DECLARE @accounts TABLE (Id int PRIMARY KEY);
            INSERT @accounts SELECT UserId FROM dbo.[User] WHERE Email=N'${email}';
            DECLARE @series TABLE (Id uniqueidentifier PRIMARY KEY);
            INSERT @series SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts);
            DECLARE @sessions TABLE (Id uniqueidentifier PRIMARY KEY);
            INSERT @sessions SELECT Id FROM dbo.PickupSession WHERE SeriesId IN (SELECT Id FROM @series);
            DELETE FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM @series);
            DELETE FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series);
            DELETE FROM dbo.Player WHERE Id IN (${ids.length ? ids.join(',') : 'NULL'});
            DELETE FROM dbo.[User] WHERE UserId IN (SELECT Id FROM @accounts);
            COMMIT;`);
    }
}, undefined, '2026-12-04T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
