import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { exactComposition } from '../../../client/src/features/roster/engine/wargear';
import { fixedTargets, profileKey } from '../../../client/src/features/roster/engine/fixedTargets';
import { comparePrices } from '../../../client/src/features/roster/engine/priceComparison';
import { computeRoster, makeLookup, missingLeaderTarget } from '../../../client/src/features/roster/engine/compute';
import { addUnit, newRoster, updateUnit } from '../../../client/src/features/roster/engine/roster';
import type { FactionData } from '../../../client/src/features/roster/engine/types';
// @ts-expect-error untyped fixture
import { beforeMfm17 } from '../scripts/baseline-40k.mjs';

const dir = path.join(import.meta.dirname, '../../../backend/roster-data/f');
const read = (file: string): FactionData => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

test('MFM 1.6 prices match the archived factions', () => {
  const baseline = beforeMfm17();
  assert.ok(baseline);
  for (const file of Object.keys(baseline.files)) {
    const current = read(file);
    const prev = makeLookup(baseline.files[file]);
    const history = current.priceHistory!;
    assert.equal(history.from, '1.6');
    assert.equal(history.to, '1.7');
    for (const ds of current.datasheets) {
      const old = prev.ds.get(ds.id);
      if (!old) {
        assert.equal(ds.costsSince, history.to);
        assert.equal(history.units[ds.id], undefined);
        assert.ok(['whr:blood-angels:blood-angels-chaplain-with-jump-pack', 'whr:space-marines:variant-damned-legionnaires'].includes(ds.id));
        continue;
      }
      const restored = history.units[ds.id] ?? ds;
      assert.deepEqual(restored.costs, old.costs, file + ds.name);
      assert.equal(!!restored.paidDefaults, !!old.paidDefaults, file + ds.name);
      assert.deepEqual(ds.costVariants, old.costVariants);
    }
    for (const e of current.enhancements) assert.equal(history.enhancements[e.id] ?? e.cost, prev.enh.get(e.id)!.cost);
  }
});

function sample(file: string, ...names: string[]) {
  const f = read(file + '.json');
  const r = names.reduce((r, name) => addUnit(r, f.datasheets.find(d => d.name === name)!), newRoster(file));
  return { f, r, calc: (roster = r) => comparePrices(computeRoster(roster, makeLookup(f)), f.priceHistory!) };
}

test('opposite changes stay visible at zero net cost', () => {
  const { calc, r } = sample('AS', 'Castigator', 'Dialogus');
  assert.deepEqual(calc().changed.map(row => row.change?.delta), [10, -10]);
  assert.equal(calc().delta, 0);
  for (const patch of [{ size: 'missing' }, { enhancementId: 'missing' }, { datasheetId: 'missing' }]) {
    assert.equal(calc(updateUnit(r, r.units[0]!.uid, patch)).delta, null);
  }
});

test('copy bands and size are evaluated independently', () => {
  const { calc, r } = sample('AC', ...Array(3).fill('Vertus Praetors'));
  assert.deepEqual(calc().changed.map(row => [row.c.copy, row.change?.before, row.change?.delta]), [[2, 240, -20]]);
  assert.equal(calc(updateUnit(r, r.units[1]!.uid, { size: '3 models' })).changed[0]?.change?.before, 350);
});

test('paid default and enhancement deltas are included once', () => {
  const sm = read('SM.json');
  const tank = sm.datasheets.find(d => d.name === 'Repulsor Executioner' && d.factionKeywords.includes('Black Templars'))!;
  const r = addUnit(newRoster('SM'), tank);
  const comparison = comparePrices(computeRoster(r, makeLookup(sm)), sm.priceHistory!);
  assert.equal(comparison.changed[0]?.change?.extras, 10);
  const dg = read('DG.json');
  const enhancementId = '000010948002';
  const unit = dg.datasheets.find(d => d.enhancements.includes(enhancementId))!;
  const army = addUnit(newRoster('DG'), unit);
  const cr = computeRoster(updateUnit(army, army.units[0]!.uid, { enhancementId }), makeLookup(dg));
  assert.equal(comparePrices(cr, dg.priceHistory!).changed[0]?.change?.upgrade, 10);
});

