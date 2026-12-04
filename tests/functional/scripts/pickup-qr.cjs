const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {chromium, devices, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');
const {decodeDisplayedQr} = require('../helpers/pickup-qr.cjs');

const token = randomBytes(6).toString('hex');
const seriesName = 'QR Saturday ' + token;
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];

const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q', "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
    {encoding: 'utf8'}).trim();

function cleanup() {
    sql(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @accounts TABLE (Id int PRIMARY KEY);
        INSERT @accounts SELECT UserId FROM dbo.[User]
            WHERE LastName=N'${token}' AND Email IN (N'qr-manager-${token}@example.invalid', N'qr-member-${token}@example.invalid');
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

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), 'leaguehub-pickup-qr-'));
    const email = role => 'qr-' + role.toLowerCase() + '-' + token + '@example.invalid';
    const password = randomBytes(24).toString('hex') + 'Aa1!';
    const dateLabel = date => new Intl.DateTimeFormat('en-US', {weekday: 'short', month: 'short', day: 'numeric',
        year: 'numeric', timeZone: 'UTC'}).format(new Date(date));
    const state = id => 'sessions/' + id;
    try {
        async function context(mobile = false) {
            return browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'],
                ...(mobile ? devices['Pixel 7'] : {}), viewport: {width: 390, height: 844}, extraHTTPHeaders: {Origin: origin}});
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
            startTime: '18:00:00', durationMinutes: 120, status: 'Active', defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2,
                balanced: false, history: 'none', games: 1}})).id;
        const series = 'series/' + seriesId;
        const firstDate = '2026-12-05';
        const secondDate = '2026-12-12';
        const secondSchedule = new RegExp(dateLabel(secondDate) + ', 6:00 PM to 8:00 PM E[DS]T');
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
        for (const [width, height] of [[1366, 768], [390, 844], [768, 1024], [844, 390]]) {
            await managerPage.setViewportSize({width, height});
            assert.equal(await decodeDisplayedQr(managerPage, image, 170), decoded);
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

        const member = await context();
        const memberId = await account(member, 'Member');
        const profile = await member.request.post(origin + '/api/scrambledata/CreateAndClaimPlayer',
            {data: {firstName: 'Member', lastName: token, gender: 'Male'}});
        assert(profile.ok(), await profile.text());
        const {playerId} = await (await member.request.get(origin + '/api/login/getusersplayer')).json();
        const displayName = 'Member ' + token;
        const identitySnapshot = () => sql(`SELECT
            (SELECT COUNT(*) FROM dbo.[User] WHERE LastName=N'${token}'),
            (SELECT COUNT(*) FROM dbo.Player WHERE LastName=N'${token}'),
            (SELECT COUNT(*) FROM dbo.UsersPlayer WHERE UserId=${memberId}),
            (SELECT COUNT(*) FROM dbo.UserLeague WHERE UserId=${memberId}),
            (SELECT COUNT(*) FROM dbo.PlayersLeague WHERE PlayerId=${playerId}),
            (SELECT COUNT(*) FROM dbo.PickupSeriesPlayer WHERE SeriesId='${seriesId}');
        `);
        const identities = identitySnapshot();
        const visitor = await context(true);
        const player = await visitor.newPage();
        await player.goto(decoded);
        const secondVisitor = await context(true);
        const secondPhone = await secondVisitor.newPage();
        await secondPhone.goto(decoded);
        await expect(player.getByRole('heading', {name: seriesName})).toBeVisible();
        await expect(player.getByText(secondSchedule)).toBeVisible();
        await expect(player.getByRole('link', {name: 'Sign in', exact: true})).toBeVisible();
        await expect(player.locator('.pickup-walk-in input')).toHaveCount(1);
        await expect(player.getByRole('button', {name: 'Join as Guest'})).toHaveCount(0);
        const beforeScan = await ok('get', state(second) + '/workspace');
        assert.equal(beforeScan.players.length, 0);
        const nameInput = player.getByLabel('Your name');
        const requestToPlay = player.getByRole('button', {name: 'Request to Play'});
        await expect(requestToPlay).toBeDisabled();
        for (const width of widths) {
            await player.setViewportSize({width, height: width <= 430 ? 844 : 1080});
            assert(await player.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            for (const control of [nameInput, requestToPlay]) {
                const bounds = await control.boundingBox();
                assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= player.viewportSize().height,
                    'The signup form must be above the fold at ' + width + 'px.');
            }
            await player.screenshot({path: path.join(screenshots, 'walk-in-' + width + '.png')});
        }
        await player.setViewportSize({width: 390, height: 844});
        const names = ['Chris Allport', ' chris  allport '];
        const phones = [player, secondPhone];
        await Promise.all([nameInput.fill(names[0]), secondPhone.getByLabel('Your name').fill(names[1])]);
        const submissions = phones.map(phone => phone.waitForResponse(response =>
            response.url().endsWith('/' + second + '/walk-in') && response.request().method() === 'POST'));
        await Promise.all(phones.map(phone => phone.getByRole('button', {name: 'Request to Play'}).tap()));
        const results = await Promise.all(submissions);
        assert.deepEqual(results.map(response => response.status()).sort(), [200, 409]);
        const winnerIndex = results.findIndex(response => response.ok());
        const winningPhone = phones[winnerIndex];
        const otherPhone = phones[1 - winnerIndex];
        const winningContext = winnerIndex === 0 ? visitor : secondVisitor;
        const registeredName = winnerIndex === 0 ? 'Chris Allport' : 'chris allport';
        const duplicateMessage = 'That name has already been used for this game. Please see the organizer if you need help.';
        const waitingMessage = 'Request sent. The organizer will confirm your spot.';
        assert.deepEqual(await results[1 - winnerIndex].json(), {code: 'pickup-name-used', message: duplicateMessage});
        await expect(otherPhone.getByRole('alert')).toHaveText(duplicateMessage);
        await expect(otherPhone.getByText(waitingMessage)).toHaveCount(0);
        await expect(winningPhone.getByText(waitingMessage)).toBeVisible();
        await winningPhone.reload();
        await expect(winningPhone.getByText(waitingMessage)).toBeVisible();
        await expect(winningPhone.getByRole('button', {name: 'Request to Play'})).toHaveCount(0);
        const rescan = await winningContext.newPage();
        await rescan.goto(decoded);
        await expect(rescan.getByText(waitingMessage)).toBeVisible();
        await Promise.all(names.map(name => ok('post', state(second) + '/walk-in', {name}, winningContext)));

        await managerPage.goto(decoded + '?tab=Players');
        const requests = managerPage.getByRole('region', {name: 'Requests to Play'});
        await expect(requests.getByRole('button', {name: 'Review Request'})).toHaveCount(1);
        let board = await ok('get', state(second) + '/workspace');
        assert.equal(board.players.length, 1);
        assert.equal(board.players[0].name, registeredName);
        assert.equal(board.playing, 0);
        assert.equal(board.attendanceVersion, beforeScan.attendanceVersion + 1);
        assert.equal((await request(visitor, 'post', state(second) + '/registrations/' + board.players[0].id, {approve: true})).status(), 401);
        await requests.getByRole('button', {name: 'Review Request'}).click();
        await managerPage.getByRole('dialog').getByRole('button', {name: 'Approve as Guest'}).click();
        await expect(requests).toHaveCount(0);
        await expect(managerPage.locator('.pickup-roster').getByText(registeredName, {exact: true})).toHaveCount(1);
        await ok('post', state(second) + '/registrations/' + board.players[0].id, {approve: true});
        await managerPage.reload();
        await managerPage.getByRole('tab', {name: 'Scramble Teams'}).click();
        await expect(managerPage.getByText('1 playing participants.', {exact: false})).toBeVisible();
        await managerPage.getByText('Choose players for this game set').click();
        await expect(managerPage.getByRole('checkbox', {name: registeredName, exact: true})).toBeChecked();
        await winningPhone.reload();
        await expect(winningPhone.getByText('You’re signed up')).toBeVisible();
        await otherPhone.getByRole('button', {name: 'Request to Play'}).tap();
        await expect(otherPhone.getByRole('alert')).toHaveText(duplicateMessage);
        await expect(otherPhone.getByText('You’re signed up')).toHaveCount(0);
        board = await ok('get', state(second) + '/workspace');
        assert.equal(board.playing, 1);
        assert.equal(board.players.length, 1);
        assert.equal(board.players[0].playerId, null);
        assert.equal((await ok('get', state(first) + '/workspace')).players.length, 0);
        assert.equal((await ok('get', series)).roster.length, 0);
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.PickupRegistration WHERE SessionId='${second}' AND AccountId IS NULL
            AND PlayerId IS NULL AND VerifiedUtc IS NULL AND State=2;`), '1');
        assert.equal(identitySnapshot(), identities);

        // A cancelled guest request belongs only to the browser with the verified cookie.
        const guestRow = board.players[0];
        const restore = state(second) + '/registrations/' + guestRow.id + '/restore';
        await winningPhone.getByRole('button', {name: 'Cancel Registration'}).click();
        await expect(winningPhone.getByText('Your registration: Cancelled')).toBeVisible();
        await winningPhone.reload();
        await expect(winningPhone.getByText('Your registration: Cancelled')).toBeVisible();
        await expect(winningPhone.getByRole('button', {name: 'Request to Play'})).toHaveCount(0);
        await expect(otherPhone.getByLabel('Your name')).toBeVisible();
        assert.equal((await ok('get', state(second), undefined, secondVisitor === winningContext ? visitor : secondVisitor)).guestRequest, null);
        assert.equal((await request(winningContext, 'post', restore, {})).status(), 401);
        assert.equal((await request(member, 'post', restore, {})).status(), 404);
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 0);
        await managerPage.goto(decoded + '?tab=Players');
        await managerPage.getByText('Cancelled Guest Requests', {exact: true}).click();
        await managerPage.getByRole('button', {name: 'Restore Request'}).click();
        await expect(requests.getByText(registeredName, {exact: true})).toBeVisible();
        await winningPhone.reload();
        await expect(winningPhone.getByText(waitingMessage)).toBeVisible();
        assert.equal((await ok('get', state(second) + '/workspace')).players[0].id, guestRow.id);
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 0);
        await ok('post', state(second) + '/registrations/' + guestRow.id, {approve: true});

        const firstUrl = origin + '/pickup/' + first;
        await winningPhone.goto(firstUrl);
        await winningPhone.getByLabel('Your name').fill(names[0]);
        await winningPhone.getByRole('button', {name: 'Request to Play'}).tap();
        await expect(winningPhone.getByText(waitingMessage)).toBeVisible();
        await managerPage.goto(firstUrl + '?tab=Players');
        await expect(requests.getByText('Chris Allport', {exact: true})).toBeVisible();
        assert.equal((await ok('get', state(first) + '/workspace')).players.length, 1);
        await requests.getByRole('button', {name: 'Decline'}).click();
        await expect(requests).toHaveCount(0);
        await winningPhone.reload();
        await expect(winningPhone.getByText('Your registration: Declined')).toBeVisible();
        await expect(winningPhone.getByRole('button', {name: 'Request to Play'})).toHaveCount(0);
        await otherPhone.goto(firstUrl);
        await otherPhone.getByLabel('Your name').fill(names[1]);
        await otherPhone.getByRole('button', {name: 'Request to Play'}).tap();
        await expect(otherPhone.getByRole('alert')).toHaveText(duplicateMessage);
        await expect(otherPhone.getByText('Your registration: Declined')).toHaveCount(0);
        await winningPhone.getByRole('button', {name: 'Request for a Different Guest'}).click();
        await winningPhone.getByLabel('Your name').fill(names[1]);
        await winningPhone.getByRole('button', {name: 'Request to Play'}).tap();
        await expect(winningPhone.getByRole('alert')).toHaveText(duplicateMessage);
        assert.deepEqual((await ok('get', state(first) + '/workspace')).players.map(row => row.state), [4]);
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 1);
        assert.equal(identitySnapshot(), identities);

        // A real account cancellation must disappear on a same-page sign-in recheck or rescan.
        await ok('post', state(first) + '/join', {}, member);
        await ok('post', state(first) + '/leave', {}, member);
        const memberPage = await member.newPage();
        await memberPage.goto(firstUrl);
        await expect(memberPage.getByText('Your registration: Cancelled')).toBeVisible();
        await expect(memberPage.getByLabel('Your name')).toHaveCount(0);
        const logout = await member.request.post(origin + '/api/login/logout', {data: {}});
        assert(logout.ok(), await logout.text());
        // A Back navigation can restore the old DOM. Trigger the app's real bfcache recheck.
        await memberPage.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
        await expect(memberPage.getByLabel('Your name')).toBeVisible();
        await expect(memberPage.getByText('Your registration: Cancelled')).toHaveCount(0);
        await memberPage.reload();
        await expect(memberPage.getByLabel('Your name')).toBeVisible();
        const anonymous = await ok('get', state(first), undefined, member);
        assert.equal(anonymous.registration, null);
        assert.equal(anonymous.guestRequest, null);
        assert.equal(anonymous.authenticated, false);
        await memberPage.setViewportSize({width: 390, height: 844});
        await memberPage.screenshot({path: path.join(screenshots, 'after-account-logout-390.png')});
        await memberPage.getByLabel('Your name').fill(' member  ' + token + ' ');
        await memberPage.getByRole('button', {name: 'Request to Play'}).click();
        await expect(memberPage.getByRole('alert')).toHaveText(duplicateMessage);
        await memberPage.getByLabel('Your name').fill('Walk In ' + token);
        await memberPage.getByRole('button', {name: 'Request to Play'}).click();
        await expect(memberPage.getByText(waitingMessage)).toBeVisible();
        await memberPage.screenshot({path: path.join(screenshots, 'request-confirmed-390.png')});
        await memberPage.getByRole('link', {name: 'Sign in', exact: true}).click();
        await memberPage.locator('#loginEmail').fill(email('Member'));
        await memberPage.locator('#loginPassword').fill(password);
        await memberPage.getByRole('button', {name: 'Sign In', exact: true}).click();
        await expect(memberPage).toHaveURL(firstUrl);
        await expect(memberPage.getByText('Your registration: Cancelled')).toBeVisible();
        await expect(memberPage.getByText(waitingMessage)).toHaveCount(0);
        const authenticated = await ok('get', state(first), undefined, member);
        assert.equal(authenticated.authenticated, true);
        assert.equal(authenticated.registration, 3);
        assert.equal(authenticated.guestRequest, null);

        // An expired guest cookie neither identifies a visitor nor blocks a fresh request.
        await member.request.post(origin + '/api/login/logout', {data: {}});
        sql(`UPDATE dbo.PickupRegistration SET AccessExpiresUtc=SYSUTCDATETIME()
            WHERE SessionId='${first}' AND Name=N'Walk In ${token}' AND AccountId IS NULL;`);
        const expired = await request(member, 'post', state(first) + '/walk-in', {name: 'Walk In ' + token});
        assert.equal(expired.status(), 409);
        assert.match((await expired.json()).message, /expired/);
        await memberPage.reload();
        await memberPage.getByLabel('Your name').fill('Different Walk In ' + token);
        await memberPage.getByRole('button', {name: 'Request to Play'}).click();
        await expect(memberPage.getByText(waitingMessage)).toBeVisible();

        await ok('put', series + '/players', {version: (await ok('get', series)).version, playerIds: [playerId]});
        await memberPage.goto(decoded);
        await memberPage.getByRole('link', {name: 'Sign in', exact: true}).click();
        await memberPage.locator('#loginEmail').fill(email('Member'));
        await memberPage.locator('#loginPassword').fill(password);
        await memberPage.getByRole('button', {name: 'Sign In', exact: true}).click();
        await expect(memberPage).toHaveURL(decoded);
        await memberPage.getByRole('button', {name: 'Join Game'}).click();
        await expect(memberPage.getByText('You’re signed up')).toBeVisible();
        await memberPage.getByRole('button', {name: 'Cancel Registration'}).click();
        await expect(memberPage.getByRole('button', {name: 'Join Game'})).toBeVisible();
        await ok('post', state(second) + '/players', {playerIds: [playerId]});
        await otherPhone.goto(decoded);
        await otherPhone.getByLabel('Your name').fill(' member  ' + token + ' ');
        await otherPhone.getByRole('button', {name: 'Request to Play'}).tap();
        await expect(otherPhone.getByRole('alert')).toHaveText(duplicateMessage);
        await expect(otherPhone.getByText('You’re signed up')).toHaveCount(0);
        await memberPage.reload();
        await expect(memberPage.getByText('You’re signed up')).toBeVisible();
        assert.equal((await ok('get', state(second) + '/workspace')).playing, 2);
        assert.equal((await ok('get', state(second) + '/workspace')).players.length, 2);
        assert.equal((await ok('get', state(first) + '/workspace')).playing, 0);
        assert.deepEqual((await ok('get', series)).roster.map(row => row.id), [playerId]);

        await ok('post', state(second) + '/cancel', {});
        await managerPage.goto(decoded + '/sign-in');
        await expect(managerPage.getByText('Sign In Locked')).toBeVisible();
        await expect(qr).toHaveCount(0);
        await winningPhone.goto(decoded);
        await expect(winningPhone).toHaveURL(decoded);
        await expect(winningPhone.getByText('Session cancelled.', {exact: false})).toBeVisible();
        await expect(winningPhone.getByText(secondSchedule)).toBeVisible();
        console.log('Pickup QR and dated approval checks passed. Screenshots: ' + screenshots);
    } finally {
        await browser.close();
        cleanup();
    }
}, undefined, '2026-12-04T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
