// P1-T4a: полный снимок Adeptus Custodes (wh-rules 995) и сопоставление с армией AC. Только чтение данных. Запуск: bun test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error — .mjs без типов
import { checkFull, fullFileName, loadFull, mapFaction } from '../scripts/whrules-map.mjs';
// @ts-expect-error — .mjs без типов
import { loadSnapshot } from '../scripts/updates-40k.mjs';
// @ts-expect-error — .mjs без типов
import { BEFORE_CONVERT_AC, data40kAt } from '../scripts/baseline-40k.mjs';
// @ts-expect-error — .mjs без типов
import { beforeMfm17 } from '../scripts/baseline-40k.mjs';

const DIR = path.join(import.meta.dirname, '..', '40k');
const FULL_FILE = 'whrules-995-full-adeptus-custodes.json';
const FULL = loadFull(FULL_FILE, DIR, ['adeptus-custodes']);
const SNAP = loadSnapshot('whrules-995.json');
const MAP = JSON.parse(fs.readFileSync(path.join(DIR, 'whrules-995-map-adeptus-custodes.json'), 'utf8'));
// армия AC до полной конвертации (P1-T4d) — из истории git (коммит P1-T3); без git проверки по ней пропускаются
const PRE = data40kAt(BEFORE_CONVERT_AC.rev);
const TP = PRE ? test : test.skip;
const preAC = () => structuredClone(PRE.files['AC.json']);

test('полный снимок Custodes 995: схема, версия, fingerprint, имя файла; без фракции из списка — ошибка', () => {
  assert.equal(FULL.source.dataVersion, 995);
  assert.equal(FULL.source.mfm, '1.6');
  assert.equal(FULL.fingerprint, '48cc0464bd8886d55c6b81f2d187d02bfb32e185d3dba3f6d0ff3c8985b8718b');
  assert.equal(fullFileName(FULL), FULL_FILE);
  const f = FULL.factions['adeptus-custodes'];
  assert.deepEqual([f.datasheets.length, f.detachments.length, !!f.armyRule], [36, 13, true]);
  assert.throws(() => checkFull(FULL), /space-marines/); // по умолчанию обязательны 7 фракций обновления Space Marines
  // одни и те же инфолисты в полном снимке и в снимке очков
  assert.deepEqual(f.datasheets.map((d: { id: string }) => d.id).sort(), SNAP.factions['adeptus-custodes'].datasheets.map((d: { id: string }) => d.id).sort());
});

test('сопоставление Custodes: 22 тех же, 9 переименованных по таблице сайта (id прежние), 5 новых; без догадок', () => {
  assert.deepEqual(MAP.counts, { ours: 31, site: 36, matched: 22, renamed: 9, new: 5, removed: 0, unmatched: 0, ambiguous: 0, review: 0 });
  assert.equal(MAP.snapshot.fingerprint, SNAP.fingerprint);
  const ren = Object.fromEntries(MAP.renamed.map((x: { ours: { name: string }; site: { name: string } }) => [x.ours.name, x.site.name]));
  assert.equal(ren['Custodian Guard'], 'Custodian Guard Sodality');
  assert.equal(ren['Venatari Custodians'], 'Venatari with Verutum Lances');
  assert.ok(MAP.new.every((x: { proposedId: string }) => x.proposedId.startsWith('whr:adeptus-custodes:')));
  assert.deepEqual(MAP.detachments.removed.map((x: { name: string }) => x.name), ['Shield Host', 'Talons Of The Emperor', 'Solar Spearhead', 'Silent Hunters', 'Tharanatoi Hammerblow']);
  assert.equal(MAP.detachments.new.length, 9);
});

TP('сохранённое сопоставление совпадает с пересчётом по данным до конвертации', () => {
  const ac = preAC();
  const { counts, renamed, new: added, detachments } = mapFaction(SNAP, 'adeptus-custodes', ac);
  assert.deepEqual({ counts, renamed, new: added, detachments }, { counts: MAP.counts, renamed: MAP.renamed, new: MAP.new, detachments: MAP.detachments });
});

// ---------- P1-T4b: общий конвертер, одна фракция ----------
// @ts-expect-error — .mjs без типов
import { convertFaction } from '../scripts/whrules-convert.mjs';
// @ts-expect-error — .mjs без типов
import { planFaction } from '../scripts/whrules-map.mjs';

