import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canAttach, computeRoster, makeLookup, type ComputedRoster } from '../../../client/src/features/roster/engine/compute';
import { decodeRoster, encodeRoster, newRoster, newUnit, removeUnit, updateUnit } from '../../../client/src/features/roster/engine/roster';
import { roleOf } from '../../../client/src/features/roster/engine/group';
import { exportCompact } from '../../../client/src/features/roster/engine/export';
import { activeEnhancement, cardEffects, modelDefence, forProfile } from '../../../client/src/features/roster/engine/cardEffects';
import type { FactionData, Roster } from '../../../client/src/features/roster/engine/types';

const cache = new Map<string, FactionData>();
function fixture(id: string, names: string[], dets: string[] = []) {
  if (!cache.has(id)) cache.set(id, JSON.parse(readFileSync(join(import.meta.dirname, '../../../backend/roster-data/f', id + '.json'), 'utf8')));
  const f = cache.get(id)!;
  const L = makeLookup(f);
  const r = newRoster(id, 'incursion');
  const norm = (s: string) => s.toLowerCase().replace(/’/g, "'");
  r.detachmentIds = dets.map((n) => f.detachments.find((d) => d.name === n)!.id);
  r.units = names.map((n) => {
    const d = f.datasheets.find((d) => norm(d.name) === norm(n) && d.group === 'own' && !d.outdated);
    assert.ok(d, n);
    return newUnit(d);
  });
  for (const u of r.units.slice(1)) u.attachedTo = r.units[0].uid;
  r.warlordUid = r.units.find((u) => L.ds.get(u.datasheetId)?.character)?.uid ?? null;
  const run = (roster: Roster = r) => computeRoster(roster, L);
  r.forceDisposition = run().dispositions[0] ?? null;
  return { r, run, f, L };
}
const issues = (cr: ComputedRoster) => cr.issues.filter((i) => i.level === 'error').map((i) => i.code);
const reload = (r: Roster) => decodeRoster(encodeRoster(r));
const blade = ['Blade of Ultramar'];
const victrix = ['Victrix Honour Guard', 'Cato Sicarius', 'Marneus Calgar'];
const gravis = ['Aggressor Squad', 'Apothecary Biologis', 'Captain in Gravis Armour'];
const veteran = '000010633005';
const grants = (cr: ComputedRoster, i = 0) => cardEffects(cr.units[i], cr);
const ranged = { type: 'Ranged', keywords: '' } as const;

test('Cato changes role army-wide, retains Character and the original bodyguard list', () => {
  const { r, run, L } = fixture('SM', victrix, blade);
  const cr = run(reload(r));
  assert.deepEqual(issues(cr), []);
  const cato = cr.units[1];
  assert.equal(roleOf(cato), 'Support');
  assert.ok(cato.ds?.character);
  assert.ok(cato.ds?.abilities.some((a) => a.name === 'Support'));
  assert.ok(!cato.ds?.abilities.some((a) => a.name === 'Leader'));
  assert.deepEqual(cato.ds?.leads, ['000004185']);
  assert.equal(L.ds.get(cato.unit.datasheetId)?.support, false);
  const elsewhere = updateUnit(r, r.units[2].uid, { attachedTo: null });
  assert.equal(roleOf(run(elsewhere).units[1]), 'Support');
  assert.ok(issues(run(updateUnit(r, r.units[1].uid, { attachedTo: null }))).includes('support'));
  const without = run(removeUnit(r, r.units[2].uid));
  assert.equal(roleOf(without.units[1]), 'Leader');
  assert.ok(without.units[1].ds?.abilities.some((a) => a.name === 'Leader'));
  assert.ok(issues(fixture('SM', [...victrix, 'Kaius Konorius'], blade).run()).includes('attach-support'));
  assert.ok(issues(fixture('SM', ['Aggressor Squad', ...victrix.slice(1)], blade).run()).includes('attach-pair'));
});

test('Kroot Carnivores accept two distinct leaders only at 20 models', () => {
  for (const size of [10, 20])
    for (const second of ['Kroot Trail Shaper', 'Kroot War Shaper']) {
      const { r, run, L } = fixture('TAU', ['Kroot Carnivores', 'Kroot War Shaper', second], ['Kroot Hunting Pack']);
      const b = r.units[0];
      b.size = L.ds.get(b.datasheetId)!.costs[0].options.find((o) => o.models === size)!.label;
      assert.equal(issues(run(reload(r))).includes('attach-leader'), size === 10 || second === 'Kroot War Shaper');
      r.units.push({ ...r.units[1], uid: 'third' });
      assert.ok(issues(run()).includes('attach-leader'));
    }
});

