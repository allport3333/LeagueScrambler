const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, expect: playwrightExpect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const expect = playwrightExpect.configure({timeout: 15000});
const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
    '-E', '-C', '-b', '-W', '-h', '-1', '-Q',
    "IF DB_NAME()<>'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; SET NOCOUNT ON; " + statement], {encoding: 'utf8'}).trim();

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            viewport: {width: 1440, height: 940}, extraHTTPHeaders: {Origin: origin}});
        const token = randomUUID().slice(0, 8);
        const login = {email: 'fixed-teams-' + token + '@example.invalid', password: randomUUID() + 'Aa1!'};
        const request = (method, url, data) => context.request[method](origin + url, {data});
        const json = async (method, url, data) => {
            const response = await request(method, url, data);
            assert.ok(response.ok(), await response.text());
            return response.json();
        };
        await json('post', '/api/login/register', {...login, firstName: 'Fixture', lastName: 'Organizer'});
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='" + login.email + "';");
        await json('post', '/api/login/login', login);
        const league = await json('post', '/api/ScrambleData/AddNewLeague/Fixed-Teams-' + token + '?format=2');
        const date = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/New_York'}).format(new Date());
        const ids = sql(`
            DECLARE @roster table (Id int);
            WITH numbers AS (SELECT TOP (76) ROW_NUMBER() OVER (ORDER BY object_id) AS n FROM sys.all_objects)
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender)
            OUTPUT inserted.Id INTO @roster
            SELECT CONCAT('Configuration Player ',n),'Fixture ${token}',
                CASE WHEN n%5=0 THEN 0 ELSE 1 END,CASE WHEN n%5=0 THEN 'Female' ELSE 'Male' END FROM numbers;
            INSERT dbo.PlayersLeague(LeagueID,PlayerID) SELECT ${league.id},Id FROM @roster;
            INSERT dbo.PlayerSignIn(LeagueId,PlayerId,DateTime,LockedSignIn) SELECT ${league.id},Id,'${date}',0 FROM @roster;
            SELECT Id FROM @roster ORDER BY Id;
        `).split(/\s+/).map(Number);
        assert.equal(ids.length, 76);
        const night = '/api/leagues/' + league.id + '/night-workflows/kq/' + date;
        const settings = {mode: 'count', size: 4, count: 16, maximumCourts: 10, noByes: true, rounds: 1,
            players: ids.map((id, index) => ({id, isMale: (index + 1) % 5 !== 0, top: false, low: false, bye: false})),
            reviewedAttendance: ids, attendanceReviewed: true, participantsEstablished: true, top: [], low: [], history: [], prioritize: false,
            fallback: false, random: false, lockResults: false};
        let saved = await json('put', night, {version: null, step: 2, configuration: JSON.stringify(settings), complete: false});
        const page = await context.newPage();
        await page.goto(origin + '/king-queen/' + league.id + '/wizard?date=' + date);
        const stat = label => page.locator('.night-current-composition .night-plan-stats div').filter({has: page.getByText(label, {exact: true})}).locator('dd');
        const courts = page.getByLabel('Maximum Courts Available');
        await expect(stat('Teams')).toHaveText('16');
        const card = page.locator('.night-current-composition');
        await expect(card.locator('.night-game-total')).toHaveText('8 Games');
        await expect(card.locator('.night-matchup-breakdown li')).toHaveText(['6 games of 5 vs 5', '2 games of 4 vs 4']);
        await expect(card.getByRole('button', {name: 'Use configuration'})).toHaveCount(0);
        await expect(stat('Courts Used')).toHaveText('8 of 10');
        await expect(stat('Players Participating')).toHaveText('76');
        await expect(page.getByRole('heading', {name: 'Team Composition'})).toBeVisible();
        await expect(page.locator('.night-suggestions-grid')).toHaveCount(0);
        await courts.fill('8');
        await expect(stat('Courts Used')).toHaveText('8 of 8');
        const evidence = mkdtempSync(path.join(tmpdir(), 'leaguehub-fixed-teams-'));
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({path: path.join(evidence, 'fixed-16-' + width + '.png'), fullPage: true});
        }
        await courts.fill('7');
        await expect(page.getByText('16 teams require 8 courts. Only 7 courts are available.', {exact: true})).toBeVisible();
        await expect(page.getByRole('combobox', {name: 'Number of Teams'})).toContainText('16');
        await expect(card).toHaveCount(0);
        await courts.fill('10');
        await page.getByText('Maximum Team Size', {exact: true}).first().click();
        await expect(stat('Teams')).toHaveText('20');
        await expect(stat('Courts Used')).toHaveText('10 of 10');
        await expect(page.locator('.night-suggestions-grid')).toHaveCount(0);
        await page.getByRole('checkbox', {name: 'No Byes'}).uncheck();
        await page.getByText('Options that require byes', {exact: true}).click();
        const alternatives = page.locator('.night-suggestions-grid .night-plan-card');
        await expect(alternatives.first().getByRole('button', {name: 'Use configuration'})).toBeVisible();
        await expect(alternatives.first().locator('.night-plan-stats')).toContainText('Courts Used');
        await page.setViewportSize({width: 768, height: 940});
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({path: path.join(evidence, 'size-alternatives-768.png'), fullPage: true});
        await page.getByText('Number of Teams', {exact: true}).first().click();
        await expect(stat('Teams')).toHaveText('16');
        await page.reload();
        await expect(stat('Courts Used')).toHaveText('8 of 10');
        await expect(page.getByRole('checkbox', {name: 'No Byes'})).toBeChecked();

        const teamsFor = count => Array.from({length: count}, (_, index) => ids.filter((_, i) => i % count === index));
        const payload = teams => ({requestId: randomUUID(), version: saved.version, expectedRounds: 1,
            teams, byes: [], avoidScrambles: [], allowRepeats: false});
        const rejected = await request('post', night + '/scrambles', payload(teamsFor(20)));
        assert.equal(rejected.status(), 400);
        assert.match(await rejected.text(), /saved team count or maximum size/);
        assert.deepEqual(await json('get', night + '/scrambles'), []);
        const overCapacity = await request('post', night + '/scrambles', payload(teamsFor(22)));
        assert.equal(overCapacity.status(), 400);
        assert.match(await overCapacity.text(), /Only 10 courts/);
        saved = await json('put', night, {version: saved.version, step: 7, configuration: JSON.stringify(settings), complete: false});
        await page.reload();
        await page.getByRole('button', {name: 'Generate Teams', exact: true}).click({timeout: 20000});
        const saveDraw = page.getByRole('button', {name: 'Save Scramble', exact: true});
        await expect(saveDraw).toBeEnabled();
        const print = page.locator('.night-draw-print-actions').getByRole('button', {name: 'Print Matchups'});
        await expect(print).toBeDisabled();
        await saveDraw.click();
        await expect(print).toBeEnabled();
        await expect(print.locator('mat-icon')).toHaveText('print');
        await expect(print).toHaveCSS('border-top-style', 'solid');
        const watch = page.getByRole('button', {name: 'Watch Again'});
        assert.equal((await print.boundingBox()).height, (await watch.boundingBox()).height);
        assert.ok((await print.boundingBox()).height >= 44);
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 940});
            await print.focus();
            await page.locator('.night-draw-result-controls').screenshot({
                path: path.join(evidence, 'print-button-' + width + '.png')
            });
        }
        const printSettings = page.locator('.night-draw-print-actions').getByText('Print Settings', {exact: true});
        await printSettings.click();
        await expect(page.getByRole('combobox', {name: 'Matchups Per Page', exact: true})).toBeVisible();
        await expect.poll(async () => (await json('get', night + '/scrambles')).length).toBe(1);
        const snapshot = await json('get', night + '/scrambles');
        assert.equal(Number(sql('SELECT COUNT(*) FROM dbo.KingQueenTeam WHERE LeagueID=' + league.id +
            ' AND ScrambleNumber=' + snapshot[0].scrambleNumber)), 16);
        assert.equal(snapshot[0].playerIds.length, 76);
        const stale = await request('post', night + '/scrambles', payload(teamsFor(16)));
        assert.equal(stale.status(), 409);
        assert.deepEqual(await json('get', night + '/scrambles'), snapshot);
        console.log('Fixed 16 teams, capacity, mode restoration, backend validation and screenshots passed:', evidence);
    } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
