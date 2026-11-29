// Warcry в русском интерфейсе (вариант А, 28.11.2026): «Victory condition (Условие победы)» — английский термин, перевод в скобках.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wc } from '../../../client/src/features/roster/skirmish/wcTerms';
import { rulesWarcry } from '../../../client/src/features/roster/testarmy/simSystems';
import { ACTION_LABEL, GROUP_LABEL } from '../../../client/src/features/roster/warcrygame';

const UI = join(import.meta.dirname, '../../../client/src/features/roster/ui');
const FORMAT = /^[A-Za-z ]+ \([А-Яа-яЁё «»]+\)$/;

test('wc(): английское название + перевод в скобках; неизвестный термин — как есть', () => {
  assert.equal(wc('Victory condition'), 'Victory condition (Условие победы)');
  assert.equal(wc('Nonexistent'), 'Nonexistent');
  for (const v of [...Object.values(GROUP_LABEL), ...Object.values(ACTION_LABEL)]) assert.match(v, FORMAT, v);
});

test('Test Army Warcry: фазы и действия — в формате «English (Русский)»', () => {
  for (const p of rulesWarcry.phases) assert.match(p.label, FORMAT, p.label);
  const acts = rulesWarcry.actions({ phase: 'combat', active: true, placed: true, flags: {}, engaged: false, nearestEnemy: 20, move: 4, leadership: null } as never);
  for (const a of acts) assert.match(a.label, FORMAT, a.label);
});

test('экраны Warcry: термины в подписях не остаются голым английским', () => {
  const terms = ['Deployment map', 'Victory condition', 'Twist', 'Matched play', 'Battleplan', 'Ability dice', 'Terrain card', 'Alternative rules', 'Move', 'Tough', 'Wounds', 'Double', 'Triple', 'Quad', 'Reaction', 'Passive', 'Chaos', 'Order', 'Death', 'Destruction'];
  for (const f of ['warcry/WarcryFullGameScreen.tsx', 'warcry/WarcryEditor.tsx', 'warcry/WarcryList.tsx', 'skirmish/WarcryTerrainSetup.tsx']) {
    const src = readFileSync(join(UI, f), 'utf8');
    const bare = terms.filter((t) => src.includes(`label="${t}"`) || src.includes(`title="${t}"`) || src.includes(`label: '${t}'`) || src.includes(`: '${t}',`) || src.includes(`: '${t}' }`));
    assert.deepEqual({ f, bare }, { f, bare: [] });
  }
});
