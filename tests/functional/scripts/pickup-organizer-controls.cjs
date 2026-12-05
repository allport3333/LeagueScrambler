const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {mkdtempSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const token = randomUUID().slice(0, 8);
const ownerEmail = 'pickup-controls-' + token + '@example.invalid';
const viewerEmail = 'pickup-viewer-' + token + '@example.invalid';
const name = 'Pickup Controls ' + token;
const output = mkdtempSync(path.join(os.tmpdir(), 'pickup-organizer-controls-'));
const sizes = [[390, 844], [430, 932], [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]];
const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-I',
    '-b', '-h', '-1', '-W', '-Q', "SET NOCOUNT ON; IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; " + statement],
{encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    const chrome = await chromium.launch({channel: 'chrome'});
    const options = {ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: {width: 1366, height: 768},
        extraHTTPHeaders: {Origin: origin}};
    const manager = await chrome.newContext(options);
    const viewer = await chrome.newContext(options);
    const password = randomUUID() + 'Aa1!';
    const request = (method, route, data, context = manager) => context.request[method](origin + route, {data});
    async function api(method, route, data, context) {
        const result = await request(method, route, data, context);
        assert(result.ok(), await result.text());
        return result.status() === 204 ? undefined : result.json();
    }
    try {
        for (const [email, context] of [[ownerEmail, manager], [viewerEmail, viewer]]) {
            await api('post', '/api/login/register', {email, password, firstName: 'Controls Fixture', lastName: token}, context);
        }
        await manager.addInitScript(() => {
            const open = window.open.bind(window);
            window.open = (...args) => {
                const popup = open(...args);
                if (popup) popup.print = () => { popup.document.body.dataset.printInvoked = 'true'; };
                return popup;
            };
        });
        const people = sql(`
            ;WITH n AS (SELECT TOP(100) ROW_NUMBER() OVER(ORDER BY object_id) AS n FROM sys.objects)
            INSERT dbo.Player(FirstName,LastName,Gender,IsMale) OUTPUT inserted.Id, inserted.FirstName
            SELECT 'Member'+RIGHT('00'+CONVERT(varchar,n),3),'${token}',
                CASE n%3 WHEN 0 THEN 'Female' WHEN 1 THEN 'Male' ELSE 'Unspecified' END,
                CASE n%3 WHEN 1 THEN 1 ELSE 0 END FROM n;
        `).split(/\r?\n/).map(line => line.trim().split(/\s+/)).sort((a,b) => a[1].localeCompare(b[1]));
        const ids = people.map(([id]) => Number(id));
        const fullName = i => people[i][1] + ' ' + token;
        const settings = {name, weekday: 6, sport: 'Wallyball', timeZone: 'America/Detroit', startTime: '19:00:00',
            durationMinutes: 120, status: 'Active',
            defaults: {configurationMode: 'size', maxTeamSize: 4, teamCount: 4, history: 'none', games: 1, balanced: true}};
        const series = '/api/pickup/series/' + (await api('post', '/api/pickup/series', settings)).id;
        const other = '/api/pickup/series/' + (await api('post', '/api/pickup/series', {...settings, name: name + ' other'})).id;
        const members = () => api('get', series);
        await api('put', series + '/players', {version:(await members()).version, playerIds:ids.slice(0,99)});
        await api('put', other + '/players', {version:(await api('get', other)).version, playerIds:[ids[0]]});
        const open = async (date, route = series) => (await api('post', route + '/occurrences', {date})).id;
        const endpoint = id => '/api/pickup/sessions/' + id;
        for (const [date, player] of [['2026-11-28', ids[0]], ['2024-11-02', ids[1]], ['2026-06-06', ids[2]]]) {
            const fixtureId = await open(date);
            await api('post', endpoint(fixtureId) + '/players', {playerIds:[player]});
        }
        const session = await open('2026-12-05');
        const secondSeries = await open('2026-12-05', other);
        const game = endpoint(session);
        const url = origin + '/pickup/' + session;
        const seriesUrl = origin + series.replace('/api', '');
        const board = () => api('get', game + '/workspace');
        const signInData = () => api('get', game + '/sign-in');
        const screen = await manager.newPage();
        const roster = screen.locator('.recurring-players tbody');
        const row = i => roster.getByRole('row').filter({hasText: fullName(i)});
        const edit = screen.getByRole('dialog', {name:'Edit Pickup Roster Member'});
        const filter = screen.getByLabel('Search roster members');
        const manage = async page => {
            await page.goto(seriesUrl);
            await page.getByRole('button', {name:/Manage Players/}).click();
        };
        await manage(screen);
        await expect(roster.getByRole('row')).toHaveCount(99);
        await expect(row(1)).toContainText('Hidden for inactivity');
        await expect(row(2)).toContainText('Visible');
        await expect(row(3)).toContainText('Unknown');
        await screen.bringToFront();
        for (const [width,height] of sizes) {
            await screen.setViewportSize({width,height});
            await screen.getByRole('heading', {name:'Recurring Pickup Roster'}).scrollIntoViewIfNeeded();
            const overflow = await screen.evaluate(() => document.documentElement.scrollWidth > innerWidth
                ? [...document.querySelectorAll('.roster-manager, .roster-manager *')].filter(el => el.getBoundingClientRect().right > innerWidth)
                    .slice(0, 5).map(el => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)])
                : null);
            assert.equal(overflow, null, 'Roster overflow at ' + width + ' px: '+ JSON.stringify(overflow));
            await screen.screenshot({path:path.join(output, 'roster-' + width + '.png'), animations:'disabled'});
        }
        await screen.evaluate(() => document.documentElement.dataset.theme = 'charcoal');
        await expect(screen.locator('.recurring-players thead')).toHaveCSS('background-color', 'rgb(61, 67, 76)');
        await screen.screenshot({path:path.join(output,'roster-dark.png'), animations:'disabled'});
        await row(0).getByRole('button', {name:'Edit',exact:true}).click();
        await expect(edit.getByText(fullName(0), {exact:true})).toBeVisible();
        await screen.screenshot({path:path.join(output,'roster-edit-dark.png'), animations:'disabled'});
        await edit.getByRole('button', {name:'Cancel',exact:true}).click();
        await expect(edit).toHaveCount(0);
        await screen.evaluate(() => delete document.documentElement.dataset.theme);
        await screen.setViewportSize({width:390,height:844});
        await filter.fill(people[0][1]);
        await row(0).getByRole('button', {name:'Edit',exact:true}).click();
        await expect(edit.getByText(fullName(0), {exact:true})).toBeVisible();
        const alias = 'Saturday alias ' + token;
        await edit.getByLabel('Series display name').fill(alias);
        const second = await manager.newPage();
        await manage(second);
        await second.locator('.recurring-players tbody').getByRole('row').filter({hasText:fullName(0)})
            .getByRole('button', {name:'Hide',exact:true}).click();
        await expect(second.getByText('Player hidden from default Sign In.')).toBeVisible();
        await screen.bringToFront();
        await edit.getByRole('button', {name:'Save Changes'}).click();
        await expect(edit.getByRole('alert')).toContainText('The series changed');
        await expect(edit.getByLabel('Series display name')).toHaveValue(alias);
        await expect(edit.getByLabel('Hide from default Sign In')).toBeChecked();
        await edit.getByRole('button', {name:'Save Changes'}).click();
        await expect(edit).toHaveCount(0);
        await filter.fill(alias);
        await expect(row(0)).toContainText('Manually hidden');
        await expect(screen.getByText('99 Members', {exact:false})).toBeVisible();
        await screen.getByLabel('Sign In Visibility').selectOption('hidden');
        await expect(row(0)).toBeVisible();
        await screen.getByLabel('Sign In Visibility').selectOption('all');
        await filter.fill(fullName(98));
        await row(98).getByRole('button', {name:'Edit',exact:true}).click();
        await expect(edit.getByText(fullName(98), {exact:true})).toBeVisible();
        await screen.screenshot({path:path.join(output,'roster-edit-390.png'), animations:'disabled'});
        await edit.getByRole('button', {name:'Cancel',exact:true}).click();

        await filter.clear();
        await screen.getByRole('button', {name:'Add Players',exact:true}).click();
        const directory = screen.getByRole('dialog');
        await directory.getByRole('textbox', {name:'Search players'}).fill(token + ' ' + people[99][1]);
        await directory.locator('.available-player').filter({hasText:fullName(99)}).click();
        await expect(directory.locator('.available-player').filter({hasText:fullName(99)})).toBeDisabled();
        await directory.getByRole('button', {name:'Close player browser'}).click();
        await filter.fill(fullName(99));
        await row(99).getByRole('button', {name:'Remove from Roster'}).click();
        await screen.getByRole('alertdialog').getByRole('button', {name:'Remove from Roster',exact:true}).click();
        await expect(row(99)).toHaveCount(0);
        assert(!(await signInData()).players.some(player => player.name === fullName(99)));
        await screen.getByRole('button', {name:'Create Player',exact:true}).click();
        await screen.getByLabel('First name', {exact:true}).fill('New Control');
        await screen.getByLabel('Last name', {exact:true}).fill(token);
        await screen.getByRole('button', {name:'Add Player',exact:true}).click();
        await expect(screen.getByRole('dialog')).toHaveCount(0);
        assert((await members()).roster.some(player => player.firstName === 'New Control' && !player.autoInactive));
        assert.equal((await board()).playing,0);
        assert.equal((await request('put', series + '/players/' + ids[0] + '/visibility',
            {version:(await members()).version, hidden:false}, viewer)).status(),404);
        await api('put',other+'/managers',{version:(await api('get',other)).version,email:viewerEmail,assigned:true});
        assert.equal((await request('put', series + '/players/' + ids[0] + '/visibility',
            {version:(await members()).version, hidden:false}, viewer)).status(),404);
        assert(!(await api('get', endpoint(secondSeries) + '/sign-in')).players[0].hiddenByDefault);

        await screen.setViewportSize({width:1366,height:768});
        await screen.goto(url + '/sign-in');
        const available = screen.getByRole('region', {name:'Available players'});
        const memberButton = available.getByRole('button', {name:fullName(0),exact:true});
        await expect(available).toBeVisible();
        await expect(memberButton).toHaveCount(0);
        await screen.getByLabel('Search available players').fill(fullName(0));
        await memberButton.click();
        await expect(screen.getByRole('region', {name:/Signed-In Players/}).getByText(fullName(0), {exact:true})).toBeVisible();
        assert((await members()).roster.find(player => player.id === ids[0]).hiddenFromDefaultSignIn);
        assert.equal((await board()).playing,1);
        await manage(second);
        await second.getByLabel('Search roster members').fill(alias);
        await second.locator('tbody tr').getByRole('button', {name:'Unhide',exact:true}).click();
        await expect(second.getByText('Player visible in default Sign In.')).toBeVisible();
        await second.getByLabel('Search roster members').fill(fullName(1));
        await second.locator('tbody tr').getByRole('button', {name:'Hide',exact:true}).click();
        await expect(second.locator('tbody tr')).toContainText('Manually hidden');
        await second.route(origin + series, route => route.fulfill({status:503}), {times:1});
        await second.locator('tbody tr').getByRole('button', {name:'Unhide',exact:true}).click();
        await expect(second.getByRole('alert')).toContainText('The change was saved');
        assert.equal((await members()).roster.find(player => player.id === ids[1]).hiddenFromDefaultSignIn,false);
        await second.getByRole('button', {name:'Reload Roster'}).click();
        await expect(second.locator('tbody tr')).toContainText('Hidden for inactivity');
        await screen.bringToFront();
        await api('post', game + '/players', {playerIds:ids.slice(1,11)});
        await screen.getByRole('button', {name:'Refresh Attendance'}).click();
        await screen.getByRole('button', {name:'Fullscreen',exact:true}).click();
        await screen.getByRole('button', {name:'Scramble Teams',exact:true}).click();
        const scramble = screen.getByRole('dialog', {name});
        const priority = screen.getByRole('dialog', {name:'Player Priorities'});
        const priorities = scramble.getByRole('button', {name:'Player Priorities',exact:true});
        const showPriority = i => priority.getByRole('combobox', {name:'Priority for '+fullName(i)});
        const savedView = scramble.getByRole('region', {name:'Saved scramble'});
        const generate = scramble.getByRole('button', {name:/^Generate (Next )?Scramble$/});
        const tv = screen.getByRole('dialog', {name:'View Scramble'});
        const assignment = i => tv.getByLabel('Court for Matchup ' + i, {exact:true});
        await expect(generate).toBeInViewport();
        await expect(scramble.getByLabel('Priority for '+fullName(0))).toHaveCount(0);
        await priorities.click();
        await expect(priority.getByRole('combobox')).toHaveCount(11);
        assert(await priority.evaluate(node => document.fullscreenElement?.contains(node)));
        await priority.getByLabel('Search eligible players').fill(people[0][1]);
        await showPriority(0).selectOption('top');
        await priority.getByLabel('Search eligible players').fill(people[2][1]);
        await showPriority(2).selectOption('low');
        await priority.getByRole('button', {name:'Apply',exact:true}).click();
        await expect(scramble.getByText('Top: 1 · Low: 1')).toBeVisible();
        await priorities.click();
        await showPriority(0).selectOption('');
        await priority.getByRole('button', {name:'Cancel',exact:true}).click();
        await priorities.click();
        await expect(showPriority(0)).toHaveValue('top');
        await expect(showPriority(2)).toHaveValue('low');
        await priority.getByRole('button', {name:'Cancel',exact:true}).click();

        await generate.click();
        await expect(savedView.getByRole('heading', {name:'Scramble 1'})).toBeVisible();
        let first = (await board()).sets[0];
        assert.equal(first.board.teams.length,4);
        assert.deepEqual(first.board.options.top, [first.board.teams.flat().find(player => player.playerId === ids[0]).id]);
        assert.deepEqual(first.board.options.low, [first.board.teams.flat().find(player => player.playerId === ids[2]).id]);
        await savedView.getByRole('button', {name:'View Scramble'}).click();
        await expect(assignment(1)).toHaveValue('');
        const colors = await tv.locator('.tv-opponents li').evaluateAll(rows => Object.fromEntries(rows.map(row => [row.textContent.trim(),
            [row.className, getComputedStyle(row).color]])));
        assert.equal(colors[fullName(0)][0],'male');
        assert.equal(colors[fullName(2)][0],'female');
        assert.equal(colors[fullName(1)][0],'');
        assert.equal(new Set([0,1,2].map(i => colors[fullName(i)][1])).size,3);
        const priorAttendance = (await board()).attendanceVersion;
        await assignment(1).fill('3');
        await assignment(1).press('Enter');
        await assignment(2).fill('5');
        await assignment(2).blur();
        await expect.poll(async () => (await board()).sets[0].board.courts).toEqual([3,5]);
        await screen.route('**'+game+'/sets/'+first.id+'/courts/2', route => route.fulfill({status:503}), {times:1});
        await assignment(2).fill('6');
        await assignment(2).press('Enter');
        await expect(tv.getByRole('button',{name:'Retry Court'})).toBeVisible();
        await expect(assignment(2)).toHaveValue('6');
        assert.deepEqual((await board()).sets[0].board.courts,[3,5]);
        await tv.getByRole('button',{name:'Retry Court'}).click();
        await expect.poll(async () => (await board()).sets[0].board.courts).toEqual([3,6]);
        await assignment(2).fill('5');
        await assignment(2).press('Enter');
        await expect.poll(async () => (await board()).sets[0].board.courts).toEqual([3,5]);
        assert.equal((await board()).attendanceVersion,priorAttendance);
        assert.deepEqual((await board()).sets[0].board.teams,first.board.teams);
        for (const [width,height] of sizes) {
            await screen.setViewportSize({width,height});
            assert(await tv.locator('.pickup-tv').evaluate(element => element.scrollWidth <= element.clientWidth + 1));
            await screen.screenshot({path:path.join(output,'courts-' + width + '.png')});
        }
        await tv.getByRole('button',{name:'Watch the Draw'}).click();
        await screen.getByRole('button',{name:'Skip Animation'}).click();
        const playback = screen.locator('.draft-stage');
        await expect(playback.getByText('· Court 3')).toBeVisible();
        await expect(playback.getByText('· Court 5')).toBeVisible();
        assert.deepEqual(await playback.locator('.destination ul').evaluateAll(teams => teams.map(team =>
            [...team.querySelectorAll('.name')].map(player => player.textContent.trim()))),
        first.board.teams.map(team => team.map(player => player.name)));
        await playback.getByRole('button',{name:'Review Saved Teams'}).click();
        await tv.getByRole('button',{name:'Close View'}).click();
        const [print] = await Promise.all([screen.waitForEvent('popup'), savedView.getByRole('button',{name:'Print Teams'}).click()]);
        await expect(print.locator('body')).toHaveAttribute('data-print-invoked','true');
        assert.deepEqual(await print.locator('.court-number').allTextContents(), ['Court 3', 'Court 5']);
        await print.close();

        first = (await board()).sets[0];
        const setRoute = game + '/sets/' + first.id;
        const cards = [{matchup:1,game:1,first:15,second:10}];
        await api('put', setRoute + '/scores', {version:first.version, scores:cards});
        assert.equal((await request('put',setRoute+'/courts/1',{version:first.version,court:7})).status(),409);
        assert.equal((await request('put',setRoute+'/courts/3',{version:first.version,court:7})).status(),404);
        assert.equal((await request('put',setRoute+'/courts/1',{version:first.version,court:7},viewer)).status(),404);
        let current = (await board()).sets[0];
        assert.deepEqual(current.board.courts,[3,5]);
        await api('put',setRoute+'/courts/1',{version:current.version,court:7});
        current = (await board()).sets[0];
        assert.deepEqual(current.scores,cards);
        await api('put',setRoute+'/active',{version:current.version,active:false,confirmScored:true});
        const removed = (await board()).removedSets[0];
        assert.equal((await request('put',setRoute+'/courts/1',{version:removed.version,court:9})).status(),404);
        await api('put',setRoute+'/active',{version:removed.version,active:true});

        for (const count of [40,60,80]) {
            const currentPlayers = (await board()).playing;
            await api('post', game + '/players', {playerIds:ids.slice(currentPlayers,count)});
            await screen.reload();
            await expect(scramble.getByText(count + ' playing participants.', {exact:false})).toBeVisible();
            await expect(generate).toBeInViewport();
            await priorities.click();
            await expect(priority.getByRole('combobox')).toHaveCount(count);
            const list = priority.getByRole('region', {name:'Eligible players'});
            assert(await list.evaluate(node => node.scrollHeight > node.clientHeight));
            for (const width of count === 80 ? [390, 430, 768, 1366, 1920, 2560] : [390, 1366, 1920]) {
                await screen.setViewportSize({width,height:width === 1366 ? 768 : 850});
                await expect(priority.getByRole('button', {name:'Apply',exact:true})).toBeInViewport();
                assert(await priority.evaluate(node => node.getBoundingClientRect().right <= innerWidth));
                await screen.screenshot({path:path.join(output,'priorities-'+count+'-'+width+'.png'), animations:'disabled'});
            }
            await priority.getByRole('button',{name:'Cancel',exact:true}).click();
        }
        await generate.click();
        await expect(savedView.getByRole('heading',{name:'Scramble 2',exact:true})).toBeVisible();
        await savedView.getByRole('button',{name:'View Scramble'}).click();
        await expect(assignment(1)).toHaveValue('');
        await assignment(1).fill('9');
        await assignment(1).press('Enter');
        await expect.poll(async () => (await board()).sets[1].board.courts?.[0]).toBe(9);
        await tv.getByLabel('Game Set').selectOption(first.id);
        await expect(assignment(1)).toHaveValue('7');
        await expect(assignment(2)).toHaveValue('5');
        await tv.getByRole('button',{name:'Close View'}).click();
        await scramble.getByRole('button',{name:'Back to Sign In'}).click();
        await expect(screen).toHaveURL(url+'/sign-in');
        await screen.goto(url+'?tab=Teams%20%26%20Scores');
        await screen.getByRole('button',{name:/Game Set 1/}).click();
        await expect(screen.getByRole('heading',{name:'Matchup 1 · Court 7'})).toBeVisible();
        assert.equal((await signInData()).players.filter(player => player.present).length,80);
        await api('post',game+'/join',{},viewer);
        const pending = (await board()).players.find(player => player.state === 1);
        await api('post',game+'/registrations/'+pending.id,{approve:true});
        const readOnly = await viewer.newPage();
        await readOnly.goto(url+'?tab=Teams%20%26%20Scores');
        await readOnly.getByRole('button',{name:/Game Set 1/}).click();
        await readOnly.getByRole('button',{name:'View Scramble',exact:true}).click();
        await expect(readOnly.getByRole('dialog',{name:'View Scramble'}).getByText('Court 7',{exact:true})).toBeVisible();
        await expect(readOnly.getByLabel('Court for Matchup 1',{exact:true})).toHaveCount(0);
        await api('post',game+'/lifecycle',{complete:true,attendanceVersion:(await board()).attendanceVersion});
        const completed = (await board()).sets[0];
        await api('put',series+'/managers',{version:(await members()).version,email:viewerEmail,assigned:true});
        const corrected = await api('put',setRoute+'/courts/2',{version:completed.version,court:8},viewer);
        assert.deepEqual(corrected.board.courts,[7,8]);
        assert.deepEqual(corrected.scores,cards);
        console.log('Pickup roster, priorities, courts, persistence, colors and printing passed. Screenshots: ' + output);
    } finally {
        await chrome.close();
        sql(`SET XACT_ABORT ON; BEGIN TRAN;
            DECLARE @users TABLE(Id int PRIMARY KEY);
            INSERT @users SELECT UserId FROM dbo.[User] WHERE Email IN ('${ownerEmail}','${viewerEmail}');
            DECLARE @series TABLE(Id uniqueidentifier PRIMARY KEY);
            INSERT @series SELECT Id FROM dbo.PickupSeries WHERE OrganizerId IN (SELECT Id FROM @users);
            DECLARE @dates TABLE(Id uniqueidentifier PRIMARY KEY);
            INSERT @dates SELECT Id FROM dbo.PickupSession WHERE SeriesId IN (SELECT Id FROM @series);
            DELETE dbo.PickupScoreRevision WHERE GameSetId IN (SELECT Id FROM dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @dates));
            DELETE dbo.PickupGameSet WHERE SessionId IN (SELECT Id FROM @dates);
            DELETE dbo.PickupRegistration WHERE SessionId IN (SELECT Id FROM @dates);
            DELETE dbo.PickupSession WHERE Id IN (SELECT Id FROM @dates);
            DELETE dbo.PickupSeriesPlayer WHERE SeriesId IN (SELECT Id FROM @series);
            DELETE dbo.PickupSeriesManager WHERE SeriesId IN (SELECT Id FROM @series);
            DELETE dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series);
            DELETE dbo.Player WHERE LastName = '${token}';
            DELETE dbo.[User] WHERE UserId IN (SELECT Id FROM @users);
            IF EXISTS(SELECT 1 FROM dbo.PickupSeries WHERE Id IN (SELECT Id FROM @series)) OR EXISTS(SELECT 1 FROM dbo.Player WHERE LastName='${token}')
                THROW 51000,'Controls fixture cleanup failed',1;
            COMMIT;`);
    }
}, undefined, '2026-12-05T18:00:00Z').catch(error => {console.error(error); process.exitCode = 1;});
