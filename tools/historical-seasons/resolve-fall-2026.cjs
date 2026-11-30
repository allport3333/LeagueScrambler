const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const slug = 'wall-warriors-fall-2026';
// Reviewed against local Player and PlayersLeague rows, without merging any profiles.
const decisions = [
    ['Michael Thornton', 5245, 'Mike', 'Thornton', 'Organizer-confirmed alias; Wall Warriors Fall 2025 and Winter 2026 roster.'],
    ['Tom Oery', 6268, 'Thomas', 'Oery', 'Organizer-confirmed alias; Wall Warriors Winter 2026 roster.'],
    ['Jonathan Zink', 4182, 'Jonathan', 'Zink', 'Organizer-confirmed Jon alias; Fall 2025, Winter 2026 and WW Test memberships distinguish this record from the Winter 2025-only candidate.'],
    ['Michael Smith', 4054, 'Mike', 'Smith', 'Organizer-confirmed alias; Wall Warriors Winter 2026 roster.'],
    ['Stefanie Schultz', 6305, 'Stefanie', 'Schultz', 'Exact name; Winter 2026 and WW Test roster. The other exact-name profile has no league membership.'],
    ['Crissey Walton', 1021, 'Crissey', 'Walton', 'Unique exact name and division; existing local Wallyball player.'],
    ['Erika Neuser', 11, 'Erika', 'Neuser', 'Unique exact historical spelling and division; existing local Wallyball player.'],
    ['Severine Bottner', 1028, 'Severine', 'Boettner', 'Unique first name and corresponding surname variant; division and WW Test membership corroborate.'],
    ['Steve West', 4169, 'Steve', 'West', 'Unique exact name and division; WW Test membership corroborates.'],
    ['Noah Michon', null, 'Noah', 'Michon', 'No Noah or matching variant found among the reviewed local Michon profiles.']
];
const q = value => "N'" + String(value).replaceAll("'", "''") + "'";
const guard = "SET NOCOUNT ON; IF DB_NAME() <> N'LeagueScramblerDev' THROW 51000,'Expected local development database.',1;";
function sql(query, commandFile) {
    return execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerDev', '-E', '-C', '-b', '-X',
        '-w', '65535', '-y', '0', '-f', '65001', ...(commandFile ? ['-i', commandFile] : ['-Q', guard + '\n' + query])],
        {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}).trim();
}
const archive = () => JSON.parse(sql(`SELECT Payload FROM dbo.HistoricalSeason WHERE Slug=${q(slug)};`).replace(/\r?\n/g, ''));
const before = archive();
const review = decisions.map(([historicalName, playerId, first, last, evidence]) => {
    const matches = before.players.filter(row => row.name === historicalName);
    assert.equal(matches.length, 1, historicalName);
    const [row] = matches;
    if (row.playerId) {
        assert.ok(playerId ? row.playerId === playerId : row.identity === 'linked', 'Conflicting saved identity for ' + historicalName);
    }
    return {historicalName, playerId, first, last, evidence, division: row.division, previous: row.identity, alreadyLinked: !!row.playerId};
});
console.log(JSON.stringify(review, null, 2));
const pending = review.filter(row => !row.alreadyLinked);
if (!pending.length || !process.argv.includes('--apply')) {
    console.log(pending.length ? 'Dry run. No records changed.' : 'All reviewed profiles are already linked.');
} else {
    const checks = ['PlayersLeague', 'UsersPlayer', 'User', 'PlayerSignIn', 'LeagueTeamPlayer', 'LeagueSchedule',
        'LeagueTeamScore', 'KingQueenTeam', 'KingQueenRoundScores', 'PlayerScore'].map(table =>
        `SELECT '${table}', COUNT_BIG(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.[${table}]`).join(' UNION ALL ');
    const live = sql(checks);
    const playerCount = Number(sql('SELECT COUNT(*) FROM dbo.Player;'));
    console.log('Players before:', playerCount, '| linked archive rows before:', before.players.filter(row => row.playerId).length);
    console.log(sql(`
DECLARE @dir nvarchar(2048)=CONVERT(nvarchar(2048),SERVERPROPERTY('InstanceDefaultBackupPath'));
IF NULLIF(@dir,N'') IS NULL THROW 51001,'SQL backup directory unavailable',1;
DECLARE @file nvarchar(260)=CONCAT(@dir,CASE WHEN RIGHT(@dir,1) IN (N'\\',N'/') THEN N'' ELSE N'\\' END,
    N'LeagueScramblerDev-before-historical-identities-${Date.now()}.bak');
BACKUP DATABASE [LeagueScramblerDev] TO DISK=@file WITH COPY_ONLY,CHECKSUM;
RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;
SELECT @file;`));
    const migration = fs.readFileSync(path.join(__dirname, '../pickup/016-HistoricalIdentityAudit.sql'), 'utf8');
    const updates = pending.map(row => {
        const expectedGender = row.division === 'King' ? 1 : 0;
        return `
SET @index=NULL;
SELECT @index=[key] FROM OPENJSON(@payload,'$.players') WHERE JSON_VALUE(value,'$.name')=${q(row.historicalName)}
    AND JSON_VALUE(value,'$.division')=${q(row.division)} AND JSON_VALUE(value,'$.identity')=${q(row.previous)}
    AND JSON_VALUE(value,'$.playerId') IS NULL;
IF @index IS NULL THROW 51002,'Archive identity changed since preview',1;
${row.playerId ? `SET @id=${row.playerId};
IF NOT EXISTS (SELECT 1 FROM dbo.Player WHERE Id=@id AND TRIM(FirstName)=${q(row.first)}
    AND TRIM(LastName)=${q(row.last)} AND IsMale=${expectedGender})
    THROW 51003,'Reviewed player no longer matches',1;` : `
IF EXISTS (SELECT 1 FROM dbo.Player WITH (UPDLOCK,HOLDLOCK) WHERE TRIM(FirstName)=${q(row.first)} AND TRIM(LastName)=${q(row.last)})
    THROW 51004,'Candidate profile already exists; review it before creating another',1;
INSERT dbo.Player (FirstName,LastName,IsMale,Gender) VALUES (${q(row.first)},${q(row.last)},${expectedGender},${q(expectedGender ? 'Male' : 'Female')});
SET @id=CONVERT(int,SCOPE_IDENTITY());`}
IF EXISTS (SELECT 1 FROM OPENJSON(@payload,'$.players') WHERE TRY_CONVERT(int,JSON_VALUE(value,'$.playerId'))=@id)
    THROW 51005,'Profile is already used by another archived player',1;
SET @payload=JSON_MODIFY(@payload,CONCAT('$.players[',@index,'].playerId'),@id);
SET @payload=JSON_MODIFY(@payload,CONCAT('$.players[',@index,'].identity'),'linked');
INSERT dbo.HistoricalIdentityAudit (SeasonSlug,Division,HistoricalName,PriorIdentity,PlayerId,ProfileName,CreatedProfile,Evidence)
VALUES (${q(slug)},${q(row.division)},${q(row.historicalName)},${q(row.previous)},@id,${q(row.first+' '+row.last)},${row.playerId ? 0 : 1},${q(row.evidence)}); `;
    }).join('\n');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'historical-identities-'));
    const command = path.join(directory, 'resolve.sql');
    try {
        fs.writeFileSync(command, guard + `
SET XACT_ABORT ON;
BEGIN TRANSACTION;
${migration}
GO
DECLARE @index int,@id int,@payload nvarchar(max);
SELECT @payload=Payload FROM dbo.HistoricalSeason WITH (UPDLOCK,HOLDLOCK) WHERE Slug=${q(slug)};
IF @payload IS NULL THROW 51006,'Historical season not found',1;
${updates}
UPDATE dbo.HistoricalSeason SET Payload=@payload WHERE Slug=${q(slug)};
COMMIT TRANSACTION;
`);
        sql(null, command);
        assert.equal(sql(checks), live, 'An active membership, score or identity table changed');
        assert.equal(Number(sql('SELECT COUNT(*) FROM dbo.Player;')), playerCount + pending.filter(row => !row.playerId).length);
        const withoutLinks = data => ({...data, players: data.players.map(({identity, playerId, ...row}) => row)});
        const after = archive();
        assert.deepEqual(withoutLinks(after), withoutLinks(before), 'Archived source data changed');
        assert.equal(new Set(after.players.map(row => row.playerId)).size, after.players.length);
        console.log('Archived source data and active memberships are unchanged. Linked rows:', after.players.filter(row => row.playerId).length);
    } finally {
        fs.unlinkSync(command);
        fs.rmdirSync(directory);
    }
}
