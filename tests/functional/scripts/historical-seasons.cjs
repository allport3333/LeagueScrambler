const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');
const {validateSeason} = require('../../../tools/historical-seasons/validate.cjs');
const expected = validateSeason(require('../../../tools/historical-seasons/wall-warriors-fall-2026.json'));
const origin = process.env.LEAGUE_ARCHIVE_TEST_ORIGIN || 'https://localhost:5001';
assert.match(origin, /^https?:\/\/localhost:\d+$/);
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'historical-standings-'));
const archivePath = '/historical-seasons/' + expected.slug;

(async () => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({ignoreHTTPSErrors: true, serviceWorkers: 'block',
            viewport: {width: 1440, height: 900}});
        const api = await context.request.get(origin + '/api' + archivePath);
        assert.equal(api.status(), 200);
        const {season, importedUtc} = await api.json();
        assert.ok(importedUtc);
        assert.deepEqual(season.players.map(({playerId, identity, ...row}) => row), expected.players);
        assert.deepEqual(season.teams, expected.teams);
        assert.deepEqual(season.fixtures, expected.fixtures);
        assert.deepEqual(season.events, expected.events);
        const reviewedLinks = {
            'Michael Thornton': 5245, 'Tom Oery': 6268, 'Jonathan Zink': 4182, 'Michael Smith': 4054,
            'Stefanie Schultz': 6305, 'Crissey Walton': 1021, 'Erika Neuser': 11, 'Severine Bottner': 1028, 'Steve West': 4169
        };
        for (const [name, id] of Object.entries(reviewedLinks)) {
            assert.equal(season.players.find(row => row.name === name).playerId, id, name);
        }
        assert.equal(new Set(season.players.map(row => row.playerId)).size, 56);
        assert.ok(season.players.every(row => row.identity === 'linked' && row.playerId > 0));
        const noah = season.players.find(row => row.name === 'Noah Michon');
        const linked = season.players.find(row => row.playerId);
        assert.ok(linked);
        const profileArchive = await context.request.get(origin + '/api/historical-seasons/players/' + linked.playerId);
        assert.ok(profileArchive.ok());
        assert.deepEqual((await profileArchive.json()).find(entry => entry.slug === expected.slug), {
            slug: expected.slug, name: expected.name, division: linked.division, rank: linked.rank, score: linked.score, total: linked.total, sourceLeagueId: null
        });
        const page = await context.newPage();
        await page.addInitScript(() => {
            window.archiveInk = [];
            const draw = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
                window.archiveInk.push(String(text));
                return draw.call(this, text, ...args);
            };
        });
        await page.goto(origin + '/past-leagues');
        await expect(page.getByRole('link', {name: 'Browse public historical standings'})).toBeVisible();
        await expect(page.getByRole('link', {name: 'Open Wall Warriors Fall 2026'})).toHaveCount(0);
        await page.goto(origin + archivePath);
        await expect(page).toHaveURL(origin + archivePath);
        await page.screenshot({path: path.join(output, 'archive-entry-1440.png')});
        await expect(page.getByRole('combobox', {name: 'Season'})).toHaveValue(expected.slug);
        const nav = page.getByRole('navigation', {name: 'Historical season views'});
        const playerGrid = page.getByRole('region', {name: 'Historical player standings'});
        for (const division of ['King', 'Queen', 'Team']) {
            await nav.getByRole('link', {name: division + ' Standings'}).click();
            if (division === 'Team') {
                await expect(page.getByRole('table', {name: 'Gold Division standings'}).locator('tbody tr')).toHaveCount(5);
                await expect(page.getByRole('table', {name: 'Silver Division standings'}).locator('tbody tr')).toHaveCount(9);
            } else {
                await expect(playerGrid.locator('tbody tr')).toHaveCount(division === 'King' ? 39 : 17);
                await expect(playerGrid.getByRole('columnheader', {name: 'Week 10'})).toBeVisible();
                const expectedRows = expected.players.filter(row => row.division === division)
                    .map(row => [row.rank, row.name, row.score, ...row.weeks, row.total].map(String));
                assert.deepEqual(await playerGrid.locator('tbody tr').evaluateAll(rows =>
                    rows.map(row => [...row.cells].map(cell => cell.textContent.trim()))), expectedRows);
            }
            for (const width of [1440, 390]) {
                await page.setViewportSize({width, height: 900});
                await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
                await page.screenshot({path: path.join(output, division + '-' + width + '.png'), fullPage: true});
            }
            await page.evaluate(() => { window.archiveInk.length = 0; });
            await page.getByRole('button', {name: 'Share Standings'}).click();
            const dialog = page.getByRole('dialog', {name: 'Share Standings'});
            await expect(dialog.getByRole('img')).toBeVisible();
            const ink = await page.evaluate(() => window.archiveInk);
            const exported = division === 'Team' ? expected.teams : expected.players.filter(row => row.division === division);
            assert.ok(exported.every(row => ink.includes(row.name)));
            assert.ok(ink.includes(division === 'Team' ? 'Silver Division' : 'Week 10'));
            const download = page.waitForEvent('download');
            await dialog.getByRole('link', {name: 'Download Image'}).click();
            const png = path.join(output, division + '-archive.png');
            await (await download).saveAs(png);
            const bytes = fs.readFileSync(png);
            assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
            assert.ok(bytes.readUInt32BE(16) >= 3000);
            await dialog.getByRole('button', {name: 'Close'}).click();
        }
        await nav.getByRole('link', {name: 'Schedule'}).click();
        await expect(page.locator('.archive-fixture li')).toHaveCount(70);
        await expect(page.locator('.archive-events li')).toHaveCount(2);
        await nav.getByRole('link', {name: 'King Standings'}).click();
        await page.getByText('Original standings and corrections').click();
        await expect(page.locator('tr.corrected')).toHaveCount(3);
        await expect(page.locator('tr.corrected').filter({hasText: 'Tom Oery'})).toContainText('662');
        const activeLeague = await page.evaluate(() => sessionStorage.getItem('league-hub-selected-league'));
        await playerGrid.getByRole('link', {name: linked.name, exact: true}).click();
        await expect(page).toHaveURL(new RegExp('/past-leagues/player/' + linked.playerId + '[?]season=' + expected.slug));
        await page.reload();
        await expect(page.getByRole('heading', {name: linked.name, exact: true})).toBeVisible();
        await expect(page.getByRole('region', {name: 'Historical weekly scores'}).locator('tbody td')).toHaveText(linked.weeks.map(String));
        await page.screenshot({path: path.join(output, 'historical-player-390.png')});
        await page.getByRole('link', {name: 'View Player Profile'}).click();
        await expect(page).toHaveURL(new RegExp('/profile/' + linked.playerId));
        await expect(page.getByRole('heading', {name: 'League History'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Wall Warriors Fall 2026'})).toBeVisible();
        await page.screenshot({path: path.join(output, 'overall-profile-390.png')});
        await page.setViewportSize({width: 1440, height: 900});
        await page.screenshot({path: path.join(output, 'overall-profile-1440.png')});
        await expect(page.getByRole('heading', {name: linked.name, exact: true})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Historical Results'})).toHaveCount(0);
        await expect(page.getByRole('heading', {name: 'Account Settings'})).toHaveCount(0);
        const membershipResponse = await context.request.get(origin + '/api/Statistics/GetPlayerLeagues?playerId=' + linked.playerId);
        assert.equal(membershipResponse.status(), 200);
        const memberships = await membershipResponse.json();
        assert.ok(memberships.length >= 1);
        for (const league of [memberships.find(league => league.isActive), memberships.find(league => !league.isActive)].filter(Boolean)) {
            const card = page.locator('article').filter({has: page.getByRole('heading', {name: league.leagueName, exact: true})});
            await card.getByRole('link', {name: 'View Season Stats'}).click();
            await expect(page).toHaveURL(new RegExp('seasonLeague=' + league.id));
            await expect(page.getByText('League Stats \u00b7 ' + league.leagueName, {exact: true})).toBeVisible();
            await page.reload();
            await expect(page.getByText('League Stats \u00b7 ' + league.leagueName, {exact: true})).toBeVisible();
            await page.getByRole('link', {name: 'Profile', exact: true}).click();
            await expect(page.getByRole('heading', {name: 'League History'})).toBeVisible();
        }
        assert.equal(await page.evaluate(() => sessionStorage.getItem('league-hub-selected-league')), activeLeague);
        await page.setViewportSize({width: 390, height: 844});
        await page.goto(origin + '/past-leagues/player/' + noah.playerId + '?season=' + expected.slug);
        await expect(page.getByRole('heading', {name: 'Noah Michon', exact: true})).toBeVisible();
        await expect(page.getByRole('region', {name: 'Historical weekly scores'}).locator('tbody td')).toHaveText(noah.weeks.map(String));
        await page.getByRole('link', {name: 'Back to Past Leagues'}).click();
        await expect(page.getByRole('link', {name: 'Browse public historical standings'})).toBeVisible();
        await page.screenshot({path: path.join(output, 'past-leagues-390.png')});
        await page.setViewportSize({width: 1440, height: 900});
        await page.screenshot({path: path.join(output, 'past-leagues-1440.png')});
        await context.route('**/api/Login/isauthenticated', route => route.fulfill({json: true}));
        await context.route('**/api/Login/GetUsersPlayer', route => route.fulfill({json: {playerId: linked.playerId}}));
        await context.route('**/api/Login/GetUsersRole', route => route.fulfill({json: {role: 'Player'}}));
        await context.route('**/api/Login/getuserleagues', route => route.fulfill({json: memberships.filter(league => league.isActive).map(league => ({...league, eventTypeId: 1}))}));
        await page.reload();
        await page.locator('.desktop-account button').click();
        await page.getByRole('menuitem', {name: 'Profile', exact: true}).click();
        await expect(page).toHaveURL(new RegExp('/profile/' + linked.playerId));
        await expect(page.getByRole('heading', {name: 'Account Settings'})).toBeVisible();
        await page.goto(origin + '/profile/' + noah.playerId);
        await expect(page.getByRole('heading', {name: 'Noah Michon'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Account Settings'})).toHaveCount(0);
        await expect(page.getByRole('heading', {name: 'Tournament History'})).toHaveCount(0);
        await expect(page.getByRole('heading', {name: 'Pickup History'})).toHaveCount(0);
        await page.screenshot({path: path.join(output, 'activity-profile-minimal.png'), fullPage: true});
        const reviewed = await context.request.get(origin + '/api/player-activity/1');
        assert.equal(reviewed.status(), 200);
        const history = await reviewed.json();
        for (const [eventId, activityType] of [[2, 3], [26, 3], [30, 2], [37, 1]]) {
            assert.equal(history.activities.filter(activity => activity.id === eventId).length, 1);
            assert.equal(history.activities.find(activity => activity.id === eventId).activityType, activityType);
        }
        assert.ok(history.legacyPickupDates > 0);
        assert.equal(history.activities.find(activity => activity.id === 30).tournamentStatus, 'Ended');
        const winter2025 = history.activities.find(activity => activity.id === 27);
        assert.equal(winter2025.leagueStatus, 'Ended');
        assert.equal(winter2025.kingQueenFinal, true);
        assert.equal(history.activities.find(activity => activity.id === 33).kingQueenFinal, false);
        assert.ok([401, 403].includes((await context.request.get(origin + '/api/player-activity/classifications')).status()));
        let releaseLeague;
        const delayedLeague = new Promise(resolve => { releaseLeague = resolve; });
        const leagueUrl = /api\/player-activity\/1\?category=1$/;
        await context.route(leagueUrl, async route => { await delayedLeague; await route.continue(); }, {times: 1});
        let releaseRanking;
        const delayedRanking = new Promise(resolve => { releaseRanking = resolve; });
        await context.route('**/api/ScrambleData/GetByLeagueMatchup/WW%20Winter%202025?summary=true',
            async route => { await delayedRanking; await route.continue(); }, {times: 1});
        await page.goto(origin + '/profile/1');
        await expect(page.getByRole('heading', {name: 'Chris Allport'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Tournament History'})).toBeVisible();
        await expect(page.getByText(/^Loading league history/)).toBeVisible();
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toHaveCount(0);
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 950});
            await page.screenshot({path: path.join(output, 'loading-profile-' + width + '.png'), fullPage: true});
        }
        releaseLeague();
        await expect(page.getByRole('heading', {name: 'WW Winter 2025'})).toBeVisible();
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toHaveCount(0);
        releaseRanking();
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toContainText('5');
        const failureRoute = /api\/player-activity\/1\?category=1$/;
        await context.route(failureRoute, route => route.fulfill({status: 503, json: {message: 'Fixture unavailable'}}));
        await page.reload();
        await expect(page.getByRole('alert').filter({hasText: 'Could not load league history.'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Wall Warriors Fall 2026'})).toBeVisible();
        await expect(page.locator('.career-summary').getByText('League seasons', {exact: true})).toHaveCount(0);
        await expect(page.getByRole('heading', {name: 'Tournament History'})).toBeVisible();
        await page.screenshot({path: path.join(output, 'profile-failed-history.png'), fullPage: true});
        await context.unroute(failureRoute);
        await page.getByRole('button', {name: 'Retry league history'}).click();
        await expect(page.getByRole('heading', {name: 'WW Winter 2025'})).toBeVisible();
        const tournamentFailure = url => url.pathname.endsWith('/api/player-activity/1') && url.searchParams.get('category') === '2';
        await context.route(tournamentFailure, route => route.fulfill({status: 503}));
        await page.reload();
        await expect(page.getByRole('alert').filter({hasText: 'Could not load tournament history.'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'WW Winter 2025'})).toBeVisible();
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toContainText('5');
        await context.unroute(tournamentFailure);
        await page.getByRole('button', {name: 'Retry tournament history'}).click();
        const tournamentHistory = page.getByRole('region', {name: 'Tournament History'});
        const pickupHistory = page.getByRole('region', {name: 'Pickup History'});
        await expect(tournamentHistory.getByText('Advanced 3s Tourney Jan 2025', {exact: true})).toBeVisible();
        await expect(pickupHistory.getByText('Saturday Pickup', {exact: true})).toBeVisible();
        await expect(pickupHistory.getByText('Sunday Night Pickup', {exact: true})).toBeVisible();
        await expect(page.getByRole('region', {name: 'League History'}).getByText('Saturday Pickup', {exact: true})).toHaveCount(0);
        const leagues = page.getByRole('region', {name: 'League History'});
        for (const activity of history.activities.filter(activity => activity.activityType === 1)) {
            await expect(leagues.getByRole('heading', {name: activity.name, exact: true})).toBeVisible();
        }
        const winter = leagues.getByRole('article').filter({has: page.getByRole('heading', {name: 'WW Winter 2025', exact: true})});
        await expect(winter.getByText(/^Final rank 5 of /)).toBeVisible();
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toContainText('5');
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).toContainText('WW Winter 2025');
        await expect(page.locator('.career-summary .archive-card').filter({hasText: 'Best K/Q Finish'})).not.toContainText('WW Fall 2025');
        await expect(winter.getByText(/^K\/Q Score /)).toBeVisible();
        await expect(tournamentHistory.getByText(/^Recorded placement/)).toBeVisible();
        await expect(tournamentHistory.getByText(/^Final placement/)).toHaveCount(0);
        for (const width of [390, 430, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: 950});
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), {message: "Profile fits at " + width + " px"}).toBe(true);
            await page.screenshot({path: path.join(output, 'activity-profile-' + width + '.png'), fullPage: true});
        }

        await tournamentHistory.getByRole('article').filter({hasText: 'Advanced 3s Tourney Jan 2025'})
            .getByRole('link', {name: 'View Tournament Results'}).click();
        await expect(page).toHaveURL(origin + '/profile/1/event/30');
        await expect(page.getByRole('heading', {name: 'Advanced 3s Tourney Jan 2025'})).toBeVisible();
        await expect(page.getByRole('heading', {name: /^Draw /}).first()).toBeVisible();
        await page.getByRole('link', {name: 'Back to Profile'}).click();
        await pickupHistory.getByRole('link', {name: 'View Pickup Session'}).first().click();
        await expect(page).toHaveURL(new RegExp('/profile/1/event/(2|26)$'));
        await expect(page.getByText('Pickup Results', {exact: true})).toBeVisible();
        await context.route('**/api/historical-seasons/players/' + noah.playerId, route => route.fulfill({json: []}));
        await page.goto(origin + '/profile/' + noah.playerId);
        await expect(page.getByText('No activity history recorded.')).toBeVisible();
        await expect(page.getByRole('heading', {name: /History|Career Overview/})).toHaveCount(0);
        await page.screenshot({path: path.join(output, 'profile-no-history.png'), fullPage: true});
        const onlyTournament = {
            id: 999001, name: 'Tournament registration fixture', activityType: 2,
            registered: true, assigned: false, checkedIn: false, scoredRounds: 0
        };
        const noahEvents = url => url.pathname.endsWith('/api/player-activity/' + noah.playerId) && url.searchParams.get('category') === '2';
        const noahPickup = '**/api/pickup/players/' + noah.playerId + '/history';
        await context.route(noahEvents, route => route.fulfill({json: {activities: [onlyTournament], legacyPickupDates: 0}}), {times: 1});
        await page.reload();
        await expect(page.getByRole('region', {name: 'Tournament History'}).getByText('Registered', {exact: true})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'League History'})).toHaveCount(0);
        await expect(page.locator('.career-summary').getByText('Tournaments played', {exact: true})).toHaveCount(0);

        const tournamentStandings = {
            playerScores: [
                {playerId: noah.playerId, isMale: true, playerName: 'Noah Michon', scores: [{score: 18}]},
                {playerId: 999002, isMale: true, playerName: 'Other player', scores: [{score: 21}]},
                {playerId: 999003, isMale: false, playerName: 'Queen player', scores: [{score: 23}]}
            ], maxRounds: 1
        };
        await context.route('**/api/ScrambleData/GetByLeague/Tournament%20registration%20fixture?summary=true',
            route => route.fulfill({json: tournamentStandings}));
        for (const [status, label] of [['In Progress', 'Current placement'], ['Completed', 'Final placement']]) {
            await context.route(noahEvents, route => route.fulfill({json: {
                activities: [{...onlyTournament, legacy: false, assigned: true, scoredRounds: 1, tournamentStatus: status}],
                legacyPickupDates: 0
            }}), {times: 1});
            await page.reload();
            await expect(page.getByText(new RegExp(label + '.*2 of 2'))).toBeVisible();
        }

        await context.route('**/api/Statistics/league-standings/999001', route => route.fulfill({json: [
            {teamId: 22, teamName: 'Fixture team', division: 'Gold', wins: 3, losses: 1, totalPoints: 80},
            {teamId: 23, teamName: 'Fixture leader', division: 'Gold', wins: 4, losses: 0, totalPoints: 84}
        ]}));
        await context.route(noahEvents, route => route.fulfill({json: {
            activities: [{...onlyTournament, assigned: true, hasFixedTeams: true, teamIds: [22], tournamentStatus: 'Ended'}],
            legacyPickupDates: 0
        }}), {times: 1});
        await page.reload();
        await expect(page.getByText('Fixture team', {exact: false})).toBeVisible();
        await expect(page.getByText(/^Recorded placement 2/)).toBeVisible();
        await expect(page.getByText(/Best Tournament Finish|Tournament Championships/)).toHaveCount(0);

        const savedPickup = {id: '00000000-0000-0000-0000-000000000042', name: 'Pickup session fixture',
            date: '2026-11-29', sport: 'Wallyball', sets: 1, byes: 0, scoredGames: 0, wins: 0, losses: 0};
        await context.route(noahPickup, route => route.fulfill({json: [savedPickup]}));
        await context.route(noahPickup, route => route.fulfill({status: 503}), {times: 1});
        await page.reload();
        await expect(page.getByRole('alert').filter({hasText: 'Could not load pickup sessions.'})).toBeVisible();
        await expect(page.getByText('No activity history recorded.')).toHaveCount(0);
        await page.getByRole('button', {name: 'Retry pickup sessions'}).click();
        await expect(page.getByRole('region', {name: 'Pickup History'}).getByText(savedPickup.name)).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Tournament History'})).toHaveCount(0);
        await expect(page.getByRole('heading', {name: 'League History'})).toHaveCount(0);
        console.log('Historical Chrome verification and PNGs:', output);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
