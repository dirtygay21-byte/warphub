import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// @ts-expect-error — .mjs без типов
import { applyOfficial40kUpdates } from '../scripts/official-40k.mjs';
// @ts-expect-error — .mjs без типов
import { latestRuSnapshot, matchFaction, readRuSnapshot } from '../scripts/whrules-ru.mjs';

test('December translations match the staged English texts and resolve army-rule gaps', () => {
  const snapshotDir = new URL('../40k/', import.meta.url);
  const factionsDir = new URL('../../../backend/roster-data/f/', import.meta.url);
  const read = (file: URL) => JSON.parse(readFileSync(file, 'utf8'));
  const files = Object.fromEntries(readdirSync(factionsDir).filter((file) => file.endsWith('.json')).map(
    (file) => [file, read(new URL(file, factionsDir))],
  ));
  const { officialUpdates } = read(new URL('curated.json', snapshotDir));
  const { items } = read(new URL('gw-v1.7-ru.json', snapshotDir));
  applyOfficial40kUpdates(files, { ...officialUpdates, enabled: true }, fileURLToPath(snapshotDir));

  // Validate the original English hashes against the snapshot these corrections were written for.
  const snap = readRuSnapshot(fileURLToPath(new URL('whrules-995-ru.json', snapshotDir)));
  const overlays = new Map();
  for (const { army, kind, ids: [id, ability], text, name } of items) {
    const faction = files[`${army}.json`];
    if (!overlays.has(army)) overlays.set(army, matchFaction(snap, faction));
    const { ru, missing } = overlays.get(army);
    if (kind === 'transport') {
      assert.equal(ru.datasheets[id]?.transport, text, [army, id].join('/'));
      assert.ok(ru.datasheets[id]?.warphub.includes('transport'));
      continue;
    }
    const entry = kind === 'rules' ? ru.rules[id]
      : kind === 'enhancements' || kind === 'stratagems' ? ru[kind][id]
      : kind === 'detachments' ? ru.detachments[id]?.rules?.[ability]
      : ru.datasheets[id]?.abilities?.[ability];
    assert.equal(entry?.text, text, [army, id, ability].join('/'));
    assert.equal(entry?.src, 'warphub');
    if (name) assert.equal(entry?.name, name);
    if (kind === 'rules') assert(!missing.armyRules.includes(faction.rules[id].name));
  }
});

test('1008 keeps the published upgrade text and fills missing shared abilities only on an English match', () => {
  const { snap } = latestRuSnapshot();
  const faction = (id: string) => JSON.parse(readFileSync(new URL('../../../backend/roster-data/f/' + id + '.json', import.meta.url), 'utf8'));
  const tyr = faction('TYR');
  const enhanced = matchFaction(snap, tyr).ru.enhancements['000008404004'];
  assert.match(enhanced.text, /баллистический навык/);
  assert.equal(enhanced.src, undefined);
  const sisters = faction('AS');
  const allied = sisters.datasheets.find((d: { name: string }) => d.name === 'Inquisitor Coteaz');
  const ability = () => matchFaction(snap, sisters).ru.datasheets[allied.id].abilities['Tactical Leader'];
  assert.match(ability().text, /базовой стратагемы/);
  allied.abilities.find((a: { name: string }) => a.name === 'Tactical Leader').text += ' Changed.';
  assert.equal(ability(), undefined);
  for (const { id } of JSON.parse(readFileSync(new URL('../../../backend/roster-data/index.json', import.meta.url), 'utf8')).factions) {
    const data = faction(id);
    const { ru } = matchFaction(snap, data);
    for (const d of data.datasheets) {
      if (!d.abilities.some((a: { name: string }) => a.name === 'Tactical Leader')) continue;
      assert.ok(ru.datasheets[d.id]?.abilities?.['Tactical Leader']?.text, id + '/' + d.name);
      assert.ok(ru.rules['gw:rule:strategic-commander']?.text, id);
    }
  }
});
