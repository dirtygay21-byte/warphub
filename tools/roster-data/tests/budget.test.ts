import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { byBudget, pointsLeft } from '../../../client/src/features/roster/engine/budget';
import { pickerQuote } from '../../../client/src/features/roster/engine/pickerBudget';
import { computeRoster, makeLookup } from '../../../client/src/features/roster/engine/compute';
import { newRoster, addUnit, removeUnit, updateUnit } from '../../../client/src/features/roster/engine/roster';
import type { FactionData } from '../../../client/src/features/roster/engine/types';
import { additionPrice, makeAosLookup, pointsOf, pointsFit } from '../../../client/src/features/roster/aos/engine';
import { newAosRoster, addRegiment, addAuxiliary } from '../../../client/src/features/roster/aos/roster';
import { addBlockReason, newWarcryRoster, addFighter, warcryPoints } from '../../../client/src/features/roster/warcry/roster';
import type { WarcryFaction } from '../../../client/src/features/roster/warcry/types';

const data = (id: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../../backend/roster-data', id + '.json'), 'utf8'));

test('950/1000 — точное совпадение, остальные по убыванию, превышения по возрастанию', () => {
  const values = [60, 45, 50, 30, 55];
  assert.deepEqual(
    byBudget(values, pointsLeft(1000, 950)!, (price) => ({ price })),
    [50, 45, 30, 55, 60],
  );
  assert.deepEqual(values, [60, 45, 50, 30, 55]);
});

test('без лимита, ноль, превышение, запреты, равная и неизвестная цена', () => {
  assert.equal(pointsLeft(0, 0), null);
  assert.equal(pointsLeft(Infinity, 100), null);
  const items = [null, 50, 20, 0, 20, NaN, 5].map((price, id) => ({ price, id, blocked: id === 6 }));
  for (const spent of [1000, 1010]) {
    const left = pointsLeft(1000, spent);
    assert.equal(left, 1000 - spent);
    assert.deepEqual(
      byBudget(items, left!, (x) => x).map((x) => x.id),
      [3, 2, 4, 1, 6, 0, 5],
    );
  }
});

test('40K — размер, стандартное снаряжение и следующая копия совпадают с добавлением', () => {
  const f: FactionData = data('f/GC'),
    L = makeLookup(f);
  const ds = f.datasheets.find((d) => d.name === 'Achilles Ridgerunners')!;
  let r = newRoster(f.id, 'strike');
  for (let i = 0; i < 3; i++) {
    const cr = computeRoster(r, L);
    const small = pickerQuote(ds, i, r, cr, L, false);
    const large = pickerQuote(ds, i, r, cr, L, true);
    assert.equal(small.price, ds.costs[i === 2 ? 1 : 0].options[0].cost + 10);
    assert.equal(large.price, ds.costs[i === 2 ? 1 : 0].options[1].cost + 20);
    assert.equal(large.option?.models, 2);
    assert.equal(large.blocked, false);
    assert.equal(r.units.length, i);
    r = addUnit(r, ds, true, large.option?.label);
    assert.equal(computeRoster(r, L).points - cr.points, large.price);
  }
  assert.ok(pickerQuote(ds, 3, r, computeRoster(r, L), L, true).blocked);
});

test('40K — пересчёт после добавления, улучшения, смены лимита и удаления', () => {
  const f: FactionData = data('f/NEC'),
    L = makeLookup(f);
  const ds = f.datasheets.find((d) => d.name === 'Necron Warriors')!;
  const filler = f.datasheets.find((d) => d.name === 'Overlord')!;
  const enh = f.enhancements.find((e) => e.cost > 0)!;
  const big = ds.costs[0].options[1].cost;
  filler.costs[0].options[0].cost = 1000 - big;
  let r = addUnit(newRoster(f.id, 'incursion'), filler);
  const models = () => pickerQuote(ds, 0, r, computeRoster(r, L), L, true).option?.models;
  assert.equal(models(), 20);
  r = updateUnit(r, r.units[0].uid, { enhancementId: enh.id });
  assert.equal(models(), 10);
  r = { ...r, battleSize: 'strike' };
  assert.equal(models(), 20);
  r = removeUnit({ ...r, battleSize: 'incursion' }, r.units[0].uid);
  assert.equal(models(), 20);
});

test('40K — нет цены у Sir Hekhtur', () => {
  const f: FactionData = data('f/QI'),
    L = makeLookup(f),
    r = newRoster(f.id);
  assert.equal(pickerQuote(f.datasheets.find((d) => d.name === 'Sir Hekhtur')!, 0, r, computeRoster(r, L), L, true).price, null);
});

test('AoS — обязательный состав и доплата за каждое последующее добавление вне полка', () => {
  const L = makeAosLookup(data('aos/f/SE'));
  const leader = L.faction.warscrolls.find((w) => w.name === 'Neave Blacktalon')!;
  const unit = L.faction.warscrolls.find((w) => w.name === 'Liberators')!;
  let r = newAosRoster('SE', 1000);
  const companion = L.ws.get(leader.options.find((o) => o.required)!.ids[0])!;
  companion.cost = 15;
  const reg = addRegiment(r, leader, L);
  assert.ok(reg.ok);
  assert.equal(additionPrice(leader, 'leader', r, L), pointsOf(reg.roster, L).total);
  companion.cost = null;
  assert.equal(additionPrice(leader, 'leader', r, L), null);
  assert.equal(addRegiment(r, leader, L).ok, false);
  for (const extra of [0, 20, 40]) {
    const next = addAuxiliary(r, unit, L);
    assert.ok(next.ok);
    const delta = pointsOf(next.roster, L).total - pointsOf(r, L).total;
    assert.equal(delta, unit.cost! + extra);
    assert.equal(additionPrice(unit, 'aux', r, L), delta);
    assert.equal(additionPrice(unit, 'regiment', r, L), unit.cost);
    r = next.roster;
  }
  const fit = pointsFit(1000, r, L);
  assert.ok(!fit.ok && fit.overBudget);
});

test('Warcry — Skaven 930/1000, точный остаток и разные причины запрета', () => {
  const sk: WarcryFaction = data('warcry/f/skaven'),
    map = new Map([[sk.id, sk]]);
  const get = (name: string) => sk.fighters.find((f) => f.name === name)!;
  let r = newWarcryRoster(sk, null);
  for (const name of [
    'Slynk Skittershank',
    'Snyp Padpaw',
    'Kreep Kinwhisper',
    'Skulck',
    "Krowch't",
    'Grey Seer',
    'Clawlord on Gnaw-Beast',
    'Clanrat with Rusty Spear',
  ])
    r = addFighter(r, sk.id, get(name), 'warband');
  assert.equal(warcryPoints(r, map), 930);
  assert.equal(addBlockReason(r, map, sk.id, get('Clanrat with Rusty Blade'), 'warband'), null);
  assert.match(addBlockReason(r, map, sk.id, get('Night Runner'), 'warband')!, /1005/);
  assert.equal(addBlockReason(r, map, sk.id, get('Night Runner'), 'warband', true), null);
  assert.ok(addBlockReason(r, map, sk.id, get('Slynk Skittershank'), 'warband', true));
});
