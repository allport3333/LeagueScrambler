const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('@playwright/test');

const origin = 'http://localhost:5001';
const assets = path.resolve(__dirname, "../../../Allport's League Scrambler/ClientApp/dist/browser");
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'standings-share-'));
const league = {id: 101, leagueName: 'Wall Warriors'};
const score = (roundId, value, substitute = false) => ({roundId, score: value, isSubScore: substitute, hasSavedScore: true});
const player = (index, isMale, periods = 10) => ({
    playerId: (isMale ? 100 : 200) + index,
    playerName: index === 0 ? (isMale ? 'Alexander Montgomery Longname' : 'Elizabeth Alexandra Longname') :
        (isMale ? 'King Player ' : 'Queen Player ') + index,
    isMale,
    leagueDivisionId: index % 2 === 0 ? 11 : 12,
    leagueDivisionCode: index % 2 === 0 ? 'Gold' : 'Silver',
    scores: Array.from({length: isMale && index === 0 ? periods - 1 : periods}, (_, i) =>
        score(i + 1, i === 0 ? 0 : i === 1 ? 19.5 : 50 - index + i, i === 1))
});
const fixture = {maxRounds: 10, playerScores: [
    ...Array.from({length: 39}, (_, index) => player(index, true)),
    ...Array.from({length: 46}, (_, index) => player(index, false))
]};

