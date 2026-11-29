// Fyreslayers → Khazalite Holds (выгрузка Wahapedia 2026-11-22): сохранённые ростеры FY открываются как KH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { AOS_FACTION_MIGRATIONS, migrateAosFaction, newAosRoster, sanitizeAosRoster } from '../../../client/src/features/roster/aos/roster';
import type { AosFactionData } from '../../../client/src/features/roster/aos/types';

const dir = path.join(import.meta.dirname, '..', '..', '..', 'backend', 'roster-data', 'aos');
const load = (id: string): AosFactionData => JSON.parse(fs.readFileSync(path.join(dir, 'f', id + '.json'), 'utf8'));
const m = AOS_FACTION_MIGRATIONS.FY!;

test('миграция FY → KH: фракции FY нет, все целевые варскроллы и лоры есть в KH', () => {
  assert.ok(!fs.existsSync(path.join(dir, 'f', 'FY.json')));
  const kh = load('KH');
  const ids = new Set(kh.warscrolls.map((w) => w.id));
  for (const [from, to] of Object.entries(m.warscrolls)) assert.ok(ids.has(to), `${from} → ${to}`);
  const lores = new Set(kh.lores.map((l) => l.id));
  for (const to of Object.values(m.lores)) assert.ok(lores.has(to), to);
});

test('миграция FY → KH: названия совпадают с прежними варскроллами FY (если прежние данные доступны в git)', () => {
  let old: AosFactionData;
  try {
    old = JSON.parse(execSync('git show origin/main:backend/roster-data/aos/f/FY.json', { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }));
  } catch {
    return; // нет истории git (например, архив) — проверка выше достаточна
  }
  const kh = new Map(load('KH').warscrolls.map((w) => [w.id, w.name]));
  for (const [from, to] of Object.entries(m.warscrolls)) {
    const w = old.warscrolls.find((x) => x.id === from);
    // в KH два варианта Hearthguard Berzerkers (Broadaxes и Flamestrike Poleaxes) объединены в один варскролл
    if (w) assert.equal(kh.get(to), /^Hearthguard Berzerkers? with /.test(w.name) ? 'Hearthguard Berzerkers' : w.name, from);
  }
});

test('ростер FY после sanitize — KH: юниты переведены, неизвестные убраны, улучшения и построение сброшены', () => {
  const [from, to] = Object.entries(m.warscrolls)[0]!;
  const raw = {
    ...newAosRoster('FY', 2000),
    regiments: [{ uid: 'g', leader: { uid: 'l', warscrollId: from, reinforced: false, enhancements: { x: 'y' } }, units: [{ uid: 'u', warscrollId: 'nope', reinforced: false, enhancements: {} }] }],
  };
  const r = sanitizeAosRoster(JSON.parse(JSON.stringify(raw)))!;
  assert.equal(r.factionId, 'KH');
  assert.equal(r.regiments[0]!.leader.warscrollId, to);
  assert.deepEqual(r.regiments[0]!.leader.enhancements, {});
  assert.equal(r.regiments[0]!.units.length, 0);
  assert.equal(migrateAosFaction(r), r); // KH не мигрирует повторно
});
