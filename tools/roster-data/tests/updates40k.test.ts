// Обновления 40K поверх выгрузки (40k/curated.json → updates) и снимок wh-rules.ru (40k/whrules-981.json). Запуск: bun test tests/
// 1) снимок: схема, fingerprint, версия источника, состав;
// 2) механизм: без включённых обновлений данные не меняются; применение идемпотентно, пишет метаданные версии,
//    не трогает чужие файлы; ошибки схемы останавливают обработку; импорт вызывает ту же функцию.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeRoster, makeLookup } from '../../../client/src/features/roster/engine/compute';
import { inPhase, inTurn } from '../../../client/src/features/roster/engine/battlesheet';
import { nextPrices } from '../../../client/src/features/roster/engine/picker';
import { addUnit, newRoster } from '../../../client/src/features/roster/engine/roster';
// @ts-expect-error — .mjs без типов
import { apply40kUpdates, checkWhrulesSnapshot, loadSnapshot, repair40kData } from '../scripts/updates-40k.mjs';
// @ts-expect-error — модуль .mjs без типов
import { WHRULES_APPLIERS } from '../scripts/whrules-points.mjs';
// @ts-expect-error — модуль .mjs без типов
import { latestRuSnapshot, matchFaction } from '../scripts/whrules-ru.mjs';
// @ts-expect-error — модуль .mjs без типов
import { beforeMfm17 } from '../scripts/baseline-40k.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
const DATA = path.join(ROOT, 'backend', 'roster-data');
const SCRIPTS = path.join(import.meta.dirname, '..', 'scripts');
const curated = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '40k', 'curated.json'), 'utf8'));
const CHAPTERS = ['space-marines', 'black-templars', 'blood-angels', 'dark-angels', 'deathwatch', 'space-wolves'];

// ---------- снимок wh-rules ----------

test('снимок wh-rules 981: схема и fingerprint сходятся, версия источника записана', () => {
  const s = loadSnapshot('whrules-981.json');
  assert.equal(s.source.site, 'https://wh-rules.ru');
  assert.equal(s.source.dataVersion, 981);
  assert.equal(s.source.mfm, '1.6');
  assert.equal(s.source.date, '2026-10-14');
  assert.equal(s.fingerprint, 'bfefb473c041fc9c0a08aeb2982fa58ac77c8b4687f6dd8f68c20b518a297f33');
  assert.ok(Object.keys(s.assets).length >= 10);
  // любое изменение содержимого ловится fingerprint
  const broken = JSON.parse(JSON.stringify(s));
  broken.factions['space-marines'].datasheets[0].points[0].points += 5;
  assert.throws(() => checkWhrulesSnapshot(broken), /fingerprint/);
});

test('снимок wh-rules 981: 222 инфолиста Space Marines и орденов, Imperial Agents, история MFM 1.1–1.6', () => {
  const s = loadSnapshot('whrules-981.json');
  assert.equal(CHAPTERS.reduce((n, f) => n + s.factions[f].datasheets.length, 0), 222);
  assert.equal(s.factions['imperial-agents'].datasheets.length, 46);
  for (const f of CHAPTERS.slice(1)) assert.ok(s.factions[f].sharedUnitIds.length > 80, f);
  for (const f of ['black-templars', 'blood-angels', 'dark-angels', 'space-wolves'])
    assert.deepEqual(s.factions[f].pointsOverrides, { 'centurion-devastator-squad': [{ models: 3, points: 175 }, { models: 6, points: 350 }] }, f);
  assert.deepEqual(s.factions.deathwatch.pointsOverrides, {});
  const mfm = s.patches.filter((p: { labels: { mfm?: string } }) => p.labels.mfm).map((p: { labels: { mfm: string }; date: string }) => `${p.labels.mfm} ${p.date}`);
  assert.deepEqual(mfm, ['1.1 2026-07-29', '1.2 2026-08-15', '1.3 2026-08-26', '1.4 2026-09-02', '1.5 2026-09-30', '1.5 2026-10-02', '1.6 2026-10-14']);
});

// ---------- механизм на копии данных ----------

