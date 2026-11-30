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
const player = (index, isMale) => ({
    playerId: (isMale ? 100 : 200) + index,
    playerName: index === 0 ? (isMale ? 'Alexander Montgomery Longname' : 'Elizabeth Alexandra Longname') :
        (isMale ? 'King Player ' : 'Queen Player ') + index,
    isMale,
    leagueDivisionId: index % 2 === 0 ? 11 : 12,
    leagueDivisionCode: index % 2 === 0 ? 'Gold' : 'Silver',
    scores: Array.from({length: isMale && index === 0 ? 9 : 10}, (_, i) =>
        score(i + 1, i === 0 ? 0 : i === 1 ? 19.5 : 50 - index + i, i === 1))
});
const fixture = {maxRounds: 10, playerScores: [
    ...Array.from({length: 39}, (_, index) => player(index, true)),
    ...Array.from({length: 46}, (_, index) => player(index, false))
]};

(async () => {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
        const context = await browser.newContext({viewport: {width: 1440, height: 900}, serviceWorkers: 'block'});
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
            else if (api.includes('/getuserleagues') || api.endsWith('/getleagues')) json = [league];
            else if (api.endsWith('/getsettingvalue')) json = {settingValue: {
                numberOfSubsAllowed: '0', dropLowest: '1', subScorePercent: '50', standingsType: 'round'
            }[url.searchParams.get('settingName')]};
            else if (api.includes('/getbyleague')) json = fixture;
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
        await dialog.getByRole('button', {name: 'Copy Image'}).click();
        await expect(dialog.getByRole('status')).toHaveText('Standings image copied.');
        assert.equal(await page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes('image/png')), true);

        await page.setViewportSize({width: 390, height: 844});
        await page.screenshot({path: path.join(output, 'mobile-preview.png')});
        await dialog.getByRole('button', {name: 'Actual Size'}).click();
        const region = dialog.getByRole('region', {name: 'Standings image preview'});
        assert.equal(await region.evaluate(element => element.scrollWidth > element.clientWidth), true);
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
        console.log('Standings image verification passed. PNG and Chrome screenshots:', output);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
