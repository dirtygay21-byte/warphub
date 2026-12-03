// Kill Team: официальное обновление GW «October Update» (28.10.2026) поверх ktdash — tools/roster-data/kt/official-updates.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../../..');
const official = JSON.parse(readFileSync(join(ROOT, 'tools/roster-data/kt/official-updates.json'), 'utf8'));
const team = (id: string) => JSON.parse(readFileSync(join(ROOT, 'backend/roster-data/kt/t', `${id}.json`), 'utf8'));

test('каждая официальная правка (October ’26 и прежние эррата Update Log) есть в данных команды (у всех найденных правил)', () => {
  assert.equal(official.source.date, '2026-10-28');
  for (const it of official.items) {
    const t = team(it.team);
    if (it.rename) {
      assert.ok(t.operatives.some((o: { name: string }) => o.name === it.rename), it.id);
      assert.ok(!t.operatives.some((o: { name: string }) => o.name === it.target.operative), it.id);
      continue;
    }
    if (it.set) {
      const ops = t.operatives.filter((o: { name: string }) => o.name.includes(it.target.operative));
      const objs = it.target.weapon
        ? ops.flatMap((o: { weapons: { name: string; profiles: { name: string }[] }[] }) => o.weapons.filter((w) => w.name === it.target.weapon).flatMap((w) => w.profiles.filter((pr) => pr.name === (it.target.profile ?? ''))))
        : ops.map((o: { stats: object }) => o.stats);
      assert.ok(objs.length > 0, it.id);
      for (const o of objs) for (const [k, v] of Object.entries(it.set)) assert.equal((o as Record<string, unknown>)[k], v, it.id);
      continue;
    }
    const rules = it.target.ploy
      ? t.ploys.filter((p: { name: string }) => p.name === it.target.ploy)
      : it.target.equipment
      ? t.equipment.filter((e: { name: string }) => e.name === it.target.equipment)
      : t.operatives.filter((o: { name: string }) => !it.target.operative || o.name.includes(it.target.operative)).flatMap((o: { abilities?: { name: string }[] }) => (o.abilities ?? []).filter((a) => a.name === it.target.ability));
    assert.ok(rules.length > 0, it.id);
    for (const r of rules) {
      assert.ok(r.text.includes(it.replace), `${it.id}: ${r.name}`);
      if (it.find) assert.ok(!r.text.includes(it.find) || it.replace.includes(it.find), `${it.id}: старый текст остался`);
    }
  }
});

test('Breach: у 10 команд из обновления миссионные действия — «excluding Breach and Operate Hatch»', () => {
  for (const id of ['CHAOS-CULT', 'CHAOS-FELL', 'CHAOS-GPI', 'CHAOS-LEG', 'IMP-AES', 'IMP-HC', 'IMP-INQ', 'IMP-RAT', 'TAU-VESP']) {
    const s = readFileSync(join(ROOT, 'backend/roster-data/kt/t', `${id}.json`), 'utf8');
    assert.ok(s.includes('(excluding Breach and Operate Hatch)'), id);
    assert.ok(!s.includes('(excluding Operate Hatch)'), id);
  }
  // Blooded — Breach в Ogryn Slow-Witted не применён: правила нет в ktdash (записано в notApplied)
  assert.ok(official.notApplied.some((n: { team: string }) => n.team === 'CHAOS-BLD'));
});

test('индекс Kill Team называет официальный источник правок', () => {
  const index = JSON.parse(readFileSync(join(ROOT, 'backend/roster-data/kt/index.json'), 'utf8'));
  assert.equal(index.officialUpdates.date, '2026-10-28');
  assert.equal(index.officialUpdates.items, official.items.length);
});
