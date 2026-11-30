const assert = require('node:assert/strict');

const normalize = name => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const hasText = value => typeof value === 'string' && value.trim().length > 0;
const sum = values => values.reduce((total, value) => total + value, 0);
const equalScore = (left, right) => Math.abs(left - right) < 1e-8;
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function validateSeason(source) {
    assert.ok(/^[a-z0-9-]{1,100}$/.test(source.slug) && hasText(source.name) && source.name.length <= 160);
    assert.ok(Number.isInteger(source.year) && source.year >= 1900 && source.year <= 9999);
    assert.equal(source.status, 'historical');
    assert.ok(hasText(source.source) && hasText(source.association));
    assert.ok(Number.isInteger(source.weeks) && Number.isInteger(source.countBest) &&
        source.countBest > 0 && source.countBest <= source.weeks);
    assert.ok(source.players.length && source.players.every(row => ['King', 'Queen'].includes(row.division)));
    const players = ['King', 'Queen'].flatMap(division => {
        const rows = source.players.filter(row => row.division === division).sort((a, b) => a.rank - b.rank);
        const original = Array(rows.length).fill(null);
        const names = new Set();
        rows.forEach((row, index) => {
            assert.ok(hasText(row.name) && !names.has(normalize(row.name)), 'Duplicate or invalid player name: ' + row.name);
            names.add(normalize(row.name));
            assert.equal(row.rank, index + 1, 'Invalid display rank for ' + row.name);
            assert.equal(row.weeks.length, source.weeks, row.name);
            assert.ok(row.weeks.every(score => Number.isFinite(score) && score >= 0), row.name);
            assert.ok(equalScore(sum(row.weeks), row.total), 'Weekly total mismatch: ' + row.name);
            assert.ok(equalScore(sum([...row.weeks].sort((a, b) => b - a).slice(0, source.countBest)), row.score),
                'K/Q score mismatch: ' + row.name);
            if (row.originalRank === undefined) return;
            assert.ok(Number.isInteger(row.originalRank) && row.originalRank > 0 && row.originalRank <= rows.length);
            assert.ok(Number.isFinite(row.originalScore) && row.originalScore >= 0 && original[row.originalRank - 1] === null);
            original[row.originalRank - 1] = row;
        });
        const unchanged = rows.filter(row => row.originalRank === undefined);
        const originals = new Map(original.map((row, index) => [row ?? unchanged.shift(), index + 1]));
        const ranked = rows.map(row => ({...row, originalRank: originals.get(row), originalScore: row.originalScore ?? row.score}));
        const correctedOrder = [...ranked].sort((a, b) => b.score - a.score || a.originalRank - b.originalRank);
        assert.deepEqual(correctedOrder.map(row => row.rank), ranked.map(row => row.rank), division + ' order differs from corrected standings');
        return ranked;
    });

    const teamNames = new Set();
    const divisionRanks = new Map();
    for (const row of source.teams) {
        assert.ok(hasText(row.name) && hasText(row.division) && !teamNames.has(normalize(row.name)));
        teamNames.add(normalize(row.name));
        const rank = (divisionRanks.get(row.division) ?? 0) + 1;
        assert.equal(row.rank, rank, row.name);
        divisionRanks.set(row.division, rank);
        assert.ok([row.wins, row.losses].every(value => Number.isInteger(value) && value >= 0), row.name);
    }
    const dates = new Set();
    source.fixtures.forEach((week, index) => {
        assert.equal(week.week, index + 1);
        assert.ok(validDate(week.date) && !dates.has(week.date) && (index === 0 || week.date > source.fixtures[index - 1].date));
        dates.add(week.date);
        const teams = new Set();
        for (const pair of week.matchups) {
            assert.equal(pair.length, 2);
            for (const name of pair) {
                const normalized = normalize(name);
                assert.ok(teamNames.has(normalized) && !teams.has(normalized), 'Invalid or repeated team in week ' + week.week + ': ' + name);
                teams.add(normalized);
            }
        }
    });
    const events = new Set();
    for (const event of source.events) {
        const key = normalize(event.name) + '|' + event.date;
        assert.ok(hasText(event.name) && validDate(event.date) && !events.has(key));
        events.add(key);
    }
    return {...source, players};
}

function matchPlayers(rows, profiles) {
    return rows.map(row => {
        const candidates = profiles.filter(profile => normalize(profile.name) === normalize(row.name));
        const [match] = candidates;
        if (!match) return {...row, identity: 'unmatched'};
        if (candidates.length > 1) return {...row, identity: 'ambiguous'};
        if (!match.rosterConfirmed || match.isMale !== (row.division === 'King')) return {...row, identity: 'unverified'};
        return {...row, identity: 'linked', playerId: match.id};
    });
}

module.exports = {validateSeason, matchPlayers};
