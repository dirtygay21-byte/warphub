import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRosters, versionsOf } from '../../../client/src/features/roster/rosterMerge';

const original = { id: 'one', name: 'Army', updatedAt: 1, units: ['A'] };
const a = { ...original, updatedAt: 2, units: ['B'] };
const b = { ...original, updatedAt: 2, units: ['C'] };
const deleted = new Set<string>();

test('Синхронизация двух устройств сохраняет обе правки даже при одинаковом времени', async () => {
  const base = await versionsOf([original]);
  for (const saving of [false, true]) {
    const { list } = await mergeRosters([a], [b], base, deleted, saving);
    assert.equal(list.length, 2);
    const draft = list.find((x) => x.id !== 'one')!;
    assert.match(draft.name, /^Черновик/);
    assert.deepEqual(draft.units, saving ? b.units : a.units);
    const again = await mergeRosters([a], list, base, deleted, saving);
    assert.equal(again.list.length, 2);
  }
});

test('Односторонние изменения не создают черновики, даже если часы отстают', async () => {
  const base = await versionsOf([original]);
  const stale = { ...original, updatedAt: 99 };
  assert.deepEqual((await mergeRosters([a], [stale], base, deleted)).list, [a]);
  assert.deepEqual((await mergeRosters([stale], [a], base, deleted)).list, [a]);
  const withSummary = { ...original, summary: { points: 90 } };
  assert.deepEqual(await versionsOf([withSummary]), base);
});

test('Удаление имеет приоритет, ростеры другого устройства сохраняются', async () => {
  const cloudOnly = { ...original, id: 'other' };
  const base = await versionsOf([original]);
  assert.deepEqual((await mergeRosters([a], [b, cloudOnly], base, new Set(['one']), true)).list, [cloudOnly]);
  assert.deepEqual((await mergeRosters([], [cloudOnly], {}, deleted)).list, [cloudOnly]);
});

test('Первое слияние старых данных сохраняет разные версии и не дублирует равные', async () => {
  assert.equal((await mergeRosters([a], [b], {}, deleted)).list.length, 2);
  assert.equal((await mergeRosters([a], [{ ...a, updatedAt: 4 }], {}, deleted)).list.length, 1);
});

test('Обрыв после записи облачного черновика не создаёт вторую копию при повторе', async () => {
  const base = await versionsOf([original]);
  const attempt = await mergeRosters([a], [b], base, deleted, true);
  const draft = attempt.list.find((x) => x.id !== 'one')!;
  const retry = await mergeRosters([a], [b, draft], base, deleted);
  assert.deepEqual(retry.list, attempt.list);
});
