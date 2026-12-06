const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const token = randomUUID().slice(0, 9);
        async function signIn(name) {
            const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
                extraHTTPHeaders: {Origin: origin}, viewport: {width: 1440, height: 940}});
            const login = {email: name + '-' + token + '@example.invalid', password: randomUUID() + 'Aa1!'};
            for (const [action, data] of [['register', {...login, firstName: name, lastName: token}], ['login', login]]) {
                const result = await context.request.post(origin + '/api/login/' + action, {data});
                assert.ok(result.ok(), await result.text());
            }
            return {context, email: login.email};
        }
        const organizer = await signIn('SeriesOrganizer');
        const manager = await signIn('SeriesManager');
        const outsider = await signIn('SeriesOutsider');
        const request = (method, route, data, actor = organizer) => actor.context.request[method](origin + '/api/pickup/' + route, {data});
        async function ok(method, route, data, actor) {
            const response = await request(method, route, data, actor);
            assert.ok(response.ok(), await response.text());
            return response.status() === 204 ? undefined : response.json();
        }
        const settings = {
            name: 'Saturday Series ' + token, sport: 'Wallyball', timeZone: 'America/Detroit', weekday: 6,
            startTime: null, durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2, balanced: true, history: 'none', games: 2}
        };
        const created = await ok('post', 'series', settings);
        const saturday = 'series/' + created.id;
        execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b', '-I',
            '-Q', `
            IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1;
            INSERT dbo.LeagueType(LeagueName,EventTypeId,IsActive,Format) VALUES('Legacy ${token}',1,0,0);
            DECLARE @league int=SCOPE_IDENTITY();
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('Legacy','${token}',1,'Male');
            DECLARE @player int=SCOPE_IDENTITY();
            INSERT dbo.KingQueenTeam(LeagueID,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved) VALUES(@league,'20250104',1,1);
            DECLARE @team int=SCOPE_IDENTITY();
            INSERT dbo.KingQueenPlayer(KingQueenTeamId,PlayerId,isSubScore) VALUES(@team,@player,0);
            INSERT dbo.KingQueenRoundScores(KingQueenTeamId,RoundId,RoundScore,RoundWon) VALUES(@team,1,17,1);
            INSERT dbo.PlayerSignIn(LeagueId,PlayerId,DateTime,LockedSignIn) VALUES(@league,@player,'20250104',0);
            UPDATE dbo.PickupSeries SET LegacyLeagueId=@league WHERE Id='${created.id}';`]);
        const archived = await ok('get', saturday + '/legacy/2025-01-04');
        assert.equal(archived.draws[0].teams[0].scores[0].roundScore, 17);
        assert.deepEqual(archived.attendance, ['Legacy ' + token]);
        assert.equal((await request('post', saturday + '/occurrences', {date: '2025-01-04'})).status(), 409);
        assert.equal((await request('get', saturday + '/legacy/2025-01-04', undefined, outsider)).status(), 404);
        const sunday = 'series/' + (await ok('post', 'series', {...settings, name: 'Sunday Series ' + token, weekday: 0, startTime: '02:30:00'})).id;
        assert.equal((await request('post', sunday + '/occurrences', {date: '2027-03-14'})).status(), 400);
        const sundayDetails = await ok('get', sunday);
        await ok('put', sunday, {...settings, name: sundayDetails.name, weekday: 0, version: sundayDetails.version});
        const sundayStart = await ok('post', sunday + '/occurrences', {date: sundayDetails.nextDate});
        assert.ok(sundayStart.id);
        assert.equal((await request('post', saturday + '/occurrences', {date: sundayDetails.nextDate})).status(), 400);
        const details = await ok('get', saturday);
        assert.match(details.nextDate, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(new Date(details.nextDate + 'T12:00:00Z').getUTCDay(), 6);
        assert.equal((await request('post', saturday + '/guest', {version: details.version, firstName: 'Blocked', lastName: token, gender: 'Unspecified'}, outsider)).status(), 404);
        await ok('put', saturday + '/managers', {email: manager.email, assigned: true, version: details.version});
        assert.equal((await request('put', saturday, {...settings, version: details.version})).status(), 409);
        assert.equal((await ok('get', saturday, undefined, manager)).manage, true);
        assert.equal((await ok('get', saturday, undefined, outsider)).roster, null);

        const playerIds = [];
        for (const name of ['Alex', 'Jordan', 'Sam', 'Terry']) {
            const series = await ok('get', saturday);
            const {id} = await ok('post', saturday + '/guest', {version: series.version, firstName: name, lastName: token, gender: 'Unspecified'});
            playerIds.push(id);
        }
        const roster = await ok('get', saturday);
        const matches = await ok('get', saturday + '/players?q=' + token);
        assert.equal(matches.filter(player => playerIds.includes(player.id)).length, 4);
        await ok('put', saturday + '/players', {version: roster.version, playerIds});
        await ok('put', saturday + '/players/' + playerIds[0], {version: (await ok('get', saturday)).version, displayName: 'Alex T.'});
        const dates = [0, 7, 14].map(offset => {
            const date = new Date(details.nextDate + 'T12:00:00Z');
            date.setUTCDate(date.getUTCDate() + offset);
            return date.toISOString().slice(0, 10);
        });
        const opened = await Promise.all([ok('post', saturday + '/occurrences', {date: dates[0]}),
            ok('post', saturday + '/occurrences', {date: dates[0]}, manager)]);
        const session = 'sessions/' + opened[0].id;
        assert.equal(opened[0].id, opened[1].id);
        const workspace = await ok('get', session + '/workspace', undefined, manager);
        assert.equal(workspace.players.length, 4);
        assert.equal(workspace.players.find(player => player.playerId === playerIds[0]).name, 'Alex T.');
        assert.equal(workspace.playing, 0);
        assert.equal(workspace.defaults.maxTeamSize, 2);
        assert.equal((await ok('get', session, undefined, manager)).hasStartTime, false);
        assert.equal((await request('put', session + '/dated-attendance', {version: 0, present: []}, outsider)).status(), 404);

        const page = await organizer.context.newPage();
        page.on('pageerror', error => console.error(error));
        page.on('response', response => { if (response.status() >= 400 && response.url().includes('/api/')) console.error(response.status(), response.url()); });
        const card = (await ok('get', 'mine')).find(item => item.id === opened[0].id);
        assert.equal(card.hasStartTime, false);
        assert.equal(card.localDate, dates[0]);
        await page.goto(origin + '/pickup/mine');
        const dateOnlyCard = page.locator('article').filter({has: page.locator('a[href="/pickup/' + opened[0].id + '"]')});
        const dateLabel = new Intl.DateTimeFormat('en-US', {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
        await expect(dateOnlyCard.getByText(dateLabel.format(new Date(dates[0])), {exact: true})).toBeVisible();
        await expect(dateOnlyCard).not.toContainText(/\d:\d{2} [AP]M/);
        const output = mkdtempSync(path.join(tmpdir(), 'leaguehub-pickup-series-'));
        console.log('Pickup series screenshots', output);
        const registrationSettings = {...settings, name: 'Saturday Signup ' + token};
        const signupId = (await ok('post', 'series', registrationSettings)).id;
        const signup = 'series/' + signupId;
        assert.equal((await request('put', signup + '/membership', {joined: true}, outsider)).status(), 400);
        const claim = await outsider.context.request.post(origin + '/api/scrambledata/CreateAndClaimPlayer',
            {data: {firstName: 'PickupSignup', lastName: token, gender: 'Male'}});
        assert.ok(claim.ok(), await claim.text());
        const playerPage = await outsider.context.newPage();
        await playerPage.goto(origin + '/pickup/series/' + signupId);
        const join = playerPage.getByRole('button', {name: 'Join ' + registrationSettings.name});
        await expect(join).toBeVisible({timeout: 15000});
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await playerPage.setViewportSize({width, height: 940});
            await expect(join).toBeVisible();
            await expect.poll(() => playerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await playerPage.screenshot({path: path.join(output, 'pickup-registration-' + width + '.png'), animations: 'disabled'});
        }
        await join.click();
        const leave = playerPage.getByRole('button', {name: 'Leave ' + registrationSettings.name});
        await expect(leave).toBeVisible();
        await Promise.all([ok('put', signup + '/membership', {joined: true}, outsider),
            ok('put', signup + '/membership', {joined: true}, outsider)]);
        const signupDetails = await ok('get', signup);
        assert.equal(signupDetails.roster.length, 1);
        assert.equal(signupDetails.sessions.length, 0);
        assert.equal((await request('put', signup + '/players', {version: signupDetails.version, playerIds: []}, outsider)).status(), 404);
        const registeredSession = 'sessions/' + (await ok('post', signup + '/occurrences', {date: signupDetails.nextDate})).id;
        const preSignup = await ok('get', registeredSession + '/workspace');
        assert.equal(preSignup.playing, 0);
        await playerPage.reload();
        await expect(leave).toBeVisible();
        await playerPage.getByRole('button', {name: 'Join This Saturday'}).click();
        await expect(playerPage.getByText("You're Playing This Saturday", {exact: true})).toBeVisible();
        let signupBoard = await ok('get', registeredSession + '/workspace');
        assert.equal(signupBoard.playing, 1);
        assert.equal(signupBoard.players.length, 1);
        assert.equal(signupBoard.players[0].seriesRsvp, true);
        await playerPage.getByRole('button', {name: 'Cancel This Saturday'}).click();
        await expect(playerPage.getByRole('button', {name: 'Join This Saturday'})).toBeVisible();
        assert.equal((await ok('get', registeredSession + '/workspace')).playing, 0);
        await ok('put', signup, {...registrationSettings, version: (await ok('get', signup)).version, registrationEnabled: false});
        assert.equal((await request('post', registeredSession + '/join', {}, outsider)).status(), 409);
        await playerPage.reload();
        let nativeDialogs = 0;
        playerPage.on('dialog', dialog => { nativeDialogs++; void dialog.dismiss(); });
        await leave.click();
        await expect(leave).toHaveCount(0);
        await expect(playerPage.getByText('You left ' + registrationSettings.name + '.', {exact: true})).toBeVisible();
        assert.equal(nativeDialogs, 0);
        await expect(playerPage.getByText('Registration Closed', {exact: true})).toBeVisible();
        assert.equal((await ok('get', signup)).roster.length, 0);
        assert.equal((await request('put', signup + '/membership', {joined: true}, outsider)).status(), 409);
        await playerPage.close();

        const combinedSettings = {...settings, name: 'Saturday Combined ' + token};
        const combinedId = (await ok('post', 'series', combinedSettings)).id;
        const combined = 'series/' + combinedId;
        const combinedDate = (await ok('get', combined)).nextDate;
        const combinedSessionId = (await ok('post', combined + '/occurrences', {date: combinedDate})).id;
        const combinedSession = 'sessions/' + combinedSessionId;
        const stale = await request('put', combined + '/membership', {joined: true, occurrenceId: randomUUID()}, outsider);
        assert.equal(stale.status(), 409);
        assert.equal((await ok('get', combined)).roster.length, 0);
        assert.equal((await ok('get', combinedSession + '/workspace')).playing, 0);

        // A conflicting session registration fails after membership has been staged.
        const conflictingPlayer = signupDetails.roster[0].id;
        await ok('post', combinedSession + '/players', {playerIds: [conflictingPlayer]});
        const changeFixtureRegistration = statement => execFileSync('sqlcmd.exe',
            ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b', '-I', '-Q',
             "IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement +
             " WHERE SessionId='" + combinedSessionId + "' AND PlayerId=" + conflictingPlayer]);
        changeFixtureRegistration('UPDATE dbo.PickupRegistration SET State=4,Playing=0');
        const failedSignup = await request('put', combined + '/membership', {joined: true, occurrenceId: combinedSessionId}, outsider);
        assert.equal(failedSignup.status(), 409);
        assert.match(await failedSignup.text(), /existing session registration/);
        assert.equal((await ok('get', combined)).roster.length, 0);
        assert.equal((await ok('get', combinedSession + '/workspace')).playing, 0);
        changeFixtureRegistration('DELETE FROM dbo.PickupRegistration');

        const combinedPage = await outsider.context.newPage();
        combinedPage.on('dialog', dialog => { nativeDialogs++; void dialog.dismiss(); });
        await combinedPage.goto(origin + '/pickup/series/' + combinedId);
        const combinedJoin = combinedPage.getByRole('button', {name: 'Join ' + combinedSettings.name});
        await expect(combinedJoin).toBeVisible({timeout: 15000});
        await expect(combinedPage.getByRole('button', {name: 'Join This Saturday'})).toHaveCount(0);
        const reviewRegistration = async state => {
            for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
                await combinedPage.setViewportSize({width, height: 940});
                await expect.poll(() => combinedPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
                await combinedPage.screenshot({path: path.join(output, 'registration-' + state + '-' + width + '.png')});
            }
        };
        await reviewRegistration('open');
        const membershipRoute = '**/api/pickup/' + combined + '/membership';
        await combinedPage.route(membershipRoute, route => route.fulfill({status: 409, json: {message: 'Registration is temporarily unavailable.'}}), {times: 1});
        await combinedJoin.click();
        await expect(combinedPage.getByRole('alert')).toHaveText('Registration is temporarily unavailable.');
        await expect(combinedJoin).toBeVisible();
        assert.equal((await ok('get', combined)).roster.length, 0);
        await combinedJoin.click();
        await expect(combinedPage.getByText("You're Playing This Saturday", {exact: true})).toBeVisible();
        const writes = await Promise.all(Array.from({length: 2}, () => ok('put', combined + '/membership',
            {joined: true, occurrenceId: combinedSessionId}, outsider)));
        assert.ok(writes.every(write => write.joined && write.playing && write.occurrenceId === combinedSessionId));
        const combinedRoster = await ok('get', combined);
        assert.equal(combinedRoster.roster.length, 1);
        const combinedBoard = await ok('get', combinedSession + '/workspace');
        assert.equal(combinedBoard.players.length, 1);
        assert.equal(combinedBoard.playing, 1);
        assert.equal((await ok('get', combinedSession + '/sign-in')).players[0].present, true);
        await page.goto(origin + '/pickup/' + combinedSessionId + '?tab=Players');
        await expect(page.getByRole('heading', {name: '1 Player', exact: true})).toBeVisible();
        await expect(page.getByRole('button', {name: 'Remove PickupSignup ' + token})).toBeVisible();
        await page.getByRole('tab', {name: 'Scramble Teams'}).click();
        await expect(page.getByText('1 playing participants.', {exact: false})).toBeVisible();
        await combinedPage.reload();
        await expect(combinedPage.getByText("You're Playing This Saturday", {exact: true})).toBeVisible();
        await reviewRegistration('playing');
        const viewSession = combinedPage.getByRole('link', {name: 'View Session', exact: true});
        await expect(viewSession).toHaveClass(/primary/);
        await viewSession.click();
        await expect(combinedPage).toHaveURL(origin + '/pickup/' + combinedSessionId);
        await combinedPage.goBack();
        await expect(viewSession).toBeVisible();

        await ok('post', combinedSession + '/players', {guestName: 'Registration test guest'});
        const scoredRoster = await ok('get', combinedSession + '/workspace');
        const guestPlayer = scoredRoster.players.find(player => player.name === 'Registration test guest');
        const saved = await ok('post', combinedSession + '/sets', {
            teams: [[combinedBoard.players[0].id], [guestPlayer.id]], byes: [], gamesPerMatchup: 1,
            requestId: randomUUID(), attendanceVersion: scoredRoster.attendanceVersion,
            options: {configurationMode: 'count', teamCount: 2, maxTeamSize: null, balanced: false,
                history: 'none', top: [], low: [], allowMinimumRepeats: false}
        });
        await ok('put', combinedSession + '/sets/' + saved.id + '/scores',
            {version: 1, scores: [{matchup: 1, game: 1, first: 7, second: 10}]});
        const savedBeforeLeave = (await ok('get', combinedSession + '/workspace')).sets;

        await combinedPage.route(membershipRoute, route => route.fulfill({status: 409, json: {message: 'Could not leave. Try again.'}}), {times: 1});
        const leaveCombined = combinedPage.getByRole('button', {name: 'Leave ' + combinedSettings.name});
        await leaveCombined.click();
        await expect(combinedPage.getByRole('alert')).toHaveText('Could not leave. Try again.');
        await expect(leaveCombined).toBeVisible();
        assert.equal((await ok('get', combined)).roster.length, 1);

        let leaveRequests = 0;
        let finishLeave;
        const pendingLeave = new Promise(resolve => { finishLeave = resolve; });
        await combinedPage.route(membershipRoute, async route => {
            leaveRequests++;
            await pendingLeave;
            await route.continue();
        });
        try {
            await leaveCombined.evaluate(button => { button.click(); button.click(); });
            await expect(combinedPage.getByRole('button', {name: 'Leaving...'})).toBeDisabled();
            await expect(combinedPage.getByText('You left ' + combinedSettings.name + '.', {exact: true})).toHaveCount(0);
        } finally { finishLeave(); }
        await expect(combinedPage.getByText('You left ' + combinedSettings.name + '.', {exact: true})).toBeVisible();
        await combinedPage.unroute(membershipRoute);
        assert.equal(leaveRequests, 1);
        assert.equal((await ok('get', combined)).roster.length, 0);
        const afterLeave = await ok('get', combinedSession + '/workspace');
        assert.deepEqual(afterLeave.players.find(player => player.id === combinedBoard.players[0].id), combinedBoard.players[0]);
        assert.deepEqual(afterLeave.sets, savedBeforeLeave);
        await expect(viewSession).toBeVisible();
        const cancel = combinedPage.getByRole('button', {name: 'Cancel This Saturday'});
        await combinedPage.route('**/api/pickup/' + combinedSession + '/leave',
            route => route.fulfill({status: 409, json: {message: 'Could not cancel. Try again.'}}), {times: 1});
        await cancel.click();
        await expect(combinedPage.getByRole('alert')).toHaveText('Could not cancel. Try again.');
        await expect(viewSession).toBeVisible();
        await cancel.click();
        await expect(combinedJoin).toBeVisible();
        const afterCancel = await ok('get', combinedSession + '/workspace');
        assert.equal(afterCancel.playing, 1);
        assert.deepEqual(afterCancel.sets, savedBeforeLeave);
        await ok('put', combinedSession + '/sign-in', {version: afterCancel.attendanceVersion, playerId: guestPlayer.id, present: false});
        await combinedJoin.click();
        await expect(viewSession).toBeVisible();
        await cancel.click();
        await expect(combinedPage.getByRole('button', {name: 'Join This Saturday'})).toBeVisible();
        assert.equal((await ok('get', combined)).roster.length, 1);
        assert.equal((await ok('get', combinedSession + '/workspace')).playing, 0);
        await reviewRegistration('joined');
        await ok('post', combinedSession + '/lifecycle', {complete: true});
        const followingDate = (await ok('get', combined)).nextDate;
        const followingSession = 'sessions/' + (await ok('post', combined + '/occurrences', {date: followingDate})).id;
        const future = await ok('get', followingSession + '/workspace');
        assert.equal(future.players.length, 1);
        assert.equal(future.playing, 0);
        await combinedPage.reload();
        await combinedPage.getByRole('button', {name: 'Join This Saturday'}).click();
        await expect(combinedPage.getByText("You're Playing This Saturday", {exact: true})).toBeVisible();
        assert.equal((await ok('get', followingSession + '/workspace')).playing, 1);
        assert.equal((await ok('get', combinedSession + '/workspace')).playing, 0);
        await combinedPage.getByText('View Session History', {exact: true}).click();
        await expect(combinedPage.locator('.player-session-history a')).toHaveAttribute('href', '/pickup/' + combinedSessionId);
        assert.equal(nativeDialogs, 0);
        await combinedPage.close();
        console.log('Combined registration, rollback, concurrent retries, playing roster and independent weekly participation passed.');

        await page.goto(origin + '/pickup/series/' + created.id);
        try {
            await expect(page.getByRole('heading', {name: settings.name})).toBeVisible({timeout: 15000});
        } catch (error) {
            console.error('Series render', page.url(), (await page.locator('body').innerText()).slice(0, 1200));
            await page.screenshot({path: path.join(output, 'series-load-error.png')});
            throw error;
        }
        const manageDate = page.getByRole('link', {name: 'Manage Session'}).and(page.locator('a[href="/pickup/' + opened[0].id + '"]'));
        await expect(manageDate).toBeVisible();
        await page.getByRole('button', {name: 'View Session History'}).click();
        await page.getByRole('button', {name: /Archived.*1 draws/}).click();
        await expect(page.getByText('Attendance · Legacy ' + token, {exact: true})).toBeVisible();
        await page.getByRole('button', {name: /^Manage Players/}).click();
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'series-' + width + '.png')});
        }
        await page.getByRole('button', {name: 'Upcoming Sessions', exact: true}).click();
        await manageDate.click();
        await expect(page.getByRole('heading', {name: '0 Players'})).toBeVisible();
        assert.equal((await ok('get', session + '/player-options')).players[0].alreadyAdded, false);
        await ok('post', session + '/players', {playerIds});
        await page.reload();
        await expect(page.getByRole('heading', {name: '4 Players'})).toBeVisible();
        await page.setViewportSize({width: 390, height: 900});
        await expect(page.getByRole('button', {name: 'Remove Alex T.'})).toBeVisible();
        const dismiss = page.getByRole('button', {name: 'OK', exact: true});
        if (await dismiss.isVisible()) await dismiss.click();
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'pickup-players-' + width + '.png'), animations: 'disabled'});
        }
        assert.equal((await request('put', session + '/dated-attendance', {version: workspace.attendanceVersion, present: []})).status(), 409);
        const attendance = await ok('get', session + '/workspace');

        const teams = [attendance.players.slice(0, 2), attendance.players.slice(2)].map(group => group.map(player => player.id));
        const draw = {teams, byes: [], gamesPerMatchup: 2, requestId: randomUUID(), attendanceVersion: attendance.attendanceVersion,
            options: {configurationMode: 'size', teamCount: null, maxTeamSize: 2, balanced: true,
                history: 'none', top: [], low: [], allowMinimumRepeats: false}};
        const firstSet = await ok('post', session + '/sets', draw);
        assert.deepEqual(await ok('post', session + '/sets', draw), firstSet);
        const reopened = await ok('get', session + '/workspace');
        assert.equal(reopened.gameSets, 1);
        const second = await ok('post', session + '/sets', {...draw, requestId: randomUUID(), attendanceVersion: reopened.attendanceVersion});
        assert.equal(second.number, 2);
        await page.reload();
        await page.getByRole('tab', {name: 'Teams & Scores'}).click();
        await page.getByRole('button', {name: /^Game Set 1/}).click();
        await page.getByRole('button', {name: 'View Scramble', exact: true}).click();
        const tv = page.getByRole('dialog', {name: 'View Scramble'});
        await expect(tv.getByRole('heading', {name: 'Matchup 1'})).toBeVisible();
        for (const player of attendance.players) await expect(tv.getByText(player.name, {exact: true})).toBeVisible();
        await tv.getByLabel('Game Set').selectOption(second.id);
        await expect(tv.getByLabel('Game Set').locator('option:checked')).toHaveText('Scramble 2');
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: width === 1920 ? 1080 : 940});
            await expect.poll(() => tv.locator('.pickup-tv').evaluate(stage => stage.scrollWidth <= stage.clientWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'pickup-tv-' + width + '.png'), animations: 'disabled'});
        }
        await tv.getByRole('button', {name: 'Enter Fullscreen'}).click();
        await expect(tv.getByRole('button', {name: 'Exit Fullscreen'})).toBeVisible();
        await tv.getByRole('button', {name: 'Exit Fullscreen'}).click();
        await tv.getByRole('button', {name: 'Watch the Draw'}).click();
        await page.getByRole('button', {name: 'Skip Animation'}).click();
        await page.getByRole('button', {name: 'Review Saved Teams'}).click();
        await tv.getByRole('button', {name: 'Close View'}).click();
        assert.deepEqual((await ok('get', session + '/workspace')).sets[0], reopened.sets[0]);
        const scoring = session + '/sets/' + firstSet.id + '/scores';
        await ok('put', scoring, {version: 1, scores: [{matchup: 1, game: 1, first: 0, second: 11}]});
        await ok('put', scoring, {version: 2, scores: [{matchup: 1, game: 1, first: 1, second: 11}]});
        await ok('post', session + '/lifecycle', {complete: true});
        assert.equal((await request('put', scoring, {version: 3, scores: []})).status(), 409);
        const historical = await ok('get', session + '/workspace');
        const lockedMode = await ok('get', session + '/sign-in');
        assert.equal(lockedMode.locked, true);
        assert.equal((await request('put', session + '/sign-in', {version: lockedMode.attendanceVersion,
            playerId: lockedMode.players[0].id, present: false})).status(), 409);
        assert.equal(historical.sets[0].scores.length, 1);
        assert.equal(historical.sets[1].scores.length, 0);
        const profile = await ok('get', 'players/' + playerIds[0] + '/history');
        assert.equal(profile.length, 1);
        assert.equal(profile[0].seriesId, created.id);
        assert.equal(profile[0].sets, 2);
        const current = await ok('get', saturday);
        await ok('put', saturday + '/players', {version: current.version, playerIds: playerIds.slice(0, 3)});
        const beforePause = await ok('get', saturday);
        await ok('put', saturday, {...settings, status: 'Paused', version: beforePause.version});
        assert.equal((await request('post', saturday + '/occurrences', {date: dates[2]})).status(), 409);
        const paused = await ok('get', saturday);
        await ok('put', saturday, {...settings, version: paused.version});
        const next = 'sessions/' + (await ok('post', saturday + '/occurrences', {date: dates[2]})).id;
        const nextBoard = await ok('get', next + '/workspace');
        assert.equal(nextBoard.playing, 0);
        assert.equal(nextBoard.gameSets, 0);
        const copied = await ok('get', next + '/previous-attendance');
        assert.equal(copied.players.length, 3);
        assert.equal((await ok('get', next + '/workspace')).playing, 0);
        await ok('put', next + '/dated-attendance', {version: nextBoard.attendanceVersion, present: copied.players.slice(0, 2)});
        assert.deepEqual((await ok('get', session + '/workspace')).sets, historical.sets);
        assert.equal((await ok('get', session + '/workspace')).playing, 4);
        assert.ok(!(await ok('get', saturday)).sessions.some(item => item.localDate === dates[1]));
        assert.equal((await ok('get', 'players/' + playerIds[3] + '/history')).length, 1);
        const audit = execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b', '-h', '-1',
            '-Q', "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1;" +
            " SELECT COUNT(*) FROM dbo.PickupScoreRevision WHERE GameSetId='" + firstSet.id + "';"], {encoding: 'utf8'}).trim();
        assert.equal(audit, '1');
        const modeSeries = (await ok('post', 'series', {...settings, name: 'Saturday Pickup Sign In ' + token})).id;
        const modeRoot = 'series/' + modeSeries;
        const seeded = execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b', '-h', '-1',
            '-Q', `SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1;
            DECLARE @new table (id int);
            ;WITH numbered AS (SELECT TOP(94) ROW_NUMBER() OVER (ORDER BY a.object_id,b.object_id) n
                FROM sys.objects a CROSS JOIN sys.objects b)
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) OUTPUT inserted.Id INTO @new
            SELECT CONCAT('Roster ',RIGHT(CONCAT('0',n),2)),'${token}',n%2,
                CASE WHEN n%2=1 THEN 'Male' ELSE 'Female' END FROM numbered;
            SELECT id FROM @new ORDER BY id;`], {encoding: 'utf8'}).trim().split(/\s+/).map(Number);
        assert.equal(seeded.length, 94);
        await ok('put', modeRoot + '/players', {version: 1, playerIds: [...playerIds, ...seeded]});
        const modeVersion = (await ok('get', modeRoot)).version;
        await ok('put', modeRoot + '/managers', {email: manager.email, assigned: true, version: modeVersion});
        const occurrence = (await ok('post', modeRoot + '/occurrences', {date: dates[0]})).id;
        const occurrenceApi = 'sessions/' + occurrence;
        const modeApi = occurrenceApi + '/sign-in';
        const pickupUrl = origin + '/pickup/' + occurrence;
        const modeUrl = pickupUrl + '/sign-in';
        assert.equal((await request('get', modeApi, undefined, outsider)).status(), 404);
        assert.equal((await request('put', modeApi, {version: 0, present: true}, outsider)).status(), 404);

        await page.goto(pickupUrl);
        await expect(page.getByRole('heading', {name: '0 Players'})).toBeVisible();
        await expect(page.locator('.pickup-roster input[type=checkbox]')).toHaveCount(0);
        await expect(page.getByRole('button', {name: 'Save Attendance'})).toHaveCount(0);
        let releaseMode;
        let startedMode;
        const pauseMode = new Promise(resolve => { releaseMode = resolve; });
        const modeRequest = new Promise(resolve => { startedMode = resolve; });
        await page.route('**/api/pickup/' + modeApi, async route => {
            startedMode();
            await pauseMode;
            await route.continue();
        }, {times: 1});
        try {
            await page.getByRole('link', {name: 'Open Sign In Mode'}).click();
            await modeRequest;
            await expect(page.locator('app-page-loading.route-loading')).toBeVisible();
            await expect(page.getByRole('heading', {name: 'Signed-In Players'})).toBeHidden();
        } finally { releaseMode(); }
        await expect(page).toHaveURL(modeUrl);
        await expect(page.getByText('Open · 0 playing', {exact: true})).toBeVisible();
        await expect(page.locator('.roster-tile').first()).toBeVisible();
        const available = page.getByRole('searchbox', {name: 'Search available players'});
        const findPlayer = async name => {
            await available.fill(name);
            return page.getByRole('button', {name, exact: true});
        };
        await page.getByLabel('Gender', {exact: true}).selectOption('female');
        await available.fill('Roster 02');
        await expect(page.getByRole('button', {name: 'Roster 02 ' + token})).toBeVisible();
        await page.getByLabel('Gender', {exact: true}).selectOption('');
        await available.fill('');
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'pickup-sign-in-' + width + '.png'), animations: 'disabled'});
        }
        await page.setViewportSize({width: 390, height: 940});
        await (await findPlayer('Alex ' + token)).click();
        await expect(page.getByText('Open · 1 playing', {exact: true})).toBeVisible();
        await (await findPlayer('Jordan ' + token)).click();
        await expect(page.getByText('Open · 2 playing', {exact: true})).toBeVisible();

        const concurrent = await ok('get', modeApi, undefined, manager);
        await ok('put', modeApi, {version: concurrent.attendanceVersion, present: true,
            playerId: concurrent.players.find(person => person.name === 'Sam ' + token).id}, manager);
        await (await findPlayer('Terry ' + token)).click();
        await expect(page.getByText('Attendance changed. Review the current list and try again.')).toBeVisible();
        await expect(page.getByText('Open · 3 playing', {exact: true})).toBeVisible();
        await page.getByRole('button', {name: 'Add Walk-In Guest'}).click();
        await page.getByLabel('Guest name').fill('Saturday Walk-In');
        await page.getByRole('button', {name: 'Add Guest', exact: true}).click();
        await expect(page.getByText('Open · 4 playing', {exact: true})).toBeVisible();
        await page.reload();
        await expect(page.getByText('Open · 4 playing', {exact: true})).toBeVisible();
        const leaveMode = async () => {
            await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
            await expect(page).toHaveURL(pickupUrl + '?tab=Players');
        };
        await leaveMode();
        await expect(page.getByRole('heading', {name: '4 Players'})).toBeVisible();
        await expect(page.getByRole('button', {name: 'Remove Alex ' + token})).toBeVisible();
        await page.getByRole('link', {name: 'Open Sign In Mode'}).click();
        await page.getByRole('button', {name: 'Remove Jordan ' + token + ' from sign-in'}).click();
        await page.getByRole('button', {name: 'Confirm', exact: true}).click();
        await expect(page.getByText('Open · 3 playing', {exact: true})).toBeVisible();
        await leaveMode();
        await expect(page.getByRole('button', {name: 'Remove Jordan ' + token})).toHaveCount(0);
        await page.getByRole('button', {name: 'Add Players'}).click();
        const picker = page.getByRole('dialog').filter({hasText: 'Add Existing Players'});
        try {
            await expect(picker.locator('.available-player').first()).toBeVisible({timeout: 15000});
        } catch (error) {
            console.error('Picker state:', (await page.locator('body').innerText()).slice(0, 1600));
            await page.screenshot({path: path.join(output, 'picker-failed.png')});
            throw error;
        }
        await picker.getByRole('textbox', {name: 'Search players'}).fill('Terry ' + token);
        await picker.locator('.available-player').filter({hasText: 'Terry ' + token}).click();
        await picker.getByRole('button', {name: 'Close player browser'}).click();
        await expect(page.getByRole('heading', {name: '4 Players'})).toBeVisible();
        await page.getByRole('link', {name: 'Open Sign In Mode'}).click();
        await expect(page.getByText('Open · 4 playing', {exact: true})).toBeVisible();
        await leaveMode();
        await page.getByRole('tab', {name: 'Scramble Teams'}).click();
        await page.getByRole('button', {name: 'Generate Scramble', exact: true}).click();
        await expect(page.getByRole('heading', {name: 'Scramble 1', exact: true})).toBeVisible();
        await expect.poll(async () => (await ok('get', occurrenceApi + '/workspace')).gameSets).toBe(1);
        const board = (await ok('get', occurrenceApi + '/workspace')).sets[0];
        assert.deepEqual(new Set(board.board.teams.flat().map(player => player.name)),
            new Set(['Alex ' + token, 'Sam ' + token, 'Terry ' + token, 'Saturday Walk-In']));
        const following = (await ok('post', modeRoot + '/occurrences', {date: dates[1]})).id;
        const followingMode = await ok('get', 'sessions/' + following + '/sign-in');
        assert.equal(followingMode.localDate, dates[1]);
        assert.equal(followingMode.players.length, 98);
        assert.equal(followingMode.players.filter(player => player.present).length, 0);
        assert.deepEqual((await ok('get', occurrenceApi + '/workspace')).sets[0], board);
        assert.deepEqual((await ok('get', session + '/workspace')).sets, historical.sets);

        const viewing = 'sessions/' + following;
        const longName = 'Alexandria Extraordinary-Hyphenated-Longlastname';
        await ok('post', viewing + '/players', {guestName: longName});
        const candidates = (await ok('get', viewing + '/workspace')).players.filter(player => player.playerId != null).slice(0, 23);
        await ok('post', viewing + '/players', {playerIds: candidates.map(player => player.playerId)});
        for (const matchupCount of [2, 4, 8]) {
            const before = await ok('get', viewing + '/workspace');
            const roster = before.players.filter(player => player.playing).map(player => player.id);
            const teamCount = matchupCount * 2;
            const teams = Array.from({length: teamCount}, (_, i) => roster.filter((_, index) => index % teamCount === i));
            await ok('post', viewing + '/sets', {teams, byes: [], gamesPerMatchup: 1, requestId: randomUUID(),
                attendanceVersion: before.attendanceVersion, options: {configurationMode: 'count', teamCount, maxTeamSize: null,
                    balanced: false, history: 'none', top: [], low: []}});
        }
        await page.goto(origin + '/pickup/' + following + '?tab=Teams%20%26%20Scores&set=latest');
        await page.getByRole('button', {name: 'View Scramble', exact: true}).click();
        const tvSets = (await ok('get', viewing + '/workspace')).sets;
        for (const [i, matchupCount] of [2, 4, 8].entries()) {
            await tv.getByLabel('Game Set').selectOption(tvSets[i].id);
            await expect(tv.locator('.tv-matchups article')).toHaveCount(matchupCount);
            await expect(tv.getByText(longName, {exact: true})).toBeVisible();
            await page.setViewportSize({width: 1920, height: 1080});
            await expect.poll(() => tv.locator('.pickup-tv').evaluate(stage => stage.scrollWidth <= stage.clientWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'pickup-tv-' + matchupCount + '-matchups-1080p.png')});
        }
        await tv.getByRole('button', {name: 'Close View'}).click();
        assert.deepEqual((await ok('get', viewing + '/workspace')).sets, tvSets);

        const single = (await ok('post', 'sessions', {name: 'One Time Pickup ' + token, sport: 'Wallyball',
            venue: 'Sign In Fixture ' + token, city: 'Fixtureville', timeZone: 'America/Detroit', startNow: true, visibility: 0})).id;
        await ok('post', 'sessions/' + single + '/players', {playerIds: playerIds.slice(0, 2)});
        await page.goto(origin + '/pickup/' + single + '/sign-in');
        await expect(page.getByText('Published · 2 playing', {exact: true})).toBeVisible();
        await page.getByRole('button', {name: 'Remove Alex ' + token + ' from sign-in'}).click();
        await page.getByRole('button', {name: 'Confirm', exact: true}).click();
        await expect(page.getByText('Published · 1 playing', {exact: true})).toBeVisible();
        await page.getByRole('button', {name: 'Exit Sign In Mode'}).click();
        await expect(page).toHaveURL(origin + '/pickup/' + single + '?tab=Players');
        console.log('Recurring and one-time Pickup Sign In Mode, authorization, concurrency, attendance and history verified.');
    } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
