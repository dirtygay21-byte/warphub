import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';

const metadata = { site: 'https://wh-rules.ru', ruleSet: 'fixture', dataVersion: 1008, mfm: '1.7' };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const modules = {
  'data/factions/example.js': { example: { en: { slug: 'example', name: 'Example', detachments: [{ name: 'Formation' }] } } },
  'data/factions/ru/example.js': { default: { detachments: [{ name: 'Формация' }] } },
  'data/datasheets/example.js': { default: [{ name: 'Scout', points: [{ models: 1, points: 15 }] }] },
  'data/datasheets/ru/example.js': { default: { scout: { abilities: { Advance: 'Манёвр' } } } },
  'data/roster/example.js': { default: { units: [{ id: 'scout', defaults: [[0, [1]]] }] } },
  'data/roster/items.js': { default: { items: ['Other', 'Knife'], texts: [] } },
  'data/reference.js': { coreAbilities: { en: [{ name: 'Stealth', fullText: 'Rule' }], ru: [{ fullText: 'Правило' }] } },
  'data/glossary.js': { default: { base: { term: 'Base', en: 'Base', ru: 'Подставка' } } },
  'data/ownWeaponAbilities.js': { default: { Attack: [{ en: 'Attack', ru: 'Атака' }] } },
};

async function collect(kind: string, key: string, overrides: Record<string, unknown> = {}) {
  const sources: Record<string, unknown> = { ...modules, ...overrides };
  const window: Record<string, unknown> = {
    __whrulesBundle: {
      metadata, slugs: ['example'],
      async load(file: string, hashes: Record<string, string>) {
        const value = sources[file];
        assert.ok(value, file);
        hashes[file] = hash(value);
        return value;
      },
    },
  };
  const script = readFileSync(new URL('../scripts/whrules-extract-' + kind + '.js', import.meta.url), 'utf8');
  await runInNewContext(script, { window, crypto, TextEncoder, Blob, Response, CompressionStream, btoa });
  const result = window[key] as string;
  assert.equal(gunzipSync(Buffer.from(window[key + 'Gz'] as string, 'base64')).toString(), result);
  const { fingerprint, ...data } = JSON.parse(result);
  assert.equal(hash(data), fingerprint);
  assert.deepEqual(data.source, metadata);
  assert.ok(Object.keys(data.assets).length > 0);
  for (const [file, digest] of Object.entries(data.assets)) assert.equal(digest, hash(sources[file]));
  return data;
}

test('WH Rules collectors share a versioned source and verify portable snapshots', async () => {
  const full = await collect('full', '__whrulesFull');
  assert.equal(full.factions.example.datasheets[0].name, 'Scout');
  const ru = await collect('ru', '__whrulesRu');
  assert.equal(ru.factions.example.datasheets.scout.abilities.Advance, 'Манёвр');
  const roster = await collect('roster', '__whrulesRoster');
  assert.deepEqual(roster.items, { 1: 'Knife' });
  const glossary = await collect('glossary', '__whrulesGlossary');
  assert.equal(glossary.coreAbilities[0].ru.fullText, 'Правило');
});

test('WH Rules rejects missing translations, empty units and misaligned core rules', async () => {
  await assert.rejects(collect('ru', '__whrulesRu', { 'data/factions/ru/example.js': { default: {} } }), /Неполные русские/);
  await assert.rejects(collect('roster', '__whrulesRoster', { 'data/roster/example.js': { default: { units: [] } } }), /Нет юнитов/);
  await assert.rejects(collect('glossary', '__whrulesGlossary', { 'data/reference.js': { coreAbilities: { en: [{}], ru: [] } } }), /coreAbilities/);
});