test('leader hints depend on bodyguard keywords', () => {
  const dg = read('DG.json');
  for (const id of ['000010139004', '000010139005']) {
    assert.equal(missingLeaderTarget(id), 'Poxwalkers');
    assert.equal(missingLeaderTarget(id, dg.datasheets.find(d => d.name === 'Plague Marines')), 'Poxwalkers');
    assert.equal(missingLeaderTarget(id, dg.datasheets.find(d => d.name === 'Poxwalkers')), null);
  }
  assert.equal(missingLeaderTarget('000010205004', read('TS.json').datasheets.find(d => d.name === 'Rubric Marines')), null);
});

test('fixed targets use model wounds, card cap and partial data', () => {
  const deck = JSON.parse(fs.readFileSync(path.join(dir, '../missions.json'), 'utf8'));
  const { f, r } = sample('AS', 'Dialogus', 'Rogue Trader Entourage', ...Array(6).fill('Castigator'));
  const cr = computeRoster(r, makeLookup(f));
  const cards = fixedTargets(cr, deck);
  const assassinate = cards.find(c => c.card.id === 'assassination')!;
  assert.equal(assassinate.targets[0]?.points, 3);
  assert.equal(assassinate.targets[1]?.points, null);
  const vehicles = cards.find(c => c.card.id === 'bring-it-down')!;
  assert.equal(vehicles.raw, 24);
  assert.equal(vehicles.total, 20);
  assert.deepEqual(fixedTargets(cr, { ...deck, source: { ...deck.source, version: 'unknown' } }), []);
  const dg = sample('DG', 'Poxwalkers');
  const large = updateUnit(dg.r, dg.r.units[0]!.uid, { size: '20 models' });
  assert.equal(fixedTargets(computeRoster(large, makeLookup(dg.f)), deck).find(c => c.card.id === 'a-grievous-blow')?.total, 4);
});

test('mixed profiles: count only eligible wounds, require explicit CHARACTER allocation', () => {
  const deck = JSON.parse(fs.readFileSync(path.join(dir, '../missions.json'), 'utf8'));
  const { f, r } = sample('NEC', 'The Silent King');
  const cr = computeRoster(r, makeLookup(f));
  const c = cr.units[0]!;
  const cards = fixedTargets(cr, deck);
  assert.equal(cards.find(x => x.card.id === 'bring-it-down')!.raw, 4);
  assert.equal(cards.find(x => x.card.id === 'assassination')!.targets[0]!.points, null);
  const manual = { [profileKey(c, 'SZAREKH')]: 1, [profileKey(c, 'TRIARCHAL MENHIR')]: 0 };
  assert.equal(fixedTargets(cr, deck, manual).find(x => x.card.id === 'assassination')!.raw, 4);
  const cadian = read('AM.json').datasheets.find(d => d.name === 'Cadian Shock Troops')!;
  assert.deepEqual(exactComposition(cadian, 20).map(g => g.count), [2, 18]);
  assert.deepEqual(exactComposition(cadian, 10).map(g => g.count), [1, 9]);
  assert.deepEqual(exactComposition({ ...cadian, composition: ['1 A and 9 B', 'OR', '2 A and 8 B'] }, 10), []);
});

test('New chapter and codex sheets keep their own leaders, equipment, price tiers and unknown previous cost', () => {
  const f = read('SM.json');
  const L = makeLookup(f);
  const chaplain = L.ds.get('whr:blood-angels:blood-angels-chaplain-with-jump-pack')!;
  const regular = L.ds.get('000000112')!;
  assert.ok(chaplain.factionKeywords.includes('Blood Angels'));
  assert.deepEqual(chaplain.leads.map(id => L.ds.get(id)!.name).sort(), [
    'Assault Intercessors with Jump Packs', 'Death Company Marines with Jump Packs', 'Vanguard Veteran Squad with Jump Packs',
  ]);
  assert.ok(regular.leads.some(id => L.ds.get(id)?.name === 'Talonstrike Kill Team'));
  const legion = L.ds.get('whr:space-marines:variant-damned-legionnaires')!;
  assert.equal(legion.group, 'own');
  assert.equal(legion.legends, false);
  assert.deepEqual(legion.enhancements, []);
  assert.equal(L.ds.get('000002761')!.legends, true);
  const cr = computeRoster([chaplain, legion, legion].reduce((r, d) => addUnit(r, d), newRoster('SM')), L);
  assert.deepEqual(cr.units.map(c => c.total), [75, 165, 180]);
  assert.equal(cr.units[0]!.loadout['Inferno Pistol'], 1);
  assert.equal(cr.units[1]!.loadout['Boltgun'], 9);
  const result = comparePrices(cr, f.priceHistory!);
  assert.equal(result.unknown.length, 3);
  assert.equal(result.delta, null);
});
