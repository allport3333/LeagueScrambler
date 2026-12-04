const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const jsQR = require('jsqr');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const token = randomBytes(6).toString('hex');
const seriesName = 'QR Saturday ' + token;
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
const inbox = path.join(process.env.LOCALAPPDATA, 'LeagueHub', 'PickupTest', 'mail');

const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q', "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
    {encoding: 'utf8'}).trim();

function cleanup() {
    sql(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @accounts TABLE (Id int PRIMARY KEY);
        INSERT @accounts SELECT UserId FROM dbo.[User]
            WHERE LastName=N'${token}' AND Email IN (N'qr-manager-${token}@example.invalid',
                N'qr-visitor-${token}@example.invalid', N'qr-new-${token}@example.invalid', N'qr-member-${token}@example.invalid');
        DECLARE @series TABLE (Id uniqueidentifier PRIMARY KEY);
        INSERT @series SELECT Id FROM dbo.PickupSeries WHERE Name=N'${seriesName}' AND OrganizerId IN (SELECT Id FROM @accounts);
        DECLARE @sessions TABLE (Id uniqueidentifier PRIMARY KEY);
        INSERT @sessions SELECT Id FROM dbo.PickupSession WHERE SeriesId IN (SELECT Id FROM @series);
        DECLARE @players TABLE (Id int PRIMARY KEY);
        INSERT @players SELECT PlayerId FROM dbo.UsersPlayer WHERE UserId IN (SELECT Id FROM @accounts);
        DELETE FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions);
        DELETE FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions);
        DELETE FROM dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM @series);
        DELETE FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series);
        DELETE FROM dbo.UsersPlayer WHERE UserId IN (SELECT Id FROM @accounts);
        DELETE FROM dbo.Player WHERE Id IN (SELECT Id FROM @players) AND LastName=N'${token}';
        DELETE FROM dbo.[User] WHERE UserId IN (SELECT Id FROM @accounts);
        IF EXISTS (SELECT 1 FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions))
            OR EXISTS (SELECT 1 FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions))
            OR EXISTS (SELECT 1 FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series))
            OR EXISTS (SELECT 1 FROM dbo.[User] WHERE UserId IN (SELECT Id FROM @accounts))
            THROW 51000,'Pickup QR test fixture cleanup failed',1;
        COMMIT;`);
}

async function decodeDisplayedQr(page, image) {
    const screenshot = await image.screenshot({scale: 'css'});
    const pixels = await page.evaluate(async base64 => {
        const blob = await (await fetch('data:image/png;base64,' + base64)).blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return {width: bitmap.width, height: bitmap.height,
            rgba: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data]};
    }, screenshot.toString('base64'));
    assert(pixels.width >= 190, 'Displayed code should remain large enough to scan');
    return jsQR(Uint8ClampedArray.from(pixels.rgba), pixels.width, pixels.height)?.data;
}

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), 'leaguehub-pickup-qr-'));
    const email = role => 'qr-' + role.toLowerCase() + '-' + token + '@example.invalid';
    const password = randomBytes(24).toString('hex') + 'Aa1!';
    const dateLabel = date => new Intl.DateTimeFormat('en-US', {weekday: 'short', month: 'short', day: 'numeric',
        year: 'numeric', timeZone: 'UTC'}).format(new Date(date));
    const state = id => 'sessions/' + id;
    const guestFiles = [];
    try {
        async function context() {
            return browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'],
                viewport: {width: 390, height: 844}, extraHTTPHeaders: {Origin: origin}});
        }
        async function account(actor, role) {
            const result = await actor.request.post(origin + '/api/login/register',
                {data: {email: email(role), password, firstName: role, lastName: token}});
            assert(result.ok(), await result.text());
            return (await result.json()).userId;
        }
        const manager = await context();
        await account(manager, 'Manager');
        const request = (actor, method, endpoint, data) => actor.request[method](origin + '/api/pickup/' + endpoint, {data});
        async function ok(method, endpoint, data, actor = manager) {
            const result = await request(actor, method, endpoint, data);
            assert(result.ok(), await result.text());
            return result.status() === 204 ? undefined : result.json();
        }
        const seriesId = (await ok('post', 'series', {name: seriesName, sport: 'Wallyball', timeZone: 'America/Detroit', weekday: 6,
            durationMinutes: 120, status: 'Active', defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2,
                balanced: false, history: 'none', games: 1}})).id;
        const series = 'series/' + seriesId;
        const firstDate = (await ok('get', series)).nextDate;
        const later = new Date(firstDate + 'T12:00:00Z');
        later.setUTCDate(later.getUTCDate() + 7);
        const secondDate = later.toISOString().slice(0, 10);
        const first = (await ok('post', series + '/occurrences', {date: firstDate})).id;
        const second = (await ok('post', series + '/occurrences', {date: secondDate})).id;
        const managerPage = await manager.newPage();
        await managerPage.goto(origin + '/pickup/' + second + '/sign-in');
        const qr = managerPage.locator('app-pickup-invitation-qr');
        const image = qr.getByRole('img');
        await expect(qr).toContainText(dateLabel(secondDate));
        await expect(qr).toContainText(seriesName);
        await expect(managerPage.getByRole('button', {name: 'Add Walk-In Guest'})).toBeVisible();
        const decoded = await decodeDisplayedQr(managerPage, image);
        assert.equal(decoded, origin + '/pickup/' + second);
        for (const width of widths) {
            await managerPage.setViewportSize({width, height: width <= 430 ? 844 : 1080});
            assert(await managerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await managerPage.screenshot({path: path.join(screenshots, 'sign-in-' + width + '.png')});
        }
        await managerPage.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await managerPage.getByRole('tab', {name: 'Invite Players'}).click();
        await managerPage.getByRole('button', {name: 'Copy Invitation Link'}).click();
        assert.equal(await managerPage.evaluate(() => navigator.clipboard.readText()), decoded);
        await managerPage.locator('mat-snack-bar-container').getByRole('button', {name: 'OK'}).click();
        await managerPage.setViewportSize({width: 390, height: 844});
        await managerPage.getByRole('button', {name: 'Show QR Code'}).click();
        assert.equal(await decodeDisplayedQr(managerPage, image), decoded);
        await managerPage.screenshot({path: path.join(screenshots, 'workspace-390.png')});
        await managerPage.getByRole('button', {name: 'Hide QR Code'}).click();
        await expect(image).toHaveCount(0);

        const visitor = await context();
        const visitorId = await account(visitor, 'Visitor');
        await visitor.request.post(origin + '/api/login/logout', {data: {}});
        const player = await visitor.newPage();
        await player.goto(decoded);
        await expect(player.getByRole('heading', {name: seriesName})).toBeVisible();
        await expect(player.getByText(dateLabel(secondDate), {exact: true})).toBeVisible();
        await expect(player.getByRole('link', {name: 'Create an Account'})).toBeVisible();
        assert.equal((await ok('get', state(second) + '/workspace')).players.length, 0);
        await player.getByRole('link', {name: 'Request to Play'}).click();
        await player.locator('#loginEmail').fill(email('Visitor'));
        await player.locator('#loginPassword').fill(password);
        await player.getByRole('button', {name: 'Sign In', exact: true}).click();
        await expect(player).toHaveURL(decoded);
        const waiting = player.getByText('Waiting for manager approval');
        await expect(waiting).toBeVisible();
        await player.reload();
        await expect(waiting).toBeVisible();
        await Promise.all([ok('post', state(second) + '/join', {}, visitor), ok('post', state(second) + '/join', {}, visitor)]);

        await managerPage.goto(decoded + '?tab=Players');
        const requests = managerPage.getByRole('region', {name: 'Requests to Play'});
        await expect(requests.getByRole('button', {name: 'Approve'})).toHaveCount(1);
        let board = await ok('get', state(second) + '/workspace');
        assert.equal(board.players.length, 1);
        assert.equal(board.playing, 0);
        assert.equal((await request(visitor, 'post', state(second) + '/registrations/' + board.players[0].id, {approve: true})).status(), 404);
        await requests.getByRole('button', {name: 'Approve'}).click();
        await expect(requests).toHaveCount(0);
        await expect(managerPage.locator('.pickup-roster').getByText('Visitor ' + token)).toHaveCount(1);
        await ok('post', state(second) + '/registrations/' + board.players[0].id, {approve: true});
        await managerPage.reload();
        await managerPage.getByRole('tab', {name: 'Scramble Teams'}).click();
        await expect(managerPage.getByText('1 playing participants.', {exact: false})).toBeVisible();
        await managerPage.getByText('Choose players for this game set').click();
        await expect(managerPage.getByRole('checkbox', {name: 'Visitor ' + token})).toBeChecked();
        await player.reload();
        await expect(player.getByText('You’re signed up')).toBeVisible();
        board = await ok('get', state(second) + '/workspace');
        assert.equal(board.playing, 1);
        assert.equal(board.players.length, 1);
        assert.equal(board.players[0].playerId, null);
        assert.equal((await ok('get', state(first) + '/workspace')).players.length, 0);
        assert.equal((await ok('get', series)).roster.length, 0);
        assert.equal(sql('SELECT COUNT(*) FROM dbo.UsersPlayer WHERE UserId=' + visitorId), '0');
        assert.equal(sql('SELECT COUNT(*) FROM dbo.UserLeague WHERE UserId=' + visitorId), '0');

        const newcomer = await context();
        const newPage = await newcomer.newPage();
        await newPage.goto(decoded);
        await newPage.getByRole('link', {name: 'Create an Account'}).click();
        for (const [field, value] of [['Email:', email('New')], ['Password:', password], ['Confirm Password:', password],
            ['First Name:', 'New'], ['Last Name:', token]]) await newPage.getByLabel(field, {exact: true}).fill(value);
        await newPage.getByRole('button', {name: 'Submit'}).click();
        await expect(newPage).toHaveURL(decoded);
        const requestToPlay = newPage.getByRole('button', {name: 'Request to Play'});
        await expect(requestToPlay).toBeVisible();
        assert.equal((await ok('get', state(second) + '/workspace')).players.length, 1);
        await requestToPlay.click();
        await expect(newPage.getByText('Waiting for manager approval')).toBeVisible();
        await managerPage.goto(decoded + '?tab=Players');
        await requests.getByRole('button', {name: 'Decline'}).click();
        await expect(requests).toHaveCount(0);
        await newPage.reload();
        await expect(newPage.getByText('Your registration: Declined')).toBeVisible();
        await expect(requestToPlay).toHaveCount(0);
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 1);

        const guest = await (await context()).newPage();
        await guest.goto(decoded);
        const before = new Set(await fs.readdir(inbox));
        await guest.getByRole('button', {name: 'Join as Guest'}).click();
        await guest.getByLabel('Name', {exact: true}).fill('Guest ' + token);
        await guest.getByLabel('Email address', {exact: true}).fill(email('Guest'));
        await guest.getByRole('button', {name: 'Request to Play'}).click();
        await expect(guest.getByText('Check your email for a verification link.', {exact: false})).toBeVisible();
        let verification;
        for (const file of (await fs.readdir(inbox)).filter(file => !before.has(file))) {
            const fullPath = path.join(inbox, file);
            const mail = (await fs.readFile(fullPath, 'utf8')).replace(/=\r?\n/g, '').replace(/=3D/g, '=');
            if (!mail.includes(email('Guest'))) continue;
            guestFiles.push(fullPath);
            verification = mail.match(/https:\/\/localhost:5003\/pickup\/[\w-]+#verify=[A-F\d]{64}/)?.[0];
        }
        assert(verification?.startsWith(decoded + '#verify='));
        await guest.goto(verification);
        await expect(guest.getByText('Waiting for manager approval')).toBeVisible();
        await expect(guest).toHaveURL(decoded);
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 1);
        await managerPage.reload();
        await requests.getByRole('button', {name: 'Approve'}).click();
        await guest.reload();
        await expect(guest.getByText('You’re signed up')).toBeVisible();

        const member = await context();
        await account(member, 'Member');
        const profile = await member.request.post(origin + '/api/scrambledata/CreateAndClaimPlayer',
            {data: {firstName: 'Member', lastName: token, gender: 'Male'}});
        assert(profile.ok(), await profile.text());
        const {playerId} = await (await member.request.get(origin + '/api/login/getusersplayer')).json();
        await ok('put', series + '/players', {version: (await ok('get', series)).version, playerIds: [playerId]});
        const memberPage = await member.newPage();
        await memberPage.goto(decoded);
        await memberPage.getByRole('button', {name: 'Join Game'}).click();
        await expect(memberPage.getByText('You’re signed up')).toBeVisible();
        await memberPage.getByRole('button', {name: 'Cancel Registration'}).click();
        await expect(memberPage.getByRole('button', {name: 'Join Game'})).toBeVisible();
        await ok('post', state(second) + '/players', {playerIds: [playerId]});
        await memberPage.reload();
        await expect(memberPage.getByText('You’re signed up')).toBeVisible();
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 3);
        assert.equal((await ok('get', state(first) + '/workspace')).playing, 0);
        assert.deepEqual((await ok('get', series)).roster.map(row => row.id), [playerId]);

        await ok('post', state(second) + '/cancel', {});
        await managerPage.goto(decoded + '/sign-in');
        await expect(managerPage.getByText('Sign In Locked')).toBeVisible();
        await expect(qr).toHaveCount(0);
        await player.reload();
        await expect(player).toHaveURL(decoded);
        await expect(player.getByText('Session cancelled.', {exact: false})).toBeVisible();
        await expect(player.getByText(dateLabel(secondDate), {exact: true})).toBeVisible();
        console.log('Pickup QR and dated approval checks passed. Screenshots: ' + screenshots);
    } finally {
        await browser.close();
        cleanup();
        await Promise.all(guestFiles.map(file => fs.unlink(file)));
    }
}).catch(error => { console.error(error); process.exitCode = 1; });
