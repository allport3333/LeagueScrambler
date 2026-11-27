const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { request } = require('@playwright/test');
const { withPickupTestHost } = require('../helpers/pickup-test-host.cjs');

const sql = query => execFileSync('sqlcmd.exe', ['-S','lpc:localhost','-d','LeagueScramblerPickupTest','-E','-C','-b','-h','-1','-W','-Q',
    "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Wrong database',1; SET NOCOUNT ON; " + query],
    { encoding:'utf8' }).trim();

withPickupTestHost(async origin => {
    const admin = await request.newContext({baseURL: origin, ignoreHTTPSErrors: true, extraHTTPHeaders: { Origin: origin }});
    const guest = await request.newContext({baseURL: origin, ignoreHTTPSErrors: true, extraHTTPHeaders: { Origin: origin }});
    const token = randomUUID().slice(0,8);
    const email = 'casual-admin-' + token + '@example.invalid';
    const name = 'Casual scoring fixture ' + token;
    async function json(response, status = 200) {
        assert.equal(response.status(), status, await response.text());
        return response.json();
    }
    async function register(client, email) {
        await json(await client.post('/api/login/register', {
            data: { email, password: randomUUID() + 'Aa1!', firstName:'Casual', lastName:token }
        }));
    }
    try {
        await register(admin, email);
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email=N'" + email + "';");
        const { id: league } = await json(await admin.post('/api/ScrambleData/AddNewLeague/' + name, {data: []}));
        const {id: member} = await json(await admin.post('/api/ScrambleData/AddPlayer/' + name, {data: {
            firstName:'League', lastName:token, gender:'Female', isMale:false
        }}));
        // The deployment gate stays closed until the Angular experience is complete.
        sql('UPDATE dbo.LeagueType SET [Format]=4 WHERE ID=' + league);
        await register(guest, 'casual-guest-' + token + '@example.invalid');
        const {playerId} = await json(await guest.post('/api/ScrambleData/CreateAndClaimPlayer', {
            data: {firstName:'Guest', lastName:token, gender:'Female'}
        }));
        const root = '/api/leagues/' + league + '/casual';
        const rules = {name:'Tuesday Golf', date:'2027-04-06', time:'18:30:00', scoring:3,
            par:Array(9).fill(3), minimumParticipants:2, allowGuests:true, sessions:3};
        assert.equal((await guest.post(root, {data:rules})).status(), 403);
        const series = await json(await admin.post(root, {data:rules}));
        assert.deepEqual(series.map(s => s.localDate), ['2027-04-06','2027-04-13','2027-04-20']);
        const extra = await json(await admin.post(root, {data:{...rules,sessions:1,time:'20:00:00'}}));
        assert.notEqual(series[0].id, extra[0].id);
        const first = root + '/' + series[0].id;
        let version = series[0].version;

        async function change(path, input, client = admin) {
            const result = await json(await client.put(first + path, {data:{version,...input}}));
            version = result.version;
        }

        await change('/state',{state:1});
        assert.equal((await guest.put(first+'/participants/'+member,{data:{version,present:true}})).status(),403);
        await change('/participants/'+member,{present:true});
        await change('/participants/'+playerId,{present:true}, guest);
        assert.equal(sql('SELECT COUNT(*) FROM dbo.PlayersLeague WHERE PlayerID='+playerId+' AND LeagueID='+league),'0');
        await change('/scores/'+member,{scores:Array(9).fill(3)});
        await change('/state',{state:2});
        assert.equal((await admin.put(first+'/state',{data:{version,state:3}})).status(),400);
        await change('/scores/'+playerId,{scores:[2,3,3,3,3,3,3,3,3]});
        let result = await json(await admin.get(first));
        assert.deepEqual(result.results.map(r=>[r.playerId,r.total,r.relativeToPar,r.place]),[[playerId,26,-1,1],[member,27,0,2]]);
        const outcomes = await Promise.all([admin.put(first+'/state',{data:{version,state:3}}),admin.put(first+'/state',{data:{version,state:3}})]);
        assert.deepEqual(outcomes.map(r=>r.status()).sort(),[200,409]);
        version = (await outcomes.find(r=>r.ok()).json()).version;
        await change('/state',{state:4});
        assert.equal((await admin.put(first+'/scores/'+member,{data:{version,scores:Array(9).fill(2)}})).status(),400);
        await change('/scores/'+member,{scores:Array(9).fill(2),reason:'Verified scoring correction'});
        result = await json(await admin.get(first));
        assert.equal(result.results[0].playerId,member);
        assert.equal(sql("SELECT COUNT(*) FROM dbo.CasualSessionAudit WHERE SessionId="+series[0].id+" AND [Action]='Score correction'"),'1');
        assert.deepEqual((await json(await admin.get(root+'/'+series[1].id))).results,[]);
        assert.deepEqual((await json(await admin.get(root+'/'+extra[0].id))).results,[]);
        assert.deepEqual(await json(await admin.get(root+'/statistics')),{enabled:false});
        assert.equal((await guest.put(root+'/statistics',{data:{enabled:true,minimumSessions:2}})).status(),403);
        assert.equal((await admin.put(root+'/statistics',{data:{enabled:true,minimumSessions:2}})).status(),204);
        const stats = await json(await admin.get(root+'/statistics'));
        assert.equal(stats.enabled,true);
        assert.ok(stats.players.every(player=>player.sessions===1 && !player.qualified));
        assert.equal(stats.players.find(player=>player.playerId===member).wins,1);
        console.log('Casual SQL/API checks passed: recurrence, same-date sessions, guest identities, independent scorecards, incomplete finalization, concurrency and audited corrections.');
    } finally {
        await Promise.all([admin.dispose(), guest.dispose()]);
    }
}).catch(error => {console.error(error); process.exitCode = 1;});
