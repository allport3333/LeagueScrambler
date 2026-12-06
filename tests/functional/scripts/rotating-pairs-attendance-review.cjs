const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { expect } = require('@playwright/test');

module.exports = async function reviewAttendance({origin, page, id, token, name, endpoint, post, ok, read, capture, button, sql}) {
  const date = '2026-12-02';
  const players = [];
  for (let i = 0; i < 8; i++) {
    players.push(await ok(await post('/api/ScrambleData/AddPlayer/'+encodeURIComponent(name), {
      firstName: 'RP '+i, lastName: token, gender: i % 2 ? 'Female' : 'Male', isMale: i % 2 === 0,
    })));
  }
  const pairs = Array.from({length: 4}, (_, i) => ({
    Id: i+1, Name: 'Pair '+(i+1), First: players[2*i].id, Second: players[2*i+1].id, Active: true,
  }));
  const court = {
    Number: 1, Slot: '19:00', Games: Array.from({length: 6}, (_, i) => ({Left: 21, Right: 10+i, Kind: 'Ordinary'})),
    Seats: pairs.map(p => ({PairId:p.Id, Name:p.Name, Division:'', First:p.Id===1 ? null : p.First, Second:p.Second})),
  };
  const season = {
    Settings: {Courts:1, Slots:['19:00'], Target:21, Starts:date, Ends:date}, Pairs:pairs,
    ImportedRoster: {1:{FirstName:'Source name', SecondName:'Partner', First:pairs[0].First, Second:pairs[0].Second}},
    Weeks: [{Date:date, Purpose:'Seeding', Status:'Complete', Target:21, Courts:[court]}],
  };
  const prior = await read();
  const encoded = gzipSync(Buffer.from(JSON.stringify(season), 'utf16le')).toString('hex');
  sql(`IF NOT EXISTS(SELECT 1 FROM dbo.LeagueType WHERE ID=${id} AND LeagueName='${name}' AND Format=5) THROW 51000,'Wrong fixture',1;
      INSERT dbo.RotatingPairsRevision(LeagueId,Revision,ActorId,Action,Season)
      VALUES(${id},${prior.revision+1},${prior.viewerId},'source-import',0x${encoded});`);
  const getCourt = async () => (await read()).season.weeks[0].courts[0];
  const originalGames = (await getCourt()).games;
  await page.goto(origin+'/rotating-pairs/'+id+'/management?date='+date);
  await button('Results').click();
  const edit = async () => { await button('Edit Scores').click(); await page.getByText('Player Attendance / Subs', {exact:true}).click(); };
  const save = async () => {
    const response = page.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method()==='POST');
    await button('Save Court Scores').click();
    await ok(await response);
    await expect(button('Edit Scores')).toBeVisible();
  };
  const attendance = page.getByRole('combobox', {name:'RP 0 '+token+' attendance'});
  await edit();
  await expect(attendance).toHaveValue('Unknown');
  await capture('scored-seat-attendance');
  await attendance.selectOption('Played');
  await save();
  const reviewed = await getCourt();
  assert.equal(reviewed.attendanceMembers['1/first'], players[0].id);
  assert.deepEqual(reviewed.unlinkedAttendance['1/first'], []);
  assert.equal(reviewed.seats[0].first, null);
  assert.deepEqual(reviewed.games, originalGames);
  await page.reload();
  await button('Results').click();
  await edit();
  await expect(attendance).toHaveValue('Played');
  await attendance.selectOption('Unknown');
  await save();
  const cleared = await getCourt();
  assert.equal(cleared.attendanceMembers?.['1/first'], undefined);
  assert.equal(cleared.unlinkedAttendance?.['1/first'], undefined);
  assert.deepEqual(cleared.games, originalGames);
  console.log('PASS reviewed scored-seat identity, saved attendance, refresh, clearing, and score preservation');
};
