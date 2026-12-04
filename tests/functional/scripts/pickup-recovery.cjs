const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomBytes, randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const jsQR = require('jsqr');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const token = randomBytes(6).toString('hex');
const name = 'Recovery Saturday ' + token;
const widths = [390, 430, 768, 1024, 1440, 1920, 2560];
const dates = ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26'];
const sql = command => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C',
    '-b', '-I', '-h', '-1', '-W', '-Q', "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + command],
    {encoding: 'utf8'}).trim();

function cleanup() {
    sql(`SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @series TABLE (Id uniqueidentifier);
        INSERT @series SELECT Id FROM dbo.PickupSeries WHERE Name=N'${name}';
        DECLARE @sessions TABLE (Id uniqueidentifier);
        INSERT @sessions SELECT Id FROM dbo.PickupSession WHERE SeriesId IN (SELECT Id FROM @series)
            OR Name=N'Other Pickup ${token}';
        DECLARE @venues TABLE (Id int);
        INSERT @venues SELECT VenueId FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions) AND VenueId IS NOT NULL;
        DELETE FROM dbo.PickupScoreRevision WHERE GameSetId IN (SELECT Id FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions));
        DELETE FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions);
        DELETE FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions);
        DELETE FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions);
        DELETE FROM dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM @series);
        DELETE FROM dbo.PickupSeriesManager WHERE SeriesId IN (SELECT Id FROM @series);
        DELETE FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series);
        DELETE FROM dbo.PickupVenue WHERE Id IN (SELECT Id FROM @venues) AND Name=N'Recovery Gym ${token}';
        DELETE FROM dbo.Player WHERE LastName=N'${token}';
        DELETE FROM dbo.[User] WHERE LastName=N'${token}' AND Email IN
            (N'recovery-owner-${token}@example.invalid', N'recovery-manager-${token}@example.invalid',
             N'recovery-player-${token}@example.invalid', N'recovery-admin-${token}@example.invalid', N'recovery-outsider-${token}@example.invalid');
        IF EXISTS (SELECT 1 FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions))
            OR EXISTS (SELECT 1 FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series))
            THROW 51000,'Recovery fixture cleanup failed',1;
        COMMIT;`);
}

