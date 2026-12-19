import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeRoster, makeLookup, sizePreview } from '../../../client/src/features/roster/engine/compute';
import { decodeRoster, duplicateUnit, encodeRoster, newRoster, newUnit, updateUnit } from '../../../client/src/features/roster/engine/roster';
import { compositionEditor, exactComposition, modelGroups, optionsOf } from '../../../client/src/features/roster/engine/wargear';
// @ts-expect-error data import helpers have no declarations
import { linkedSizes } from '../scripts/whrules-linked-sizes.mjs';
// @ts-expect-error data import helpers have no declarations
import { loadRoster } from '../scripts/whrules-wargear.mjs';
import { playableBands } from '../../../client/src/features/roster/engine/sizes';
import { comparePrices } from '../../../client/src/features/roster/engine/priceComparison';
import { migrateRoster } from '../../../client/src/features/roster/engine/migrate';
import { exportGw } from '../../../client/src/features/roster/engine/export';
import { parseList, previewList } from '../../../client/src/features/roster/engine/textImport';
import { unitModels } from '../../../client/src/features/roster/testarmy/models';
import type { FactionData } from '../../../client/src/features/roster/engine/types';

const dir = path.join(import.meta.dirname, '../../../backend/roster-data/f');
function build(faction: string, name: string, n: number, counts?: number[]) {
  const f: FactionData = JSON.parse(fs.readFileSync(path.join(dir, faction + '.json'), 'utf8'));
  const ds = f.datasheets.find(d => d.name === name)!;
  const u = newUnit(ds);
  u.size = n + ' models';
  if (counts) u.modelCounts = Object.fromEntries(modelGroups(ds, n).map((g, i) => [g.name, counts[i]!]));
  const r = newRoster(f.id);
  r.units = [u];
  const L = makeLookup(f);
  const cr = computeRoster(r, L);
  return { f, ds, u, r, L, cr, c: cr.units[0]! };
}

test('Atalan Jackals: 9 models allow just one Wolfquad, two require eight Jackals', () => {
  for (const [n, quads] of [[5, 1], [9, 1], [10, 2]] as const) {
    const { ds, c, r, L, cr } = build('GC', 'Atalan Jackals', n);
    assert.deepEqual(exactComposition(ds, n).map(g => g.count), [n - quads, quads]);
    assert.equal(compositionEditor(ds, n), null);
    assert.equal(c.loadout['Heavy stubber'], quads);
    assert.equal(c.loadout['Atalan small arms'], n);
    const option = optionsOf(ds).parsed.find(o => /Wolfquads/i.test(o.text))!;
    assert.equal(c.loadoutInfo.limits[option.key], quads);
    assert.ok(exportGw(r, L, cr, null).includes(quads + 'x Atalan Wolfquads'));
  }
});

test('Proteus: one allocation drives default weapons, limits, Test Army and export in native and allied sheets', () => {
  for (const faction of ['AoI', 'SM']) {
    const { ds, c, r, L, cr, u } = build(faction, 'Proteus Kill Team', 10, [6, 2, 2, 0]);
    assert.equal(c.loadout['Boltgun'], 6);
    assert.equal(c.loadout['Jump Pack'], 2);
    assert.equal(c.loadout['Twin boltgun'], 2);
    assert.equal(c.loadout['Close combat weapon'], 10);
    const term = optionsOf(ds).parsed.find(o => o.group === 'Kill Team Terminators')!;
    assert.equal(c.loadoutInfo.limits[term.key], 0);
    assert.equal(unitModels(ds, 10, u.modelCounts).filter(m => /biker/i.test(m.profile)).length, 2);
    const text = exportGw(r, L, cr, null);
    assert.ok(text.includes('6x Kill Team Veterans, 2x Kill Team Veterans with Jump Packs, 2x Kill Team Bikers'));
    assert.deepEqual(decodeRoster(encodeRoster(r)).units[0]?.modelCounts, u.modelCounts);
    const other = duplicateUnit(r, u.uid);
    assert.deepEqual(other.units[1]?.modelCounts, u.modelCounts);
    assert.notEqual(other.units[1]?.modelCounts, u.modelCounts);
    const smaller = updateUnit(r, u.uid, { size: '5 models' });
    assert.equal(smaller.units[0]?.modelCounts, undefined);
    assert.equal(sizePreview(c, c.band!.options[0]!).total, computeRoster(smaller, L).points);
  }
});

test('Victrix: only the confirmed Ancient carries the paid banner, legacy counter remains usable', () => {
  const plain = build('SM', 'Victrix Honour Guard', 3, [0, 0, 3]);
  const ancient = build('SM', 'Victrix Honour Guard', 3, [1, 0, 2]);
  assert.equal(ancient.c.extras, 15);
  assert.equal(plain.c.extras, 0);
  assert.equal(plain.c.loadout['Banner of Macragge'], undefined);
  const old = updateUnit(plain.r, plain.u.uid, { modelCounts: undefined, wargear: { 'Banner of Macragge': 1 } });
  assert.equal(computeRoster(old, plain.L).points, ancient.cr.points);
  const confirmed = updateUnit(old, plain.u.uid, { modelCounts: ancient.u.modelCounts });
  assert.equal(computeRoster(confirmed, plain.L).points, ancient.cr.points);
});

