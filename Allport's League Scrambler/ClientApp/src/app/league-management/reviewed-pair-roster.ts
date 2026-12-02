import { ImportGrid } from './player-import';

export interface ReviewedPair {
  sourcePairId: number;
  name: string;
  division: string;
  seasonStart: string;
  first: number;
  second: number;
  firstName: string;
  secondName: string;
}

export function readPairRoster(grid: ImportGrid, players: { id: number; firstName: string; lastName: string }[]): ReviewedPair[] | null {
  const headers = grid.rows[0] || [];
  if (!headers.includes('SourcePairId')) return null;
  const required = ['SourcePairId', 'Pair', 'Division', 'Position', 'SeasonStart', 'ConfirmedPlayerId', 'ConfirmedFullName'];
  if (required.some(name => headers.filter(value => value === name).length !== 1) || Object.keys(grid.invalid).length)
    throw Error('Check the source pair columns and invalid cells before importing.');
  const pairs = new Map<number, ReviewedPair>();
  const positions = new Set<string>();
  for (const cells of grid.rows.slice(1).filter(row => row.some(Boolean))) {
    const cell = (name: string) => String(cells[headers.indexOf(name)] ?? '').trim();
    const sourcePairId = Number(cell('SourcePairId')), position = Number(cell('Position'));
    const name = cell('Pair'), division = cell('Division'), seasonStart = cell('SeasonStart');
    const key = sourcePairId + '/' + position;
    if (!Number.isSafeInteger(sourcePairId) || sourcePairId < 1 || ![1, 2].includes(position) || positions.has(key) || !name)
      throw Error('Each source pair requires two distinct roster positions.');
    positions.add(key);
    const pair = pairs.get(sourcePairId) ?? { sourcePairId, name, division, seasonStart, first: 0, second: 0, firstName: '', secondName: '' };
    if (name !== pair.name || division !== pair.division || seasonStart !== pair.seasonStart)
      throw Error('The season, division and pair name must agree on both rows.');
    const id = Number(cell('ConfirmedPlayerId')), fullName = cell('ConfirmedFullName');
    if (id || fullName || cell('ConfirmedPlayerId')) {
      const player = players.find(p => p.id === id);
      if (!player || fullName !== (player.firstName + ' ' + player.lastName).trim())
        throw Error('The confirmed player ID and full name must agree with an existing identity in this database.');
      if (position === 1) { pair.first = id; pair.firstName = fullName; }
      else { pair.second = id; pair.secondName = fullName; }
    }
    pairs.set(sourcePairId, pair);
  }
  if (!pairs.size || positions.size !== pairs.size * 2) throw Error('A source pair is missing a roster position.');
  return [...pairs.values()];
}
