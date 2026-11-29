// Kill Team в русском интерфейсе (вариант А, 28.11.2026): «Crit Op (Критическая операция)» — английский термин, перевод в скобках.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kt, ktRu } from '../../../client/src/features/roster/skirmish/ktTerms';
import { rulesKt } from '../../../client/src/features/roster/testarmy/simSystems';

const UI = join(import.meta.dirname, '../../../client/src/features/roster/ui');

test('kt(): английское название + перевод в скобках; неизвестный термин — как есть', () => {
  assert.equal(kt('Crit Op'), 'Crit Op (Критическая операция)');
  assert.equal(kt('Turning point'), 'Turning point (Поворотный момент)');
  assert.equal(kt('Nonexistent'), 'Nonexistent');
  assert.equal(ktRu('Tac Op'), 'Тактическая операция');
});

test('Test Army Kill Team: фазы и действия — в формате «English (Русский)»', () => {
  for (const p of rulesKt.phases) assert.match(p.label, /^[A-Za-z ]+ \([А-Яа-яЁё ]+\)$/, p.label);
  const acts = rulesKt.actions({ phase: 'firefight', active: true, placed: true, flags: {}, engaged: false, nearestEnemy: 20, move: 6, leadership: null, apl: 2 } as never);
  for (const a of acts) assert.match(a.label, /^[A-Za-z ]+ \([А-Яа-яЁё ]+\)$/, a.label);
});

test('экраны Kill Team: термины в подписях не остаются голым английским', () => {
  const terms = ['Crit Op', 'Kill Op', 'Tac Op', 'Primary op', 'Killzone', 'Drop zone', 'Kill team', 'Turning point', 'Move', 'Save', 'Wounds', 'Home', 'Centre', 'Enemy', 'Strategy', 'Firefight'];
  for (const f of ['kt/KtFullGameScreen.tsx', 'kt/KtEditor.tsx', 'kt/KtList.tsx', 'skirmish/KtMap.tsx']) {
    const src = readFileSync(join(UI, f), 'utf8');
    const bare = terms.filter((t) => src.includes(`label="${t}"`) || src.includes(`title="${t}"`) || src.includes(`label: '${t}'`) || src.includes(`? '${t}' :`) || src.includes(`: '${t}'}`));
    assert.deepEqual({ f, bare }, { f, bare: [] });
  }
});