test('MFM 1.7 bodyguard additions are visible in both directions of lookup and preserve Legends', () => {
  for (const [id, n, target] of [
    ['SM', 'Vulkan He’stan', 'Sternguard Veteran Squad'],
    ['SM', 'Kaius Konorius', 'Vanguard Veteran Squad'],
    ...['Big Mek', 'Big Mek with Shokk Attack Gun', 'Mek', 'Painboy'].map((n) => ['ORK', n, 'Lootas']),
    ['ORK', 'Painboy', 'Burna Boyz'],
  ]) {
    const { f, run } = fixture(id, [target, n]);
    const cr = run(),
      [b, u] = cr.units;
    assert.ok(!issues(cr).some((c) => c.startsWith('attach-')), n);
    assert.ok(canAttach(u.ds!, b.ds!));
    assert.ok(u.ds!.leads.includes(b.ds!.id));
    assert.equal(b.ds!.legends, f.datasheets.find((d) => d.id === b.ds!.id)!.legends);
    if (b.ds!.legends) assert.ok(cr.issues.some((i) => i.code === 'legends'));
  }
});

test('WH1 rejects an ineligible enhancement without deleting it or changing valid imports', () => {
  const { r, run, L } = fixture('NEC', ['Canoptek Doomstalker', 'Overlord']);
  const e = L.enh.get('000008372003')!;
  r.units[1].attachedTo = null;
  r.detachmentIds = [e.detachment];
  for (const i of [0, 1]) {
    const copy = reload(updateUnit(r, r.units[i].uid, { enhancementId: e.id }));
    const cr = run(copy);
    assert.equal(issues(cr).includes('enh-elig'), i === 0);
    assert.equal(cr.units[i].enhancement?.id, e.id);
    assert.equal(activeEnhancement(cr.units[i], cr)?.id, i === 0 ? undefined : e.id);
  }
});

test('Biologis and Aggressors grant conditional effects both ways, Veteran is ranged only', () => {
  const { r, run } = fixture('SM', gravis, blade);
  const base = run();
  const before = JSON.stringify(base.units[0].ds!.weapons);
  r.units[1].enhancementId = veteran;
  const cr = run(reload(r));
  assert.deepEqual(issues(cr), []);
  assert.equal(cr.points - base.points, 20);
  for (const i of [0, 1, 2]) {
    const fx = grants(cr, i);
    assert.deepEqual(
      fx.map((e) => [e.label, e.condition, e.sources[0].owner.ds!.name]),
      [
        ['+1 S', '≤ 9″', gravis[0]],
        ['LETHAL HITS', 'non-VEHICLE', gravis[1]],
        ['SUSTAINED HITS 1', undefined, gravis[1]],
      ],
    );
    assert.equal(forProfile(fx, ranged).length, 3);
    assert.equal(forProfile(fx, { type: 'Melee', keywords: '' }).length, 2);
    assert.deepEqual(
      forProfile(fx, { ...ranged, keywords: 'torrent, twin-linked' }).map((e) => e.label),
      ['+1 S'],
    );
    assert.equal(forProfile(fx, { ...ranged, keywords: 'sustained hits 1, lethal hits' }).length, 1);
  }
  assert.equal(grants(base).length, 2);
  assert.equal(grants(run(removeUnit(r, r.units[1].uid))).length, 1);
  assert.equal(grants(run(updateUnit(r, r.units[1].uid, { attachedTo: null }))).length, 1);
  assert.equal(JSON.stringify(cr.units[0].ds!.weapons), before);
});

test('invalid combinations never pass their effects to another model', () => {
  const { r, run } = fixture('SM', gravis, ['Gravis Linebreaker Force', 'Assault Brethren']);
  r.units[1].enhancementId = veteran;
  assert.ok(issues(run()).includes('enh-det'));
  assert.ok(!grants(run()).some((e) => e.label === 'SUSTAINED HITS 1'));
  const bad = fixture('SM', [...gravis, 'Apothecary Biologis'], blade);
  assert.ok(issues(bad.run()).includes('attach-support'));
  assert.deepEqual(
    grants(bad.run()).map((e) => e.label),
    ['+1 S'],
  );
  assert.deepEqual(grants(bad.run(), 1), []);
});

