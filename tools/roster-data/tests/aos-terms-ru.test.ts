// Age of Sigmar в русском интерфейсе (вариант А, 29.11.2026): «Regiment of Renown (Полк славы)» — английский термин, перевод в скобках.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aos, aosRu } from '../../../client/src/features/roster/aos/aosTerms';
import { LORE_LABEL } from '../../../client/src/features/roster/aos/rules';

const UI = join(import.meta.dirname, '../../../client/src/features/roster/ui');

test('aos(): английское название + перевод в скобках; неизвестный термин — как есть', () => {
  assert.equal(aos('Regiment of Renown'), 'Regiment of Renown (Полк славы)');
  assert.equal(aos('Priority roll'), 'Priority roll (Бросок приоритета)');
  assert.equal(aos('Nonexistent'), 'Nonexistent');
  assert.equal(aosRu('Battle Formation'), 'Боевое построение');
  for (const l of Object.values(LORE_LABEL)) assert.match(l, /^[A-Za-z ]+ \([А-Яа-яЁё ]+\)$/, l);
});

test('экраны AoS: термины правил не остаются только по-русски', () => {
  const ru = ['Полк славы', 'Боевое построение', 'Террейн фракции', 'Лимит очков', 'Батлплан', 'Генерал', 'Варскролл', 'Пехота', 'Кавалерия', 'Монстры', 'Атакующий', 'Защитник', 'Уровень ярости', 'Способности', 'Призыв', 'Вспомогательные юниты', 'Вспомогательный юнит'];
  const files = ['aos/AosEditor.tsx', 'aos/AosList.tsx', 'aos/AosPanels.tsx', 'aos/AosPicker.tsx', 'aos/AosSheets.tsx', 'aos/AosTerrainGuide.tsx', 'aos/AosUnitCard.tsx', 'aosgame/AosSetup.tsx', 'aosgame/AosTracker.tsx', 'aosgame/BattleplanMap.tsx'];
  for (const f of files) {
    const src = readFileSync(join(UI, f), 'utf8');
    const bare = ru.filter((t) => [`"${t}"`, `'${t}'`, `>${t}<`].some((q) => src.includes(q)));
    assert.deepEqual({ f, bare }, { f, bare: [] });
  }
  const tracker = readFileSync(join(UI, 'aosgame/AosTracker.tsx'), 'utf8');
  assert.ok(!/priority сами|Бросить priority|' · underdog'|label="CP"/.test(tracker));
});
