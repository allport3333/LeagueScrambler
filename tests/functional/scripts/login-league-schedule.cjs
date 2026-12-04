const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdtempSync, writeFileSync, unlinkSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

const run = randomUUID().replaceAll('-', '');
const prefix = 'LoginSchedule-' + run;
const leagueSuffix = 'Fixture ' + run.slice(0, 8);
const password = 'Fixture-' + randomUUID();
const host = path.resolve(__dirname, '../google-host/bin/Release/net10.0/GoogleFixtureHost.dll');
const screenshots = mkdtempSync(path.join(tmpdir(), 'login-league-schedule-'));
const quote = value => "N'" + value.replaceAll("'", "''") + "'";
function sql(query) {
    const file = path.join(screenshots, 'fixture.sql');
    writeFileSync(file, "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; SET NOCOUNT ON; SET XACT_ABORT ON;\n" + query);
    try {
        return execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest',
            '-E', '-C', '-b', '-h', '-1', '-W', '-i', file], {encoding: 'utf8'}).trim();
    } finally { unlinkSync(file); }
}

const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/New_York'}).format(new Date());
const inDays = days => {
    const date = new Date(today + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};
const offsetToTuesday = (9 - new Date(today + 'T12:00:00Z').getUTCDay()) % 7 + 7;
const tuesday = inDays(offsetToTuesday);
const wednesday = inDays(offsetToTuesday + 1);
const thursday = inDays(offsetToTuesday + 2);
const friday = inDays(offsetToTuesday + 3);

withPickupTestHost(async origin => {
    const browser = await chromium.launch({channel: 'chrome'});
    const users = {};
    const leagues = {};
    async function context() {
        return browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: {width: 1440, height: 900}});
    }
    const post = (ctx, endpoint, data) => ctx.request.post(origin + endpoint, {headers: {Origin: origin}, data});
    async function createUser(label, claim = true) {
        const ctx = await context();
        const email = label + '-' + run + '@example.invalid';
        try {
            const registered = await post(ctx, '/api/login/register', {email, password, firstName: label, lastName: prefix});
            assert.equal(registered.status(), 200, await registered.text());
            const {userId} = await registered.json();
            const user = users[label] = {id: userId, email};
            if (claim) {
                const profile = await post(ctx, '/api/scrambledata/CreateAndClaimPlayer', {firstName: label, lastName: prefix, gender: 'Male'});
                assert.equal(profile.status(), 200, await profile.text());
                user.player = (await (await ctx.request.get(origin + '/api/login/getusersplayer')).json()).playerId;
                assert(user.player > 0);
            }
        } finally { await ctx.close(); }
    }
    function createLeague(key, title, format, active = 1, type = 1) {
        const name = title + ' ' + leagueSuffix;
        const id = Number(sql(`INSERT dbo.LeagueType (LeagueName, EventTypeId, Format, IsActive)
            OUTPUT inserted.ID VALUES (${quote(name)}, ${type}, ${format}, ${active});`));
        assert(id > 0);
        leagues[key] = {id, name};
    }
    const member = (user, league) => `INSERT dbo.PlayersLeague (LeagueID, PlayerID) VALUES (${league.id}, ${user.player});`;
    function teamSchedule(league, rows, player) {
        return `DECLARE @teams table (id int, name nvarchar(100));
            INSERT dbo.LeagueTeam (TeamName, LeagueID, TotalWins, TotalLosses, Division)
            OUTPUT inserted.Id, inserted.TeamName INTO @teams
            VALUES ('Player Team',${league.id},0,0,'Gold'),('Opponent',${league.id},0,0,'Gold'),('Other Team',${league.id},0,0,'Gold');
            DECLARE @own int=(SELECT id FROM @teams WHERE name='Player Team'), @opp int=(SELECT id FROM @teams WHERE name='Opponent'),
                @other int=(SELECT id FROM @teams WHERE name='Other Team');
            ${player ? `INSERT dbo.LeagueTeamPlayer (LeagueTeamId, PlayerId) VALUES (@own, ${player});` : ''}
            INSERT dbo.LeagueSchedule (LeagueId, WeekNumber, Date, Team1Id, Team2Id) VALUES
            ${rows.map(([day, own], index) => `(${league.id},${index + 1},${quote(day)},${own ? '@own' : '@other'},@opp)`).join(',')};`;
    }
    function pairSchedule(league, main, partner, actor, weeks) {
        const pairs = [1, 2].map(id => ({Id: id, Name: id === 1 ? 'Chris / Todd' : 'Chris / Erika',
            First: main, Second: id === 2 ? partner : null, Active: true}));
        const season = {Pairs: pairs, Weeks: weeks.map(([Date, Slot, PairId, Status = 'Published']) => ({Date, Status,
            Purpose: 'Regular', Courts: [{Number: 1, Slot, Seats: [{PairId, First: main, Division: 'Gold', Name: pairs[PairId - 1].Name}]}]}))};
        return `INSERT dbo.RotatingPairsRevision (LeagueId, Revision, ActorId, Action, Season)
            VALUES (${league.id},1,${actor},'fixture',COMPRESS(CONVERT(nvarchar(max),${quote(JSON.stringify(season))})));`;
    }
    async function choose(ctx, preferred) {
        const response = await ctx.request.get(origin + '/api/login/league-after-sign-in' + (preferred ? `?preferredLeagueId=${preferred}` : ''));
        assert.equal(response.status(), 200, (await response.text()).slice(0, 1500));
        return (await response.json()).leagueId;
    }
    async function signIn(page, user, url = '/?toggleLoginForm=true') {
        await page.goto(origin + url);
        await page.locator('#loginEmail').fill(user.email);
        await page.locator('#loginPassword').fill(password);
        const signedIn = page.waitForResponse(response => new URL(response.url()).pathname.toLowerCase() === '/api/login/login');
        await page.getByRole('button', {name: 'Sign In', exact: true}).click();
        assert.equal((await signedIn).status(), 200);
    }
    async function expectPairsHome(page) {
        await expect(page.locator('#leagueDropdown')).toContainText(leagues.pairs.name);
        await expect(page.getByRole('heading', {name: leagues.pairs.name, exact: true})).toBeVisible();
        await expect(page.getByText('Rotating Pairs League', {exact: true})).toBeVisible();
        assert.equal(new URL(page.url()).pathname, '/');
    }
    try {
        const verification = await context();
        const catalog = await verification.request.get(origin + '/api/pickup/catalog');
        assert.equal(catalog.headers()['x-pickup-test-database'], 'LeagueScramblerPickupTest');
        assert.equal((await verification.request.get(origin + '/api/login/league-after-sign-in')).status(), 401);
        await verification.close();
        for (const label of ['Chris', 'Erika', 'Queen', 'NoDate', 'Ladder', 'Pickup']) await createUser(label, label !== 'Pickup');
        createLeague('wall', 'Wall Warriors', 1);
        createLeague('pairs', 'Rotating Pairs', 5);
        createLeague('kq', 'King Queen', 2);
        createLeague('idleOlder', 'Unscheduled League A', 1);
        createLeague('idle', 'Unscheduled League B', 2);
        createLeague('tie', 'Second Rotating Pairs', 5);
        createLeague('ladder', 'Ladder', 3);
        createLeague('archive', 'Inactive League', 1, 0);
        createLeague('combined', 'Combined League', 0);
        sql(member(users.Chris, leagues.wall) + member(users.Chris, leagues.pairs) + member(users.Chris, leagues.archive) +
            member(users.Erika, leagues.pairs) + member(users.Erika, leagues.tie) + member(users.Queen, leagues.kq) +
            member(users.Queen, leagues.wall) + member(users.NoDate, leagues.idleOlder) + member(users.NoDate, leagues.idle) +
            member(users.Ladder, leagues.kq) + member(users.Ladder, leagues.ladder));
        sql(teamSchedule(leagues.wall, [[tuesday, false], [thursday, true]], users.Chris.player));
        sql(teamSchedule(leagues.kq, [[today, true]], null));
        sql(teamSchedule(leagues.archive, [[today, true]], users.Chris.player));
        sql(pairSchedule(leagues.pairs, users.Chris.player, users.Erika.player, users.Chris.id,
            [[inDays(offsetToTuesday - 2), '17:00', 2, 'Draft'], [inDays(offsetToTuesday - 1), '18:00', 2, 'Cancelled'], [tuesday, '19:00', 2, 'Complete'],
                [wednesday, '19:00', 2], [friday, '20:30', 1]]) +
            pairSchedule(leagues.tie, users.Erika.player, null, users.Erika.id, [[wednesday, '19:00', 2]]));
        sql(`INSERT dbo.LadderWeek (LeagueId, WeekNumber, GameDate, TimeZone, Rules, Version)
            VALUES (${leagues.ladder.id},1,${quote(today)},'America/Detroit','{}',NEWID());
            INSERT dbo.LadderWeekSlot (WeekId, PlayerId, PlayingPlayerId, SubPlaying, Court, Seat, Deduction)
            VALUES (SCOPE_IDENTITY(),${users.Queen.player},${users.Ladder.player},1,1,1,0);`);

        const main = await context();
        const page = await main.newPage();
        const state = () => sql(`SELECT COUNT(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.LeagueSchedule WHERE LeagueId IN (${leagues.wall.id},${leagues.kq.id});
            SELECT COUNT(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.RotatingPairsRevision WHERE LeagueId=${leagues.pairs.id};
            SELECT COUNT(*) FROM dbo.PlayerSignIn WHERE LeagueId IN (${leagues.wall.id},${leagues.kq.id},${leagues.pairs.id});`);
        const before = state();
        await page.addInitScript(id => {
            if (!sessionStorage.getItem('league-hub-selected-league')) sessionStorage.setItem('league-hub-selected-league', String(id));
        }, leagues.wall.id);
        await signIn(page, users.Chris);
        await expectPairsHome(page);
        assert.equal(await choose(main, leagues.wall.id), leagues.pairs.id);
        assert.equal(state(), before);
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 900});
            await expectPairsHome(page);
            await page.screenshot({path: path.join(screenshots, `rotating-pairs-home-${width}.png`)});
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        await page.locator('#leagueDropdown').click();
        await page.getByRole('button', {name: leagues.wall.name, exact: true}).click();
        await page.waitForURL('**/league-dashboard?leagueId=' + leagues.wall.id);
        await page.reload();
        await expect(page.locator('#leagueDropdown')).toContainText(leagues.wall.name);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('league-hub-selected-league')), String(leagues.wall.id));
        await main.close();
        console.log('Passed password login to Rotating Pairs Home, both permanent pairs, manual switch and refresh at the requested widths.');

        for (const [label, choices] of [
            ['Erika', [[leagues.pairs, leagues.pairs], [leagues.tie, leagues.tie]]],
            ['Queen', [[leagues.wall, leagues.kq]]],
            ['NoDate', [[leagues.idleOlder, leagues.idleOlder], [leagues.archive, leagues.idle]]],
            ['Ladder', [[leagues.ladder, leagues.ladder]]]
        ]) {
            const ctx = await context();
            assert.equal((await post(ctx, '/api/login/login', {email: users[label].email, password})).status(), 200);
            for (const [preferred, expected] of choices) assert.equal(await choose(ctx, preferred.id), expected.id, label);
            await ctx.close();
        }
        console.log('Passed tied start times, date-only King Queen without a draw, Ladder substitute assignment and undated fallback.');

        const explicit = await context();
        const explicitPage = await explicit.newPage();
        const matchup = `/league-dashboard?leagueId=${leagues.wall.id}&tab=schedule&weekNumber=1&scheduleDate=${tuesday}`;
        await signIn(explicitPage, users.Chris, '/?toggleLoginForm=true&returnTo=' + encodeURIComponent(matchup));
        await explicitPage.waitForURL(origin + matchup);
        await expect(explicitPage.locator('#leagueDropdown')).toContainText(leagues.wall.name);
        await explicit.close();

        sql(`UPDATE dbo.[User] SET UserRoleId=2 WHERE UserId=${users.Chris.id} AND Email=${quote(users.Chris.email)};
            INSERT dbo.UserLeague (UserId,LeagueTypeId) VALUES (${users.Chris.id},${leagues.idle.id});
            INSERT dbo.GoogleAccount (Subject,UserId) VALUES (${quote('existing-' + run)},${users.Chris.id});`);
        const manager = await context();
        const managerPage = await manager.newPage();
        await signIn(managerPage, users.Chris);
        await expectPairsHome(managerPage);
        const access = await (await manager.request.get(origin + '/api/login/getuserleagues')).json();
        assert.equal(access.find(league => league.id === leagues.pairs.id).canManageLeague, false);
        assert.equal(access.find(league => league.id === leagues.idle.id).canManageLeague, true);
        await manager.close();

        const google = await context();
        await google.addCookies([{name: 'google-fixture-choice', value: 'existing:' + run, url: origin}]);
        const googlePage = await google.newPage();
        await googlePage.goto(origin + '/?toggleLoginForm=true');
        await googlePage.getByRole('button', {name: 'Continue with Google'}).click();
        await expectPairsHome(googlePage);
        assert.equal(new URL(googlePage.url()).searchParams.has('signedIn'), false);
        await google.close();
        const googleExplicit = await context();
        await googleExplicit.addCookies([{name: 'google-fixture-choice', value: 'existing:' + run, url: origin}]);
        const googleLink = await googleExplicit.newPage();
        await googleLink.goto(origin + `/?toggleLoginForm=true&leagueId=${leagues.wall.id}`);
        await googleLink.getByRole('button', {name: 'Continue with Google'}).click();
        await expect(googleLink.locator('#leagueDropdown')).toContainText(leagues.wall.name);
        assert.equal(new URL(googleLink.url()).searchParams.get('leagueId'), String(leagues.wall.id));
        await googleExplicit.close();
        console.log('Passed a Manager on a league they do not manage, the Google callback and explicit password and Google destinations.');

        const failure = await context();
        const failingPage = await failure.newPage();
        await failingPage.route('**/api/Login/league-after-sign-in*', route => route.fulfill({status: 503, json: {}}), {times: 1});
        await signIn(failingPage, users.Chris);
        await expect(failingPage.getByRole('alert').filter({hasText: 'Unable to load your upcoming league schedule'})).toBeVisible();
        await failingPage.getByRole('button', {name: 'Retry', exact: true}).click();
        await expectPairsHome(failingPage);
        await failure.close();

        const racing = await context();
        const racingPage = await racing.newPage();
        let release;
        const hold = new Promise(resolve => { release = resolve; });
        const held = racingPage.waitForRequest('**/api/Login/league-after-sign-in*');
        await racingPage.route('**/api/Login/league-after-sign-in*', async route => {
            const response = await route.fetch();
            await hold;
            await route.fulfill({response}).catch(() => {});
        });
        await signIn(racingPage, users.Chris);
        await held;
        await expect(racingPage.locator('.route-loading')).toBeVisible();
        await expect(racingPage.locator('#leagueDropdown')).not.toContainText(leagues.wall.name);
        await racingPage.locator('#leagueDropdown').click();
        await racingPage.locator('.event-category').filter({hasText: 'Leagues'}).click();
        await racingPage.getByRole('button', {name: leagues.wall.name, exact: true}).click();
        await racingPage.waitForURL('**/league-dashboard?leagueId=' + leagues.wall.id);
        release();
        await expect(racingPage.locator('#leagueDropdown')).toContainText(leagues.wall.name);
        await racing.close();

        const pickup = await context();
        const pickupPage = await pickup.newPage();
        await signIn(pickupPage, users.Pickup);
        await pickupPage.waitForURL(origin + '/pickup');
        await pickup.close();
        console.log('Passed lookup failure with Retry, a manual switch while login is pending and the Pickup fallback.');

        // A competing start on Tuesday distinguishes the winning published court from
        // draft, cancelled and completed courts on the same league's earlier date.
        const policy = await context();
        assert.equal((await post(policy, '/api/login/login', {email: users.Chris.email, password})).status(), 200);
        sql(`INSERT dbo.LeagueSchedule (LeagueId, WeekNumber, Date, Team1Id, Team2Id)
            SELECT LeagueId, 3, ${quote(tuesday + 'T21:00:00')}, Team1Id, Team2Id
            FROM dbo.LeagueSchedule WHERE LeagueId=${leagues.wall.id} AND WeekNumber=2;`);
        assert.equal(await choose(policy, leagues.pairs.id), leagues.wall.id);
        sql(`INSERT dbo.LeagueScheduleEvent (LeagueId,WeekNumber,Date,Title,EventType,DivisionKey)
            VALUES (${leagues.wall.id},3,${quote(tuesday)},'Fixture cancellation','NoGames','text:gold');`);
        assert.equal(await choose(policy, leagues.wall.id), leagues.pairs.id);
        sql(`DELETE dbo.LeagueScheduleEvent WHERE LeagueId=${leagues.wall.id};
            INSERT dbo.LeagueNightWorkflow (LeagueId,Activity,Date,Step,Version,CompletedUtc)
            VALUES (${leagues.wall.id},'team',${quote(tuesday)},5,NEWID(),SYSUTCDATETIME());`);
        assert.equal(await choose(policy, leagues.wall.id), leagues.pairs.id);
        await policy.close();

        sql(member(users.Queen, leagues.combined));
        sql(teamSchedule(leagues.combined, [[tuesday, false], [thursday, true]], users.Queen.player));
        sql(`INSERT dbo.LeagueNightWorkflow (LeagueId,Activity,Date,Step,Version,CompletedUtc)
            VALUES (${leagues.kq.id},'kq',${quote(today)},9,NEWID(),SYSUTCDATETIME());
            INSERT dbo.LeagueTeamPlayer (LeagueTeamId,PlayerId)
            SELECT Id,${users.Queen.player} FROM dbo.LeagueTeam WHERE LeagueID=${leagues.wall.id} AND TeamName='Player Team';
            INSERT dbo.LeagueSchedule (LeagueId,WeekNumber,Date,Team1Id,Team2Id)
            SELECT LeagueId,4,${quote(wednesday)},Team1Id,Team2Id FROM dbo.LeagueSchedule WHERE LeagueId=${leagues.wall.id} AND WeekNumber=2;`);
        const combined = await context();
        assert.equal((await post(combined, '/api/login/login', {email: users.Queen.email, password})).status(), 200);
        assert.equal(await choose(combined, leagues.wall.id), leagues.combined.id);
        sql(`INSERT dbo.LeagueNightWorkflow (LeagueId,Activity,Date,Step,Version,CompletedUtc)
            VALUES (${leagues.combined.id},'kq',${quote(tuesday)},9,NEWID(),SYSUTCDATETIME()),
                   (${leagues.combined.id},'kq',${quote(thursday)},9,NEWID(),SYSUTCDATETIME());`);
        assert.equal(await choose(combined, leagues.combined.id), leagues.wall.id);
        sql(`DELETE dbo.LeagueTeamPlayer WHERE PlayerId=${users.Queen.player} AND LeagueTeamId IN
            (SELECT Id FROM dbo.LeagueTeam WHERE LeagueID=${leagues.wall.id});`);
        assert.equal(await choose(combined, leagues.kq.id), leagues.combined.id);
        await combined.close();

        sql(`UPDATE dbo.[User] SET UserRoleId=1 WHERE UserId=${users.Chris.id} AND Email=${quote(users.Chris.email)};`);
        const admin = await context();
        const adminPage = await admin.newPage();
        await signIn(adminPage, users.Chris);
        await expectPairsHome(adminPage);
        await admin.close();
        console.log('Passed draft, cancellation and completion exclusions, both combined-league activities and Admin sign-in.');

        createLeague('tournament', 'Upcoming Tournament', 0, 1, 2);
        sql(`INSERT dbo.TournamentConfiguration (LeagueId,EventDate,Version,CheckInMode,WorkflowStep,OwnerUserId)
            VALUES (${leagues.tournament.id},${quote(friday)},NEWID(),3,2,${users.Pickup.id});`);
        const tournament = await context();
        const tournamentPage = await tournament.newPage();
        await signIn(tournamentPage, users.Pickup);
        await expect(tournamentPage.locator('#leagueDropdown')).toContainText(leagues.tournament.name);
        await expect(tournamentPage.getByRole('heading', {name: leagues.tournament.name, exact: true})).toBeVisible();
        await tournament.close();

        sql(`UPDATE dbo.[User] SET UserRoleId=2 WHERE UserId=${users.Pickup.id} AND Email=${quote(users.Pickup.email)};
            INSERT dbo.UserLeague (UserId,LeagueTypeId) VALUES (${users.Pickup.id},${leagues.idle.id});`);
        const organizer = await context();
        const organizerPage = await organizer.newPage();
        // These legacy directory GETs normalize all players on read. The test only needs the landing route.
        await organizerPage.route(/\/api\/scrambledata\/get(?:players|allmaleplayers|allfemaleplayers)(?:\/|\?|$)/i,
            route => route.fulfill({json: []}));
        await organizerPage.addInitScript(id => sessionStorage.setItem('league-hub-selected-league', String(id)), leagues.idle.id);
        await signIn(organizerPage, users.Pickup);
        await organizerPage.waitForURL(origin + '/scrambler');
        await expect(organizerPage.locator('#leagueDropdown')).toContainText(leagues.idle.name);
        await organizer.close();
        console.log('Passed tournament Home and organizer landing fallbacks.');
        console.log('Chrome screenshots: ' + screenshots);
    } finally {
        await browser.close();
        const leagueIds = Object.values(leagues).map(league => league.id).join(',') || '0';
        const userIds = Object.values(users).map(user => user.id).join(',') || '0';
        const playerIds = Object.values(users).filter(user => user.player).map(user => user.player).join(',') || '0';
        sql(`BEGIN TRANSACTION;
            DELETE dbo.GoogleAccount WHERE UserId IN (${userIds});
            DELETE dbo.UserLeague WHERE UserId IN (${userIds});
            DELETE dbo.UsersPlayer WHERE UserId IN (${userIds});
            DELETE dbo.LadderWeekSlot WHERE WeekId IN (SELECT Id FROM dbo.LadderWeek WHERE LeagueId IN (${leagueIds}));
            DELETE dbo.LadderWeek WHERE LeagueId IN (${leagueIds});
            DELETE dbo.RotatingPairsRevision WHERE LeagueId IN (${leagueIds});
            DELETE dbo.LeagueNightWorkflow WHERE LeagueId IN (${leagueIds});
            DELETE dbo.LeagueScheduleEvent WHERE LeagueId IN (${leagueIds});
            DELETE dbo.TournamentConfiguration WHERE LeagueId IN (${leagueIds});
            DELETE dbo.LeagueSchedule WHERE LeagueId IN (${leagueIds});
            DELETE dbo.LeagueTeamPlayer WHERE LeagueTeamId IN (SELECT Id FROM dbo.LeagueTeam WHERE LeagueID IN (${leagueIds}));
            DELETE dbo.LeagueTeam WHERE LeagueID IN (${leagueIds});
            DELETE dbo.PlayersLeague WHERE LeagueID IN (${leagueIds});
            DELETE dbo.LeagueType WHERE ID IN (${leagueIds}) AND LeagueName LIKE ${quote('%' + leagueSuffix)};
            DELETE dbo.Player WHERE Id IN (${playerIds}) AND LastName=${quote(prefix)};
            DELETE dbo.[User] WHERE UserId IN (${userIds}) AND LastName=${quote(prefix)};
            COMMIT TRANSACTION;`);
        assert.equal(sql(`SELECT COUNT(*) FROM dbo.LeagueType WHERE LeagueName LIKE ${quote('%' + leagueSuffix)};
            SELECT COUNT(*) FROM dbo.[User] WHERE LastName=${quote(prefix)};
            SELECT COUNT(*) FROM dbo.Player WHERE LastName=${quote(prefix)};`), '0\r\n0\r\n0');
    }
}, host).catch(error => { console.error(error); process.exitCode = 1; });
