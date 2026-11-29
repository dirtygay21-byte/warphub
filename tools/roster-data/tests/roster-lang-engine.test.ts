// RU/EN 40K (29.11.2026): сообщения движка игры и стола Test Army — по-английски в режиме EN, по-русски по умолчанию.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withLang } from '../../../client/src/features/roster/engine/lang';
import { replay } from '../../../client/src/features/roster/game/reducer';
import { catalog, created, log } from './game-helpers';

const ROOT = join(import.meta.dirname, '../../../client/src/features/roster');
const CYR = /[А-Яа-яЁё]/;

test('ошибка журнала: по умолчанию по-русски, в режиме en — по-английски', () => {
  const bad = replay([], catalog);
  assert.ok(!bad.ok && CYR.test(bad.error));
  const en = withLang('en', () => replay([], catalog));
  assert.ok(!en.ok && !CYR.test(en.error), !en.ok ? en.error : '');
  // повтор создания игры — ошибка из applyEvent
  const twice = [...log(created), { ...log(created)[0]!, seq: 2, id: 'dup' }];
  const r = withLang('en', () => replay(twice, catalog));
  assert.ok(!r.ok && !CYR.test(r.error), !r.ok ? r.error : '');
});

test('каждая пара tr / tl / tx / t(ru, en): английская часть без кириллицы', () => {
  const files = [
    ...['game', 'testarmy'].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith('.ts')).map((f) => join(ROOT, d, f))),
    ...['ui/game', 'ui/testarmy'].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => /\.tsx?$/.test(f)).map((f) => join(ROOT, d, f))),
    join(ROOT, 'ui/Battlefield.tsx'),
    join(ROOT, 'ui/MissionCard.tsx'),
  ];
  const pair = /\b(?:tr|tl|tx|t)\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(['"])((?:(?!\2)[^\\]|\\.)*)\2\s*\)/g;
  let n = 0;
  const bad: string[] = [];
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(pair)) {
      n++;
      if (CYR.test(m[3]!)) bad.push(`${f.slice(ROOT.length + 1)}: ${m[0].slice(0, 120)}`);
    }
  }
  assert.ok(n > 600, `пар найдено: ${n}`);
  assert.deepEqual(bad, []);
});
