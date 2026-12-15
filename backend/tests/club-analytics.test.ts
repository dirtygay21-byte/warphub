import { expect, test } from 'bun:test';
import {
  available,
  dayOf,
  forecast,
  gameWeekdays,
  periods,
  summarize,
  type Booking,
  type Payment,
} from '../src/modules/analytics/report';
import { curatorRule } from '../src/config/admin-areas';

const at = (day: number, hour: number) => new Date(Date.UTC(2026, 11, day, hour - 5));
const now = at(8, 12);
const ranges = periods('2026-11-30', '2026-12-06', now);
const days = gameWeekdays([[1, 2, 3, 4, 5, 6, 7]]);
const game = (id: string, props: Partial<Booking> = {}): Booking => ({
  id,
  serviceId: 1,
  tableId: 1,
  name: 'A',
  startsAt: at(5, 12),
  endsAt: at(5, 17),
  status: 'confirmed',
  attendance: 'came',
  result: false,
  extraHours: 1,
  paid: 62500,
  bill: 62500,
  ...props,
});
const payment = (amount: number, day = 5): Payment => ({
  id: 'p',
  reservationId: 'r',
  amount,
  service: 'Покраска',
  cancelled: false,
  createdAt: at(day, 0),
});
const summary = (games: Booking[], payments: Payment[] = []) => summarize(ranges.selected, now, days, games, payments);

test('границы календаря Екатеринбурга и равный предыдущий период', () => {
  expect(dayOf(ranges.previous.start)).toBe('2026-11-23');
  expect(dayOf(ranges.month.end)).toBe('2027-01-01');
  expect(dayOf(periods('2024-02-29', '2024-02-29', now).month.end)).toBe('2024-03-01');
  expect(summary([], [payment(700, 6), payment(800, 7)])).toMatchObject({ days: 7, workDays: 3, received: 700 });
  expect(() => periods('2026-02-29', '2026-12-06', now)).toThrow();
  expect(() => periods('2026-12-06', '2026-12-05', now)).toThrow();
  expect(() => periods('2026-12-06', '2026-12-09', now)).toThrow();
  expect(() => periods('2025-01-01', '2026-12-06', now)).toThrow();
});
test('два игрока, продление, отмена и оплата другой услуги', () => {
  const r = summary([game('1'), game('2'), game('3', { status: 'cancelled' })], [payment(125000), payment(50000)]);
  expect(r).toMatchObject({ count: 1, total: 125000, received: 175000, average: 125000, cancelled: ['3'] });
  expect(r.sessions[0]?.extra).toBe(1);
  expect(forecast(r, [])).toMatchObject({ needed: 35, required: 36, shortage: 35, pace: null });
});
test('явка, неизвестные, противоречивые, текущие и сыгранные по лиге', () => {
  const r = summary([
    game('1', { attendance: 'no_show' }),
    game('2', { tableId: 2, attendance: null }),
    game('3', { tableId: 3, attendance: null, result: true }),
    game('4', { tableId: 4, endsAt: at(8, 13) }),
    game('5', { tableId: 5 }),
    game('6', { tableId: 5, attendance: 'no_show' }),
    game('7', { tableId: null }),
  ]);
  expect(r.sessions.map((s) => s.state)).toEqual(['absent', 'unknown', 'result', 'active', 'conflict']);
  expect(r.excluded).toEqual(['7']);
  expect(r.count).toBe(1);
});
test('пустая история, платёж по отменённой записи и выполненная цель', () => {
  expect(forecast(summary([]), []).needed).toBeNull();
  expect(summary([game('1', { paid: 0 })]).average).toBeNull();
  const r = summary([], [{ ...payment(4500000), cancelled: true }]);
  expect(r.cash[0]?.cancelled).toBe(true);
  expect(forecast(r, [])).toMatchObject({ gap: 0, needed: 0, pace: 0, shortage: 0 });
});
test('до копейки без округления среднего чека', () => {
  const games = [game('1', { paid: 33333 }), game('2', { paid: 33334, tableId: 2 })];
  expect(forecast(summary(games, [payment(4500000 - 66667)]), []).needed).toBe(2);
  expect(forecast(summary(games, [payment(4500000 - 66668)]), []).needed).toBe(3);
});
test('пятница, пересечения с бронью, покраской и границей месяца', () => {
  const slots = available(
    { start: at(4, 0), end: at(6, 0) },
    at(4, 10),
    days,
    [
      { id: 1, name: 'A', category: 'wh' },
      { id: 2, name: 'B', category: 'small' },
    ],
    [{ tableId: 1, startsAt: at(5, 13), endsAt: at(5, 15) }],
    [{ startsAt: at(5, 12), endsAt: at(5, 16) }],
  );
  expect(slots.map((s) => s.table + s.start.slice(8, 13))).toEqual(['A04T20', 'A05T15', 'A05T19', 'B04T20', 'B05T16', 'B05T20']);
  expect(forecast(summary([game('1')]), slots).openDays).toBe(2);
});
test('доступ к финансам закрыт для кураторов', () => {
  expect(curatorRule('GET', '/admin/analytics').kind).toBe('deny');
});
