import { and, asc, eq, gt, gte, inArray, lt, lte, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  disciplinesTable as discipline,
  gameResultsTable as result,
  reservationPaymentsTable as pay,
  reservationPricingTable as bill,
  reservationsTable as r,
  servicesTable as service,
  tablesTable as table,
} from '../../db/schema';
import { getTableBlocks } from '../table-holds/service';
import { available, forecast, gameWeekdays, summarize, type Booking, type Payment, type Period } from './report';

const cents = (x: number) => Math.round(x * 100);
const labels = {
  wh_game: 'Игры',
  wh_group_training: 'Групповые тренировки',
  wh_solo_training: 'Индивидуальные тренировки',
  wh_painting: 'Покраска',
  dnd_game: 'D&D',
  club_visit: 'Посещение клуба',
};

async function capacity(month: Period, now: Date, weekdays: number[]) {
  if (month.end <= now || !weekdays.length) return [];
  const tables = await db.select().from(table).where(eq(table.isActive, true)).orderBy(asc(table.id));
  const [blocks, rows] = await Promise.all([
    getTableBlocks(
      tables.map((t) => t.id),
      now,
      month.end,
    ),
    db
      .select({ tableId: r.tableId, startsAt: r.startsAt, endsAt: r.endsAt, slug: service.slug })
      .from(r)
      .innerJoin(service, eq(r.serviceId, service.id))
      .where(and(inArray(r.status, ['confirmed', 'pending']), lt(r.startsAt, month.end), gt(r.endsAt, now))),
  ]);
  const painting = [];
  for (const { startsAt, endsAt, tableId, slug } of rows) {
    if (!startsAt || !endsAt) continue;
    if (tableId !== null) blocks.push({ tableId, startsAt, endsAt });
    else if (slug === 'wh_painting') painting.push({ startsAt, endsAt });
  }
  return available(month, now, weekdays, tables, blocks, painting);
}

export async function clubReport(range: Record<'selected' | 'previous' | 'month', Period>, now: Date) {
  const start = new Date(Math.min(range.previous.start.getTime(), range.month.start.getTime()));
  const end = range.month.end;
  const sessions = and(gte(r.startsAt, start), lt(r.startsAt, end), lte(r.startsAt, now), eq(service.slug, 'wh_game'));
  // Загружаем платежи отдельно от счетов. Предоплаты и поздние доплаты входят в чек своей игры.
  const [schedule, bookings, payments] = await db.transaction(
    async (tx) => {
      const schedule = await tx
        .select({ days: discipline.scheduleWeekdays })
        .from(service)
        .innerJoin(discipline, eq(discipline.id, service.disciplineId))
        .where(and(eq(service.slug, 'wh_game'), eq(service.isActive, true), eq(discipline.isActive, true)));
      const bookings = await tx
        .select({
          id: r.id,
          serviceId: r.serviceId,
          tableId: r.tableId,
          name: table.name,
          startsAt: r.startsAt,
          endsAt: r.endsAt,
          status: r.status,
          attendance: r.attendance,
          extraHours: r.extraHours,
          total: bill.totalAmount,
          recorded: bill.paidAmount,
          outcome: result.outcome,
          resultStatus: result.status,
        })
        .from(r)
        .innerJoin(service, eq(service.id, r.serviceId))
        .leftJoin(table, eq(table.id, r.tableId))
        .leftJoin(bill, eq(bill.reservationId, r.id))
        .leftJoin(result, and(eq(result.serviceId, r.serviceId), eq(result.tableId, r.tableId), eq(result.startsAt, r.startsAt)))
        .where(sessions)
        .orderBy(asc(r.startsAt), asc(r.tableId));
      const payments = await tx
        .select({
          id: pay.id,
          reservationId: pay.reservationId,
          createdAt: pay.createdAt,
          amount: pay.amount,
          slug: service.slug,
          status: r.status,
        })
        .from(pay)
        .innerJoin(r, eq(r.id, pay.reservationId))
        .innerJoin(service, eq(service.id, r.serviceId))
        .where(and(lte(pay.createdAt, now), or(and(gte(pay.createdAt, start), lt(pay.createdAt, end)), sessions)))
        .orderBy(asc(pay.createdAt));
      return [schedule, bookings, payments] as const;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  const paid = new Map<string, number>();
  const cash: Payment[] = payments.map(({ slug, status, ...row }) => {
    const amount = cents(row.amount);
    paid.set(row.reservationId, (paid.get(row.reservationId) ?? 0) + amount);
    return { ...row, amount, service: labels[slug], cancelled: status === 'cancelled' };
  });
  const games: Booking[] = bookings.flatMap(({ total, recorded, outcome, resultStatus, ...row }) => {
    if (!row.startsAt) return [];
    const amount = paid.get(row.id) ?? 0;
    return [
      {
        ...row,
        startsAt: row.startsAt,
        paid: amount,
        bill: total !== null && recorded !== null && cents(recorded) === amount ? cents(total) : null,
        result: resultStatus === 'confirmed' && !!outcome,
      },
    ];
  });
  const weekdays = gameWeekdays(schedule.map((s) => s.days));
  const report = (period: Period) => summarize(period, now, weekdays, games, cash);
  const month = report(range.month);
  return {
    selected: report(range.selected),
    previous: report(range.previous),
    month,
    goal: { closed: range.month.end <= now, ...forecast(month, await capacity(range.month, now, weekdays)) },
  };
}
