const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdtempSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const tag = randomUUID().slice(0, 8);
const email = 'scramble-' + tag + '@example.invalid';
const title = 'Scramble Saturday ' + tag;
const screenshots = mkdtempSync(path.join(os.tmpdir(), 'pickup-scramble-lifecycle-'));
const sql = command => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-I', '-h', '-1', '-W', '-Q',
    "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong test database',1; " + command],
    {encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            viewport: {width: 1366, height: 768}, extraHTTPHeaders: {Origin: origin}});
        await context.addInitScript(() => {
            const open = window.open.bind(window);
            window.open = (...args) => {
                const popup = open(...args);
                if (popup) popup.print = () => { popup.document.body.dataset.printInvoked = 'true'; };
                return popup;
            };
        });
        const response = (method, endpoint, data) => context.request[method](origin + endpoint, {data});
        async function api(method, endpoint, data) {
            const result = await response(method, endpoint, data);
            assert(result.ok(), await result.text());
            return result.status() === 204 ? undefined : result.json();
        }
        await api('post', '/api/login/register', {firstName: 'Scramble', lastName: tag, email, password: randomUUID() + 'Aa1!'});
        const series = '/api/pickup/series/' + (await api('post', '/api/pickup/series', {
            name: title, sport: 'Wallyball', timeZone: 'America/Detroit', weekday: 6, startTime: '18:00:00',
            durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 2, teamCount: 2, balanced: false, history: 'none', games: 1}
        })).id;
        const fixtureNames = ['Recent', 'SixMonths', 'TwentyThreeMonths', 'TwentyFiveMonths', 'FourYears', 'NewProfile', 'UnknownHistory'];
        const playerIds = Object.fromEntries(sql(`
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) OUTPUT inserted.FirstName,inserted.Id
            VALUES ${fixtureNames.map(name => "(N'" + name + "',N'" + tag + "',1,N'Male')").join(',')};
        `).split(/\r?\n/).map(line => line.trim().split(/\s+/)).map(([name, id]) => [name, Number(id)]));
        const permanent = name => name + ' ' + tag;
        await api('put', series + '/players', {version: (await api('get', series)).version, playerIds: Object.values(playerIds)});
        async function open(date) { return (await api('post', series + '/occurrences', {date})).id; }
        const endpoint = id => '/api/pickup/sessions/' + id;
        const board = id => api('get', endpoint(id) + '/workspace');
        const setRoute = (id, set) => endpoint(id) + '/sets/' + set.id;
        for (const [day, name] of [['2026-11-28', 'Recent'], ['2026-06-06', 'SixMonths'],
            ['2025-01-04', 'TwentyThreeMonths'], ['2024-11-02', 'TwentyFiveMonths'], ['2022-12-03', 'FourYears']]) {
            const id = await open(day);
            await api('post', endpoint(id) + '/players', {playerIds: [playerIds[name]]});
        }
        const saturday = await open('2026-12-05');
        const following = await open('2026-12-12');
        const attendance = endpoint(saturday) + '/sign-in';
        const url = origin + '/pickup/' + saturday;
        const screen = await context.newPage();
        const available = screen.getByRole('region', {name: 'Available players'});
        const signed = screen.getByRole('region', {name: /Signed-In Players/});
        const playerButton = name => available.getByRole('button', {name: permanent(name), exact: true});
        const search = screen.getByLabel('Search available players');
        const dialog = screen.getByRole('dialog', {name: title});
        const saved = dialog.getByRole('region', {name: 'Saved scramble'});
        const generate = dialog.getByRole('button', {name: /^Generate (Next )?Scramble$/});
        const watch = dialog.getByLabel('Watch the Scramble');
        const autoGenerate = scope => scope.getByRole('button', {name:'Generate and Watch',exact:true});
        const animation = screen.locator('app-scramble-draft .draft-stage');
        const launch = screen.getByRole('button', {name: 'Scramble Teams', exact: true});

        async function verifyPrint(button, set) {
            const [popup] = await Promise.all([screen.waitForEvent('popup'), button.click()]);
            const tables = popup.locator('table.large-roster');
            await expect(tables).toHaveCount(set.board.teams.length / 2);
            await expect(popup.locator('body')).toHaveAttribute('data-print-invoked', 'true');
            for (let i = 0; i < set.board.teams.length / 2; i++) {
                const teams = await tables.nth(i).locator('tbody').evaluate(body =>
                    [0, 1].map(column => Array.from(body.rows).map(row => row.cells[column].textContent.trim()).filter(Boolean)));
                assert.deepEqual(teams, set.board.teams.slice(i * 2, i * 2 + 2).map(team => team.map(player => player.name)));
            }
            await popup.close();
        }

        await screen.goto(url + '/sign-in');
        await expect(playerButton('NewProfile')).toBeVisible();
        for (const name of ['Recent', 'SixMonths', 'TwentyThreeMonths', 'UnknownHistory'])
            await expect(playerButton(name)).toBeVisible();
        for (const name of ['TwentyFiveMonths', 'FourYears']) {
            await expect(playerButton(name)).toHaveCount(0);
            await search.fill(name);
            await expect(playerButton(name)).toBeVisible();
            await search.clear();
        }
        await search.fill('FourYears');
        await playerButton('FourYears').click();
        await expect(signed.getByText(permanent('FourYears'), {exact: true})).toBeVisible();
        await signed.getByRole('button', {name: new RegExp('Remove ' + permanent('FourYears'))}).click();
        await screen.getByRole('dialog').getByRole('button', {name: 'Confirm', exact: true}).click();
        await search.clear();
        await expect(playerButton('FourYears')).toBeVisible();
        await screen.reload();
        await expect(playerButton('FourYears')).toBeVisible();
        for (const name of ['Recent', 'SixMonths', 'TwentyThreeMonths', 'NewProfile']) {
            await playerButton(name).click();
            await expect(signed.getByText(permanent(name), {exact: true})).toBeVisible();
        }
        await screen.getByRole('button', {name: 'Fullscreen', exact: true}).click();
        await expect.poll(() => screen.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await launch.click();
        await expect(dialog.getByText('Saturday, December 5, 2026')).toBeVisible();
        await expect(dialog.getByText(/4 playing participants/)).toBeVisible();
        const save = endpoint(saturday) + '/sets';
        let attempts = [];
        await screen.route('**' + save, async route => {
            if (route.request().method() !== 'POST') return route.continue();
            attempts.push(route.request().postDataJSON());
            const savedResponse = await route.fetch();
            if (attempts.length === 1) await route.abort();
            else await route.fulfill({response: savedResponse});
        });
        await watch.check();
        await autoGenerate(dialog).dblclick();
        await expect(dialog.getByRole('button', {name: 'Retry Save'})).toBeVisible();
        await expect(dialog.getByRole('button', {name: 'Print Teams'})).toHaveCount(0);
        assert.equal((await board(saturday)).gameSets, 1);
        await screen.reload();
        await expect(screen.locator('.saved-scramble')).toHaveCount(0);
        await dialog.getByRole('button', {name: 'Retry Save'}).click();
        await expect(animation.getByRole('button',{name:'Skip to Results'})).toBeVisible();
        await expect(screen.locator('.saved-scramble')).toHaveCount(0);
        await animation.getByRole('button',{name:'Skip to Results'}).click();
        await animation.getByRole('button',{name:'Review Saved Teams'}).click();
        await expect(saved.getByRole('button', {name: 'Print Teams'})).toBeEnabled();
        assert.equal(attempts.length, 2);
        assert.deepEqual(attempts[0], attempts[1]);
        await screen.unroute('**' + save);
        const first = (await board(saturday)).sets[0];
        assert(first.isActive && first.scores.length === 0);
        await verifyPrint(saved.getByRole('button', {name: 'Print Teams'}), first);
        await saved.getByRole('button', {name: 'View Scramble'}).click();
        await expect(screen.getByRole('dialog', {name: 'View Scramble'})).toContainText('Scramble 1');
        const tvNames = await screen.locator('.tv-opponents section ul').evaluateAll(lists =>
            lists.map(list => [...list.children].map(row => row.textContent.trim())));
        assert.deepEqual(tvNames, first.board.teams.map(team => team.map(player => player.name)));
        await screen.getByRole('button', {name: 'Close View'}).click();
        await saved.getByRole('button', {name: 'Watch the Draw'}).click();
        await screen.getByRole('button', {name: 'Skip Animation'}).click();
        await screen.getByRole('button', {name: 'Review Saved Teams'}).click();
        assert.equal((await board(saturday)).gameSets, 1);

        await dialog.getByRole('button', {name: 'Back to Sign In'}).click();
        await expect(screen).toHaveURL(url + '/sign-in');
        try { await expect(available).toBeVisible(); }
        catch (error) {
            console.error(await screen.evaluate(() => ({rootHidden:document.querySelector('app-root')?.getAttribute('aria-hidden'),
                roster:!!document.querySelector('.roster-panel'), overlays:[...document.querySelectorAll('mat-dialog-container')].map(node => node.textContent.slice(0,100)),
                attendanceError:document.querySelector('.player-mode [role=alert]')?.textContent, fullscreen:document.fullscreenElement?.tagName})));
            await screen.screenshot({path:path.join(screenshots,'return-to-sign-in-failure.png')});
            throw error;
        }
        await screen.getByRole('button', {name: 'Fullscreen', exact: true}).click();
        await expect.poll(() => screen.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await search.fill('FourYears');
        await playerButton('FourYears').click();
        await expect(signed.getByText(permanent('FourYears'), {exact: true})).toBeVisible();
        await launch.click();
        await expect(dialog.getByText(/5 playing participants/)).toBeVisible();
        await watch.uncheck();
        await generate.click();
        await expect(saved.getByRole('heading', {name: 'Scramble 2', exact: true})).toBeVisible();
        await expect(animation).toHaveCount(0);
        const second = (await board(saturday)).sets[1];
        assert.deepEqual((await board(saturday)).sets[0], first);
        assert.notEqual(first.id, second.id);
        assert.equal(second.board.teams.flat().length, 5);
        for (const [width, height] of [[390, 844], [430, 932], [768, 1024], [1024, 768], [1366, 768],
            [1440, 900], [1920, 1080], [2560, 1440]]) {
            await screen.setViewportSize({width, height});
            await expect(watch).toBeInViewport();
            assert(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1 &&
                document.documentElement.scrollWidth <= innerWidth));
            await screen.screenshot({path: path.join(screenshots, 'scramble-' + width + '.png')});
        }
        await saved.getByLabel('Saved scrambles').selectOption(first.id);
        await saved.getByRole('button', {name: 'Delete Scramble and Return'}).click();
        await expect(screen).toHaveURL(url + '/sign-in');
        await expect(available).toBeVisible();
        assert.deepEqual((await board(saturday)).sets, [second]);
        assert.match(sql(`SELECT IsActive, RemovedBy, CASE WHEN RemovedUtc IS NULL THEN 0 ELSE 1 END
            FROM dbo.PickupGameSet WHERE Id='${first.id}';`), /^0\s+\d+\s+1$/);
        assert.equal((await response('get', setRoute(saturday, first))).status(), 404);
        await launch.click();
        await dialog.getByText('Removed Scrambles (1)', {exact: true}).click();
        await dialog.getByRole('button', {name: 'Restore Scramble'}).click();
        await expect(saved.getByRole('heading', {name: 'Scramble 1', exact: true})).toBeVisible();
        const restored = (await board(saturday)).sets[0];
        assert.equal(restored.id, first.id);
        assert.deepEqual(restored.board, first.board);
        await screen.goBack();
        await expect(dialog).toHaveCount(0);
        await expect(available).toBeVisible();
        await screen.goto(url + '?tab=Scramble%20Teams');
        const workspaceSaved = screen.getByRole('region', {name: 'Saved scramble'});
        await expect(workspaceSaved.getByRole('heading', {name: 'Scramble 2', exact: true})).toBeVisible();
        await verifyPrint(workspaceSaved.getByRole('button', {name: 'Print Teams'}), second);
        const other = await api('get', endpoint(following) + '/sign-in');
        assert(other.players.every(row => !row.present));
        assert(other.players.find(row => row.name === permanent('TwentyFiveMonths')).hiddenByDefault);
        assert(!other.players.find(row => row.name === permanent('FourYears')).hiddenByDefault);

        const scored = await api('put', setRoute(saturday, second) + '/scores', {
            version: second.version, scores: [{matchup: 1, game: 1, first: 15, second: 0}]
        });
        assert.equal(scored, undefined);
        const scoredSet = (await board(saturday)).sets[1];
        const scoredPlayer = scoredSet.board.teams[0][0].playerId;
        const playerHistory = async () => (await api('get', '/api/pickup/players/' + scoredPlayer + '/history'))
            .find(game => game.id === saturday);
        assert.equal((await playerHistory()).scoredGames, 1);
        assert.equal((await response('put', setRoute(saturday, scoredSet) + '/active',
            {active: false, version: scoredSet.version})).status(), 409);
        await screen.reload();
        await workspaceSaved.getByRole('button', {name: 'Delete Scramble', exact: true}).click();
        const confirmation = screen.getByRole('alertdialog');
        await expect(confirmation).toContainText('removed from Pickup results and player statistics');
        await confirmation.getByRole('button', {name: 'Delete Scramble'}).click();
        await expect(workspaceSaved.getByRole('heading', {name: 'Scramble 1', exact: true})).toBeVisible();
        assert.equal((await playerHistory()).scoredGames, 0);
        let removed = (await board(saturday)).removedSets[0];
        await api('put', setRoute(saturday, removed) + '/active', {active: true, version: removed.version});
        await api('put', setRoute(saturday, removed) + '/active', {active: true, version: removed.version});
        assert.equal((await playerHistory()).scoredGames, 1);
        assert.deepEqual((await board(saturday)).sets[1].scores, scoredSet.scores);

        // Force a real SQL insert failure on this fixture only, then retry the same assignment.
        const check = 'CK_PickupTestScramble_' + tag;
        sql(`ALTER TABLE dbo.PickupGameSet ADD CONSTRAINT ${check} CHECK (SessionId<>'${saturday}' OR Number<>3);`);
        const next = screen.getByRole('button', {name: 'Generate Next Scramble', exact: true});
        try {
            await next.click();
            await expect(screen.getByRole('button', {name: 'Retry Save'})).toBeVisible();
            await expect(workspaceSaved.getByRole('heading', {name: 'Scramble 3', exact: true})).toHaveCount(0);
            assert.equal((await board(saturday)).gameSets, 2);
        } finally {
            sql(`ALTER TABLE dbo.PickupGameSet DROP CONSTRAINT ${check};`);
        }
        await screen.getByRole('button', {name: 'Retry Save'}).click();
        await expect(workspaceSaved.getByRole('heading', {name: 'Scramble 3', exact: true})).toBeVisible();
        assert.equal((await board(saturday)).gameSets, 3);

        await screen.route('**' + save, async route => {
            const latest = await api('get', attendance);
            await api('put', attendance, {version: latest.attendanceVersion, present: false,
                playerId: latest.players.find(row => row.name === permanent('FourYears')).id});
            await route.continue();
        }, {times: 1});
        await screen.getByLabel('Watch the Scramble').check();
        await autoGenerate(screen).click();
        await expect(screen.getByRole('alert')).toContainText('attendance or results changed');
        await expect(screen.getByText(/4 playing participants/)).toBeVisible();
        await expect(animation).toHaveCount(0);
        assert.equal((await board(saturday)).gameSets, 3);
        await screen.goto(url + '/sign-in');
        await screen.setViewportSize({width:390,height:844});
        await launch.click();
        await watch.check();
        await autoGenerate(dialog).click();
        await expect(animation.getByRole('button',{name:'Skip to Results'})).toBeVisible();
        await animation.getByRole('button',{name:'Pause',exact:true}).click();
        await expect(screen.locator('.saved-scramble')).toHaveCount(0);
        await screen.screenshot({path:path.join(screenshots,'reveal-390.png'),animations:'disabled'});
        const fourth = (await board(saturday)).sets[3];
        assert(fourth.isActive);
        await animation.getByRole('button',{name:'Exit presentation'}).click();
        await expect(saved.getByRole('heading',{name:'Scramble 4',exact:true})).toBeVisible();
        await saved.getByRole('button',{name:'Watch the Draw'}).click();
        await animation.getByRole('button',{name:'Skip Animation'}).click();
        await expect(animation.getByRole('button',{name:'Review Saved Teams'})).toBeVisible();
        assert.deepEqual(await animation.locator('.destination ul').evaluateAll(rows => rows.map(row =>
            [...row.querySelectorAll('.name')].map(player => player.textContent.trim()))),
        fourth.board.teams.map(team => team.map(player => player.name)));
        await animation.getByRole('button',{name:'Review Saved Teams'}).click();
        assert.deepEqual((await board(saturday)).sets[3], fourth);
        assert.equal((await board(saturday)).gameSets,4);

        await screen.setViewportSize({width:1366,height:768});
        await autoGenerate(dialog).click();
        await animation.getByRole('button',{name:'Fullscreen',exact:true}).click();
        await expect.poll(() => screen.evaluate(() => document.fullscreenElement?.classList.contains('draft-stage'))).toBe(true);
        await animation.getByLabel('Speed').selectOption('Fast');
        await expect(animation.getByText('Teams Are Ready!')).toBeVisible({timeout:15000});
        assert(await animation.evaluate(node => document.fullscreenElement === node));
        await expect(animation.getByLabel('Court for Matchup 1')).toBeVisible();
        await animation.getByRole('button',{name:'Exit Fullscreen',exact:true}).click();
        await animation.getByRole('button',{name:'Review Saved Teams',exact:true}).click();
        await expect(saved.getByRole('heading',{name:'Scramble 5',exact:true})).toBeVisible();
        assert.equal((await board(saturday)).gameSets,5);

        // For four players these three draws exhaust every possible teammate pair.
        const fairness = await open('2026-12-19');
        const fairGame = endpoint(fairness);
        for (let i = 0; i < 4; i++) await api('post', fairGame + '/players', {guestName: 'Fair Player ' + i});
        const fairPlayers = (await board(fairness)).players.filter(row => row.playing).map(row => row.id);
        const pairings = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
        const fairOptions = {configurationMode: 'size', maxTeamSize: 2, balanced: false, history: 'none',
            top: [], low: [], allowMinimumRepeats: false};
        for (const pairs of pairings) {
            await api('post', fairGame + '/sets', {teams: pairs.map(team => team.map(i => fairPlayers[i])), byes: [],
                gamesPerMatchup: 1, options: fairOptions, attendanceVersion: (await board(fairness)).attendanceVersion,
                requestId: randomUUID()});
        }
        const fairUrl = origin + '/pickup/' + fairness;
        await screen.goto(fairUrl + '?tab=Scramble%20Teams');
        await screen.getByLabel('Previous pickup teammates').selectOption('strict');
        await next.click();
        await expect(screen.getByRole('button', {name: 'Try Minimum Repeats'})).toBeVisible();
        assert.equal((await board(fairness)).gameSets, 3);
        const excluded = (await board(fairness)).sets[2];
        await api('put', setRoute(fairness, excluded) + '/active', {active: false, version: excluded.version});
        await screen.goto(fairUrl + '/sign-in');
        await launch.click();
        await dialog.getByText('Scramble Settings', {exact: true}).click();
        await dialog.getByLabel('Previous pickup teammates').selectOption('strict');
        await screen.getByRole('dialog', {name: title}).getByRole('button', {name: 'Generate Next Scramble'}).click();
        await expect(saved.getByRole('heading', {name: 'Scramble 4', exact: true})).toBeVisible();
        const fresh = (await board(fairness)).sets[2];
        const teamKeys = set => set.board.teams.map(team => team.map(player => player.id).sort().join()).sort();
        assert.deepEqual(teamKeys(fresh), teamKeys(excluded));
        await api('put', setRoute(fairness, fresh) + '/active', {active: false, version: fresh.version});
        removed = (await board(fairness)).removedSets.find(row => row.id === excluded.id);
        await api('put', setRoute(fairness, excluded) + '/active', {active: true, version: removed.version});
        await generate.click();
        await expect(dialog.getByRole('button', {name: 'Try Minimum Repeats'})).toBeVisible();
        await dialog.getByRole('button', {name: 'Try Minimum Repeats'}).click();
        await expect(saved.getByRole('heading', {name: 'Scramble 5', exact: true})).toBeVisible();
        assert.equal((await board(fairness)).sets.at(-1).board.options.allowMinimumRepeats, true);

        console.log('Pickup autosave, automatic reveal and replay, exact print and TV, retries, deletion/restoration, Sign In navigation and inactive roster passed. Screenshots: ' + screenshots);
    } finally {
        await browser.close();
        sql(`
            SET XACT_ABORT ON; BEGIN TRAN;
            DECLARE @owner int=(SELECT UserId FROM dbo.[User] WHERE Email=N'${email}');
            DECLARE @series uniqueidentifier=(SELECT Id FROM dbo.PickupSeries WHERE OrganizerId=@owner AND Name=N'${title}');
            DECLARE @dates TABLE (Id uniqueidentifier PRIMARY KEY);
            INSERT @dates SELECT Id FROM dbo.PickupSession WHERE SeriesId=@series;
            DELETE dbo.PickupScoreRevision WHERE GameSetId IN
                (SELECT Id FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @dates));
            DELETE dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @dates);
            DELETE dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @dates);
            DELETE dbo.PickupSession WHERE Id IN (SELECT Id FROM @dates);
            DELETE dbo.PickupSeriesPlayer WHERE SeriesId=@series;
            DELETE dbo.PickupSeries WHERE Id=@series;
            DELETE dbo.Player WHERE LastName=N'${tag}';
            DELETE dbo.[User] WHERE UserId=@owner;
            IF EXISTS (SELECT 1 FROM dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @dates))
                OR EXISTS (SELECT 1 FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @dates))
                OR EXISTS (SELECT 1 FROM dbo.PickupSession WHERE Id IN (SELECT Id FROM @dates))
                OR EXISTS (SELECT 1 FROM dbo.[User] WHERE UserId=@owner)
                THROW 51000,'Pickup scramble fixture cleanup failed',1;
            COMMIT;
        `);
    }
}, undefined, '2026-12-05T18:00:00Z').catch(error => { console.error(error); process.exitCode = 1; });