test('zero optional specialists do not displace Corsairs or contribute equipment', () => {
  const { c } = build('AE', 'Corsair Voidscarred', 10, [1, 9, 0, 0, 0]);
  assert.equal(c.loadout['Power sword'], 10);
  assert.equal(c.loadout['Witch staff'], undefined);
  assert.equal(c.loadout['Channeller Stones'], undefined);
});

test('GW and New Recruit use the same validated counts, including omitted zero groups', () => {
  for (const counts of [[6, 2, 2, 0], [10, 0, 0, 0]]) {
    const { f, u, r, L, cr, c } = build('AoI', 'Proteus Kill Team', 10, counts);
    const list = parseList(exportGw(r, L, cr, null))!;
    const p = previewList(list, f, newRoster(f.id), [], 'ru');
    assert.deepEqual(p.roster.units[0]!.modelCounts, u.modelCounts);
    assert.deepEqual(p.cr.units[0]!.loadout, c.loadout);
    assert.equal(p.rows[0]!.gear, true);
  }
  const { f, u } = build('AoI', 'Proteus Kill Team', 10, [8, 0, 2, 0]);
  const list = parseList('10x Proteus Kill Team (320 pts)\n• 8x Kill Team Veteran: Boltgun, Close combat weapon\n• 2x Kill Team Biker: Twin boltgun')!;
  assert.deepEqual(previewList(list, f, newRoster(f.id), [], 'en').roster.units[0]!.modelCounts, u.modelCounts);
  list.entries[0]!.details = ['6x Kill Team Veteran', '4x Kill Team Biker'];
  assert.equal(previewList(list, f, newRoster(f.id), [], 'en').roster.units[0]!.modelCounts, undefined);
});

test('invalid saved counts are flagged and never exported as a confirmed composition', () => {
  for (const counts of [[8, 0, 3, 0], [6, 0, 4, 0], [8, 0.5, 1.5, 0]]) {
    const { c, u, ds } = build('AoI', 'Proteus Kill Team', 10, counts);
    assert.ok(c.loadoutInfo.problems.length > 0);
    assert.deepEqual(exactComposition(ds, 10, u.modelCounts), []);
  }
});

test('every selectable allocation in the current armies survives a GW text round trip', () => {
  let checked = 0;
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
    const f: FactionData = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const L = makeLookup(f);
    for (const ds of f.datasheets.filter(d => d.group === 'own')) {
      for (const option of playableBands(ds)[0]?.options ?? []) {
        const editor = compositionEditor(ds, option.models);
        if (!editor) continue;
        const groups = editor.groups;
        const counts: Record<string, number> = {};
        const verify = (index: number, left: number) => {
          const g = groups[index];
          if (g) {
            for (let n = g.min; n <= Math.min(left, g.max); n++) {
              counts[g.name] = n;
              verify(index + 1, left - n);
            }
            return;
          }
          if (left !== 0) return;
          const roster = newRoster(f.id);
          roster.units.push({ ...newUnit(ds), size: option.label, modelCounts: { ...counts } });
          const cr = computeRoster(roster, L);
          const list = parseList(exportGw(roster, L, cr, null))!;
          const result = previewList(list, f, newRoster(f.id), [{ id: ds.id }], 'en');
          assert.deepEqual(result.roster.units[0]?.modelCounts, counts, ds.name);
          assert.deepEqual(result.cr.units[0]?.loadout, cr.units[0]!.loadout, ds.name);
          assert.equal(result.cr.points, cr.points, ds.name);
          checked++;
        };
        verify(0, option.models);
      }
    }
  }
  assert.ok(checked > 0);
});

test('Linked prices apply to the model mix in both editions, import and size previews', () => {
  const { ds, r, L, c } = build('AE', 'Shadow Spectres', 5);
  assert.equal(newUnit(ds).size, '5 models');
  assert.deepEqual(c.band!.options.map(o => o.models), [5, 6, 7, 8, 9, 10, 11]);
  const old = { ...r, units: [{ ...r.units[0]!, size: '1 model' }] };
  const migrated = migrateRoster(old, L).roster.units[0]!;
  assert.equal(migrated.size, '5 models');
  assert.equal(migrated.migration?.dropped?.size, '1 model');
  for (const n of [5, 6, 7, 8, 9, 10]) {
    for (const extra of [0, 1]) {
      const models = n + extra;
      const { c, cr, f } = build('AE', 'Shadow Spectres', models, models > 5 && models < 11 ? [extra, n] : undefined);
      const points = (n === 5 ? 115 : 230) + 30 * extra;
      assert.equal(cr.points, points);
      assert.equal(c.loadout['Prism rifle'], models);
      assert.equal(sizePreview(c, c.band!.options.find(o => o.models === models)!).total, points);
      assert.equal(comparePrices(cr, f.priceHistory!).delta, 0);
    }
  }
});

test('Linked prices agree with both archived roster builders and reject incomplete or incompatible rows', () => {
  const { ds } = build('AE', 'Shadow Spectres', 5);
  for (const version of [995, 1008]) {
    const source = loadRoster('whrules-' + version + '-roster.json');
    const unit = source.factions.aeldari.units.find((d: { id: string }) => d.id === 'shadow-spectres');
    assert.deepEqual(linkedSizes(ds, unit), ds.linkedSizes);
    assert.throws(() => linkedSizes(ds, { ...unit, sizes: unit.sizes.slice(1) }), /Несовместимый/);
    unit.sizes[0].pts++;
    assert.throws(() => linkedSizes(ds, unit), /Несовместимый/);
  }
});
