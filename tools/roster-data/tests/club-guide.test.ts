import { seatEstimate } from '../../../client/src/utils/seatEstimate';
import { expect, test } from 'bun:test';
import { readMemo, writeMemo } from '../../../client/src/features/roster/ui/common/privateMemo';
import { guidePlayer } from '../../../client/src/features/roster/ui/common/guidePlayers';
import type { OnlineGame } from '../../../client/src/features/roster/online';

test('личные заметки находятся по аккаунту, системе и ростеру и удаляются отдельно', () => {
  const entries = new Map<string, string>();
  const store = () => ({
    setItem: (id: string, data: string) => {
      entries.set(id, data);
    },
    removeItem: (id: string) => {
      entries.delete(id);
    },
    getItem: (id: string) => entries.get(id) ?? null,
  });
  const key = 'me:40k:r1';
  const content = { pins: ['ability-hits'], note: 'Проверить расстановку' };
  expect(writeMemo(key, content, store)).toBe(true);
  for (const other of ['me:40k:r2', 'other:40k:r1', 'me:aos:r1', ''])
    expect(readMemo(other, store)).toEqual({ pins: [], note: '' });
  expect(readMemo(key, store)).toEqual(content);
  expect(writeMemo(key, { pins: [], note: '' }, store)).toBe(true);
  expect(entries.size).toBe(0);
  expect(
    writeMemo(key, content, () => {
      throw Error('locked');
    }),
  ).toBe(false);
  expect(
    readMemo(key, () => {
      throw Error('locked');
    }),
  ).toEqual({ pins: [], note: '' });
});

test('памятка берёт согласованный снимок и не подставляет чужой локальный ростер', () => {
  const room = {
    bookingSystem: 'kt',
    playerSeat: 'p1',
    players: { p1: { name: '1' }, p2: { name: '2' } },
    lineups: { p2: { system: 'kt', code: 'agreed', name: 'Opp' } },
  } as unknown as OnlineGame;
  const local = [{ id: 'secret', name: 'Mine', encode: () => 'private' }];
  const player = { roster: { code: 'setup', rosterId: 'secret' } };
  expect(guidePlayer('kt', 'p2', player, local, room).preview()).toBe('agreed');
  expect(guidePlayer('kt', 'p2', { rosterId: 'secret' }, local, { ...room, lineups: null }).ready).toBe(false);
});

test('цена места делит стол и время, но не личную аренду', () => {
  const price = {
    unitPrice: 1000,
    billingMode: 'per_table',
    extraHourPrice: 200,
    armyRentalPricePer1000: 100,
  } as const;
  expect(seatEstimate(price, 2, 1)).toBe('600 ₽');
  expect(seatEstimate(price, 2, 1, 1500)).toBe('750 ₽');
  expect(seatEstimate({ ...price, billingMode: 'per_guest', unitPrice: 500 }, 2, 1)).toBe('600 ₽');
  expect(seatEstimate(undefined, 2, 0)).toBeNull();
});