withPickupTestHost(async (origin, restart) => {
    const browser = await chromium.launch({channel: 'chrome'});
    const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), 'pickup-recovery-'));
    const password = randomUUID() + 'Aa1!';
    const session = id => 'sessions/' + id;
    const sessionUrl = id => origin + '/pickup/' + id;
    const sessionStatus = (page, state) => expect(page.locator('.session-state')).toHaveText(state);
    const api = (actor, method, endpoint, data) => actor.request[method](origin + '/api/pickup/' + endpoint, {data});
    async function context(role) {
        const actor = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: {width: 390, height: 844},
            extraHTTPHeaders: {Origin: origin}});
        if (role) {
            const response = await actor.request.post(origin + '/api/login/register', {data: {
                email: 'recovery-' + role + '-' + token + '@example.invalid', password, firstName: role, lastName: token
            }});
            assert(response.ok(), await response.text());
        }
        return actor;
    }
    try {
        const owner = await context('owner');
        const manager = await context('manager');
        const player = await context('player');
        const admin = await context('admin');
        const outsider = await context('outsider');
        sql(`UPDATE dbo.[User] SET UserRoleId=1 WHERE Email=N'recovery-admin-${token}@example.invalid' AND LastName=N'${token}';`);
        sql(`UPDATE dbo.[User] SET UserRoleId=2 WHERE Email=N'recovery-outsider-${token}@example.invalid' AND LastName=N'${token}';`);
        async function ok(method, endpoint, data, actor = owner) {
            const response = await api(actor, method, endpoint, data);
            assert(response.ok(), method + ' ' + endpoint + ' ' + response.status() + ': ' + await response.text());
            return response.status() === 204 ? undefined : response.json();
        }
        async function status(method, endpoint, code, data, actor = owner) {
            const response = await api(actor, method, endpoint, data);
            const body = await response.text();
            assert.equal(response.status(), code, method + ' ' + endpoint + ' ' + body);
            return response.headers()['content-type']?.includes('json') && body ? JSON.parse(body) : undefined;
        }
        const settings = {name, sport: 'Wallyball', timeZone: 'America/Detroit', weekday: 6, durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2, balanced: false, history: 'none', games: 1}};
        const seriesId = (await ok('post', 'series', settings)).id;
        const series = 'series/' + seriesId;
        const seriesUrl = origin + '/pickup/' + series;
        sql(`INSERT dbo.Player (FirstName,LastName,Gender,IsMale)
            SELECT CONCAT(N'Candidate ', v.number),N'${token}',N'Male',1
            FROM master.dbo.spt_values v WHERE v.type='P' AND v.number BETWEEN 1 AND 98;
            INSERT dbo.PickupSeriesPlayer (SeriesId,PlayerId)
            SELECT '${seriesId}',Id FROM dbo.Player WHERE LastName=N'${token}';`);
        await ok('put', series + '/managers', {email: 'recovery-manager-' + token + '@example.invalid', assigned: true,
            version: (await ok('get', series)).version});
        const [dec5, dec12, original19] = await Promise.all(dates.slice(0, 3).map(async date =>
            (await ok('post', series + '/occurrences', {date})).id));
        assert.equal(new Set([dec5, dec12, original19]).size, 3);
        sql(`UPDATE dbo.PickupSession
            SET State=CASE Id WHEN '${dec5}' THEN 4 WHEN '${dec12}' THEN 3 ELSE 2 END,
                AttendanceVersion=CASE WHEN Id='${original19}' THEN 0 ELSE 1 END,
                SeriesDefaultsJson=JSON_MODIFY(SeriesDefaultsJson,'$.AttendanceRecorded',NULL)
            WHERE SeriesId='${seriesId}' AND Id IN ('${dec5}','${dec12}','${original19}');`);
        await ok('post', 'sessions', {name: 'Other Pickup ' + token, sport: 'Wallyball', venue: 'Recovery Gym ' + token,
            city: 'Roseville', timeZone: 'America/Detroit', startNow: true, visibility: 1});
        const page = await owner.newPage();
        const row = day => page.locator('.occurrence-list li').filter({has: page.locator('time[datetime="' + dates[day] + '"]')});
        const toast = page.locator('mat-snack-bar-container').getByRole('button', {name: 'OK'});
        const dismiss = async () => { if (await toast.isVisible()) await toast.click(); };
        const tab = label => page.getByRole('tab', {name: label, exact: true});
        const settingsTab = () => tab('Session Settings').click();
        const card = id => page.locator('article').filter({has: page.locator('a[href="/pickup/' + id + '"]')});
        const board = id => ok('get', session(id) + '/workspace');
        const snapshot = async id => {
            const detail = await ok('get', session(id));
            const workspace = await board(id);
            return {id: detail.id, seriesId: detail.seriesId, date: detail.localDate, start: detail.startsUtc, end: detail.endsUtc,
                timed: detail.hasStartTime, venue: detail.venue, players: workspace.players, sets: workspace.sets};
        };
        async function layout(label) {
            for (const width of widths) {
                await page.setViewportSize({width, height: width <= 430 ? 844 : 1080});
                assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ' at ' + width);
                await page.screenshot({path: path.join(screenshots, label + '-' + width + '.png')});
            }
            await page.setViewportSize({width: 390, height: 844});
        }
        async function guestRequest(id, guestName) {
            const guest = await context();
            const phone = await guest.newPage();
            await phone.goto(sessionUrl(id));
            await phone.getByLabel('Your name').fill(guestName);
            await phone.getByRole('button', {name: 'Request to Play'}).click();
            await expect(phone.getByText('Request sent. The organizer will confirm your spot.')).toBeVisible();
            return guest;
        }
        async function approve(id, guestName, approve = true) {
            const row = (await board(id)).players.find(row => row.name === guestName);
            await ok('post', session(id) + '/registrations/' + row.id, {approve});
            return row.id;
        }
        async function game(id) {
            const data = await board(id);
            const players = data.players.filter(row => row.playing === true).map(row => row.id);
            assert.equal(players.length, 2);
            return ok('post', session(id) + '/sets', {
                teams: [[players[0]], [players[1]]], byes: [], gamesPerMatchup: 1, requestId: randomUUID(),
                attendanceVersion: data.attendanceVersion, options: {configurationMode: 'count', teamCount: 2,
                    balanced: false, history: 'none', top: [], low: [], allowMinimumRepeats: false}
            });
        }
        async function checkQr(id, filename) {
            const qrImage = page.getByRole('img', {name: 'Scan to open this Pickup game'});
            await expect(qrImage).toBeVisible();
            await dismiss();
            await qrImage.evaluate(image => image.decode());
            const bytes = await qrImage.screenshot({scale: 'css', path: path.join(screenshots, filename + '.png')});
            const pixels = await page.evaluate(async png => {
                const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const context = canvas.getContext('2d');
                context.drawImage(bitmap, 0, 0);
                return {width: bitmap.width, height: bitmap.height,
                    rgba: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data]};
            }, bytes.toString('base64'));
            assert.equal(jsQR(Uint8ClampedArray.from(pixels.rgba), pixels.width, pixels.height)?.data, sessionUrl(id));
        }

        await page.goto(seriesUrl);
        await expect(row(0)).toContainText('Cancelled');
        await expect(row(1)).toContainText('Completed');
        await expect(row(2)).toContainText('In Progress');
        await expect(row(0).getByRole('link')).toHaveAttribute('href', '/pickup/' + dec5);
        await expect(row(1).getByRole('link')).toHaveAttribute('href', '/pickup/' + dec12);
        await expect(row(2).getByRole('link')).toHaveAttribute('href', '/pickup/' + original19);
        await layout('series');
        await page.goto(origin + '/pickup/mine');
        await expect(card(dec12)).toContainText('Completed · 0 playing');
        await expect(card(dec12)).not.toContainText('Open Registration');
        await expect(card(dec12)).not.toContainText('98 confirmed');
        await expect(page.locator('.pickup-card-group').filter({has: card(dec12)})).toHaveCount(1);
        const pre5 = await snapshot(dec5);
        const pre12 = await snapshot(dec12);
        const initial19 = await board(original19);
        assert.equal(initial19.players.length, 98);
        assert.equal(initial19.playing, 0);

        await page.goto(sessionUrl(dec5));
        await sessionStatus(page, 'Cancelled');
        await expect(page.getByText('Time not set', {exact: false})).toBeVisible();
        await page.getByRole('button', {name: 'Reopen Session', exact: true}).click();
        await sessionStatus(page, 'Open');
        assert.deepEqual(await snapshot(dec5), pre5);
        assert.equal(page.url(), sessionUrl(dec5));
        await dismiss();
        await page.getByRole('link', {name: 'Open Sign In Mode'}).click();
        await checkQr(dec5, 'reopened-qr');
        await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await guestRequest(dec5, 'Recovery Guest ' + token);
        await page.reload();
        const pending = page.getByRole('region', {name: 'Requests to Play'});
        await expect(pending.getByRole('button', {name: 'Review Request'})).toHaveCount(1);
        await pending.getByRole('button', {name: 'Review Request'}).click();
        await page.getByRole('dialog').getByRole('button', {name: 'Approve as Guest'}).click();
        await expect(page.getByRole('heading', {name: '1 Player', exact: true})).toBeVisible();
        await sessionStatus(page, 'Open');
        const knownId = initial19.players[0].playerId;
        await ok('post', session(dec5) + '/players', {playerIds: [knownId]});
        await page.reload();
        await page.getByRole('button', {name: 'Start Playing', exact: true}).click();
        await sessionStatus(page, 'In Progress');
        const scored = await game(dec5);
        await ok('put', session(dec5) + '/sets/' + scored.id + '/scores', {version: 1,
            scores: [{matchup: 1, game: 1, first: 0, second: 21}]});
        await ok('put', session(dec5) + '/sets/' + scored.id + '/scores', {version: 2,
            scores: [{matchup: 1, game: 1, first: 0, second: 22}]});
        const revisions = () => sql(`SELECT Version,PriorScoresJson FROM dbo.PickupScoreRevision WHERE GameSetId='${scored.id}' ORDER BY Version;`);
        const savedRevisions = revisions();
        const saved = await snapshot(dec5);
        await page.reload();
        await page.getByRole('button', {name: 'Complete Session', exact: true}).click();
        await page.getByRole('alertdialog').getByRole('button', {name: 'Complete Session'}).click();
        await sessionStatus(page, 'Completed');
        await dismiss();
        await page.getByRole('button', {name: 'Reopen Session', exact: true}).click();
        await sessionStatus(page, 'In Progress');
        assert.deepEqual(await snapshot(dec5), saved);
        assert.equal(revisions(), savedRevisions);
        await status('post', session(dec5) + '/return-to-open', 409, {});
        await status('delete', session(dec5) + '/occurrence', 409);
        await ok('put', session(dec5) + '/sets/' + scored.id + '/scores', {version: 3,
            scores: [{matchup: 1, game: 1, first: 1, second: 22}]});
        await ok('post', session(dec5) + '/lifecycle', {complete: true});
        const history = (await ok('get', 'players/' + knownId + '/history')).filter(entry => entry.id === dec5);
        assert.equal(history.length, 1);
        assert.equal(history[0].scoredGames, 1);
        assert.equal(history[0].sets, 1);
        assert.equal(revisions().split(/\r?\n/).length, 2);
        assert.deepEqual(await snapshot(dec12), pre12);

        await page.goto(seriesUrl);
        await row(1).getByRole('button', {name: 'Reopen Session'}).click();
        await expect(page).toHaveURL(sessionUrl(dec12));
        await sessionStatus(page, 'Open');
        assert.deepEqual(await snapshot(dec12), pre12);
        await page.goBack();
        await expect(row(1)).toContainText('Open · 0 playing');
        await expect(row(1).getByRole('link', {name: 'Manage Session'})).toHaveAttribute('href', '/pickup/' + dec12);
        await page.goto(origin + '/pickup/find');
        await expect(card(dec12)).toContainText('Open');
        const current = (await ok('get', 'series')).find(row => row.id === seriesId).current;
        assert.equal(current.id, dec12);
        assert.equal(current.state, 1);
        assert.equal(current.playing, 0);
        await page.goto(sessionUrl(original19));
        await settingsTab();
        const remove = page.getByRole('button', {name: /Remove This Session.*Saturday, December 19, 2026/});
        await expect(remove).toBeVisible();
        await layout('remove');
        const initialDec5 = await snapshot(dec5);
        await remove.click();
        const confirmation = page.getByRole('alertdialog');
        await expect(confirmation).toContainText('Saturday, December 19, 2026');
        await confirmation.getByRole('button', {name: 'Remove This Session', exact: true}).click();
        await expect(page).toHaveURL(seriesUrl + '?date=2026-12-19');
        await expect(row(2).getByRole('button', {name: 'Open Session'})).toBeVisible();
        assert.equal((await ok('get', series)).roster.length, 98);
        assert.deepEqual(await snapshot(dec5), initialDec5);
        assert.deepEqual(await snapshot(dec12), pre12);
        const oldInvitation = await context();
        await status('get', session(original19), 404, undefined, oldInvitation);
        await status('post', session(original19) + '/walk-in', 404, {name: 'Old invitation ' + token}, oldInvitation);
        await status('post', session(original19) + '/reopen', 404, {});
        assert(!(await ok('get', 'mine')).some(entry => entry.id === original19));
        assert(!(await ok('get', 'selector')).some(entry => entry.id === original19));
        await page.reload();
        await expect(row(2).getByRole('button', {name: 'Open Session'})).toBeVisible();
        await dismiss();
        await row(2).getByRole('button', {name: 'Open Session'}).click();
        await sessionStatus(page, 'Open');
        const dec19 = page.url().split('/').at(-1);
        assert.notEqual(dec19, original19);
        const duplicates = await Promise.all([ok('post', series + '/occurrences', {date: dates[2]}),
            ok('post', series + '/occurrences', {date: dates[2]}, manager)]);
        assert.deepEqual(duplicates.map(row => row.id), [dec19, dec19]);
        const together = (await ok('get', series)).sessions.filter(row => [dec12, dec19].includes(row.id));
        assert.deepEqual(together.map(row => [row.id, row.state, row.playing]), [[dec12, 1, 0], [dec19, 1, 0]]);
        assert.equal((await ok('get', 'series')).find(row => row.id === seriesId).current.id, dec12);

        const declinedName = 'Declined ' + token;
        await guestRequest(dec12, 'Still Pending ' + token);
        await guestRequest(dec12, declinedName);
        await approve(dec12, declinedName, false);
        const dec12Decisions = await snapshot(dec12);
        assert.equal((await board(dec12)).playing, 0);
        await ok('post', session(dec12) + '/lifecycle', {complete: true}, manager);
        await ok('post', session(dec12) + '/reopen', {}, owner);
        assert.deepEqual(await snapshot(dec12), dec12Decisions);
        const duplicateDeclined = await context();
        await ok('get', session(dec12), undefined, duplicateDeclined);
        await status('post', session(dec12) + '/walk-in', 409, {name: declinedName}, duplicateDeclined);
        await status('delete', session(dec12) + '/occurrence', 409);

        sql(`UPDATE dbo.PickupSession SET State=2, SeriesDefaultsJson=JSON_MODIFY(SeriesDefaultsJson,'$.AttendanceRecorded',NULL)
            WHERE SeriesId='${seriesId}' AND Id='${dec19}';`);
        const d19Name = 'Early Guest ' + token;
        const earlyGuest = await guestRequest(dec19, d19Name);
        await status('delete', session(dec19) + '/occurrence', 409);
        const earlyId = await approve(dec19, d19Name);
        await page.reload();
        await sessionStatus(page, 'In Progress');
        await settingsTab();
        await expect(page.getByText(/has player signups, attendance, or guest requests.*Return to Open/)).toBeVisible();
        await expect(remove).toHaveCount(0);
        await layout('return-to-open');
        await page.route('**/api/pickup/sessions/' + dec19, route => route.fulfill({status: 503}), {times: 1});
        await page.getByRole('button', {name: 'Return to Open'}).click();
        await expect(page.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
        assert.equal((await ok('get', session(dec19))).state, 1);
        await page.getByRole('button', {name: 'Retry', exact: true}).click();
        await sessionStatus(page, 'Open');
        assert.equal((await board(dec19)).players.find(row => row.id === earlyId).playing, true);
        assert.equal((await ok('get', session(dec19), undefined, earlyGuest)).guestRequest.state, 2);
        await dismiss();
        await tab('Players').click();
        await page.getByRole('link', {name: 'Open Sign In Mode'}).click();
        await checkQr(dec19, 'return-to-open-qr');
        await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await status('post', session(dec19) + '/walk-in', 409, {name: d19Name}, await (async () => {
            const other = await context();
            await ok('get', session(dec19), undefined, other);
            return other;
        })());
        await ok('post', session(dec19) + '/players', {playerIds: [knownId]});
        const unscored = await game(dec19);
        const unscoredSnapshot = await snapshot(dec19);
        await status('delete', session(dec19) + '/occurrence', 409);
        await ok('post', session(dec19) + '/lifecycle', {complete: true}, manager);
        await ok('post', session(dec19) + '/reopen', {}, admin);
        assert.equal((await ok('get', session(dec19))).state, 1);
        assert.deepEqual(await snapshot(dec19), unscoredSnapshot);
        assert.equal(unscoredSnapshot.sets[0].id, unscored.id);
        const staleVersion = (await board(dec19)).attendanceVersion;
        await ok('post', session(dec19) + '/lifecycle', {complete: false}, manager);
        await status('post', session(dec19) + '/return-to-open', 409, {attendanceVersion: staleVersion}, manager);
        await ok('post', session(dec19) + '/return-to-open', {}, manager);
        assert.deepEqual(await snapshot(dec19), unscoredSnapshot);
        for (const unauthorized of [player, outsider]) {
            for (const action of ['reopen', 'return-to-open', 'lifecycle', 'cancel'])
                await status('post', session(dec19) + '/' + action, 404, {}, unauthorized);
            await status('delete', session(dec19) + '/occurrence', 404, undefined, unauthorized);
        }
        await status('post', session(dec19) + '/reopen', 401, {}, await context());

        const dec26 = (await ok('post', series + '/occurrences', {date: dates[3]})).id;
        const racingGuest = await context();
        await ok('get', session(dec26), undefined, racingGuest);
        const race = await Promise.all([api(owner, 'delete', session(dec26) + '/occurrence'),
            api(racingGuest, 'post', session(dec26) + '/walk-in', {name: 'Racing ' + token})]);
        assert([[204,404],[409,200]].some(expected => expected.every((code, index) => code === race[index].status())));
        if (race[1].ok()) assert.equal((await board(dec26)).players.filter(row => row.state === 1).length, 1);
        const protectedId = (await ok('post', series + '/occurrences', {date: '2027-01-02'})).id;
        await guestRequest(protectedId, 'Declined ' + token);
        await approve(protectedId, 'Declined ' + token, false);
        await status('delete', session(protectedId) + '/occurrence', 409);
        const attendanceId = (await ok('post', series + '/occurrences', {date: '2027-01-09'})).id;
        const copied = (await board(attendanceId)).players.find(row => row.playerId === knownId);
        for (const present of [true,false]) await ok('put', session(attendanceId) + '/sign-in',
            {version: (await board(attendanceId)).attendanceVersion, playerId: copied.id, present});
        assert.match((await status('delete', session(attendanceId) + '/occurrence', 409)).message, /recorded attendance changes/);
        const emptyCompleted = (await ok('post', series + '/occurrences', {date: '2027-01-16'})).id;
        await ok('post', session(emptyCompleted) + '/lifecycle', {complete: true});
        assert.equal((await ok('get', session(emptyCompleted))).canRemoveOccurrence, true);
        await ok('delete', session(emptyCompleted) + '/occurrence');
        await status('get', session(emptyCompleted), 404);

        await restart('2026-12-19T18:00:00Z');
        await ok('post', session(dec19) + '/lifecycle', {complete: false});
        assert.deepEqual(await snapshot(dec19), unscoredSnapshot);
        await ok('post', session(dec5) + '/reopen', {});
        const expired = await ok('get', session(dec5));
        assert.equal(expired.state, 2);
        assert.equal(expired.registrationOpen, false);
        assert.equal((await ok('get', session(dec5) + '/sign-in')).invitationOpen, false);
        await page.goto(sessionUrl(dec5));
        await expect(page.getByText('Registration Closed', {exact: true})).toBeVisible();
        assert.equal((await ok('get', 'series')).find(row => row.id === seriesId).current.id, dec19);
        console.log('Pickup recovery, dated states, scores, attendance, removal and authorization passed. Screenshots: ' + screenshots);
    } finally {
        await browser.close();
        cleanup();
    }
}, undefined, '2026-12-04T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
