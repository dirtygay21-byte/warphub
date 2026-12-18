import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseList, previewList, suggestFaction } from '../../../client/src/features/roster/engine/textImport';
import { newRoster, newUnit, decodeRoster, encodeRoster } from '../../../client/src/features/roster/engine/roster';
import { makeLookup, computeRoster } from '../../../client/src/features/roster/engine/compute';
import { optionsOf } from '../../../client/src/features/roster/engine/wargear';
import { exportGw } from '../../../client/src/features/roster/engine/export';
import type { FactionData } from '../../../client/src/features/roster/engine/types';

const dir = path.join(import.meta.dirname, '../../../backend/roster-data');
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const army = (name: string): FactionData => JSON.parse(fs.readFileSync(path.join(dir, 'f', name + '.json'), 'utf8'));

test('GW round trip preserves models, attachments, size, warlord and detachment', () => {
  const f = army('AS');
  const r = newRoster(f.id, 'incursion');
  r.name = 'Saints';
  const character = f.datasheets.find(d => d.name === 'Dialogus')!;
  const leader = newUnit(character);
  const squad = newUnit(f.datasheets.find(d => character.leads.includes(d.id))!);
  leader.attachedTo = squad.uid;
  r.units = [leader, squad];
  r.warlordUid = leader.uid;
  r.detachmentIds = [f.detachments[0]!.id];
  const L = makeLookup(f);
  const cr = computeRoster(r, L);
  const text = exportGw(r, L, cr, null);
  const list = parseList(text)!;
  assert.equal(suggestFaction(list, index), f.id);
  const p = previewList(list, f, newRoster(f.id), [], 'ru');
  assert.ok(p.ready, text);
  assert.equal(p.roster.name, 'Saints');
  assert.deepEqual(p.roster.detachmentIds, r.detachmentIds);
  assert.equal(p.roster.battleSize, 'incursion');
  assert.equal(p.cr.points, cr.points);
  assert.equal(p.roster.units.length, 2);
  assert.equal(p.roster.warlordUid, p.roster.units[0]!.uid);
  assert.equal(p.roster.units[0]!.attachedTo, p.roster.units[1]!.uid);
  assert.deepEqual(decodeRoster(encodeRoster(p.roster)).units.map(u => u.size), r.units.map(u => u.size));
});

test('New Recruit metadata, curly apostrophes, enhancement and current prices', () => {
  const list = parseList(`+ FACTION KEYWORD: Xenos - T'au Empire
+ DETACHMENT: Kauyon (Patient Hunter)
+ TOTAL ARMY POINTS: 1,000pts
Char1: 1x Ethereal (1 pts): Warlord, Honour stave
Enhancement: Exemplar of the Kauyon (+15 pts)
10x Strike Team (2 pts): Pulse rifle`)!;
  assert.equal(list.total, 1000);
  assert.equal(suggestFaction(list, index), 'TAU');
  const f = army('TAU');
  const p = previewList(list, f, newRoster(f.id), [], 'en');
  assert.ok(p.ready);
  assert.equal(p.cr.detachments[0]?.name, 'Kauyon');
  assert.equal(p.cr.units[0]?.enhancement?.name, 'Exemplar of the Kauyon');
  assert.equal(p.roster.warlordUid, p.roster.units[0]?.uid);
  assert.equal(p.cr.units[1]?.models, 10);
  assert.ok(p.cr.points > 3);
});

test('ambiguous and missing entries require explicit decisions, never bind by price', () => {
  const f = army('SM');
  const r = newRoster('SM');
  const list = parseList(`Space Marines
OTHER DATASHEETS
Repulsor Executioner (200 Points)
Unidentified (100 Points)`)!;
  const p = previewList(list, f, r, [], 'ru');
  assert.equal(p.ready, false);
  assert.equal(p.rows[0]!.candidates.length, 2);
  const id = p.rows[0]!.candidates[1]!.id;
  const done = previewList(list, f, r, [{ id }, { id: '-' }], 'ru');
  assert.ok(done.ready);
  assert.equal(done.roster.units[0]?.datasheetId, id);
  assert.equal(r.units.length, 0);
  assert.equal(previewList(list, f, r, [{ id: '-' }, { id: '-' }], 'ru').ready, false);
});

test('GW nested bullets count models only, missing size blocks import', () => {
  const f = army('AM');
  const list = parseList(`BATTLELINE
Cadian Shock Troops (120 Points)
• 2x Shock Trooper Sergeant
  ◦ 2x Laspistol
• 18x Shock Trooper
  ◦ 18x Lasgun
Cadian Shock Troops (60 Points)`)!;
  const p = previewList(list, f, newRoster(f.id), [], 'ru');
  assert.equal(p.cr.units[0]?.models, 20);
  assert.equal(p.ready, false);
  assert.ok(previewList(list, f, newRoster(f.id), [{}, { size: '10 models' }], 'ru').ready);
  assert.equal(parseList('garbage'), null);
  assert.equal(parseList('x'.repeat(100001)), null);
});

test('restore only verified weapon swaps from the GW export', () => {
  const f = army('SM');
  const ds = f.datasheets.find(d => d.name === 'Repulsor Executioner' && d.factionKeywords.includes('Black Templars'))!;
  const r = newRoster('SM');
  const unit = newUnit(ds);
  const swap = optionsOf(ds).parsed.find(o => /macro plasma/i.test(o.text))!;
  unit.picks = { [swap.key]: [1] };
  r.units.push(unit);
  const L = makeLookup(f);
  const cr = computeRoster(r, L);
  const list = parseList(exportGw(r, L, cr, null))!;
  const p = previewList(list, f, newRoster('SM'), [{ id: ds.id }], 'en');
  assert.equal(p.rows[0]!.gear, true);
  assert.deepEqual(p.cr.units[0]?.loadout, cr.units[0]?.loadout);
  assert.equal(p.cr.points, cr.points);
  list.entries[0]!.details.push('1x Unknown weapon');
  const partial = previewList(list, f, newRoster('SM'), [{ id: ds.id }], 'en');
  assert.equal(partial.rows[0]!.gear, false);
  assert.equal(partial.roster.units[0]?.picks, null);
});

test('a fragment without a roster header keeps its first unit and repeated copies', () => {
  const list = parseList('Castigator (165 Points)\nCastigator (165 Points)')!;
  const p = previewList(list, army('AS'), newRoster('AS'), [], 'en');
  assert.equal(p.ready, true);
  assert.deepEqual(p.cr.units.map(c => c.copy), [1, 2]);
  assert.equal(p.cr.units[0]?.total, 175);
});
