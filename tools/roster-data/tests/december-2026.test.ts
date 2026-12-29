import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeWarcryRoster } from '../../../client/src/features/roster/warcry/roster';
import { ktTeamTotal } from '../../../client/src/features/roster/kt/roster';

const read = (file: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../../backend/roster-data', file + '.json'), 'utf8'));

test('Warcry: old faction ids resolve in both the roster and fighter references', () => {
  for (const [from, to] of [
    ['maggotkin-of-nurgle-daemons', 'maggotkin-of-nurgle'],
    ['maggotkin-of-nurgle-rotbringers', 'maggotkin-of-nurgle'],
    ['fyreslayers', 'khazalite-holds'],
  ]) {
    const roster = sanitizeWarcryRoster({ system: 'warcry', factionId: from,
      fighters: [{ uid: 'old', factionId: from, fighterId: 'old12345', group: 'hammer' }] });
    assert.equal(roster?.factionId, to);
    assert.equal(roster?.fighters[0].factionId, to);
    assert.equal(roster?.fighters[0].fighterId, 'old12345');
    assert.equal(read('warcry/f/' + to).id, to);
  }
});

test('Kill Team: new teams have complete selection counts and firefight ploys', () => {
  for (const [id, size] of Object.entries({ 'AEL-EXO': 5, 'IMP-LOTD': 8, 'ORK-NOB': 8 })) {
    const team = read('kt/t/' + id);
    assert.equal(ktTeamTotal(team), size);
    assert.ok(team.ploys.some((p: { type: string }) => p.type === 'firefight'));
  }
});

test('AoS: December points on warscrolls, formations and mercenaries', () => {
  const cities = read('aos/f/CoS');
  const dok = read('aos/f/DoK');
  assert.equal(cities.warscrolls.find((x: { name: string }) => x.name === 'Ironweld Great Cannon').cost, 130);
  assert.equal(dok.formations.find((x: { name: string }) => x.name === 'Fervent Ritualists').points, 0);
  assert.equal(cities.rors.find((x: { name: string }) => x.name === 'Bundo Whalebiter').cost, 350);
});
