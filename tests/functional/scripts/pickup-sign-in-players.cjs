const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const token = randomUUID().slice(0, 8);
const output = path.resolve(__dirname, '../artifacts/pickup-sign-in-players-' + token);
const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q',
    "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
    {encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    fs.mkdirSync(output, {recursive: true});
    const browser = await chromium.launch({channel: 'chrome'});
    const organizerEmail = 'signup-manager-' + token + '@example.invalid';
    const outsiderEmail = 'signup-outsider-' + token + '@example.invalid';
    try {
        async function account(email, isMobile = false) {
            const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
                extraHTTPHeaders: {Origin: origin}, viewport: {width: 1366, height: 768}, isMobile});
            const response = await context.request.post(origin + '/api/login/register',
                {data: {email, password: randomUUID() + 'Aa1!', firstName: 'Pickup', lastName: token}});
            assert(response.ok(), await response.text());
            return context;
        }
        const owner = await account(organizerEmail);
        const outsider = await account(outsiderEmail);
        const request = (method, route, data, actor = owner) => actor.request[method](origin + '/api/pickup/' + route, {data});
        async function api(method, route, data, actor) {
            const response = await request(method, route, data, actor);
            assert(response.ok(), await response.text());
            return response.status() === 204 ? undefined : response.json();
        }
        const seeded = sql(`DECLARE @ids TABLE(Id int);
            ;WITH numbered AS (SELECT TOP(65) ROW_NUMBER() OVER(ORDER BY object_id) n FROM sys.objects)
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) OUTPUT inserted.Id INTO @ids
            SELECT CONCAT('Fixture ', RIGHT(CONCAT('0',n),2)),N'${token}',n%2,CASE WHEN n%2=1 THEN 'Male' ELSE 'Female' END
            FROM numbered;
            SELECT player.Id,player.FirstName FROM dbo.Player player JOIN @ids seeded ON seeded.Id=player.Id;`)
            .split(/\r?\n/).map(line => line.trim().split(/\s+/, 3)).sort((a, b) => Number(a[2]) - Number(b[2])).map(row => Number(row[0]));
        assert.equal(seeded.length, 65);
        assert(seeded.every(Number.isSafeInteger));
        const seriesName = 'Saturday Pickup ' + token;
        const series = 'series/' + (await api('post', 'series', {name: seriesName, sport: 'Wallyball',
            weekday: 6, timeZone: 'America/Detroit', startTime: '18:00:00', durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2, history: 'none', games: 1}})).id;
        await api('put', series + '/players', {version: 1, playerIds: seeded.slice(0, 12)});
        const dates = await Promise.all(['05', '12', '19'].map(day => api('post', series + '/occurrences', {date: '2026-12-' + day})));
        const id = dates[0].id;
        const session = 'sessions/' + id;
        const signIn = session + '/sign-in';
        const pickupUrl = origin + '/pickup/' + id;
        const page = await owner.newPage();
        async function browserAccount() {
            const response = await page.request.get(origin + '/api/login/getuserinfo');
            assert(response.ok(), await response.text());
            return response.json();
        }
        const organizer = await browserAccount();
        assert.equal(organizer.email, organizerEmail);
        await page.goto(pickupUrl + '/sign-in');
        const available = page.getByRole('region', {name: 'Available players'});
        const availableSearch = available.getByRole('searchbox');
        const signedIn = page.getByRole('region', {name: /Signed-In Players/});
        const signedNames = signedIn.getByRole('list');
        const dialog = page.getByRole('dialog');
        const addExisting = page.getByRole('button', {name: 'Add Existing Players'});
        const create = page.getByRole('button', {name: 'Create New Player'});
        const addGuest = page.getByRole('button', {name: 'Add Walk-In Guest'});
        const addSelected = dialog.getByRole('button', {name: 'Add Selected Players', exact: true});
        const createPlayer = dialog.getByRole('button', {name: 'Create and Add Player', exact: true});
        const profileName = 'Alexandria Montgomery-Wainwright ' + token;
        const selected = number => 'Fixture ' + String(number).padStart(2, '0') + ' ' + token;
        const assertFullScreen = async () => assert(await page.evaluate(() =>
            document.fullscreenElement?.contains(document.querySelector('.cdk-overlay-container'))));
        await expect(page.getByText(/Saturday, December 5, 2026/)).toBeVisible();
        await expect(page.locator('.pickup-sign-in-qr')).toBeVisible();
        await expect(available.getByRole('button', {name: selected(1)})).toBeVisible();
        assert.equal((await request('get', session + '/player-options?rosterOnly=true', undefined, outsider)).status(), 404);
        assert.equal((await request('post', signIn + '/players', {playerIds: [seeded[12]], version: 0}, outsider)).status(), 404);
        assert.equal((await request('post', signIn + '/profile', {firstName: 'Blocked', lastName: token, gender: 'Male',
            version: 0, requestId: randomUUID()}, outsider)).status(), 404);
        await page.setViewportSize({width: 1920, height: 1080});
        await page.getByRole('button', {name: 'Fullscreen', exact: true}).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await addExisting.click();
        await assertFullScreen();
        await expect(dialog.locator('.available-player').first()).toBeVisible();
        await page.screenshot({path: path.join(output, 'fullscreen-existing.png'), animations: 'disabled'});
        await expect(dialog.getByRole('button', {name: selected(1), exact: true})).toHaveCount(0);
        await expect(dialog.getByRole('navigation', {name: 'Player directory pages'})).toBeVisible();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(selected(13));
        await dialog.getByRole('button', {name: selected(13), exact: true}).click();
        await expect(dialog.getByText(/1 selected/)).toBeVisible();
        await expect(dialog.locator('.browser-actions').getByRole('button')).toHaveText(['Cancel', 'Add Selected Players']);
        await addSelected.click();
        await expect(dialog).toHaveCount(0);
        await expect(addExisting).toBeFocused();
        await expect(signedNames.getByText(selected(13), {exact: true})).toHaveCount(1);
        await expect(available.getByRole('button', {name: selected(13)})).toHaveCount(0);
        assert.deepEqual(await browserAccount(), organizer);

        await addExisting.click();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(selected(14));
        await dialog.getByRole('button', {name: selected(14), exact: true}).click();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill('');
        await dialog.getByRole('navigation').getByRole('button', {name: 'Next'}).click();
        await expect(dialog.getByRole('navigation')).toContainText('Page 2');
        await expect(dialog.getByText(/1 selected/)).toBeVisible();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(selected(14));
        await dialog.getByRole('button', {name: 'Men', exact: true}).click();
        await expect(dialog.getByRole('button', {name: selected(14), exact: true})).toHaveCount(0);
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(selected(15));
        await dialog.getByRole('button', {name: selected(15), exact: true}).click();
        await expect(dialog.getByText(/2 selected/)).toBeVisible();
        // Bump the attendance version from a second client while the picker is open.
        const stale = await api('get', signIn);
        await api('put', signIn, {version: stale.attendanceVersion, playerId: stale.players.find(row => row.name === selected(2)).id, present: true});
        await addSelected.click();
        await expect(dialog.getByRole('alert')).toContainText('Attendance changed');
        await expect(dialog.getByText(/2 selected/)).toBeVisible();
        await addSelected.click();
        await expect(dialog).toHaveCount(0);
        for (const n of [14, 15]) await expect(signedNames.getByText(selected(n), {exact: true})).toHaveCount(1);

        async function fillProfile(first, gender = 'Male') {
            await dialog.getByLabel('First name').fill(first);
            await dialog.getByLabel('Last name').fill(token);
            await dialog.getByLabel('Gender').selectOption(gender);
        }
        await availableSearch.fill('Fixture');
        await page.getByLabel('Gender', {exact: true}).selectOption('male');
        await create.click();
        await assertFullScreen();
        await expect(dialog.getByRole('button')).toHaveText(['Cancel', 'Create and Add Player']);
        await fillProfile('Alexandria Montgomery-Wainwright');
        await page.screenshot({path: path.join(output, 'fullscreen-new.png'), animations: 'disabled'});
        const saved = page.waitForResponse(response => response.url().endsWith('/sign-in/profile') && response.ok());
        await createPlayer.click();
        const profileId = (await (await saved).json()).id;
        assert(profileId > 0);
        await expect(dialog).toHaveCount(0);
        await expect(create).toBeFocused();
        await expect(availableSearch).toHaveValue('Fixture');
        await expect(page.getByLabel('Gender', {exact: true})).toHaveValue('male');
        await expect(signedNames.getByText(profileName, {exact: true})).toHaveCount(1);
        await expect(signedIn.getByRole('heading')).toHaveText('Signed-In Players 5');
        await expect(signedIn.getByText('Male 3 · Female 2', {exact: true})).toBeVisible();
        await expect(page.getByRole('status').filter({hasText: 'Playing roster updated.'})).toBeVisible();
        await availableSearch.fill('');
        await expect(available.getByRole('button', {name: profileName, exact: true})).toHaveCount(0);
        assert.deepEqual(await browserAccount(), organizer);
        const versionAfterProfile = (await api('get', signIn)).attendanceVersion;
        const retry = JSON.parse((await saved).request().postData());
        assert.equal((await api('post', signIn + '/profile', retry)).id, profileId);
        assert.equal((await api('get', signIn)).attendanceVersion, versionAfterProfile);

        await create.click();
        await fillProfile('Fixture 16', 'Female');
        await createPlayer.click();
        await expect(dialog.getByRole('group', {name: 'Matching player profiles'})).toBeVisible();
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.Player WHERE FirstName=N'Fixture 16' AND LastName=N'${token}';`), '1');
        await dialog.getByRole('radio', {name: new RegExp('Fixture 16 ' + token)}).check();
        const reused = page.waitForResponse(response => response.url().endsWith('/sign-in/players') && response.request().method() === 'POST');
        await dialog.getByRole('button', {name: 'Add Existing Player', exact: true}).click();
        const reusedResult = await reused;
        assert(reusedResult.ok(), await reusedResult.text());
        assert.deepEqual(reusedResult.request().postDataJSON().playerIds, [seeded[15]]);
        const reusedPlayer = (await api('get', signIn)).players.find(row => row.name === selected(16));
        assert.equal(reusedPlayer?.present, true);
        await expect(dialog).toHaveCount(0);
        await expect(page.getByLabel('Gender', {exact: true})).toHaveValue('male');
        await page.getByLabel('Gender', {exact: true}).selectOption('');
        await expect(signedNames.getByText(selected(16))).toHaveCount(1);

        await addGuest.click();
        await assertFullScreen();
        await expect(dialog.getByLabel('Guest name')).toBeFocused();
        await dialog.getByLabel('Guest name').fill('Unsaved ' + token);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(addGuest).toBeFocused();
        await addGuest.click();
        const guestName = 'Walk-in ' + token;
        await dialog.getByLabel('Guest name').fill(guestName);
        await page.screenshot({path: path.join(output, 'fullscreen-guest.png'), animations: 'disabled'});
        await dialog.getByLabel('Guest name').press('Enter');
        await expect(dialog).toHaveCount(0);
        await expect(signedNames.getByText(guestName)).toHaveCount(1);
        await expect(signedIn.getByRole('heading')).toHaveText('Signed-In Players 7');
        await expect(signedIn.getByText('Male 3 · Female 3', {exact: true})).toBeVisible();
        assert.deepEqual(await browserAccount(), organizer);
        await assertFullScreen();

        const visitor = await browser.newContext({ignoreHTTPSErrors: true, extraHTTPHeaders: {Origin: origin}});
        const qr = await visitor.newPage();
        await qr.goto(pickupUrl);
        const qrName = selected(17);
        await qr.getByLabel('Your name').fill(qrName);
        await qr.getByRole('button', {name: 'Request to Play'}).click();
        await expect(qr.getByText(/Request sent/)).toBeVisible();
        // The pending request appears without leaving Sign In Mode or refreshing the browser.
        const requests = page.getByRole('button', {name: 'Requests to Play (1)', exact: true});
        await expect(requests).toBeVisible({timeout: 15000});
        await addExisting.click();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(qrName);
        await dialog.getByRole('button', {name: qrName, exact: true}).click();
        await addSelected.click();
        await expect(dialog.getByRole('alert')).toContainText('has a pending request');
        await dialog.getByRole('button', {name: 'Approve Guest Request'}).click();
        await expect(dialog).toHaveCount(0);
        await expect(signedNames.getByText(qrName)).toHaveCount(1);
        await qr.reload();
        await expect(qr.getByText(/signed up/)).toBeVisible();
        await addGuest.click();
        await dialog.getByLabel('Guest name').fill('  ' + qrName.toUpperCase().replaceAll(' ', '  ') + '  ');
        await dialog.getByRole('button', {name: 'Add Guest', exact: true}).click();
        await expect(dialog.getByRole('alert')).toContainText('already has a spot');
        await dialog.getByRole('button', {name: 'Cancel'}).click();
        await assertFullScreen();
        await page.evaluate(() => document.exitFullscreen());

        const roster = (await api('get', series)).roster.map(player => player.id);
        assert.equal(roster.length, 17);
        for (const playerId of [profileId, ...seeded.slice(12, 16)]) assert(roster.includes(playerId));
        assert(!roster.includes(seeded[16]));
        const board = await api('get', session + '/workspace');
        assert.equal(board.playing, 8);
        assert.equal(board.players.find(row => row.name === guestName).playerId, null);
        assert.equal(board.players.find(row => row.name === qrName).playerId, null);
        assert.equal(board.players.find(row => row.name.startsWith('Alexandria')).playerId, profileId);
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.[User] WHERE LastName=N'${token}';`), '2');
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.Player WHERE LastName=N'${token}';`), '66');
        for (const later of dates.slice(1)) {
            const laterBoard = await api('get', 'sessions/' + later.id + '/workspace');
            assert.equal(laterBoard.playing, 0);
            for (const playerId of roster)
                assert.equal(laterBoard.players.filter(row => row.playerId === playerId && row.playing === false).length, 1);
            assert(!laterBoard.players.some(row => row.name === guestName || row.name === qrName));
        }
        await api('put', series + '/managers', {email: outsiderEmail, assigned: true, version: (await api('get', series)).version});
        const currentAttendance = await api('get', signIn, undefined, outsider);
        await api('post', signIn + '/players', {playerIds: [profileId], version: currentAttendance.attendanceVersion}, outsider);
        assert.equal((await api('get', session + '/workspace')).players.filter(row => row.playerId === profileId && row.playing).length, 1);
        await page.goto(origin + '/pickup/' + series);
        await page.getByRole('button', {name: /Manage Players/}).click();
        await expect(page.getByRole('heading', {name: 'Recurring Pickup Roster'})).toBeVisible();
        await expect(page.locator('.roster-count')).toContainText('17 Members');
        await expect(page.getByRole('rowheader', {name: 'Alexandria Montgomery-Wainwright ' + token})).toBeVisible();
        await page.goto(pickupUrl + '/sign-in');
        await page.reload();
        await expect(signedNames.getByRole('listitem')).toHaveCount(8);
        assert.deepEqual(await browserAccount(), organizer);
        await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await expect(page).toHaveURL(pickupUrl + '?tab=Players');
        await expect(page.getByRole('heading', {name: '8 Players'})).toBeVisible();
        await page.getByRole('tab', {name: 'Scramble Teams'}).click();
        await page.getByRole('button', {name: 'Generate Scramble', exact: true}).click();
        await expect(page.getByRole('heading', {name: 'Scramble 1', exact: true})).toBeVisible();
        await expect.poll(async () => (await api('get', session + '/workspace')).gameSets).toBe(1);
        const stored = await api('get', session + '/workspace');
        const teams = stored.sets[0].board.teams.flat();
        assert(teams.some(player => player.playerId === profileId));
        assert(teams.some(player => player.playerId === seeded[12]));
        for (const name of [guestName, qrName]) assert(teams.some(player => player.name === name && player.playerId === null));
        const set = stored.sets[0];
        const matchup = 1 + Math.floor(set.board.teams.findIndex(team => team.some(player => player.playerId === profileId)) / 2);
        await api('put', session + '/sets/' + set.id + '/scores', {version: set.version, scores: [{matchup, game: 1, first: 21, second: 15}]});
        await api('post', session + '/lifecycle', {complete: true, attendanceVersion: (await api('get', signIn)).attendanceVersion});
        const [history] = await api('get', 'players/' + profileId + '/history');
        assert.equal(history.id, id);
        assert.equal(history.scoredGames, 1);
        await page.goto(pickupUrl + '/sign-in');
        await expect(create).toHaveCount(0);
        assert.equal((await request('post', signIn + '/players', {playerIds: [seeded[17]], version: 0})).status(), 409);

        const one = 'sessions/' + (await api('post', 'sessions', {name: 'One Time ' + token, sport: 'Wallyball',
            venue: 'Sign In Fixture Gym ' + token, address: token + ' Fixture Way', city: 'Fixtureville',
            timeZone: 'America/Detroit', startNow: true, visibility: 0, capacity: 3})).id;
        await page.goto(origin + '/pickup/' + one.split('/')[1] + '/sign-in');
        await addExisting.click();
        await dialog.getByRole('textbox', {name: 'Search players'}).fill(selected(18));
        await dialog.getByRole('button', {name: selected(18), exact: true}).click();
        await addSelected.click();
        await expect(signedNames.getByText(selected(18), {exact: true})).toHaveCount(1);
        await create.click();
        await fillProfile('Single Session Profile', 'Unspecified');
        await createPlayer.click();
        await expect(signedNames.getByText('Single Session Profile ' + token)).toHaveCount(1);
        await create.click();
        await fillProfile('Fixture 18', 'Unspecified');
        await createPlayer.click();
        await dialog.getByRole('radio', {name: 'Create a different player with this name'}).check();
        await createPlayer.click();
        await expect(signedNames.getByText(selected(18), {exact: true})).toHaveCount(2);
        assert.deepEqual((await api('get', series)).roster.map(row => row.id), roster);
        await create.click();
        await fillProfile('Capacity Rollback');
        await createPlayer.click();
        await expect(dialog.getByRole('alert')).toContainText('not enough available spots');
        await expect(dialog.getByLabel('First name')).toHaveValue('Capacity Rollback');
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.Player WHERE FirstName=N'Capacity Rollback' AND LastName=N'${token}';`), '0');
        await dialog.getByRole('button', {name: 'Cancel'}).click();

        // Visual checks use the same saved recurring roster on the next Saturday.
        const visualUrl = origin + '/pickup/' + dates[1].id + '/sign-in';
        for (const theme of ['classic', 'charcoal']) {
            await page.evaluate(value => localStorage.setItem('league-hub-appearance', value), theme);
            await page.goto(visualUrl);
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            for (const width of [390, 430, 768, 1024, 1366, 1440, 1920, 2560]) {
                await page.setViewportSize({width, height: width === 1366 ? 768 : width < 768 ? 844 : 1080});
                await expect(page.locator('.pickup-sign-in-qr')).toBeVisible();
                assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
                const longTile = available.getByRole('button', {name: profileName, exact: true});
                await expect.poll(() => longTile.evaluate(button => {
                    const {top, bottom} = button.getBoundingClientRect();
                    const text = button.querySelector('span').getBoundingClientRect();
                    return text.top >= top && text.bottom <= bottom;
                })).toBe(true);
                for (const [name, opener] of [['existing', addExisting], ['new', create], ['guest', addGuest]]) {
                    await opener.click();
                    if (name === 'existing') await expect(dialog.locator('.available-player').first()).toBeVisible();
                    const bounds = await dialog.boundingBox();
                    assert(bounds.x >= 0 && bounds.y >= 0 &&
                        bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= page.viewportSize().height + 1);
                    await page.screenshot({path: path.join(output, theme + '-' + width + '-' + name + '.png'), animations: 'disabled'});
                    await page.keyboard.press('Escape');
                    await expect(dialog).toHaveCount(0);
                }
            }
        }
        await page.setViewportSize({width: 390, height: 420});
        await create.click();
        await fillProfile('Mobile Keyboard Profile');
        await expect(createPlayer).toBeInViewport();
        await dialog.getByRole('button', {name: 'Cancel'}).click();
        console.log('Pickup player management passed. Screenshots: ' + output);
    } finally {
        await browser.close();
        sql(`SET XACT_ABORT ON; BEGIN TRANSACTION;
            DECLARE @accounts TABLE(Id int PRIMARY KEY);
            INSERT @accounts SELECT UserId FROM dbo.[User] WHERE Email IN (N'${organizerEmail}',N'${outsiderEmail}');
            DECLARE @sessions TABLE(Id uniqueidentifier PRIMARY KEY);
            INSERT @sessions SELECT Id FROM dbo.PickupSession WHERE OrganizerId IN (SELECT Id FROM @accounts);
            DECLARE @venues TABLE(Id int PRIMARY KEY);
            INSERT @venues SELECT DISTINCT VenueId FROM dbo.PickupSession
                WHERE Id IN (SELECT Id FROM @sessions) AND VenueId IS NOT NULL;
            DELETE FROM dbo.PickupScoreRevision WHERE GameSetId IN (SELECT Id FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions));
            DELETE FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @sessions);
            DELETE FROM dbo.PickupVenue WHERE Id IN (SELECT Id FROM @venues) AND Name=N'Sign In Fixture Gym ${token}';
            DELETE FROM dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts));
            DELETE FROM dbo.PickupSeriesManager WHERE SeriesId IN (SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts));
            DELETE FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @accounts);
            DELETE FROM dbo.Player WHERE LastName=N'${token}';
            DELETE FROM dbo.[User] WHERE UserId IN (SELECT Id FROM @accounts);
            COMMIT;`);
    }
}, undefined, '2026-12-04T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
