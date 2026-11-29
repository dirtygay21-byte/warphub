#!/usr/bin/env node
/**
 * Сверка фракции AoS между данными приложения и новой выгрузкой Wahapedia (29.11.2026, переход Fyreslayers → Khazalite Holds):
 * какие варскроллы старой фракции есть в выгрузке (и у какой фракции), что нового у новой, какие правила/подтипы есть.
 *   node scripts/aos-faction-diff.mjs --src ./wahapedia-aos-csv --old FY --new KH
 * Только печатает отчёт; данные не меняет.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseCsv } from './import-wahapedia.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const SRC = opt('--src', './wahapedia-aos-csv');
const OLD = opt('--old', 'FY');
const NEW = opt('--new', 'KH');
const csv = (n) => parseCsv(fs.readFileSync(path.join(SRC, n + '.csv'), 'utf8'));
const ws = csv('Warscrolls');
const byId = new Map(ws.map((w) => [w.id, w]));
const oldFile = path.resolve('../../backend/roster-data/aos/f', OLD + '.json');
// файл старой фракции может быть уже удалён — тогда из origin/main
const old = JSON.parse(fs.existsSync(oldFile) ? fs.readFileSync(oldFile, 'utf8') : execSync(`git show origin/main:backend/roster-data/aos/f/${OLD}.json`, { maxBuffer: 1 << 26 }).toString());
const short = (w) => `${w.id} ${w.name} | ${w.faction_id} | legend=${w.legend || '-'} | cost=${w.Cost || '-'} | ${w.role}`;

console.log(`== ${OLD} (данные приложения): варскроллов ${old.warscrolls.length}; в выгрузке:`);
const counts = {};
for (const w of old.warscrolls) {
  const n = byId.get(w.id);
  const key = n ? (n.faction_id === NEW ? 'same id → ' + NEW : 'same id → ' + n.faction_id) : ws.some((x) => x.name === w.name) ? 'by name' : 'missing';
  counts[key] = (counts[key] ?? 0) + 1;
  if (key !== 'same id → ' + NEW) console.log(`  [${key}] ${w.id} ${w.name}${key === 'by name' ? ' → ' + ws.filter((x) => x.name === w.name).map((x) => `${x.id}/${x.faction_id}`).join(', ') : ''}`);
}
console.log('  итог:', JSON.stringify(counts));
const newWs = ws.filter((w) => w.faction_id === NEW);
const oldIds = new Set(old.warscrolls.map((w) => w.id));
console.log(`== ${NEW} в выгрузке: варскроллов ${newWs.length}; новых (не было в ${OLD}): ${newWs.filter((w) => !oldIds.has(w.id)).length}`);
for (const w of newWs.filter((w) => !oldIds.has(w.id))) console.log('  + ' + short(w));
for (const t of ['Faction_abilities', 'Faction_ability_types', 'Faction_ability_subtypes', 'Warscrolls_RoRfactions', 'Source']) console.log(`-- ${t} columns: ${Object.keys(csv(t)[0] ?? {}).join(',')}`);
const facOf = (r) => Object.entries(r).find(([k]) => /faction/i.test(k))?.[1];
const rorF = csv('Warscrolls_RoRfactions').filter((r) => facOf(r) === NEW || facOf(r) === OLD);
console.log(`== RoR-фракции ${OLD}/${NEW}: ${rorF.length}`);
const fa = csv('Faction_abilities').filter((a) => facOf(a) === NEW);
const types = new Map(csv('Faction_ability_types').map((t) => [t.id, t.name]));
const subs = new Map(csv('Faction_ability_subtypes').map((t) => [t.id, t.name]));
const groups = {};
for (const a of fa) {
  const k = `${types.get(a.type_id ?? a.ability_type_id) ?? a.type_id ?? ''} / ${subs.get(a.subtype_id ?? a.ability_subtype_id) ?? a.subtype_id ?? ''}`;
  (groups[k] ??= []).push(a.name);
}
console.log(`== правила ${NEW}: ${fa.length}`);
for (const [k, v] of Object.entries(groups)) console.log(`  ${k}: ${v.length} — ${v.slice(0, 12).join('; ')}${v.length > 12 ? '…' : ''}`);
const oldNames = new Set([...(old.battleTraits ?? []), ...(old.formations ?? []), ...(old.enhancementTypes ?? []).flatMap((t) => t.items ?? t.enhancements ?? []), ...(old.lores ?? [])].map((x) => x?.name).filter(Boolean));
console.log(`== названия правил ${OLD} (данные приложения), которых нет у ${NEW}: ${[...oldNames].filter((n) => !fa.some((a) => a.name === n)).join('; ') || '—'}`);
console.log(`== подтипы правил ${NEW} (id | тип | название | legend | описание)`);
for (const t of csv('Faction_ability_subtypes').filter((x) => x.faction_id === NEW))
  console.log(`  ${t.id} | ${types.get(t.type_id) ?? t.type_id} | ${t.name} | ${(t.legend ?? '').slice(0, 80)} | ${(t.description ?? '').replace(/<[^>]+>/g, '').slice(0, 160)}`);
console.log(`== правила ${NEW} с очками (points_type/points)`);
for (const a of fa.filter((x) => x.points || x.points_type)) console.log(`  ${a.subtype_name} / ${a.name}: ${a.points_type} ${a.points}`);
console.log('== тексты подтипов (первое правило): 000004929, 000004931, 000004928, 000004930');
for (const sid of ['000004929', '000004931', '000004928', '000004930']) {
  const a = fa.find((x) => x.subtype_id === sid);
  console.log(`  ${sid} ${a?.name}: ${(a?.description ?? '').replace(/<[^>]+>/g, '').slice(0, 220)}`);
}
console.log(`== ${NEW}: варскроллы (id | имя | Cost | legend-заметка | source)`);
const src = new Map(csv('Source').map((s) => [s.id, s.name]));
for (const w of newWs) console.log(`  ${w.id} | ${w.name} | ${w.Cost || '-'} | ${/legend/i.test(w.notes ?? '') ? 'Legends' : ''} | ${src.get(w.source_id) ?? w.source_id}`);
