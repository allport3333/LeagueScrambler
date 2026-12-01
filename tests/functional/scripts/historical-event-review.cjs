const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {request} = require('@playwright/test');
const {withPickupTestHost} = require('../helpers/pickup-test-host.cjs');

withPickupTestHost(async origin => {
    const api = await request.newContext({baseURL: origin, ignoreHTTPSErrors: true, extraHTTPHeaders: {Origin: origin}});
    const review = '/api/historical-event-review';
    const sql = statement => execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d',
        'LeagueScramblerPickupTest', '-E', '-C', '-b', '-Q',
        "IF DB_NAME() <> 'LeagueScramblerPickupTest' THROW 51000,'Incorrect fixture database.',1; " + statement]);
    try {
        const login = {email: 'event-review-' + randomUUID() + '@example.invalid', password: randomUUID() + 'Aa1!'};
        assert.ok((await api.post('/api/login/register', {data: {...login, firstName: 'Event', lastName: 'Reviewer'}})).ok());
        assert.ok((await api.post('/api/login/login', {data: login})).ok());
        assert.equal((await api.get(review)).status(), 403);
        sql("UPDATE dbo.[User] SET UserRoleId=1 WHERE Email='" + login.email + "';");
        assert.ok((await api.post('/api/login/login', {data: login})).ok());

        const create = async (name, date) => {
            const response = await api.post('/api/ScrambleData/AddNewLeague/' + name + '-' + randomUUID().slice(0, 8) +
                '?eventTypeId=2&eventDate=' + date);
            assert.ok(response.ok(), await response.text());
            return (await response.json()).id;
        };
        const past = '2025-01-25';
        const ended = await create('Review-incomplete', past);
        const complete = await create('Review-complete', past);
        const conflict = await create('Review-conflicting-date', '2025-01-26');
        const future = await create('Review-future', '2099-01-01');
        sql(`
            UPDATE dbo.TournamentConfiguration SET RoundSettingsJson=JSON_MODIFY(N'{}','$.NumberOfRounds',1),WorkflowStep=7 WHERE LeagueId=${complete};
            INSERT dbo.TournamentRound(LeagueId,RoundNumber,ScrambleNumber,GamesPerMatchup,GenerationJson)
                VALUES(${complete},1,1,1,N'{}');
            INSERT dbo.KingQueenTeam(LeagueID,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved)
                VALUES(${complete},'${past}',1,1);
            DECLARE @a int=SCOPE_IDENTITY();
            INSERT dbo.KingQueenTeam(LeagueID,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved)
                VALUES(${complete},'${past}',1,1);
            DECLARE @b int=SCOPE_IDENTITY();
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('Fixture','First',1,'Male');
            DECLARE @first int=SCOPE_IDENTITY();
            INSERT dbo.Player(FirstName,LastName,IsMale,Gender) VALUES('Fixture','Second',1,'Male');
            DECLARE @second int=SCOPE_IDENTITY();
            INSERT dbo.KingQueenPlayer(KingQueenTeamId,PlayerId,isSubScore) VALUES(@a,@first,0),(@b,@second,0);
            INSERT dbo.KingQueenRoundScores(RoundId,KingQueenTeamId,RoundScore,RoundWon)
                VALUES(1,@a,21,1),(1,@b,18,0);
            INSERT dbo.KingQueenTeam(LeagueID,DateOfTeam,ScrambleNumber,ScrambleWithScoresToBeSaved)
                VALUES(${conflict},'${past}',1,1);`);
        const listed = async () => {
            const response = await api.get(review);
            assert.ok(response.ok(), await response.text());
            return new Map((await response.json()).map(row => [row.id, row]));
        };
        const before = await listed();
        assert.equal(before.get(ended).proposedStatus, 'Ended');
        assert.equal(before.get(complete).proposedStatus, 'Completed');
        assert.equal(before.get(complete).canEstablishFinalPlacement, true);
        assert.equal(before.get(conflict).proposedStatus, null);
        assert.equal(before.get(future).proposedStatus, null);
        const close = (id, status) => api.post(review + '/' + id, {data: {
            status, expectedRevision: null, kingQueenFinal: false, reason: 'Reviewed isolated fixture.'
        }});
        assert.equal((await close(ended, 'Completed')).status(), 409);
        assert.equal((await close(conflict, 'Ended')).status(), 409);
        assert.equal((await close(future, 'Ended')).status(), 409);
        assert.equal((await close(ended, 'Ended')).status(), 204);
        assert.equal((await close(complete, 'Completed')).status(), 204);
        const applied = await listed();
        assert.equal(applied.get(ended).currentStatus, 'Ended');
        assert.equal(applied.get(complete).currentStatus, 'Completed');
        assert.equal(applied.get(complete).scores, before.get(complete).scores);
        assert.equal(applied.get(complete).isActive, false);
        assert.equal(applied.get(future).isActive, true);
        assert.match(applied.get(complete).latest.changedBy, /^account:\d+$/);
        assert.equal((await close(complete, 'Completed')).status(), 204);
        assert.equal((await listed()).get(complete).latest.id, applied.get(complete).latest.id);
        console.log('Historical event authorization, scoring validation, audited closure, and idempotence passed.');
    } finally {
        await api.dispose();
    }
}).catch(error => { console.error(error); process.exitCode = 1; });
