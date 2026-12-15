import {
  buildSlotTimes,
  formatLocalIso,
  getAllowedWeekdays,
  isoWeekday,
  localDateTimeToUtc,
  overlapsInterval,
  parseDateParam,
  tableGameKey,
  toLocalDateParts,
  type TableBlock,
} from '../booking/rules';

const DAY = 86_400_000;
const TARGET = 4_500_000; // Все суммы внутри отчёта в копейках.
export const dayOf = (date: Date) => formatLocalIso(date).slice(0, 10);
const midnight = (day: string) => localDateTimeToUtc(parseDateParam(day), 0, 0);
const shift = (day: Date, n: number) => new Date(day.getTime() + n * DAY);
export type Period = { start: Date; end: Date };
export function periods(from: string, to: string, now: Date) {
  const start = midnight(from);
  const end = shift(midnight(to), 1);
  const days = (end.getTime() - start.getTime()) / DAY;
  if (days < 1 || days > 366 || to > dayOf(now) || from < '2000-01-01') throw new Error('Invalid range');
  const first = { ...parseDateParam(to), day: 1 };
  return {
    selected: { start, end },
    previous: { start: shift(start, -days), end: start },
    month: { start: localDateTimeToUtc(first, 0, 0), end: localDateTimeToUtc({ ...first, month: first.month + 1 }, 0, 0) },
  };
}

const inside = (p: Period, d: Date) => d >= p.start && d < p.end;
export type Payment = {
  id: string;
  reservationId: string;
  service: string;
  createdAt: Date;
  amount: number;
  cancelled: boolean;
};
export type Booking = {
  id: string;
  serviceId: number;
  tableId: number | null;
  name: string | null;
  startsAt: Date;
  endsAt: Date | null;
  status: string;
  attendance: string | null;
  extraHours: number;
  paid: number | null;
  bill: number | null;
  result: boolean;
};
const sum = (rows: { amount: number }[]) => rows.reduce((n, row) => n + row.amount, 0);

function verdict(rows: Booking[], now: Date) {
  if (rows.some((r) => r.status !== 'confirmed' || !r.endsAt)) return 'unknown';
  if (rows.some((r) => r.endsAt && r.endsAt > now)) return 'active';
  if (rows.some((r) => r.attendance === 'no_show')) {
    return rows.every((r) => r.attendance === 'no_show' && !r.result) ? 'absent' : 'conflict';
  }
  if (rows.some((r) => r.result)) return 'result';
  return rows.every((r) => r.attendance === 'came') ? 'came' : 'unknown';
}

export function summarize(p: Period, now: Date, weekdays: number[], bookings: Booking[], payments: Payment[]) {
  const stop = new Date(Math.min(p.end.getTime(), shift(midnight(dayOf(now)), 1).getTime()));
  const days = (stop.getTime() - p.start.getTime()) / DAY;
  let workDays = 0;
  for (let date = p.start; date < stop; date = shift(date, 1)) {
    if (weekdays.includes(isoWeekday(toLocalDateParts(date)))) workDays++;
  }
  // Один и тот же платёж может относиться к игре прошлого месяца и кассе текущего.
  const cash = payments.filter((r) => inside(p, r.createdAt));
  const outside = new Map<string, Payment[]>();
  for (const payment of payments) {
    if (inside(p, payment.createdAt)) continue;
    const list = outside.get(payment.reservationId) ?? [];
    list.push(payment);
    outside.set(payment.reservationId, list);
  }
  const groups = new Map<string, Booking[]>();
  const excluded: string[] = [];
  const cancelled: string[] = [];
  for (const row of bookings) {
    if (!inside(p, row.startsAt)) continue;
    if (row.status === 'cancelled') {
      cancelled.push(row.id);
      continue;
    }
    const key = tableGameKey(row.serviceId, row.tableId, row.startsAt);
    if (!key) {
      excluded.push(row.id);
      continue;
    }
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const sessions = Array.from(groups.values(), (rows) => {
    const first = rows[0]!;
    const state = verdict(rows, now);
    const amount = rows.reduce((n, r) => n + (r.paid ?? 0), 0);
    const complete = rows.every((r) => r.bill !== null && r.paid === r.bill);
    return {
      when: formatLocalIso(first.startsAt),
      table: first.name ?? '#' + first.tableId,
      ids: rows.map((r) => r.id),
      extra: Math.max(...rows.map((r) => r.extraHours)),
      state,
      amount,
      complete,
      weekday: isoWeekday(toLocalDateParts(first.startsAt)),
      outside: rows
        .flatMap((r) => outside.get(r.id) ?? [])
        .map((p) => ({
          id: p.id,
          amount: p.amount,
          createdAt: formatLocalIso(p.createdAt),
        })),
    };
  });
  const played = sessions.filter((s) => s.state === 'came' || s.state === 'result');
  const total = sum(played);
  const count = played.length;
  const uncertain = played.filter((s) => !s.complete).length;
  const received = sum(cash);
  return {
    from: dayOf(p.start),
    to: dayOf(shift(stop, -1)),
    days,
    workDays,
    count,
    received,
    total,
    uncertain,
    average: count && (total > 0 || !uncertain) ? total / count : null,
    sessions,
    excluded,
    cancelled,
    cash: cash.map((r) => ({ ...r, createdAt: formatLocalIso(r.createdAt) })),
  };
}

export type Slot = { day: string; tableId: number; table: string; start: string; end: string };
export function available(
  p: Period,
  now: Date,
  weekdays: number[],
  tables: { id: number; name: string; category: string }[],
  blocks: TableBlock[],
  painting: Omit<TableBlock, 'tableId'>[],
): Slot[] {
  const slots: Slot[] = [];
  // Равная длительность. Самый ранний свободный старт оставляет максимум места для следующих партий.
  for (const table of tables) {
    const busy = blocks.filter((b) => b.tableId === table.id);
    let next = now;
    for (let date = p.start; date < p.end; date = shift(date, 1)) {
      const parts = toLocalDateParts(date);
      if (!weekdays.includes(isoWeekday(parts))) continue;
      for (const slot of buildSlotTimes(parts, 240)) {
        if (slot.startsAt <= now || slot.startsAt < next || slot.endsAt > p.end) continue;
        if (busy.some((b) => overlapsInterval(slot, b))) continue;
        if (table.category === 'small' && painting.some((b) => overlapsInterval(slot, b))) continue;
        slots.push({
          day: dayOf(date),
          tableId: table.id,
          table: table.name,
          start: formatLocalIso(slot.startsAt),
          end: formatLocalIso(slot.endsAt),
        });
        next = slot.endsAt;
      }
    }
  }
  return slots;
}

export function forecast(month: ReturnType<typeof summarize>, slots: Slot[]) {
  const gap = Math.max(0, TARGET - month.received);
  const games = (amount: number) => (amount === 0 ? 0 : month.total > 0 ? Math.ceil((amount * month.count) / month.total) : null);
  const needed = games(gap);
  const openDays = new Set(slots.map((s) => s.day)).size;
  return {
    target: TARGET,
    gap,
    needed,
    required: games(TARGET),
    slots,
    openDays,
    shortage: needed === null ? null : Math.max(0, needed - slots.length),
    pace: needed === 0 ? 0 : needed !== null && openDays ? needed / openDays : null,
  };
}

export function gameWeekdays(schedules: number[][]) {
  return [...new Set(schedules.flatMap((days) => getAllowedWeekdays(days)))];
}
