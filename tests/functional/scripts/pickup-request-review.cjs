const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');
const {decodeDisplayedQr} = require('../helpers/pickup-qr.cjs');

const token = randomUUID().slice(0, 8);
const output = path.resolve(__dirname, '../artifacts/pickup-request-review-' + token);
const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q',
    "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
    {encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    fs.mkdirSync(output, {recursive: true});
    const browser = await chromium.launch({channel: 'chrome'});
    const email = role => 'pickup-review-' + role + '-' + token + '@example.invalid';
    let chrisIds = [];
    try {
        const context = () => browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            extraHTTPHeaders: {Origin: origin}, viewport: {width: 1366, height: 768}});
        async function account(role) {
            const client = await context();
            const response = await client.request.post(origin + '/api/login/register', {
                data: {email: email(role), password: randomUUID() + 'Aa1!', firstName: role, lastName: token}
            });
            assert(response.ok(), await response.text());
            return client;
        }
        const owner = await account('owner');
        const manager = await account('manager');
        const outsider = await account('outsider');
        const request = (method, route, data, client = owner) => client.request[method](origin + '/api/pickup/' + route, {data});
        async function api(method, route, data, client) {
            const response = await request(method, route, data, client);
            assert(response.ok(), await response.text());
            return response.status() === 204 ? undefined : response.json();
        }
        chrisIds = sql(`DECLARE @new TABLE(Id int);
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender)
            OUTPUT inserted.Id INTO @new VALUES (N'Chris',N'Allport',1,N'Male'),(N'Chris',N'Allport',0,N'Female');
            SELECT Id FROM @new ORDER BY Id;`).split(/\s+/).map(Number);
        assert.equal(chrisIds.length, 2);
        const [chris, otherChris] = chrisIds;
        sql(`INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES
            (N'Jordan',N'${token}',0,N'Female'),(N'William',N'${token}',1,N'Male');
            ;WITH n AS (SELECT TOP(34) ROW_NUMBER() OVER(ORDER BY object_id) i FROM sys.objects)
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender)
            SELECT CONCAT(N'Chris ',i),N'${token}',1,N'Male' FROM n;`);
        const member = Number(sql(`SELECT Id FROM dbo.Player WHERE FirstName='Jordan' AND LastName='${token}';`));
        const william = Number(sql(`SELECT Id FROM dbo.Player WHERE FirstName='William' AND LastName='${token}';`));
        const settings = {name: 'Saturday Pickup ' + token, sport: 'Wallyball', timeZone: 'America/Detroit',
            weekday: 6, startTime: '18:00:00', durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 1, teamCount: 2, history: 'none', games: 1}};
        const series = 'series/' + (await api('post', 'series', settings)).id;
        let summary = await api('get', series);
        await api('put', series + '/players', {version: summary.version, playerIds: [member, william]});
        summary = await api('get', series);
        await api('put', series + '/players/' + member, {version: summary.version, displayName: 'Jordan Alias ' + token});
        summary = await api('get', series);
        await api('put', series + '/managers', {version: summary.version, email: email('manager'), assigned: true});
        const dates = {};
        for (const day of [5, 12, 19, 26]) {
            dates[day] = (await api('post', series + '/occurrences', {date: '2026-12-' + String(day).padStart(2, '0')})).id;
        }
        const session = id => 'sessions/' + id;
        const url = id => origin + '/pickup/' + id;
        const first = session(dates[5]);
        const decision = (id, registration) => session(id) + '/registrations/' + registration;
        const board = id => api('get', session(id) + '/workspace');
        const page = await owner.newPage();
        const review = page.getByRole('dialog', {name: 'Review Request to Play'});
        const panel = page.getByRole('region', {name: 'Requests to Play'});
        const signed = page.getByRole('region', {name: /Signed-In Players/});
        const requestList = page.getByRole('dialog', {name: 'Requests to Play'});
        const reviewButton = {name: 'Review Request', exact: true};

        async function submit(id, name, link = url(id)) {
            const visitor = await context();
            const phone = await visitor.newPage();
            await phone.setViewportSize({width: 390, height: 844});
            await phone.goto(link);
            await phone.getByLabel('Your name').fill(name);
            await phone.getByRole('button', {name: 'Request to Play'}).click();
            await expect(phone.getByText(/Request sent/)).toBeVisible();
            const pending = (await board(id)).players.filter(row => row.state === 1).find(row =>
                row.name.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase());
            assert(pending);
            return {visitor, phone, id: pending.id};
        }
        async function reviewFromWorkspace(id, name) {
            await page.goto(url(id) + '?tab=Players');
            await panel.getByRole('article').filter({hasText: name}).getByRole('button', reviewButton).click();
            await expect(review).toBeVisible();
        }
        async function pick(id) {
            await review.getByRole('radio', {name: new RegExp('ID ' + id + '\\b')}).check();
            await review.getByRole('button', {name: 'Add to Pickup and Approve'}).click();
            await expect(review).toHaveCount(0);
        }

        await page.goto(url(dates[5]) + '/sign-in');
        const decoded = await decodeDisplayedQr(page, page.locator('app-pickup-invitation-qr img'));
        assert.equal(decoded, url(dates[5]));
        const qr = await submit(dates[5], 'Chris Allport', decoded);
        const received = await board(dates[5]);
        assert.equal(received.playing, 0);
        assert.equal(received.players.filter(row => row.state === 1).length, 1);
        assert.equal(received.players.find(row => row.id === qr.id).playerId, null);
        const chrisRoute = decision(dates[5], qr.id);
        assert.equal((await request('get', chrisRoute + '/review', undefined, outsider)).status(), 404);
        assert.equal((await request('get', chrisRoute + '/review', undefined, qr.visitor)).status(), 401);
        assert.equal((await request('post', chrisRoute, {approve: true, playerId: chris}, qr.visitor)).status(), 401);
        assert.equal((await request('post', decision(dates[12], qr.id), {approve: true, playerId: chris})).status(), 404);
        const normalized = await api('get', chrisRoute + '/review?q=%20chris%20%20ALLPORT%20');
        assert.deepEqual(normalized.candidates.filter(candidate => candidate.exact).map(candidate => candidate.id).slice(0, 2), chrisIds);
        assert(normalized.candidates.every(candidate => !('email' in candidate) && !('accountId' in candidate)));
        const duplicateProfile = await request('post', chrisRoute, {approve: true,
            profile: {firstName: 'chris', lastName: 'allport', gender: 'Male'}});
        assert.equal(duplicateProfile.status(), 409);
        assert.deepEqual((await duplicateProfile.json()).matches.map(candidate => candidate.id).slice(0, 2), chrisIds);
        await reviewFromWorkspace(dates[5], 'Chris Allport');
        await expect(review.getByText('Chris Allport', {exact: true}).first()).toBeVisible();
        await expect(review.getByText(/Saturday Pickup.*December 5, 2026/)).toBeVisible();
        await expect(review.getByRole('button', {name: 'Add to Pickup and Approve'})).toHaveCount(0);
        await expect(review.getByRole('radio', {name: /Chris Allport.*Outside the recurring roster/})).toHaveCount(2);
        await pick(chris);
        await expect(panel).toHaveCount(0);
        await expect(page.locator('.pickup-roster').getByText('Chris Allport', {exact: true})).toHaveCount(1);
        await qr.phone.reload();
        await expect(qr.phone.getByText(/signed up/)).toBeVisible();
        await expect(qr.phone.getByRole('button', {name: 'Cancel Registration'})).toHaveCount(0);
        assert.equal((await request('post', first + '/leave', {}, qr.visitor)).status(), 409);
        const accepted = await board(dates[5]);
        assert.equal(accepted.players.find(row => row.id === qr.id).playerId, chris);
        assert.deepEqual(accepted.players.filter(row => row.state === 2 && row.playing).map(row => row.playerId), [chris]);
        const roster = (await api('get', series)).roster;
        assert.equal(roster.filter(player => player.id === chris).length, 1);
        assert(!roster.some(player => player.id === otherChris));
        for (const day of [12, 19]) {
            const later = await board(dates[day]);
            assert.equal(later.playing, 0);
            assert.equal(later.players.filter(row => row.playerId === chris && row.playing === false).length, 1);
        }
        const secondPhone = await context();
        await secondPhone.request.get(url(dates[5]));
        assert.equal((await request('post', first + '/walk-in', {name: '  CHRIS  ALLPORT  '}, secondPhone)).status(), 409);
        assert.equal((await request('post', chrisRoute, {approve: true, playerId: otherChris}, manager)).status(), 409);

        const alias = 'Jordan Alias ' + token;
        const jordan = await submit(dates[5], '   jordan  alias ' + token.toUpperCase());
        await page.goto(url(dates[5]) + '/sign-in');
        const previousMember = (await board(dates[5])).players.find(row => row.playerId === member && row.state === 2);
        await page.setViewportSize({width: 1920, height: 1080});
        await page.getByRole('button', {name: 'Fullscreen', exact: true}).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await page.getByRole('button', {name: 'Requests to Play (1)', exact: true}).click();
        await requestList.getByRole('button', reviewButton).click();
        await expect(review.getByRole('radio', {name: /Jordan.*Exact name match.*Series member.*On the session roster/})).toBeVisible();
        assert(await page.evaluate(() => document.fullscreenElement?.contains(document.querySelector('.cdk-overlay-container'))));
        await page.screenshot({path: path.join(output, 'fullscreen-review.png'), animations: 'disabled'});
        await pick(member);
        await expect(requestList).toHaveCount(0);
        await expect(signed.getByText(alias, {exact: true})).toHaveCount(1);
        await expect(signed.getByText('Male 1 · Female 1', {exact: true})).toBeVisible();
        await expect(page.getByRole('region', {name: 'Available players'}).getByRole('button', {name: 'Chris Allport', exact: true})).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        assert.equal((await board(dates[5])).players.find(row => row.id === previousMember.id).playing, true);
        assert.equal((await board(dates[5])).players.find(row => row.id === jordan.id).playerId, member);
        await page.reload();
        await expect(signed.getByRole('heading')).toHaveText('Signed-In Players 2');
        await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await page.getByRole('tab', {name: 'Scramble Teams'}).click();
        await page.getByRole('button', {name: 'Generate Scramble', exact: true}).click();
        await expect(page.getByRole('heading', {name: 'Scramble 1', exact: true})).toBeVisible();
        await expect.poll(async () => (await board(dates[5])).gameSets).toBe(1);
        const saved = (await board(dates[5])).sets[0];
        assert.equal(saved.board.teams.flat().filter(player => player.playerId === chris).length, 1);
        await api('put', first + '/sets/' + saved.id + '/scores', {version: saved.version, scores: [{matchup: 1, game: 1, first: 15, second: 11}]});
        const history = (await api('get', 'players/' + chris + '/history')).filter(game => game.id === dates[5]);
        assert.equal(history.length, 1);
        assert.equal(history[0].scoredGames, 1);

        await api('post', first + '/players', {playerIds: [william]});
        const bill = await submit(dates[5], 'Bill ' + token);
        const billRoute = decision(dates[5], bill.id);
        assert((await api('get', billRoute + '/review')).candidates.some(player => player.id === william && player.playing && !player.exact));
        const race = await Promise.all([request('post', billRoute, {approve: true, playerId: william}),
            request('post', billRoute, {approve: true, playerId: william}, manager)]);
        assert.deepEqual(race.map(response => response.status()).sort(), [200, 409]);
        assert.match((await race.find(response => response.ok()).json()).message, /already playing/);
        assert.equal((await race.find(response => !response.ok()).json()).state, 2);
        assert.equal((await board(dates[5])).players.filter(row => row.playerId === william && row.state === 2 && row.playing).length, 1);

        const novelName = 'Newcomer ' + token;
        const novel = await submit(dates[5], novelName);
        await reviewFromWorkspace(dates[5], novelName);
        await expect(review.getByText('No existing players found for this name.')).toBeVisible();
        for (const theme of ['classic', 'charcoal']) {
            await page.evaluate(value => localStorage.setItem('league-hub-appearance', value), theme);
            await reviewFromWorkspace(dates[5], novelName);
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            await review.getByLabel('Search player directory').fill('Chris');
            await review.getByRole('button', {name: 'Search', exact: true}).click();
            await expect(review.getByRole('radio').first()).toBeVisible();
            assert(await review.locator('.match-list').evaluate(element => element.scrollHeight > element.clientHeight));
            const choice = review.getByRole('radio', {name: new RegExp('ID ' + chris + '\\b')});
            await choice.check();
            for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
                await page.setViewportSize({width, height: 844});
                const bounds = await review.boundingBox();
                assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= 845);
                try {
                    await expect.poll(() => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
                } catch (error) {
                    await page.screenshot({path: path.join(output, 'overflow-' + width + '.png'), animations: 'disabled'});
                    const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')]
                        .map(node => ({tag: node.tagName, className: node.getAttribute('class'), right: node.getBoundingClientRect().right}))
                        .filter(node => node.right > innerWidth).sort((a, b) => b.right - a.right).slice(0, 12));
                    console.error('Overflow at width', width, overflow);
                    throw error;
                }
                assert(await choice.evaluate(input => {
                    const label = input.closest('label');
                    const name = label.querySelector('strong').getBoundingClientRect();
                    return name.width > 40 && name.right < label.getBoundingClientRect().right;
                }));
                await expect(review.getByRole('button', {name: 'Add to Pickup and Approve'})).toBeInViewport();
                await page.screenshot({path: path.join(output, theme + '-' + width + '.png'), animations: 'disabled'});
            }
            await review.getByRole('button', {name: 'Cancel'}).click();
        }
        await page.setViewportSize({width: 390, height: 440});
        await reviewFromWorkspace(dates[5], novelName);
        await review.getByRole('button', {name: 'Create New Player'}).click();
        const create = page.getByRole('dialog', {name: 'Create New Player'});
        await expect(create.getByLabel('First name')).toHaveValue('Newcomer');
        await expect(create.getByLabel('Last name')).toHaveValue(token);
        await create.getByLabel('Gender').selectOption('Female');
        await expect(create.getByRole('button', {name: 'Create and Approve'})).toBeInViewport();
        await create.getByRole('button', {name: 'Create and Approve'}).click();
        await expect(page.locator('.pickup-roster').getByText(novelName, {exact: true})).toHaveCount(1);
        const createdId = (await board(dates[5])).players.find(row => row.id === novel.id).playerId;
        assert(createdId > 0);
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.Player WHERE FirstName=N'Newcomer' AND LastName=N'${token}';`), '1');
        assert.equal((await request('post', decision(dates[5], novel.id), {approve: true,
            profile: {firstName: 'Newcomer', lastName: token, gender: 'Female'}}, manager)).status(), 409);

        const guest = await submit(dates[5], 'Guest ' + token);
        await reviewFromWorkspace(dates[5], 'Guest ' + token);
        await review.getByRole('button', {name: 'Approve as Guest'}).click();
        await expect(page.locator('.pickup-roster').getByText('Guest ' + token, {exact: true})).toHaveCount(1);
        assert.equal((await board(dates[5])).players.find(row => row.id === guest.id).playerId, null);
        const decline = await submit(dates[5], 'Decline ' + token);
        await reviewFromWorkspace(dates[5], 'Decline ' + token);
        await review.getByRole('button', {name: 'Decline Request'}).click();
        await expect(review).toHaveCount(0);
        await expect(panel).toHaveCount(0);
        assert.equal((await board(dates[5])).players.find(row => row.id === decline.id).state, 4);
        assert.equal((await request('post', first + '/walk-in', {name: 'Decline ' + token}, secondPhone)).status(), 409);

        const closed = await submit(dates[19], 'Closed ' + token);
        const version = (await board(dates[19])).attendanceVersion;
        await api('post', session(dates[19]) + '/lifecycle', {complete: true, attendanceVersion: version});
        assert.equal((await request('post', decision(dates[19], closed.id), {approve: true, playerId: chris})).status(), 409);
        const cancelled = await submit(dates[12], 'Cancelled ' + token);
        await api('post', session(dates[12]) + '/cancel?attendanceVersion=' + (await board(dates[12])).attendanceVersion, {});
        assert.equal((await request('post', decision(dates[12], cancelled.id), {approve: true, playerId: chris})).status(), 409);
        const oldPhone = await context();
        await oldPhone.request.get(url(dates[26]));
        await api('delete', session(dates[26]) + '/occurrence?attendanceVersion=' + (await board(dates[26])).attendanceVersion);
        assert.equal((await request('post', session(dates[26]) + '/walk-in', {name: 'Removed ' + token}, oldPhone)).status(), 404);

        const one = (await api('post', 'sessions', {name: 'One Time ' + token, sport: 'Wallyball',
            venue: 'Request Review Gym ' + token, address: token + ' Fixture Way', city: 'Fixtureville',
            timeZone: 'America/Detroit', startNow: true, visibility: 0, capacity: 2})).id;
        await submit(one, 'Chris Allport');
        const fullRequest = await submit(one, 'Capacity ' + token);
        await api('post', session(one) + '/players', {playerIds: [william]});
        await reviewFromWorkspace(one, 'Chris Allport');
        await pick(otherChris);
        await expect(page.locator('.pickup-roster').getByText('Chris Allport')).toHaveCount(1);
        assert.equal((await board(one)).players.filter(row => row.state === 2 && row.playing && row.playerId === otherChris).length, 1);
        assert(!(await api('get', series)).roster.some(player => player.id === otherChris));
        assert.equal((await request('post', decision(one, fullRequest.id), {approve: true,
            profile: {firstName: 'Capacity', lastName: token, gender: 'Female'}})).status(), 409);
        assert.equal((await board(one)).players.find(row => row.id === fullRequest.id).state, 1);
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.Player WHERE FirstName=N'Capacity' AND LastName=N'${token}';`), '0');
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.[User] WHERE LastName=N'${token}';`), '3');
        console.log('Pickup request review passed. Screenshots: ' + output);
    } finally {
        await browser.close();
        sql(`SET XACT_ABORT ON; BEGIN TRANSACTION;
            DECLARE @accounts TABLE(Id int PRIMARY KEY);
            INSERT @accounts SELECT UserId FROM dbo.[User] WHERE LastName=N'${token}'
                AND Email IN (N'${email('owner')}',N'${email('manager')}',N'${email('outsider')}');
            DECLARE @sessions TABLE(Id uniqueidentifier PRIMARY KEY);
            INSERT @sessions SELECT Id FROM dbo.PickupSession WHERE OrganizerId IN (SELECT Id FROM @accounts);
            DECLARE @venues TABLE(Id int PRIMARY KEY);
            INSERT @venues SELECT DISTINCT VenueId FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions) AND VenueId IS NOT NULL;
            DELETE FROM dbo.PickupScoreRevision WHERE GameSetId IN (SELECT Id FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions));
            DELETE FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts));
            DELETE FROM dbo.PickupSeriesManager WHERE SeriesId IN (SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts));
            DELETE FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts);
            DELETE FROM dbo.PickupVenue WHERE Id IN (SELECT Id FROM @venues) AND Name=N'Request Review Gym ${token}';
            DELETE FROM dbo.Player WHERE LastName=N'${token}' OR Id IN (${chrisIds.join(',') || 'NULL'});
            DELETE FROM dbo.[User] WHERE UserId IN (SELECT Id FROM @accounts);
            COMMIT;`);
    }
}, undefined, '2026-12-04T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
