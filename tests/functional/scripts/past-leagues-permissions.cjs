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
    const contexts = [];
    try {
        const token = randomUUID().slice(0, 10);
        const publicSlug = 'public-' + token;
        const privateSlug = 'private-' + token;
        const past = 'Former league ' + token;
        const publicName = 'Public archive ' + token;
        const privateName = 'Private archive ' + token;
        const setup = async persona => {
            const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block', extraHTTPHeaders: {Origin: origin}});
            contexts.push(context);
            const login = {email: persona + '-' + token + '@example.invalid', password: randomUUID() + 'Aa1!'};
            assert.ok((await context.request.post(origin + '/api/login/register', {
                data: {...login, firstName: persona, lastName: token}
            })).ok());
            return {context, login, request: context.request};
        };
        const member = await setup('Participant');
        const other = await setup('Nonparticipant');
        const manager = await setup('Manager');
        const admin = await setup('Administrator');
        const scoped = await setup('ScopedManager');
        const unaffiliated = await setup('Unaffiliated');
        const cli = ['-S', 'lpc:localhost', '-d', 'LeagueScramblerPickupTest', '-E', '-C', '-b'];
        execFileSync('sqlcmd.exe', [...cli, '-i', path.resolve(__dirname, '../../../tools/pickup/015-HistoricalSeason.sql')]);
        execFileSync('sqlcmd.exe', [...cli, '-Q', `
            IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong test database.',1;
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('Participant','${token}',1,'Male');
            DECLARE @player int=SCOPE_IDENTITY();
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('Nonparticipant','${token}',1,'Male');
            DECLARE @other int=SCOPE_IDENTITY();
            INSERT dbo.UsersPlayer(UserId,PlayerId)
                SELECT UserId,CASE WHEN Email='${member.login.email}' THEN @player ELSE @other END FROM dbo.[User]
                WHERE Email IN ('${member.login.email}','${other.login.email}');
            UPDATE dbo.[User] SET UserRoleId=2 WHERE Email IN ('${manager.login.email}','${scoped.login.email}');
            UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='${admin.login.email}';

            INSERT dbo.LeagueType(LeagueName,EventTypeId,IsActive,Format) VALUES(N'${past}',1,0,0);
            DECLARE @past int=SCOPE_IDENTITY();
            INSERT dbo.LeagueType(LeagueName,EventTypeId,IsActive,Format) VALUES(N'Current league ${token}',1,1,0);
            DECLARE @current int=SCOPE_IDENTITY();
            INSERT dbo.UserLeague(UserId,LeagueTypeId) SELECT UserId,@current FROM dbo.[User] WHERE Email='${scoped.login.email}';
            INSERT dbo.PlayersLeague(LeagueID,PlayerID) VALUES(@current,@player),(@current,@other);
            INSERT dbo.UserLeague(UserId,LeagueTypeId) SELECT UserId,@past FROM dbo.[User] WHERE Email='${manager.login.email}';
            INSERT dbo.KingQueenTeam(LeagueID,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved)
                VALUES(@past,'20250125',1,1);
            DECLARE @team int=SCOPE_IDENTITY();
            INSERT dbo.KingQueenPlayer(KingQueenTeamId,PlayerId,isSubScore) VALUES(@team,@player,0);

            DECLARE @players nvarchar(max)=(SELECT @player AS playerId,N'Participant' AS name,N'King' AS division,1 AS rank,90 AS score,
                95 AS total,JSON_QUERY(N'[95]') AS weeks FOR JSON PATH);
            DECLARE @payload nvarchar(max)=JSON_MODIFY(N'{}','$.players',JSON_QUERY(@players));
            INSERT dbo.HistoricalSeason(Slug,Name,SeasonYear,SourceHash,Payload) VALUES
                ('${publicSlug}',N'${publicName}',2025,REPLICATE('a',64),@payload),
                ('${privateSlug}',N'${privateName}',2025,REPLICATE('b',64),
                    JSON_MODIFY(JSON_MODIFY(@payload,'$.visibility',N'private'),'$.sourceLeagueId',@past));
        `]);
        const signIn = async (request, login) => assert.ok((await request.post(origin + '/api/login/login', {data: login})).ok());
        for (const role of [member, other, manager, admin, scoped]) await signIn(role.request, role.login);
        const get = (viewer, route) => viewer.request.get(origin + '/api/' + route);
        const list = async (viewer, route) => {
            const response = await get(viewer, route);
            assert.ok(response.ok(), response.status() + ' ' + route);
            return response.json();
        };
        const mine = 'historical-seasons/mine';
        const managed = 'historical-seasons/managed';
        const privateRoute = 'historical-seasons/' + privateSlug;
        const participantId = (await (await get(member, 'login/GetUsersPlayer')).json()).playerId;
        const outsiderId = (await (await get(other, 'login/GetUsersPlayer')).json()).playerId;
        assert.ok(participantId && outsiderId && participantId !== outsiderId);
        assert.deepEqual(new Set((await list(member, mine)).map(item => item.slug)), new Set([publicSlug, privateSlug]));
        assert.deepEqual(await list(other, mine), []);
        assert.deepEqual(await list(admin, mine), []);
        assert.deepEqual(await list(manager, mine), []);
        assert.deepEqual((await list(member, 'player-activity/mine/past-leagues')).map(item => item.leagueName), [past]);
        assert.deepEqual(await list(other, 'player-activity/mine/past-leagues'), []);
        assert.deepEqual(await list(admin, 'player-activity/mine/past-leagues'), []);
        assert.equal((await get(other, privateRoute)).status(), 404);
        assert.equal((await get(member, privateRoute)).status(), 200);
        assert.equal((await get(manager, privateRoute)).status(), 200);
        assert.equal((await get(admin, privateRoute)).status(), 200);
        assert.ok([401, 403].includes((await get(other, managed)).status()));
        assert.ok((await list(manager, managed)).some(row => row.slug === privateSlug));
        assert.ok((await list(admin, managed)).some(row => row.slug === privateSlug));
        assert.ok(!(await list(other, 'historical-seasons')).some(row => row.slug === privateSlug));
        for (const route of ['historical-seasons/players/' + participantId, 'historical-seasons/players/' + participantId + '/results']) {
            assert.ok(!(await list(other, route)).some(row => row.slug === privateSlug));
            assert.ok((await list(member, route)).some(row => row.slug === privateSlug));
        }
        const guest = await browser.newContext({ignoreHTTPSErrors: true});
        contexts.push(guest);
        assert.equal((await get(guest, privateRoute)).status(), 404);
        assert.equal((await get(guest, mine)).status(), 401);

        const output = mkdtempSync(path.join(tmpdir(), 'leaguehub-personal-history-'));
        const page = await member.context.newPage();
        await page.goto(origin + '/past-leagues');
        await expect(page.getByRole('link', {name: 'Open ' + privateName})).toBeVisible();
        await expect(page.getByRole('link', {name: 'Open ' + past})).toBeVisible();
        await page.screenshot({path: path.join(output, 'participant-desktop.png')});
        const ownProfile = (await get(member, 'login/GetUsersPlayer'));
        assert.ok(ownProfile.ok());
        await page.goto(origin + '/profile/' + participantId);
        await expect(page.getByRole('heading', {name: privateName})).toBeVisible();
        await page.setViewportSize({width: 390, height: 850});
        await page.screenshot({path: path.join(output, 'participant-profile-mobile.png'), fullPage: true});

        const outsiderPage = await other.context.newPage();
        await outsiderPage.setViewportSize({width: 390, height: 850});
        await outsiderPage.goto(origin + '/past-leagues');
        await expect(outsiderPage.getByText('No matching imported seasons.')).toBeVisible();
        await expect(outsiderPage.getByRole('link', {name: 'Open ' + privateName})).toHaveCount(0);
        await outsiderPage.screenshot({path: path.join(output, 'nonparticipant-mobile.png')});
        await signIn(member.request, other.login);
        await page.goto(origin + '/past-leagues');
        await expect(page.getByText('No matching imported seasons.')).toBeVisible();
        await expect(page.getByRole('link', {name: 'Open ' + privateName})).toHaveCount(0);
        assert.equal((await get(member, privateRoute)).status(), 404);

        const toolPath = 'historical-administration';
        assert.deepEqual(await list(admin, toolPath), {classifications: true, events: true, seasons: true});
        assert.deepEqual(await list(scoped, toolPath), {classifications: true, events: true, seasons: false});
        assert.equal((await get(other, toolPath)).status(), 403);
        await outsiderPage.goto(origin + '/administration');
        await expect(outsiderPage.getByRole('heading', {name: 'Access denied'})).toBeVisible();
        const scopedPage = await scoped.context.newPage();
        await scopedPage.goto(origin + '/administration');
        await expect(scopedPage.getByRole('link', {name: 'Open Review Legacy Event Types'})).toBeVisible();
        await expect(scopedPage.getByRole('link', {name: 'Open Historical Season Administration'})).toHaveCount(0);
        await scopedPage.goto(origin + '/historical-season-administration');
        await expect(scopedPage.getByRole('heading', {name: 'Access denied'})).toBeVisible();

        const management = await admin.context.newPage();
        await management.goto(origin + '/administration');
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await management.setViewportSize({width, height: 900});
            await expect(management.getByRole('heading', {name: 'Administration', exact: true})).toBeVisible();
            await expect(management.getByRole('link', {name: /^Open /})).toHaveCount(3);
            await management.screenshot({path: path.join(output, 'administration-' + width + '.png')});
            if (await management.getByRole('button', {name: 'Open navigation'}).isVisible()) {
                await management.getByRole('button', {name: 'Open navigation'}).click();
                const drawer = management.getByRole('dialog', {name: 'Navigation menu'});
                const accountLink = drawer.getByRole('link', {name: 'Administration', exact: true});
                if (!await accountLink.isVisible()) await drawer.locator('summary').filter({hasText: 'Account'}).click();
                await expect(accountLink).toBeVisible();
                await expect(drawer.getByRole('link', {name: 'Review Legacy Event Types'})).toHaveCount(0);
                await management.screenshot({path: path.join(output, 'administration-menu-' + width + '.png')});
                await drawer.getByRole('button', {name: 'Close navigation'}).click();
            } else {
                await management.locator('.desktop-account button').click();
                await expect(management.getByRole('menuitem', {name: 'Administration'})).toBeVisible();
                await expect(management.getByRole('menuitem', {name: 'Historical Event Review'})).toHaveCount(0);
                await expect(management.getByRole('menuitem', {name: 'Change Email'})).toBeVisible();
                await management.screenshot({path: path.join(output, 'administration-menu-' + width + '.png')});
                await management.keyboard.press('Escape');
            }
        }
        await management.reload();
        await expect(management.getByRole('heading', {name: 'Administration', exact: true})).toBeVisible();
        await management.getByRole('link', {name: 'Open Review Legacy Event Types'}).click();
        await expect(management).toHaveURL(origin + '/legacy-event-classification');
        await scopedPage.goto(origin + '/historical-event-review');
        await expect(scopedPage.getByRole('heading', {name: 'Historical Event Review', exact: true})).toBeVisible({timeout: 15000});
        await management.goto(origin + '/historical-season-administration');
        await expect(management.getByRole('heading', {name: 'Historical Season Administration'})).toBeVisible();
        await expect(management.getByRole('option', {name: privateName})).toBeAttached();
        const throughHome = async (login, configure = async () => {}) => {
            const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block'});
            contexts.push(context);
            await configure(context);
            const home = await context.newPage();
            await home.goto(origin + '/?toggleLoginForm=true');
            await home.locator('#loginEmail').fill(login.email);
            await home.locator('#loginPassword').fill(login.password);
            await home.getByRole('button', {name: 'Sign In', exact: true}).click();
            return home;
        };
        const pickupLanding = await throughHome(unaffiliated.login);
        await expect(pickupLanding).toHaveURL(origin + '/pickup');
        const activeLanding = await throughHome(other.login);
        await expect(activeLanding.getByText('Current league ' + token, {exact: true}).first()).toBeVisible();
        assert.equal(new URL(activeLanding.url()).pathname, '/');
        const tournamentId = 999005;
        const withTournament = (eventDate, status) => async context => {
            await context.route('**/api/Login/getuserleagues', route => route.fulfill({json: [{
                id: tournamentId, leagueName: 'Registered tournament fixture', eventTypeId: 2,
                isActive: true, canViewTournamentRounds: true, eventDate
            }]}));
            await context.route('**/api/tournaments/' + tournamentId + '/home',
                route => route.fulfill({json: {status}}));
        };
        const expired = await throughHome(unaffiliated.login, withTournament('2025-01-01', 'In Progress'));
        await expect(expired).toHaveURL(origin + '/pickup');
        const completed = await throughHome(unaffiliated.login, withTournament('2099-01-01', 'Completed'));
        await expect(completed).toHaveURL(origin + '/pickup');
        const registered = await throughHome(unaffiliated.login, withTournament('2099-01-01', 'Ready'));
        await expect.poll(() => registered.evaluate(() => sessionStorage.getItem('league-hub-selected-league'))).toBe(String(tournamentId));
        assert.equal(new URL(registered.url()).pathname, '/');

        const google = await unaffiliated.context.newPage();
        await signIn(unaffiliated.request, unaffiliated.login);
        await google.goto(origin + '/?signedIn=google');
        await expect(google).toHaveURL(origin + '/pickup');

        console.log('Personal history, organizer permissions, account switching, and login destinations passed.', output);
    } finally {
        for (const context of contexts) await context.close();
        await browser.close();
    }
}).catch(error => { console.error(error); process.exitCode = 1; });