(async () => {
    let response = fixture;
    let teamStandings = [];
    let leagueLabel = league.leagueName;
    let standingsMode = 'round';
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({viewport: {width: 2200, height: 780}, serviceWorkers: 'block'});
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin});
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (!url.pathname.startsWith('/api/')) {
                const requested = url.pathname.includes('.') ? path.join(assets, url.pathname) : path.join(assets, 'index.html');
                return fs.existsSync(requested) ? route.fulfill({path: requested}) : route.fulfill({status: 404});
            }
            assert.equal(route.request().method(), 'GET');
            const api = url.pathname.toLowerCase();
            let json = [];
            if (api.endsWith('/isauthenticated')) json = true;
            else if (api.endsWith('/getusersrole')) json = {role: 'Player'};
            else if (api.endsWith('/getusersplayer')) json = {playerId: 100};
            else if (api.endsWith('/isadminpasswordauthorized')) json = false;
            else if (api.includes('/getuserleagues') || api.endsWith('/getleagues')) json = [{...league, leagueName: leagueLabel}];
            else if (api.endsWith('/getsettingvalue')) json = {settingValue: {
                numberOfSubsAllowed: '0', dropLowest: '1', subScorePercent: '50', standingsType: standingsMode
            }[url.searchParams.get('settingName')]};
            else if (api.includes('/getbyleague')) json = response;
            else if (api.includes('/league-standings/')) json = teamStandings;
            return route.fulfill({json});
        });
        const page = await context.newPage();
        page.on("pageerror", error => console.error(error.message));
        await page.addInitScript(() => {
            window.standingsInk = [];
            const fillText = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...args) {
                window.standingsInk.push({text, x, y, color: this.fillStyle});
                return fillText.call(this, text, x, y, ...args);
            };
        });
        await page.goto(origin + '/standings?leagueId=101');
        const open = page.getByRole('button', {name: 'Share Standings'});
        const dialog = page.getByRole('dialog', {name: 'Share Standings'});
        await open.click();
        const image = dialog.getByRole('img', {name: 'Wall Warriors King Standings, 39 ranked players'});
        await expect(image).toBeVisible();
        const ink = await page.evaluate(() => window.standingsInk);
        const nameSlots = fixture.playerScores.slice(0, 39).map(row => ink.find(cell => cell.text === row.playerName));
        assert.ok(nameSlots.every(Boolean));
        assert.deepEqual(Object.values(Object.groupBy(nameSlots, cell => cell.x)).map(column => column.length).sort(), [19, 20]);
        const rankSlots = ink.filter(cell => cell.text === 'Rank').map(cell => cell.x);
        assert.deepEqual(ink.filter(cell => rankSlots.includes(cell.x) && /^\d+$/.test(cell.text)).map(cell => Number(cell.text)),
            Array.from({length: 39}, (_, index) => index + 1));
        for (const label of ['K/Q Score', 'Total Points', 'Total Wins', ...Array.from({length: 10}, (_, i) => 'Round ' + (i + 1))]) {
            assert.equal(ink.filter(cell => cell.text === label).length, 2);
        }
        assert.ok(ink.some(cell => cell.text === '9.75 ½' && cell.color === '#8a253a'));
        assert.ok(ink.some(cell => cell.text === '0' && cell.color === '#8a253a'));
        assert.ok(ink.some(cell => cell.text === ''), 'The missing tenth score remains blank');

        await page.screenshot({path: path.join(output, 'desktop-preview.png')});
        const download = page.waitForEvent('download');
        await dialog.getByRole('link', {name: 'Download Image'}).click();
        const file = path.join(output, (await download).suggestedFilename());
        await (await download).saveAs(file);
        const bytes = fs.readFileSync(file);
        assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert.ok(bytes.readUInt32BE(16) >= 3000);
        assert.ok(bytes.readUInt32BE(20) >= 650);
        const landscapeUrl = await image.getAttribute('src');
        await page.evaluate(() => { window.standingsInk.length = 0; });
        await page.setViewportSize({width: 390, height: 844});
        await expect(image).not.toHaveAttribute('src', landscapeUrl, {timeout: 15000});
        assert.equal(await page.evaluate(() => window.standingsInk.filter(cell => cell.text === 'Rank').length), 1);
        await page.screenshot({path: path.join(output, 'mobile-preview.png')});
        await dialog.getByRole('button', {name: 'Readable Size'}).click();
        const region = dialog.getByRole('region', {name: 'Standings image preview'});
        await expect.poll(() => region.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
        await dialog.getByRole('button', {name: 'Copy Image'}).click();
        await expect(dialog.getByRole('status')).toHaveText('Standings image copied.');
        assert.equal(await page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes('image/png')), true);

        await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'write', {value: async () => { throw new Error(); }}));
        await dialog.getByRole('button', {name: 'Copy Image'}).click();
        await expect(dialog.getByRole('status')).toHaveText('Could not copy the image. You can still download it.');
        await expect(dialog.getByRole('link', {name: 'Download Image'})).toBeVisible();
        await dialog.getByRole('button', {name: 'Close'}).click();

        await page.getByRole('tab', {name: "Women's Standings"}).click();
        await open.click();
        await expect(dialog.getByRole('img', {name: 'Wall Warriors Queen Standings, 46 ranked players'})).toBeVisible();
        await dialog.getByRole('button', {name: 'Close'}).click();
        await page.getByRole('tab', {name: 'Gold'}).click();
        await page.getByRole('tab', {name: "Women's Standings"}).click();
        await open.click();
        await expect(dialog.getByRole('img', {name: 'Wall Warriors Queen Standings, 23 ranked players'})).toBeVisible();
        await dialog.getByRole('button', {name: 'Close'}).click();
        await page.getByRole('button', {name: 'Show Standings by Matchup'}).click();
        await page.evaluate(() => { window.standingsInk.length = 0; });
        await open.click();
        await expect(dialog.getByRole('img', {name: 'Wall Warriors Queen Standings, 23 ranked players'})).toBeVisible();
        assert.ok(await page.evaluate(() => window.standingsInk.some(cell => cell.text === 'Matchup 10')));
        await dialog.getByRole('button', {name: 'Close'}).click();

        for (const scenario of [
            {players: 20, periods: 25, width: 1280, height: 720, sections: 1},
            {players: 60, periods: 5, width: 2560, height: 900, sections: 3},
            {players: 60, periods: 25, width: 3840, height: 2160, sections: 1}
        ]) {
            const {players, periods, width, height, sections} = scenario;
            response = {maxRounds: periods, playerScores: Array.from({length: players}, (_, i) => player(i, true, periods))};
            await page.setViewportSize({width, height});
            await page.goto(origin + '/standings?leagueId=101');
            await open.click();
            const preview = dialog.getByRole('img', {name: 'Wall Warriors King Standings, ' + players + ' ranked players'});
            await expect(preview).toBeVisible();
            await expect.poll(() => page.evaluate(() => window.standingsInk.filter(cell => cell.text === 'Rank').length)).toBe(sections);
            const cells = await page.evaluate(() => window.standingsInk);
            assert.equal(cells.filter(cell => cell.text === 'Round ' + periods).length, sections);
            assert.ok(response.playerScores.every(row => cells.some(cell => cell.text === row.playerName)));
            await page.screenshot({path: path.join(output, players + '-players-' + periods + '-periods.png')});
            if (players === 60 && periods === 5) {
                const broad = await preview.getAttribute('src');
                await page.evaluate(() => { window.standingsInk.length = 0; });
                await page.setViewportSize({width: 600, height: 1000});
                await expect(preview).not.toHaveAttribute('src', broad);
                assert.equal(await page.evaluate(() => window.standingsInk.filter(cell => cell.text === 'Rank').length), 1);
                const cdp = await context.newCDPSession(page);
                await cdp.send('Emulation.setPageScaleFactor', {pageScaleFactor: 1.4});
                await expect.poll(() => page.evaluate(() => window.visualViewport.scale)).toBeCloseTo(1.4);
                await expect(preview).toBeVisible();
                await cdp.send('Emulation.setPageScaleFactor', {pageScaleFactor: 1});
                await cdp.detach();
                const beforeRefresh = await preview.getAttribute('src');
                response = {maxRounds: 25, playerScores: Array.from({length: players}, (_, i) => player(i, true, 25))};
                await page.evaluate(() => { window.standingsInk.length = 0; document.dispatchEvent(new Event('visibilitychange')); });
                await expect(preview).not.toHaveAttribute('src', beforeRefresh);
                assert.ok(await page.evaluate(() => window.standingsInk.some(cell => cell.text === 'Round 25')));
            }
            await dialog.getByRole('button', {name: 'Close'}).click();
        }
        leagueLabel = 'WW Winter 2026';
        standingsMode = 'matchup';
        response = {maxRounds: 12, playerScores: Array.from({length: 46}, (_, i) => player(i, true, 12))};
        await page.setViewportSize({width: 1920, height: 1440});
        await page.goto(origin + '/standings?leagueId=101');
        await open.click();
        const winterImage = dialog.getByRole('img', {name: 'WW Winter 2026 King Standings, 46 ranked players'});
        await expect(winterImage).toBeVisible();
        const winterInk = await page.evaluate(() => window.standingsInk);
        assert.equal(winterInk.filter(cell => cell.text === 'Matchup 12').length, 1);
        assert.deepEqual(winterInk.filter(cell => cell.x === winterInk.find(cell => cell.text === 'Rank').x &&
            /^[0-9]+$/.test(cell.text)).map(cell => Number(cell.text)), Array.from({length: 46}, (_, i) => i + 1));
        const winterDownload = page.waitForEvent('download');
        await dialog.getByRole('link', {name: 'Download Image'}).click();
        const winterPng = path.join(output, 'ww-winter-2026-king-standings.png');
        await (await winterDownload).saveAs(winterPng);
        const winterBytes = fs.readFileSync(winterPng);
        assert.ok(winterBytes.readUInt32BE(16) >= 3000);
        assert.ok(winterBytes.readUInt32BE(20) >= 2000);
        for (const width of [390, 768, 1024, 1440, 1920, 2560]) {
            await page.setViewportSize({width, height: width < 768 ? 844 : 1100});
            await expect(winterImage).toBeVisible();
            await page.screenshot({path: path.join(output, 'winter-fit-' + width + '.png')});
            await dialog.getByRole('button', {name: 'Readable Size'}).click();
            await expect.poll(() => region.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
            await page.screenshot({path: path.join(output, 'winter-readable-' + width + '.png')});
            await dialog.getByRole('button', {name: 'Fit Entire Standings'}).click();
        }
        await dialog.getByRole('button', {name: 'Close'}).click();

        teamStandings = Array.from({length: 16}, (_, i) => ({
            teamId: i + 1, teamName: i === 0 ? 'Winter Warriors with a Long Team Name' : 'Winter Team ' + i,
            division: i % 2 === 0 ? 'Silver' : 'Gold', wins: i % 10, losses: 12 - (i % 10), totalPoints: 110.5 + i
        }));
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto(origin + '/league-dashboard?leagueId=101');
        const teamsRoot = page.locator('app-league-team-standings');
        const sectionGrid = teamsRoot.locator('.division-standings-grid');
        const shareTeamStandings = teamsRoot.getByRole('button', {name: 'Share Standings'});
        await expect(shareTeamStandings).toBeVisible();
        const tables = await sectionGrid.getByRole('table').evaluateAll(elements => elements.map(table => ({
            division: table.closest('.division-standings').querySelector('h3').textContent.trim(),
            rows: Array.from(table.tBodies[0].rows, row => Array.from(row.cells, cell => cell.textContent.trim()))
        })));
        assert.deepEqual(tables.map(table => table.division), ['Gold', 'Silver']);
        assert.equal(tables.flatMap(table => table.rows).length, 16);
        const buttonRect = await shareTeamStandings.boundingBox();
        const gridRect = await sectionGrid.boundingBox();
        assert.ok(buttonRect.y >= gridRect.y + gridRect.height);
        assert.ok(Math.abs(buttonRect.x + buttonRect.width / 2 - gridRect.x - gridRect.width / 2) < 2);

        await shareTeamStandings.click();
        const teamImage = dialog.getByRole('img', {name: 'WW Winter 2026 League Standings, 16 ranked teams'});
        await expect(teamImage).toBeVisible();
        const teamInk = await page.evaluate(() => window.standingsInk);
        const goldHeading = teamInk.find(cell => cell.text === 'Gold Division');
        const silverHeading = teamInk.find(cell => cell.text === 'Silver Division');
        assert.ok(goldHeading.x < silverHeading.x);
        assert.equal(goldHeading.y, silverHeading.y);
        assert.equal(teamInk.filter(cell => cell.text === 'WW Winter 2026 League Standings').length, 1);
        const boardUrl = await teamImage.getAttribute('src');
        for (const column of ['Rank', 'Team Name', 'Wins', 'Losses', 'Total Points']) {
            assert.ok(teamInk.some(cell => cell.text === column), column);
        }
        assert.ok(!teamInk.some(cell => cell.text === 'K/Q Score'));
        for (const [rank, name, wins, losses, points] of tables.flatMap(table => table.rows)) {
            const index = teamInk.findIndex(cell => cell.text === name);
            assert.ok(index > 0, name);
            assert.deepEqual(teamInk.slice(index - 1, index + 4).map(cell => cell.text), [rank, name, wins, losses, points]);
        }
        const teamDownload = page.waitForEvent('download');
        await dialog.getByRole('link', {name: 'Download Image'}).click();
        const teamPng = path.join(output, 'ww-winter-2026-league-standings.png');
        await (await teamDownload).saveAs(teamPng);
        assert.ok(fs.readFileSync(teamPng).readUInt32BE(16) >= 3000);
        for (const width of [1440, 768, 390]) {
            await page.setViewportSize({width, height: 900});
            await expect(teamImage).toBeVisible();
            await expect(teamImage).toHaveAttribute('src', boardUrl);
            await page.screenshot({path: path.join(output, 'team-standings-preview-' + width + '.png')});
        }
        await dialog.getByRole('button', {name: 'Readable Size'}).click();
        await expect.poll(() => region.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
        await expect(teamImage).toHaveAttribute('src', boardUrl);
        await page.screenshot({path: path.join(output, 'team-standings-readable-390.png')});
        await dialog.getByRole('button', {name: 'Fit Entire Standings'}).click();
        await expect.poll(() => region.evaluate(element => element.scrollWidth === element.clientWidth)).toBe(true);
        await dialog.getByRole('button', {name: 'Copy Image'}).click();
        await expect(dialog.getByRole('status')).toHaveText('Standings image copied.');
        const clipboardSize = await page.evaluate(async () => {
            const [item] = await navigator.clipboard.read();
            const bitmap = await createImageBitmap(await item.getType('image/png'));
            return [bitmap.width, bitmap.height];
        });
        const teamBytes = fs.readFileSync(teamPng);
        assert.deepEqual(clipboardSize, [teamBytes.readUInt32BE(16), teamBytes.readUInt32BE(20)]);
        await dialog.getByRole('button', {name: 'Close'}).click();
        await expect(shareTeamStandings).toBeFocused();

        const originalTeams = teamStandings;
        teamStandings = originalTeams.filter((team, i) => team.division === 'Gold' || i < 5)
            .concat({teamId: 101, teamName: 'Bronze Team', division: 'Bronze', wins: 3, losses: 9, totalPoints: 95});
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto(origin + '/league-dashboard?leagueId=101');
        await shareTeamStandings.click();
        await expect(dialog.getByRole('img', {name: 'WW Winter 2026 League Standings, 12 ranked teams'})).toBeVisible();
        const unevenInk = await page.evaluate(() => window.standingsInk);
        assert.deepEqual(unevenInk.filter(cell => /^(Bronze|Gold|Silver) Division$/.test(cell.text)).map(cell => cell.text),
            ['Bronze Division', 'Gold Division', 'Silver Division']);
        assert.equal(unevenInk.filter(cell => cell.text === 'Rank').length, 3);
        assert.ok(teamStandings.every(team => unevenInk.filter(cell => cell.text === team.teamName).length === 1));
        await page.screenshot({path: path.join(output, 'team-standings-uneven.png')});
        await dialog.getByRole('button', {name: 'Close'}).click();

        teamStandings = originalTeams.slice(0, 3).map(team => ({...team, division: null}));
        await page.goto(origin + '/league-dashboard?leagueId=101');
        await shareTeamStandings.click();
        await expect(dialog.getByRole('img', {name: 'WW Winter 2026 League Standings, 3 ranked teams'})).toBeVisible();
        assert.equal(await page.evaluate(() => window.standingsInk.filter(cell => cell.text === 'General').length), 1);
        console.log('Standings image verification passed. PNG and Chrome screenshots:', output);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
