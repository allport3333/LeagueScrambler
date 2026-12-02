import { describe, expect, it } from 'vitest';
import { readPairRoster } from './reviewed-pair-roster';

describe('historical pair roster preview', () => {
  const people = [{ id: 7, firstName: 'Player', lastName: 'One' }, { id: 8, firstName: 'Player', lastName: 'Two' }];
  const headers = ['Name', 'Pair', 'SourcePairId', 'Position', 'Division', 'SeasonStart', 'ConfirmedPlayerId', 'ConfirmedFullName'];
  const pair = [['Player', 'P1/P2', '2', '1', 'Gold', '2026-09-16', '', ''], ['Player', 'P1/P2', '2', '2', 'Gold', '2026-09-16', '', '']];
  const read = (rows: string[][]) => readPairRoster({ rows: [headers, ...rows], invalid: {}, types: {} }, people);
  it('keeps both unconfirmed source positions unlinked', () => {
    expect(read(pair)[0]).toMatchObject({ first: 0, second: 0, sourcePairId: 2, division: 'Gold' });
  });
  it('preserves confirmed IDs and source positions even when rows are reversed', () => {
    const rows = pair.map((r, i) => [...r.slice(0, 6), String(people[i].id), people[i].firstName + ' ' + people[i].lastName]);
    expect(read(rows.reverse())[0]).toMatchObject({ first: 7, second: 8 });
  });
  it('rejects duplicate positions, conflicting target identities and incomplete pairs', () => {
    expect(() => read([pair[0], pair[0]])).toThrow();
    expect(() => read([[...pair[0].slice(0, 6), '7', 'Player Two'], pair[1]])).toThrow();
    expect(() => read([pair[1]])).toThrow();
  });
  it('leaves ordinary player import files on the existing path', () => {
    expect(readPairRoster({ rows: [['Name', 'Division']], invalid: {}, types: {} }, people)).toBeNull();
  });
});
