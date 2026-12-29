import { closed, holidayKey } from './holiday';
/**
 * Лист ожидания (этап 2, 15.11.2026): игрок просит написать, если на выбранный день освободится место в услуге.
 * Отмена записи этой услуги на этот день (игроком или администратором) — приглашения уходят по очереди через общую очередь уведомлений.
 */
import { and, asc, eq, gt, gte, isNull, lte, ne, or } from 'drizzle-orm';
import { db } from '../../db';
import { bookingWaitlistTable, notificationOutboxTable, reservationsTable, servicesTable, usersTable } from '../../db/schema';
import { escapeHtml, formatClubDateTime } from '../../lib/telegram/format';
import { clubDateKey, clubHour, renderKind } from '../notifications/hub';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class WaitlistError extends Error {}

export async function joinWaitlist(userId: string, serviceId: number, date: string, partySize = 1, earliestHour = 0) {
  if (!Number.isInteger(serviceId) || !DATE_RE.test(date)) throw new WaitlistError('Неверная услуга или дата');
  if (closed(date)) throw new WaitlistError('Клуб закрыт с 1 по 5 января');
  if (date < clubDateKey(new Date())) throw new WaitlistError('Этот день уже прошёл');
  const [service] = await db.select({ id: servicesTable.id }).from(servicesTable).where(eq(servicesTable.id, serviceId)).limit(1);
  if (!service) throw new WaitlistError('Услуга не найдена');
  // повторная подписка после уведомления — снова ждём
  await db
    .insert(bookingWaitlistTable)
    .values({ userId, serviceId, date, partySize, earliestHour })
    .onConflictDoUpdate({
      target: [bookingWaitlistTable.userId, bookingWaitlistTable.serviceId, bookingWaitlistTable.date],
      set: { partySize, earliestHour, notifiedAt: null, delivery: null, offerStart: null, offerEnd: null, offerUntil: null, createdAt: new Date() },
      setWhere: isNull(bookingWaitlistTable.offerUntil),
    });
  return { serviceId, date, waiting: true };
}

export async function leaveWaitlist(userId: string, serviceId: number, date: string) {
  await db.transaction(async tx => {
    const [row] = await tx.delete(bookingWaitlistTable).where(and(eq(bookingWaitlistTable.userId, userId),
      eq(bookingWaitlistTable.serviceId, serviceId), eq(bookingWaitlistTable.date, date))).returning();
    if (!row) return;
    await tx.delete(notificationOutboxTable).where(eq(notificationOutboxTable.waitlistId, row.id));
    if (row.offerUntil) await passOffer(tx, row);
  });
  return { serviceId, date, waiting: false };
}

/** Активные подписки игрока с сегодняшнего дня. */
export async function myWaitlist(userId: string) {
  return db
    .select({ serviceId: bookingWaitlistTable.serviceId, date: bookingWaitlistTable.date, partySize: bookingWaitlistTable.partySize, earliestHour: bookingWaitlistTable.earliestHour, offerStart: bookingWaitlistTable.offerStart, offerUntil: bookingWaitlistTable.offerUntil, serviceTitle: servicesTable.title })
    .from(bookingWaitlistTable).innerJoin(servicesTable, eq(servicesTable.id, bookingWaitlistTable.serviceId))
    .where(and(eq(bookingWaitlistTable.userId, userId), or(isNull(bookingWaitlistTable.notifiedAt), gt(bookingWaitlistTable.offerUntil, new Date())), gte(bookingWaitlistTable.date, clubDateKey(new Date()))));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type FreeSlot = { partySize?: number | null; tableId?: number | null; userId: string; serviceId: number; startsAt: Date | null; endsAt: Date | null };
const queue = bookingWaitlistTable;

// The notification is an invitation to check the slot. The existing capacity
// checks remain authoritative, including for groups and shared tables.
export async function offerNext(tx: Tx, slot: FreeSlot) {
  const { startsAt, endsAt, serviceId } = slot;
  if (!startsAt || closed(holidayKey(startsAt)) || startsAt <= new Date()) return;
  const [service] = await tx.select().from(servicesTable).where(eq(servicesTable.id, serviceId));
  if (!service) return;
  const text = await renderKind('waitlist_free', {
    что: escapeHtml(service.title ?? service.slug), когда: escapeHtml(formatClubDateTime(startsAt, endsAt)),
  }, tx);
  if (!text) return;
  const [row] = await tx.select({ id: queue.id, telegramId: usersTable.telegramId }).from(queue)
    .innerJoin(usersTable, eq(usersTable.id, queue.userId))
    .where(and(eq(queue.serviceId, serviceId), eq(queue.date, clubDateKey(startsAt)), isNull(queue.delivery),
      lte(queue.earliestHour, clubHour(startsAt)), lte(queue.partySize, slot.partySize ?? 1),
      isNull(queue.notifiedAt), ne(queue.userId, slot.userId)))
    .orderBy(asc(queue.createdAt), asc(queue.id)).limit(1).for('update', { of: queue, skipLocked: true });
  if (!row?.telegramId) return;
  const until = new Date(Math.min(startsAt.getTime(), Date.now() + 15 * 60_000));
  await tx.update(queue).set({ offeredAt: new Date(), offerTable: slot.tableId, offerSeats: slot.partySize ?? 1,
    offerStart: startsAt, offerEnd: endsAt, offerUntil: until, delivery: 'pending' }).where(eq(queue.id, row.id));
  await tx.insert(notificationOutboxTable).values({ waitlistId: row.id, telegramId: row.telegramId,
    kind: 'waitlist_free', text: text + '\nПредложение до ' + escapeHtml(formatClubDateTime(until, null)) +
      '. В приложении можно проверить место или отказаться.', buttons: [{ text: 'Проверить место', path: '/' }] });
}

export async function rotateOffers() {
  const now = new Date();
  await db.transaction(async tx => {
    const rows = await tx.select().from(queue).where(lte(queue.offerUntil, now))
      .limit(30).for('update', { skipLocked: true });
    for (const row of rows) {
      await tx.delete(notificationOutboxTable).where(eq(notificationOutboxTable.waitlistId, row.id));
      await tx.update(queue).set({ offerUntil: null, delivery: row.notifiedAt ? 'expired' : null,
        createdAt: row.notifiedAt ? row.createdAt : now }).where(eq(queue.id, row.id));
      await passOffer(tx, row);
    }
  });
}

async function passOffer(tx: Tx, row: typeof queue.$inferSelect) {
  if (!row.offerStart || row.offerStart <= new Date()) return;
  const [replacement] = await tx.select({ id: reservationsTable.id }).from(reservationsTable).where(and(
    eq(reservationsTable.serviceId, row.serviceId), eq(reservationsTable.startsAt, row.offerStart),
    row.offerTable == null ? isNull(reservationsTable.tableId) : eq(reservationsTable.tableId, row.offerTable),
    ne(reservationsTable.status, 'cancelled'), gte(reservationsTable.createdAt, row.offeredAt ?? row.createdAt)
  )).limit(1);
  if (!replacement) await offerNext(tx, { userId: row.userId, serviceId: row.serviceId, startsAt: row.offerStart,
    endsAt: row.offerEnd, tableId: row.offerTable, partySize: row.offerSeats });
}