function copyData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w40k-upd-'));
  fs.mkdirSync(path.join(dir, 'f'));
  fs.copyFileSync(path.join(DATA, 'index.json'), path.join(dir, 'index.json'));
  for (const f of fs.readdirSync(path.join(DATA, 'f'))) fs.copyFileSync(path.join(DATA, 'f', f), path.join(dir, 'f', f));
  return dir;
}
const snapshotOf = (dir: string) => Object.fromEntries(['index.json', ...fs.readdirSync(path.join(dir, 'f')).map((f) => `f/${f}`)].map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));

test('включённые обновления whrules-981, whrules-995-custodes, whrules-995-points и whrules-995-wargear уже применены: repair ничего не меняет (текущие curated и данные)', () => {
  const dir = copyData();
  try {
    const before = snapshotOf(dir);
    const res = repair40kData(dir, curated, { appliers: WHRULES_APPLIERS });
    assert.deepEqual(res.changedFiles, []);
    assert.deepEqual(snapshotOf(dir), before);
    // A Windows checkout may have CRLF. A no-op repair must preserve its bytes.
    const indexPath = path.join(dir, 'index.json');
    const windows = before['index.json']!.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(indexPath, windows);
    assert.deepEqual(repair40kData(dir, curated, { appliers: WHRULES_APPLIERS }).changedFiles, []);
    assert.equal(fs.readFileSync(indexPath, 'utf8'), windows);
    // все включённые обновления curated, по порядку (07.11.2026: + полные конвертации фракций из wh-rules 995)
    const expected = curated.updates.items.filter((u: { enabled: boolean }) => u.enabled).map((u: { id: string }) => u.id);
    if (curated.officialUpdates?.enabled) {
      const snapshot = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '40k', curated.officialUpdates.snapshot), 'utf8'));
      expected.push(`gw-mfm-${snapshot.source.mfm}`);
    }
    assert.deepEqual(JSON.parse(before['index.json']).updates.map((u: { id: string }) => u.id), expected);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('обновление применяется один раз: метаданные версии в index.json, повторный запуск ничего не меняет, чужие файлы не тронуты', () => {
  const dir = copyData();
  try {
    const before = snapshotOf(dir);
    // тестовый обработчик: меняет одно значение в SM.json (настоящие обработчики появятся в задачах 5B+)
    const appliers = {
      test: (files: Record<string, { datasheets: { id: string; name: string }[] }>) => {
        const d = files['SM.json'].datasheets[0];
        const was = d.name;
        d.name = 'TEST NAME';
        return { changed: was === 'TEST NAME' ? 0 : 1, lines: ['1 значение'] };
      },
    };
    const cur = { updates: { items: [{ id: 'whrules-981-test', kind: 'test', snapshot: 'whrules-981.json', scope: 'test scope', note: 'test note' }] } };
    const r1 = repair40kData(dir, cur, { appliers });
    assert.deepEqual(r1.changedFiles.sort(), ['f/SM.json', 'index.json']);
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    assert.deepEqual(index.updates, [
      {
        id: 'whrules-981-test',
        kind: 'test',
        scope: 'test scope',
        note: 'test note',
        source: { site: 'https://wh-rules.ru', dataVersion: 981, mfm: '1.6', date: '2026-10-14', snapshot: 'whrules-981.json', fingerprint: 'bfefb473c041fc9c0a08aeb2982fa58ac77c8b4687f6dd8f68c20b518a297f33' },
      },
    ]);
    const after = snapshotOf(dir);
    for (const f of Object.keys(before)) if (f !== 'f/SM.json' && f !== 'index.json') assert.equal(after[f], before[f], `${f} не должен меняться`);
    // повторный запуск — без изменений, метаданные не дублируются
    const r2 = repair40kData(dir, cur, { appliers });
    assert.deepEqual(r2.changedFiles, []);
    assert.deepEqual(snapshotOf(dir), after);
    // выключенное обновление: данные обработчика остаются как есть, но метаданные снимаются — index совпадает с исходным
    repair40kData(dir, { updates: { items: [{ ...cur.updates.items[0], enabled: false }] } }, { appliers });
    const { updates: _u, ...indexBefore } = JSON.parse(before['index.json']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')), indexBefore);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ошибки: неизвестный kind, повторный id, повреждённый снимок — обработка останавливается', () => {
  const files = {};
  const index = {};
  assert.throws(() => apply40kUpdates(files, index, { updates: { items: [{ id: 'a', kind: 'nope', snapshot: 'whrules-981.json' }] } }), /нет обработчика/);
  const appliers = { t: () => ({ changed: 0, lines: [] }) };
  assert.throws(
    () => apply40kUpdates(files, index, { updates: { items: [{ id: 'a', kind: 't', snapshot: 'whrules-981.json' }, { id: 'a', kind: 't', snapshot: 'whrules-981.json' }] } }, { appliers }),
    /повторный id/,
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w40k-snap-'));
  try {
    const s = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '40k', 'whrules-981.json'), 'utf8'));
    s.source.mfm = '1.5';
    fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify(s));
    assert.throws(() => apply40kUpdates(files, index, { updates: { items: [{ id: 'a', kind: 't', snapshot: 'bad.json' }] } }, { appliers, snapshotDir: dir }), /fingerprint/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('импорт и repair применяют обновления одной функцией (переимпорт не стирает обновления)', () => {
  const imp = fs.readFileSync(path.join(SCRIPTS, 'import-wahapedia.mjs'), 'utf8');
  assert.match(imp, /import \{ repair40kData \} from '\.\/updates-40k\.mjs'/);
  assert.match(imp, /repair40kData\(OUT, curated, \{ appliers: WHRULES_APPLIERS \}\)/);
  assert.match(fs.readFileSync(path.join(SCRIPTS, 'repair-40k-data.mjs'), 'utf8'), /repair40kData\(DIR, curated/);
});

test('GW MFM: пробное применение снимка, повторный запуск и проверка прежних значений', () => {
  const snapshotDir = path.join(import.meta.dirname, '..', '40k');
  const config = { ...curated.officialUpdates, enabled: true };
  const snapshot = JSON.parse(fs.readFileSync(path.join(snapshotDir, config.snapshot), 'utf8'));
  const baseline = beforeMfm17();
  assert.ok(baseline, 'Missing the pre-MFM 1.7 Git fixture');
  const loadFiles = () => structuredClone(baseline.files);
  const files = loadFiles();
  const index = {};
  const run = () => apply40kUpdates(files, index, { officialUpdates: config }, { snapshotDir });
  const { snap: russianSnapshot } = latestRuSnapshot();
  const previousRu = matchFaction(russianSnapshot, files['GC.json']).ru;
  assert.notEqual(previousRu.rules['whr:rule:units-in-cult-ambush']?.src, 'warphub');
  assert.equal(run().changed, snapshot.items.length);
  const repentia = files['AS.json'].datasheets.find((unit: { name: string }) => unit.name === 'Repentia Squad');
  assert.deepEqual(repentia.costs.map((band: { from: number; to: number | null; options: { cost: number }[] }) =>
    [band.from, band.to, band.options.map((option) => option.cost)]), [[1, 2, [70, 150]], [3, null, [80, 160]]]);
  const immolatorCosts = (army: string) => files[`${army}.json`].datasheets
    .find((unit: { id: string }) => unit.id === '000003819').costs
    .map((band: { options: { cost: number }[] }) => band.options[0].cost);
  assert.deepEqual(immolatorCosts('AoI'), [100, 110]);
  for (const army of ['AC', 'GK', 'AdM', 'AS', 'QI', 'TL', 'AM', 'SM']) {
    assert.deepEqual(immolatorCosts(army), [115, 125], army);
  }
  for (const [army, first, fourth] of [['AoI', 100, 110], ['SM', 115, 125]] as const) {
    const lookup = makeLookup(files[`${army}.json`]);
    const transport = lookup.ds.get('000003819')!;
    const roster = Array.from({ length: 4 }).reduce<ReturnType<typeof newRoster>>(
      (current) => addUnit(current, transport), newRoster(army),
    );
    assert.deepEqual(computeRoster(roster, lookup).units.map((unit) => unit.base), [first, first, first, fourth]);
    assert.equal(nextPrices(transport, 0, null)[0].cost, first);
    assert.equal(nextPrices(transport, 3, null)[0].cost, fourth);
  }
  const findUnit = (army: string, name: string) => files[`${army}.json`].datasheets.find((unit: { name: string }) => unit.name === name);
  const carnifex = findUnit('TYR', 'Carnifexes');
  const profile = (name: string) => carnifex.weapons.find((weapon: { name: string }) => weapon.name === name).profiles[0];
  const heavyVenomCannon = profile('Heavy venom cannon');
  assert.deepEqual([heavyVenomCannon.A, heavyVenomCannon.S, heavyVenomCannon.AP, heavyVenomCannon.D, heavyVenomCannon.keywords],
    ['2', '12', '-3', 'D3+3', '']);
  const stranglethorn = profile('Stranglethorn cannon');
  assert.deepEqual([stranglethorn.A, stranglethorn.keywords], ['4', 'blast 2']);
  assert.equal(profile('Carnifex scything talons').skill, '3');
  assert.equal(findUnit('SM', "Lion El'Jonson").stats[0].inv, '4');
  assert.deepEqual(findUnit('SM', 'Talonstrike Kill Team').stats.map((model: { keywords?: string[] }) => model.keywords),
    [undefined, ['TACTICUS'], ['GRAVIS']]);
  const ghostglaive = findUnit('AE', 'Wraithknight with Ghostglaive').weapons
    .find((weapon: { name: string }) => weapon.name === 'Titanic ghostglaive');
  assert.deepEqual(ghostglaive.profiles.map((profile: { name: string; A: string }) => [profile.name, profile.A]),
    [['Titanic ghostglaive', '8']]);
  assert.deepEqual(findUnit('CSM', 'Knight Desecrator').weapons, findUnit('QT', 'Knight Desecrator').weapons);
  const bikers = findUnit('CSM', 'Chaos Bikers').weapons.find((w: { name: string }) => w.name === 'Combi-weapon').profiles[0];
  assert.deepEqual([bikers.S, bikers.AP], ['5', '-1']);
  const claw = findUnit('CSM', 'Nemesis Claw').weapons.find((w: { name: string }) => w.name === 'Close combat weapon');
  assert.equal(claw.profiles[0].S, '5');
  const yarrick = findUnit('AM', 'Commissar Yarrick');
  const revised = yarrick.abilities.map((a: { name: string }) => a.name);
  assert.ok(!revised.includes('Hero of Hades Hive'));
  for (const ability of ['Counterstrategist', 'Decisive Command', 'Inspiring Hero (Aura)']) assert.ok(revised.includes(ability));
  const intermediate = snapshot.items.find((item: { superseded?: unknown }) => item.superseded);
  yarrick.abilities = structuredClone(intermediate.superseded);
  assert.equal(run().changed, 1);
  assert.deepEqual(yarrick.abilities, intermediate.value);
  const lion = findUnit('SM', "Lion El'Jonson");
  assert.ok(!lion.abilities.some((a: { name: string }) => a.name === 'The Watchers'));
  assert.ok(!lion.abilities.some((a: { text: string }) => a.text.includes('DARK ANGELS')));
  const stratagem = (army: string, id: string) => files[`${army}.json`].stratagems
    .find((st: { id: string }) => st.id === id);
  const subs = stratagem('TYR', '000008422007');
  assert.equal(subs.name, 'SUBDERMAL CYSTS');
  assert.equal(subs.cp, '2');
  assert.equal(inPhase(subs, 'Charge'), false);
  assert.equal(inPhase(subs, 'Shooting') && inPhase(subs, 'Fight') && inTurn(subs, 'opp'), true);
  assert.equal(stratagem('AE', '000009920005').cp, '1');
  const dispersed = stratagem('LoV', '000010440007');
  assert.equal(inTurn(dispersed, 'mine'), true);
  assert.equal(inTurn(dispersed, 'opp'), false);
  assert.ok(findUnit('LoV', 'Hekaton Land Fortress').stratagems.includes(dispersed.id));
  assert.ok(!findUnit('LoV', 'Arkanyst Evaluator').stratagems.includes('000010452002'));
  assert.ok(findUnit('LoV', 'Brôkhyr Iron-master').stratagems.includes('000010452003'));
  const sm = makeLookup(files['SM.json']);
  const support = 'whr:deathwatch:det:deathwatch-support';
  const raven = sm.faction.detachments.find((d) => d.name === 'Shadowmark Talon')!;
  const dw = { ...newRoster('SM'), detachmentIds: [raven.id, support] };
  const shaan = findUnit('SM', 'Aethon Shaan');
  const fortis = findUnit('SM', 'Fortis Kill Team');
  const watch = findUnit('SM', 'Watch Master');
  const roster = addUnit(addUnit(addUnit(dw, shaan), fortis), watch);
  const supported = computeRoster(roster, sm);
  assert.equal(supported.chapter, 'Raven Guard');
  assert.equal(supported.units[1].grant?.detachment.id, support);
  assert.equal(supported.units[2].grant?.detachment.id, support);
  assert.ok(!supported.issues.some((issue) => ['chapter', 'det-chapter', 'grant-units'].includes(issue.code)));
  const extra = addUnit(roster, findUnit('SM', 'Spectrus Kill Team'));
  assert.ok(computeRoster(extra, sm).issues.some((issue) => issue.code === 'grant-units'));
  assert.ok(computeRoster({ ...roster, warlordUid: roster.units[2].uid }, sm).issues.some((issue) => issue.code === 'warlord-grant'));
  const senses = files['TYR.json'].enhancements.find((e: { name: string }) => e.name === 'Enhanced Senses');
  assert.equal(senses.upgrade, true);
  assert.ok(carnifex.enhancements.includes(senses.id));
  assert.ok(!findUnit('TYR', 'Hive Tyrant').enhancements.includes(senses.id));
  const translated = matchFaction(russianSnapshot, files['GC.json']).ru;
  assert.match(translated.rules['whr:rule:units-in-cult-ambush'].text, /включая ваш первый/);
  assert.match(translated.rules['whr:rule:cult-ambush'].text, /9 — 5, 10 — 5/);
  assert.match(translated.detachments['000000886'].rules['000000886:rule'].text, /SUSTAINED HITS 1/);
  assert.equal(translated.rules['whr:rule:cult-ambush'].src, 'warphub');
  const knights = matchFaction(russianSnapshot, files['QT.json']).ru;
  assert.match(knights.detachments['000000806'].rules['000000806:rule'].text, /все способности Dread/);
  const markedPrey = knights.detachments['000001077'].rules['000001077:rule'].text;
  assert.match(markedPrey, /до конца хода/);
  assert.match(markedPrey, /выберите три юнита WAR DOG/);
  const necrons = matchFaction(russianSnapshot, files['NEC.json']).ru;
  for (const id of ['000000815', '000001128']) {
    assert.match(necrons.detachments[id].rules[`${id}:rule`].text, /NEKROSOR AMMENTAR получают Strategic Commander/);
  }
  const newer = { ...russianSnapshot, source: { ...russianSnapshot.source, dataVersion: 996 } };
  assert.notEqual(matchFaction(newer, files['GC.json']).ru.rules['whr:rule:cult-ambush']?.src, 'warphub');
  const sisters = files['AS.json'];
  const canoness = sisters.datasheets.find((unit: { name: string }) => unit.name === 'Canoness');
  const commander = 'gw:rule:strategic-commander';
  assert.ok(canoness.abilities.some((ability: { ref?: string }) => ability.ref === commander));
  assert.ok(sisters.armyRules.includes(commander));
  assert.match(sisters.rules[commander].text, /WARLORD and has not been destroyed/);
  assert.ok(!canoness.abilities.some((ability: { name: string }) => ability.name === 'Sacred Command'));
  const leaderRu = matchFaction(russianSnapshot, sisters).ru.datasheets[canoness.id].abilities['Tactical Leader'];
  assert.match(leaderRu.text, /Один раз за боевой раунд на армию.*1 CP/);
  assert.equal(run().changed, 0);
  const applied = run().applied[0];
  assert.equal(applied.source.fingerprint, config.fingerprint);
  assert.deepEqual(applied.scope, [...new Set(snapshot.items.map((item: { army: string }) => item.army))].sort());

  const changedBase = loadFiles();
  const last = snapshot.items.at(-1);
  const target = last.path.slice(0, -1).reduce(
    (object: Record<string, unknown>, key: string) => object[key],
    changedBase[`${last.army}.json`],
  );
  target[last.path.at(-1)] = 'changed before';
  const before = JSON.stringify(changedBase);
  assert.throws(() => apply40kUpdates(changedBase, {}, { officialUpdates: config }, { snapshotDir }), /officialUpdates/);
  assert.equal(JSON.stringify(changedBase), before);
  assert.throws(() => apply40kUpdates(files, {}, {
    officialUpdates: { ...config, fingerprint: 'invalid' },
  }, { snapshotDir }), /SHA-256/);
});

test('Пустой снимок WH Rules нельзя принять за успешную сверку', () => {
  assert.throws(() => checkWhrulesSnapshot({ ...loadSnapshot('whrules-1008.json'), factions: {} }), /нет инфолистов/);
});