test('duplicate rules keep both sources on a single label, model-only and timed rules do not spread', () => {
  const cr = fixture('SM', gravis, blade).run();
  const captain = cr.units[2],
    a = cr.units[1].ds!.abilities.find((a) => a.name === 'Vivispectral Analysis Targeting')!;
  captain.ds = {
    ...captain.ds!,
    abilities: [
      ...captain.ds!.abilities,
      { ...a, name: 'Second source' },
      { ...a, text: 'This model’s attacks have [PRECISION].' },
      { ...a, text: 'Until the end of the phase, this unit’s attacks have [PRECISION].' },
    ],
  };
  const fx = forProfile(grants(cr), ranged);
  assert.equal(fx.length, 2);
  assert.equal(fx.find((e) => e.label === 'LETHAL HITS')?.sources.length, 2);
});

test('duplicate enhancement is inactive until its second copy is removed', () => {
  const { r, run } = fixture('SM', gravis, blade);
  r.units[1].enhancementId = r.units[2].enhancementId = veteran;
  const invalid = run();
  assert.ok(issues(invalid).includes('enh-dup'));
  assert.ok(!grants(invalid).some((e) => e.label === 'SUSTAINED HITS 1'));
  const fixed = run(updateUnit(r, r.units[2].uid, { enhancementId: null }));
  assert.equal(grants(fixed).filter((e) => e.label === 'SUSTAINED HITS 1').length, 1);
});

test('War-form Mantles applies only to the Tech-Priest in a mixed unit', () => {
  const { r, run } = fixture('AdM', ['Servitor Battleclade'], ['Lords of the Forge']);
  const cr = run();
  const result = modelDefence(cr.units[0]!, cr);
  assert.deepEqual(result.map((m) => m.inv), ['4', '6', '6']);
  assert.deepEqual(result.filter((m) => m.defenceSource).map((m) => m.name), ['Servitor Underseer']);
  const plain = run({ ...r, detachmentIds: [] });
  assert.deepEqual(modelDefence(plain.units[0]!, plain).map((m) => m.inv), ['6', '6', '6']);
});

test('Freeblade Company combines Knights of Legend with Sanctuary, respecting a better save', () => {
  const { r, run, L } = fixture('QI', ['Knight Castellan'], ['Freeblade Company']);
  r.units[0]!.enhancementId = '000010755005';
  const cr = run();
  const c = cr.units[0]!;
  const m = modelDefence(c, cr)[0]!;
  assert.deepEqual(m.defence, [{ source: 'Knights of Legend', fnp: 6 }, { source: 'Sanctuary', inv: 5 }]);
  assert.equal(m.inv, '5');
  const improved = { ...c, ds: { ...c.ds!, stats: [{ ...c.ds!.stats[0]!, inv: '4' }] } };
  assert.equal(modelDefence(improved, cr)[0]!.inv, '4');
  assert.ok(exportCompact(r, L, cr).includes('5++ FNP 6+'));
  const plain = run({ ...r, detachmentIds: [] });
  assert.equal(modelDefence(plain.units[0]!, plain)[0]!.defence.length, 0);
});

test('a bearer-only defence stays off the bodyguard and conditional effects require review', () => {
  const { r, run } = fixture('NEC', ['Necron Warriors', 'Overlord'], ['Awakened Dynasty']);
  r.units[1]!.enhancementId = '000008372005';
  const cr = run();
  const c = cr.units[1]!;
  assert.equal(modelDefence(cr.units[0]!, cr)[0]!.defence.length, 0);
  assert.equal(modelDefence(c, cr)[0]!.defence[0]?.fnp, 4);
  const conditional = { ...c, enhancement: { ...c.enhancement!, text: c.enhancement!.text.replace('The bearer', 'Once per battle, the bearer') } };
  assert.equal(modelDefence(conditional, cr)[0]!.defence.length, 0);
  assert.equal(modelDefence({ ...c, models: 2 }, cr)[0]!.defence.length, 0);
});

test('compact export names only the eligible profile in Servitor Battleclade', () => {
  const { r, run, L } = fixture('AdM', ['Servitor Battleclade'], ['Lords of the Forge']);
  const text = exportCompact(r, L, run());
  assert.ok(text.includes('Servitor Underseer 4++ FNP 5+'));
  assert.equal(text.match(/FNP/g)?.length, 1);
});
