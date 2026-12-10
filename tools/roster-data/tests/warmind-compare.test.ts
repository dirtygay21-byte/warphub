// Сверка с Warmind (решение владельца 07.11.2026: вторая проверка цифр 40K). Полностью сконвертированные из wh-rules 995 армии
// по очкам, характеристикам и оружию совпадают с Warmind; известные расхождения источников перечислены здесь с объяснением.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error — .mjs без типов
import { compareArmy } from '../scripts/warmind-compare.mjs';
// @ts-expect-error — .mjs без типов
import { ARMIES } from '../scripts/whrules-compare.mjs';
// @ts-expect-error — .mjs без типов
import { beforeMfm17 } from '../scripts/baseline-40k.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const KNOWN: Record<string, string[]> = {
  // у wh-rules и прежних данных (Wahapedia) — вариант «1 модель» за 30 очков, у Warmind его нет
  'AE/points': ['Shadow Spectres'],
  // Venomcrest Spit: навык «N/A» у нас, «-» у Warmind (одно и то же); Gaping maw: AP 0 у нас, «-» у Warmind
  'AE/weapons': ['Stonesinger'],
  'TYR/weapons': ['The Red Terror'],
  // Nobz on Warbikes и Skorchas у Warmind — Warhammer Legends, на сайте и у нас их нет (связь некуда добавить)
  'ORK/leads': ['Warboss on Warbike'],
  // Space Marines и Imperial Agents (995, 07.11.2026) — у wh-rules 981 и 995 одинаково; на проверку владельцем.
  // Aquila / Decimus Kill Team (28.11.2026): Warmind перешёл на новый инфолист сайта (оружие совпадает), но у Kill Team
  // Sergeant ставит T6 W3 — как у Gravis Veteran; у wh-rules T5 W2 (как Deathwatch Veteran). Основной источник — сайт, оставлено.
  'AoI/stats': ['Aquila Kill Team'],
  'SM/stats': ['Thunderhawk Gunship', 'Decimus Kill Team'],
  // Thunderhawk Gunship M14" у сайта, 20" у Warmind и Wahapedia; Master-crafted bolt carbine (Lieutenant in Phobos Armour)
  // S4 AP0 у сайта и Wahapedia, S5 AP-1 у Warmind; Suboden Khan AP0 и Bjorn BS2+ — как у Wahapedia
  'SM/weapons': ['Lieutenant in Phobos Armour', 'Suboden Khan', 'Bjorn the Fell-handed'],
};
test('армии, сконвертированные из wh-rules 995, по цифрам совпадают с Warmind (кроме известных расхождений)', () => {
  const october = beforeMfm17();
  assert.ok(october, 'Missing the MFM 1.6 Git fixture');
  const snapshot = JSON.parse(fs.readFileSync(path.join(ROOT, '40k', 'warmind-11e.json'), 'utf8'));
  const curated = JSON.parse(fs.readFileSync(path.join(ROOT, '40k', 'curated.json'), 'utf8'));
  type U = { kind: string; enabled: boolean; army?: string; scope?: string[]; snapshot?: string };
  const items: U[] = curated.updates.items.filter((u: U) => u.enabled);
  const converted = [...items.filter((u) => u.kind === 'whrules-faction-convert').map((u) => u.army!), ...items.filter((u) => u.kind === 'whrules-faction' && /995/.test(u.snapshot ?? '')).flatMap((u) => u.scope ?? [])];
  const bad: string[] = [];
  const armies = [...new Set(converted)].map((army) => compareArmy(army, ARMIES[army], snapshot, october.files[`${army}.json`]));
  for (const a of armies)
    for (const k of ['points', 'copies', 'stats', 'weapons', 'leads', 'detachments', 'enhancements'])
      for (const x of a[k]) if (!(KNOWN[`${a.army}/${k}`] ?? []).includes(x.unit)) bad.push(`${a.army}/${k}: ${x.unit} ${x.weapon ?? x.profile ?? ''}`);
  assert.deepEqual(bad, []);
});
