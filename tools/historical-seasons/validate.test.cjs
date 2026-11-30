const assert = require('node:assert/strict');
const test = require('node:test');
const source = require('./wall-warriors-fall-2026.json');
const {validateSeason, matchPlayers} = require('./validate.cjs');

test('Fall 2026 totals, ranks, source metadata, and schedule validate', () => {
    const {players, teams, fixtures, events} = validateSeason(source);
    assert.equal(players.filter(row => row.division === 'King').length, 39);
    assert.equal(players.filter(row => row.division === 'Queen').length, 17);
    assert.equal(players.reduce((total, row) => total + row.weeks.length, 0), 560);
    assert.deepEqual(players.filter(row => row.originalScore !== row.score)
        .map(row => [row.name, row.originalRank, row.originalScore, row.rank, row.score]), [
        ['Tom Oery', 29, 662, 10, 736], ['Todd Wolfe', 14, 714, 13, 727], ['Eli Gergics', 32, 630, 22, 698]
    ]);
    assert.deepEqual(players.slice(8, 10).map(row => row.name), ['Sean Daniels', 'Tom Oery']);
    assert.deepEqual([teams.filter(row => row.division === 'Gold').length, teams.filter(row => row.division === 'Silver').length], [5, 9]);
    assert.equal(fixtures.length, 10);
    assert.ok(fixtures.every(week => week.matchups.length === 7));
    assert.deepEqual(events.map(row => row.date), ['2026-12-08', '2026-12-13']);
});

test('Validation rejects corrupted weekly scores and duplicate schedule teams', () => {
    const wrong = structuredClone(source);
    wrong.players[0].weeks[2] = 1;
    assert.throws(() => validateSeason(wrong), /Weekly total mismatch/);
    const duplicated = structuredClone(source);
    duplicated.fixtures[0].matchups[1][0] = duplicated.fixtures[0].matchups[0][0];
    assert.throws(() => validateSeason(duplicated), /Invalid or repeated team/);
});

test('Identity links require a unique exact name, corroborating roster and division', () => {
    const players = [
        {name: 'Tom Oery', division: 'King'}, {name: 'Eli Gergics', division: 'King'},
        {name: 'Todd Wolfe', division: 'King'}, {name: 'Sean Daniels', division: 'King'}
    ];
    const profiles = [
        {name: ' tom  oery ', id: 1, isMale: true, rosterConfirmed: true},
        {name: 'Eli Gergics', id: 2, isMale: true, rosterConfirmed: true},
        {name: 'Eli Gergics', id: 3, isMale: true, rosterConfirmed: false},
        {name: 'Todd Wolfe', id: 4, isMale: true, rosterConfirmed: false},
        {name: 'Sean Daniel', id: 5, isMale: true, rosterConfirmed: true}
    ];
    const matched = matchPlayers(players, profiles);
    assert.deepEqual(matched.map(row => [row.identity, row.playerId]), [
        ['linked', 1], ['ambiguous', undefined], ['unverified', undefined], ['unmatched', undefined]
    ]);
});
