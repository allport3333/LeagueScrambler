const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {validateSeason, matchPlayers} = require('./validate.cjs');

const file = process.argv.slice(2).find(argument => !argument.startsWith('--')) ??
    path.join(__dirname, 'wall-warriors-fall-2026.json');
const source = validateSeason(JSON.parse(fs.readFileSync(file, 'utf8')));
const hash = createHash('sha256').update(JSON.stringify(source)).digest('hex');
const literal = value => "N'" + String(value).replaceAll("'", "''") + "'";
const guard = "SET NOCOUNT ON; IF DB_NAME() <> N'LeagueScramblerDev' THROW 51000,'Expected local development database.',1;";
function sql(query, filePath) {
    return execFileSync('sqlcmd.exe', ['-S', 'lpc:localhost', '-d', 'LeagueScramblerDev', '-E', '-C',
        '-b', '-X', '-w', '65535', '-y', '0', '-f', '65001', ...(filePath ? ['-i', filePath] : ['-Q', guard + '\n' + query])],
        {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024}).trim();
}

const knownLeagueNames = source.slug === 'wall-warriors-fall-2026'
    ? ['WW Winter 2025', 'WW Fall 2025', 'WW Winter 2026'] : (source.identityLeagueNames ?? []);
assert.ok(Array.isArray(knownLeagueNames) && knownLeagueNames.every(name => typeof name === 'string' && name.trim()), 'Invalid identity leagues');
const knownLeagues = knownLeagueNames.map(literal).join(', ') || 'NULL';
if (knownLeagueNames.length) {
    const related = JSON.parse(sql(`SELECT ID,LeagueName FROM dbo.LeagueType WHERE LeagueName IN (${knownLeagues}) FOR JSON PATH;`));
    assert.equal(related.length, knownLeagueNames.length, 'Identity league evidence could not be verified');
}
if (source.slug === 'wall-warriors-fall-2026') {
    const names = source.teams.map(row => literal(row.name)).join(', ');
    const sharedTeams = JSON.parse(sql(`SELECT DISTINCT t.TeamName FROM dbo.LeagueTeam t JOIN dbo.LeagueType l
        ON t.LeagueID=l.ID WHERE l.LeagueName IN (${knownLeagues}) AND t.TeamName IN (${names}) FOR JSON PATH;`));
    assert.ok(sharedTeams.length >= 5, 'Insufficient corroborating Wall Warriors team names');
    console.log('Wall Warriors corroboration:', knownLeagueNames.join(', '), '| matching team names:', sharedTeams.length);
}
const profiles = JSON.parse(sql(`SELECT p.Id AS id, TRIM(CONCAT(p.FirstName, ' ', p.LastName)) AS name,
    p.IsMale AS isMale, CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM dbo.PlayersLeague pl
    JOIN dbo.LeagueType lt ON lt.ID=pl.LeagueID WHERE pl.PlayerID=p.Id AND lt.LeagueName IN (${knownLeagues})) THEN 1 ELSE 0 END) AS rosterConfirmed
    FROM dbo.Player p FOR JSON PATH;`).replace(/\r?\n/g, ''));
const payload = {...source, players: matchPlayers(source.players, profiles)};
const counts = {king: source.players.filter(row => row.division === 'King').length,
    queen: source.players.filter(row => row.division === 'Queen').length,
    weeklyScores: source.players.reduce((count, row) => count + row.weeks.length, 0),
    teams: source.teams.length, weeks: source.fixtures.length,
    pairings: source.fixtures.reduce((count, week) => count + week.matchups.length, 0), events: source.events.length};
console.log(JSON.stringify({slug: source.slug, counts, hash,
    identities: payload.players.map(({name, identity, playerId}) => ({name, identity, playerId}))}, null, 2));

const existing = sql(`IF OBJECT_ID(N'dbo.HistoricalSeason',N'U') IS NOT NULL
    EXEC sp_executesql N'SELECT SourceHash FROM dbo.HistoricalSeason WHERE Slug=@slug;',
        N'@slug nvarchar(100)', @slug=${literal(source.slug)};`);
if (existing) {
    assert.equal(existing, hash, 'This season already exists with different source data. Use an explicitly reviewed correction process.');
    console.log('This exact source is already archived. No changes needed.');
} else if (!process.argv.includes('--apply')) {
    console.log('Dry run. No database changes.');
} else {
    const migration = fs.readFileSync(path.join(__dirname, '../pickup/015-HistoricalSeason.sql'), 'utf8');
    const tables = ['LeagueType', 'Player', 'PlayersLeague', 'LeagueTeam', 'LeagueSchedule', 'LeagueTeamScore', 'PlayerScore',
        'KingQueenTeam', 'KingQueenPlayer', 'KingQueenRoundScores', 'PlayerSignIn', 'LeagueNightWorkflow',
        'LeagueNightScramble', 'LadderWeek', 'LadderGame', 'TournamentRound'];
    const checks = tables.map(table => `SELECT '${table}', COUNT_BIG(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.[${table}]`).join(' UNION ALL ');
    const before = sql(checks);
    const backup = sql(`
DECLARE @dir nvarchar(2048)=CONVERT(nvarchar(2048),SERVERPROPERTY('InstanceDefaultBackupPath'));
IF NULLIF(@dir,N'') IS NULL THROW 51001,'SQL backup directory unavailable',1;
DECLARE @backup nvarchar(260)=CONCAT(@dir, CASE WHEN RIGHT(@dir,1) IN (N'\\',N'/') THEN N'' ELSE N'\\' END,
    N'LeagueScramblerDev-before-historical-${Date.now()}.bak');
BACKUP DATABASE [LeagueScramblerDev] TO DISK=@backup WITH COPY_ONLY, CHECKSUM;
RESTORE VERIFYONLY FROM DISK=@backup WITH CHECKSUM;
SELECT @backup;`);
    console.log('Verified backup:', backup);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'league-historical-'));
    try {
        const command = path.join(directory, 'import.sql');
        fs.writeFileSync(command, guard + `
SET XACT_ABORT ON;
BEGIN TRANSACTION;
${migration}
GO
DECLARE @hash char(64);
SELECT @hash=SourceHash FROM dbo.HistoricalSeason WITH (UPDLOCK,HOLDLOCK) WHERE Slug=${literal(source.slug)};
IF @hash IS NOT NULL AND @hash <> ${literal(hash)} THROW 51002,'Archive source conflicts with this season',1;
IF @hash IS NULL
    INSERT dbo.HistoricalSeason (Slug,Name,SeasonYear,SourceHash,Payload)
    VALUES (${literal(source.slug)}, ${literal(source.name)}, ${source.year}, ${literal(hash)}, ${literal(JSON.stringify(payload))});
COMMIT TRANSACTION;
SELECT Slug,ImportedUtc FROM dbo.HistoricalSeason WHERE Slug=${literal(source.slug)};
`);
        console.log(sql(null, command));
        assert.equal(sql(checks), before, 'A live table snapshot changed during import. Investigate before further writes.');
        console.log('Live standings, schedules, rosters, attendance and game table counts/checksums match the pre-import snapshot.');
    } finally {
        fs.unlinkSync(path.join(directory, 'import.sql'));
        fs.rmdirSync(directory);
    }
}
