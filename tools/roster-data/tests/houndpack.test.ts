import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeRoster, makeLookup } from '../../../client/src/features/roster/engine/compute';
import { addUnit, duplicateUnit, newRoster, sanitizeRoster } from '../../../client/src/features/roster/engine/roster';
// @ts-expect-error — .mjs без типов
import { applyOfficial40kUpdates } from '../scripts/official-40k.mjs';
import type { FactionData } from '../../../client/src/features/roster/engine/types';

test('Marked Prey grants Warlord and Enhancement eligibility only to three selected War Dogs', () => {
  const factionsDir = new URL('../../../backend/roster-data/f/', import.meta.url);
  const snapshotsDir = new URL('../40k/', import.meta.url);
  const files: Record<string, FactionData> = Object.fromEntries(
    readdirSync(factionsDir).filter((name) => name.endsWith('.json')).map(
      (name) => [name, JSON.parse(readFileSync(new URL(name, factionsDir), 'utf8'))],
    ),
  );
  const faction = structuredClone(files['QT.json']);
  const original = makeLookup(faction);
  const detachment = faction.detachments.find((d) => d.name === 'Houndpack Lance')!;
  const dog = faction.datasheets.find((d) => d.name === 'War Dog Brigand' && d.group === 'own')!;
  const enhancement = faction.enhancements.find((e) => e.detachment === detachment.id && e.name === 'Final Howl')!;
  const ref = 'gw:rule:strategic-commander';
  const { officialUpdates } = JSON.parse(readFileSync(new URL('curated.json', snapshotsDir), 'utf8'));
  const config = { ...officialUpdates, enabled: true };
  applyOfficial40kUpdates(files, config, fileURLToPath(snapshotsDir));
  assert.equal(applyOfficial40kUpdates(files, config, fileURLToPath(snapshotsDir)).changed, 0);
  assert(files['QT.json'].rules[ref]?.text);
  const december = makeLookup(files['QT.json']);
  let roster = { ...newRoster(faction.id), detachmentIds: [detachment.id] };
  for (let i = 0; i < 4; i++) roster = addUnit(roster, dog);
  assert(!computeRoster(roster, original).issues.some((i) => i.code === 'houndpack-characters'));
  assert(computeRoster(roster, december).issues.some((i) => i.code === 'houndpack-characters'));
  roster.units.slice(0, 3).forEach((unit) => { unit.houndpackCharacter = true; });
  roster.warlordUid = roster.units[0].uid;
  roster.units[0].enhancementId = enhancement.id;
  const result = computeRoster(sanitizeRoster(roster)!, december);
  assert.deepEqual(result.units.map((u) => !!u.ds?.character), [true, true, true, false]);
  assert(result.units.every((u) => u.isBattleline));
  assert(result.units[0].ds?.abilities.some((a) => a.ref === ref));
  assert(result.units[0].ds?.enhancements.includes(enhancement.id));
  assert(!result.issues.some((i) => ['houndpack-characters', 'warlord-char', 'enh-elig'].includes(i.code)));
  assert.equal(duplicateUnit(roster, roster.units[0].uid).units[1].houndpackCharacter, undefined);
  roster.units[3].enhancementId = enhancement.id;
  assert(computeRoster(roster, december).issues.some((i) => i.code === 'houndpack-enhancement'));
  roster.units[3].houndpackCharacter = true;
  assert(computeRoster(roster, december).issues.some((i) => i.code === 'houndpack-characters'));
});
