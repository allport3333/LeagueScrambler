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
        const output = mkdtempSync(path.join(tmpdir(), 'leaguehub-pickup-series-'));
        console.log('Pickup series screenshots', output);
        await page.goto(origin + '/pickup/series/' + created.id);
        await expect(page.getByRole('heading', {name: settings.name})).toBeVisible();
        await expect(page.getByRole('link', {name: 'Resume Current Session'})).toBeVisible();
        await page.getByRole('button', {name: 'View Session History'}).click();
        await page.getByRole('button', {name: /Archived.*1 draws/}).click();
        await expect(page.getByText('Attendance · Legacy ' + token, {exact: true})).toBeVisible();
        await page.getByRole('button', {name: /^Manage Players/}).click();
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({path: path.join(output, 'series-' + width + '.png')});
        }
        await page.getByRole('link', {name: 'Resume Current Session'}).click();
        await expect(page.getByText('0 present', {exact: true})).toBeVisible();
        await page.getByRole('button', {name: 'Select All', exact: true}).click();
        await expect(page.getByText('4 present · Unsaved', {exact: true})).toBeVisible();
        await page.getByRole('button', {name: 'Save Attendance', exact: true}).click();
        await expect(page.getByText('4 present', {exact: true})).toBeVisible();
        await page.setViewportSize({width: 390, height: 900});
        const checkbox = page.getByRole('checkbox', {name: 'Present: Alex T.'});
        assert.ok((await checkbox.boundingBox()).width <= 24);
        const dismiss = page.getByRole('button', {name: 'OK', exact: true});
        if (await dismiss.isVisible()) await dismiss.click();
        await page.screenshot({path: path.join(output, 'dated-attendance-mobile.png'), fullPage: true, animations: 'disabled'});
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
        const scoring = session + '/sets/' + firstSet.id + '/scores';
        await ok('put', scoring, {version: 1, scores: [{matchup: 1, game: 1, first: 0, second: 11}]});
        await ok('put', scoring, {version: 2, scores: [{matchup: 1, game: 1, first: 1, second: 11}]});
        await ok('post', session + '/lifecycle', {complete: true});
        assert.equal((await request('put', scoring, {version: 3, scores: []})).status(), 409);
        const historical = await ok('get', session + '/workspace');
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
        console.log('Recurring series, authorization, dated attendance, scores, and accountless participation verified.');
    } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