TP('convertFaction (Custodes, сухой прогон в памяти): id сохранены, новые — whr:, прежние детачменты устаревшие, союзники не тронуты', () => {
  const army = preAC();
  const map = mapFaction(SNAP, 'adeptus-custodes', army);
  const plan = planFaction(map, FULL, army);
  const r = convertFaction({ full: FULL, slug: 'adeptus-custodes', army, map, plan });
  const own = r.file.datasheets.filter((d: { group: string }) => d.group === 'own');
  assert.equal(own.length, 36);
  const ids = new Set(own.map((d: { id: string }) => d.id));
  for (const d of army.datasheets.filter((x: { group: string }) => x.group === 'own')) assert.ok(ids.has(d.id), `id ${d.id} ${d.name} сохранён`);
  assert.equal(own.filter((d: { id: string }) => d.id.startsWith('whr:adeptus-custodes:')).length, 5);
  assert.deepEqual(r.file.detachments.filter((d: { outdated?: string }) => d.outdated).map((d: { name: string }) => d.name).sort(), ['Shield Host', 'Silent Hunters', 'Solar Spearhead', 'Talons Of The Emperor', 'Tharanatoi Hammerblow']);
  assert.equal(r.file.detachments.filter((d: { outdated?: string }) => !d.outdated).length, 13);
  const notOwn = (F: { datasheets: { group: string }[] }) => JSON.stringify(F.datasheets.filter((d) => d.group !== 'own'));
  assert.equal(notOwn(r.file), notOwn(army));
  assert.deepEqual(r.unresolved, []);
  // конвертер не меняет переданные данные
  assert.deepEqual(army, preAC());
});

// ---------- P1-T4c: сухой прогон Custodes ----------
// @ts-expect-error — .mjs без типов
import { dryRunFaction, mdToText, plainHyphens } from '../scripts/whrules-convert.mjs';

test('разметка правила армии Custodes («◈# …», «◈ WHEN | …») и неразрывный дефис сайта', () => {
  assert.equal(mdToText('◈# Conversai\n◈ WHEN | Your Command phase.\n◈ TARGET | One friendly **readied** unit.'), 'Conversai\nWHEN: Your Command phase.\nTARGET: One friendly readied unit.');
  assert.deepEqual(plainHyphens({ name: 'Shield‑Captain', kw: ['GRAV‑ASSAULT'] }), { name: 'Shield-Captain', kw: ['GRAV-ASSAULT'] });
});

TP('сухой прогон Custodes: все проверки пройдены, улучшения разобраны, размеры отряда со сменой — в отчёте', () => {
  const r = dryRunFaction({ slug: 'adeptus-custodes', armyId: 'AC', fullFile: FULL_FILE, army: preAC() });
  assert.deepEqual(r.checks.filter((c: { ok: boolean }) => !c.ok), []);
  assert.equal(r.summary.datasheets.after, 36);
  assert.deepEqual(r.enhancementEligibility.unmatched, []);
  assert.equal(r.summary.optionsUnparsed, 0);
  assert.equal(r.summary.unresolved, 0);
  assert.equal(r.savedRosters.sizeChanges.length, 8);
  assert.ok(r.unavailable.every((x: { field: string }) => x.field === 'damaged.text' || x.field.startsWith('costs.wargear.')));
  // ничего с неразрывным дефисом в сконвертированных данных
  assert.ok(!JSON.stringify(r._file.datasheets.filter((d: { group: string }) => d.group === 'own')).includes('‑'));
});

// ---------- P1-T4d: конвертация применена ----------
test('Custodes на wh-rules 995: 36 своих инфолистов, отчёт свежести без расхождений, migrations — список 981 + 995', () => {
  const october = beforeMfm17();
  assert.ok(october, 'Missing the MFM 1.6 Git fixture');
  const ac = october.files['AC.json'];
  assert.equal(ac.datasheets.filter((d: { group: string }) => d.group === 'own').length, 36);
  assert.deepEqual(ac.source, { site: 'https://wh-rules.ru', dataVersion: 995, mfm: '1.6', date: '2026-10-16' });
  assert.deepEqual(ac.migrations.map((m: { source: string }) => m.source), ['wh-rules 981 (MFM 1.6, 2026-10-14)', 'wh-rules 995 (MFM 1.6, 2026-10-16)']);
  assert.ok(!JSON.stringify(ac.datasheets.filter((d: { group: string }) => d.group === 'own')).includes('\u2011'));
  const wardens = ac.datasheets.find((d: { name: string; group: string }) => d.name === 'Custodian Wardens' && d.group === 'own');
  assert.deepEqual(wardens.costs.map((b: { options: { label: string; cost: number }[] }) => b.options.map((o) => `${o.label}=${o.cost}`).join(',')), ['2 models=200,3 models=295', '2 models=230,3 models=325']);
});
