import { and, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { clubPlans as P, reservationsTable as R, servicesTable, usersTable } from '../../db/schema';
import type { PlanOptions } from '../../db/schema/club-plans';
import { bookingConfig, bookingOptions, gameHasPoints, isWhGame, gameLabel } from '../../config/booking';
import { formatLocalIso, gameFitsTable } from './rules';
import { getServiceAvailability, listOpenGamesCached } from './service';
import { getPublicGame } from '../dnd/service';
import { sendTelegramMessageDetailed } from '../notifications/service';

type Row = typeof P.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class PlanError extends Error {}
const unavailable = () => new PlanError('Предложение уже закрыто или недоступно');
const participant = (userId: string) => or(eq(P.ownerId, userId), eq(P.guestId, userId));
const live = () => and(gt(P.expiresAt, new Date()), sql`${P.hostId} is null`);
const maxDays = 30;
const minute = 60_000;

export function overlap(a: PlanOptions, b: PlanOptions) {
  if (a.game !== b.game || a.limit !== b.limit || a.mode !== b.mode) return [];
  return a.times.filter((t) => b.times.includes(t) && Date.parse(t) > Date.now());
}
export function agreed(p: Pick<Row, 'kind' | 'guestId' | 'ownerId' | 'votes' | 'settings'>) {
  if (p.kind === 'dnd' || !p.guestId) return [];
  return p.settings.times.filter((t) => p.votes[p.ownerId]?.includes(t) && p.votes[p.guestId!]?.includes(t));
}

async function notify(id: string, planId: string, text: string) {
  const [user] = await db.select({ chat: usersTable.telegramId }).from(usersTable).where(eq(usersTable.id, id));
  if (user?.chat)
    await sendTelegramMessageDetailed(user.chat, text, 'club_plan', {
      textOnly: true,
      buttons: planId ? [{ text: 'Посмотреть предложение', path: '/?plan=' + planId }] : [],
    });
}
function alertPlayer(userId: string, id: string, text: string) {
  void notify(userId, id, text).catch(() => console.warn('[club-plan] delivery failed'));
}

async function serviceFor(game: string, date: string, serviceId?: number) {
  if (
    !isWhGame(game) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    Date.parse(date) > Date.now() + maxDays * 86400000 ||
    Date.parse(date) < Date.now() - 86400000
  )
    throw new PlanError('Выберите ближайший месяц и игровую систему');
  const [service] = await db
    .select()
    .from(servicesTable)
    .where(
      and(
        eq(servicesTable.slug, 'wh_game'),
        eq(servicesTable.isActive, true),
        eq(servicesTable.hasTrainer, false),
        serviceId ? eq(servicesTable.id, serviceId) : undefined,
      ),
    )
    .limit(1);
  if (!service) throw new PlanError('Игровые столы недоступны');
  const day = await getServiceAvailability(service.id, date);
  const slots = new Map<string, { tableId: number; label: string; category?: string; endsAt: string }>();
  if (day?.dateAllowed && day.service.mode === 'table') {
    const step = bookingConfig.slotStepMinutes * minute;
    const duration = day.service.duration * minute;
    for (const slot of day.slots) {
      if (!gameFitsTable(game, slot.table.category ?? 'wh') || slot.table.seatCapacity < 2) continue;
      for (const s of slot.segments) {
        if (s.freeSeats < 2) continue;
        for (
          let start = Math.ceil(Date.parse(s.startsAt) / step) * step;
          start + duration <= Date.parse(s.endsAt);
          start += step
        ) {
          if (start <= Date.now()) continue;
          const time = formatLocalIso(new Date(start));
          if (!slots.has(time))
            slots.set(time, {
              tableId: slot.table.id,
              label: slot.table.name,
              category: slot.table.category,
              endsAt: formatLocalIso(new Date(start + duration)),
            });
        }
      }
    }
  }
  return { service, slots };
}
export async function planTimes(game: string, date: string, serviceId?: number) {
  const { slots, service } = await serviceFor(game, date, serviceId);
  return {
    serviceId: service.id,
    times: [...slots]
      .map(([startsAt, s]) => ({ startsAt, endsAt: s.endsAt }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  };
}

async function meetingOptions(game: string, serviceId: number, times: string[]) {
  const days = [...new Set(times.map((t) => t.slice(0, 10)))];
  if (days.length > 2) throw new PlanError('Выберите не больше двух дат');
  const valid = days.filter((day) => times.some((t) => t.startsWith(day) && Date.parse(t) > Date.now()));
  const available = await Promise.all(valid.map((d) => serviceFor(game, d, serviceId)));
  return times.flatMap((startsAt) => {
    const found = available.find((x) => x.slots.has(startsAt));
    if (!found) return [];
    return [{ startsAt, ...found.slots.get(startsAt)!, disciplineId: found.service.disciplineId, serviceId }];
  });
}
async function dndOptions(ids: string[]) {
  const rows = await Promise.all(ids.map((i) => (/^\d{1,9}$/.test(i) ? getPublicGame(Number(i)) : undefined)));
  return rows.flatMap((r) =>
    r?.startsAt && r.isBookable && r.available > 0 && Date.parse(r.startsAt) > Date.now() ? [r] : [],
  );
}
async function opponent(userId: string, reservationId: string, serviceId: number, game: string) {
  const [mine] = await db
    .select()
    .from(R)
    .where(
      and(
        eq(R.userId, userId),
        eq(R.id, reservationId),
        eq(R.status, 'confirmed'),
        eq(R.serviceId, serviceId),
        lt(R.endsAt, new Date()),
      ),
    );
  if (
    !mine?.startsAt ||
    !mine.tableId ||
    mine.attendance === 'no_show' ||
    mine.details?.kind !== 'wh_player' ||
    (mine.details.game ?? '40k') !== game
  )
    throw unavailable();
  const candidates = await db
    .select()
    .from(R)
    .where(
      and(
        eq(R.serviceId, serviceId),
        eq(R.tableId, mine.tableId),
        eq(R.startsAt, mine.startsAt),
        eq(R.status, 'confirmed'),
      ),
    );
  const other = candidates.find((r) => r.userId !== userId && r.attendance !== 'no_show');
  if (candidates.length !== 2 || !other) throw unavailable();
  return other.userId;
}

async function overlapsBooking(user: string, start: Date, end: Date) {
  const [other] = await db
    .select({ id: R.id })
    .from(R)
    .where(
      and(
        eq(R.userId, user),
        inArray(R.status, ['pending', 'confirmed']),
        lt(R.startsAt, end),
        gt(R.endsAt, start),
      ),
    )
    .limit(1);
  return !!other;
}
export async function createPlan(
  userId: string,
  input: PlanOptions & { kind: Row['kind']; serviceId?: number; reservationId?: string },
) {
  const { kind, game, serviceId } = input;
  const optionsByTime = new Map<string, Date>();
  const times = [...new Set(input.times)].sort();
  if (!times.length || times.length > (kind === 'find' ? 12 : 2)) throw new PlanError('Проверьте выбранное время');
  let guestId: string | null = null;
  let settings: PlanOptions = { times };
  let expiresAt: Date;
  if (kind === 'dnd') {
    const list = await dndOptions(times);
    if (list.length !== times.length || list.length < 2) throw new PlanError('Для опроса нужны две доступные игры');
    expiresAt = new Date(Math.max(...list.map((g) => Date.parse(g.startsAt!))));
  } else {
    if (!serviceId || !isWhGame(game)) throw unavailable();
    const limit = gameHasPoints(game) ? input.limit : undefined;
    if (
      gameHasPoints(game) &&
      (!limit || !Number.isInteger(limit) || limit > bookingOptions.maxPoints || limit < 1)
    )
      throw new PlanError('Проверьте лимит очков');
    settings = {
      game,
      times,
      ...(limit ? { limit } : {}),
      mode: input.mode ?? 'friendly',
      beginner: !!input.beginner,
    };
    if (kind === 'again') {
      if (!input.reservationId) throw unavailable();
      guestId = await opponent(userId, input.reservationId, serviceId, game);
    }
    if (kind === 'find') {
      const existing = (await listOpenGamesCached()).find(
        (g) =>
          g.hostId &&
          g.serviceId === serviceId &&
          times.includes(g.startsAt) &&
          g.players[0]?.game === game &&
          (g.players[0]?.points ?? undefined) === limit &&
          g.players[0]?.mode === settings.mode,
      );
      if (existing && !(await overlapsBooking(userId, new Date(existing.startsAt), new Date(existing.endsAt))))
        return { invite: existing.hostId };
    }
    const available = await meetingOptions(game, serviceId, times);
    if (available.length !== times.length) throw new PlanError('Свободное время изменилось. Обновите варианты');
    for (const option of available) {
      const end = new Date(option.endsAt);
      optionsByTime.set(option.startsAt, end);
      if (await overlapsBooking(userId, new Date(option.startsAt), end))
        throw new PlanError('У вас уже есть запись в это время');
    }
    expiresAt = new Date(times[times.length - 1]!);
  }
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(14,hashtext(${kind}))`);
    const [active] = await tx
      .select()
      .from(P)
      .where(and(live(), eq(P.kind, kind), participant(userId), guestId ? participant(guestId) : undefined))
      .limit(1);
    if (active) return { row: active, existing: true };
    // Discard expired requests with their individual preferences and responses.
    await tx.delete(P).where(and(eq(P.kind, kind), lt(P.expiresAt, new Date())));
    if (kind === 'find') {
      const candidates = await tx
        .select()
        .from(P)
        .where(and(eq(P.kind, kind), live(), eq(P.serviceId, serviceId!), sql`${P.guestId} is null`))
        .orderBy(P.createdAt)
        .for('update');
      for (const candidate of candidates) {
        const common: string[] = [];
        for (const t of overlap(settings, candidate.settings)) {
          if (!(await overlapsBooking(candidate.ownerId, new Date(t), optionsByTime.get(t)!))) common.push(t);
        }
        if (!common.length || candidate.ownerId === userId) continue;
        const [row] = await tx
          .update(P)
          .set({
            guestId: userId,
            expiresAt: new Date(common[common.length - 1]!),
            settings: { ...settings, times: common, beginner: settings.beginner || candidate.settings.beginner },
            votes: {},
          })
          .where(eq(P.id, candidate.id))
          .returning();
        return { row: row!, matched: true };
      }
    }
    const [row] = await tx
      .insert(P)
      .values({
        ownerId: userId,
        guestId,
        serviceId: kind === 'dnd' ? null : serviceId,
        kind,
        settings,
        expiresAt,
        votes: kind === 'find' ? {} : { [userId]: times },
      })
      .returning();
    return { row: row! };
  });
  const row = created.row;
  if (created.matched)
    alertPlayer(row.ownerId, row.id, 'Нашёлся соперник · ' + gameLabel(game) + '. Выберите общее время.');
  else if (!created.existing && guestId)
    alertPlayer(guestId, row.id, 'Сыграем ещё? Ваш прошлый соперник предлагает реванш.');
  return { id: row.id };
}

export async function activePlans(userId: string) {
  return db
    .select({ id: P.id, kind: P.kind })
    .from(P)
    .where(and(participant(userId), live()))
    .orderBy(P.createdAt);
}
function canSee(row: Row | undefined, userId: string): row is Row {
  return (
    !!row && row.expiresAt > new Date() && (row.kind === 'dnd' || row.ownerId === userId || row.guestId === userId)
  );
}
export async function showPlan(userId: string, id: string) {
  const [row] = await db.select().from(P).where(eq(P.id, id));
  if (!canSee(row, userId)) throw unavailable();
  const opts = row.settings;
  const games = row.kind === 'dnd' ? await dndOptions(opts.times) : [];
  const table =
    row.kind !== 'dnd' && !row.hostId ? await meetingOptions(opts.game!, row.serviceId!, opts.times) : [];
  const totals = Object.fromEntries(
    opts.times.map((t) => [t, Object.values(row.votes).filter((v) => v.includes(t)).length]),
  );
  return {
    id,
    owner: row.ownerId === userId,
    kind: row.kind,
    paired: !!row.guestId,
    settings: opts,
    label: opts.game ? gameLabel(opts.game) : 'D&D',
    games,
    table,
    totals,
    responded: Object.keys(row.votes).length,
    mine: row.votes[userId] ?? [],
    common: agreed(row),
    invite: row.hostId,
  };
}
export async function votePlan(userId: string, id: string, choice: string[] | null) {
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(P).where(eq(P.id, id)).for('update');
    if (!canSee(row, userId)) throw unavailable();
    const peer = row.ownerId === userId ? row.guestId : row.ownerId;
    if (choice === null && (row.kind !== 'dnd' || row.ownerId === userId)) {
      await tx.delete(P).where(eq(P.id, id));
      return {
        closed: true,
        peer,
        notice: 'Предложение закрыто. Уже оформленные записи остаются в «Моих записях».',
      };
    }
    if (row.hostId || (!peer && row.kind !== 'dnd')) throw unavailable();
    const votes = { ...row.votes };
    const first = !votes[userId];
    if (choice === null) delete votes[userId];
    else {
      if (!choice.length || choice.some((t) => !row.settings.times.includes(t))) throw unavailable();
      votes[userId] = [...new Set(choice)];
    }
    const before = agreed(row);
    const common = agreed({ ...row, votes });
    await tx.update(P).set({ votes }).where(eq(P.id, id));
    if (peer && !before.length && common.length)
      return { peer, notice: 'Время согласовано. Проверьте стол перед записью.' };
    if (row.kind === 'dnd' && first && choice && userId !== row.ownerId && Object.keys(votes).length === 2)
      return { peer: row.ownerId, notice: 'В опросе D&D появился первый ответ.' };
    return {};
  });
  if (result.peer && result.notice) alertPlayer(result.peer, result.closed ? '' : id, result.notice);
  return { ok: true };
}

// Runs in the booking transaction, after all normal pricing, capacity and conflict checks.
export async function attachPlan(
  tx: Tx,
  userId: string,
  id: string,
  booking: typeof R.$inferSelect,
  joined: boolean,
) {
  const [p] = await tx.select().from(P).where(eq(P.id, id)).for('update');
  const d = booking.details;
  if (
    !p ||
    !canSee(p, userId) ||
    p.ownerId !== userId ||
    !p.guestId ||
    p.hostId ||
    p.serviceId !== booking.serviceId ||
    joined ||
    !booking.startsAt ||
    !agreed(p).includes(formatLocalIso(booking.startsAt)) ||
    d?.kind !== 'wh_player' ||
    d.game !== p.settings.game ||
    d.mode !== p.settings.mode ||
    (d.points ?? undefined) !== p.settings.limit
  )
    throw new PlanError('Предложение изменилось. Проверьте время и соперника');
  const [service] = await tx
    .select({ duration: servicesTable.duration })
    .from(servicesTable)
    .where(eq(servicesTable.id, booking.serviceId));
  if (
    !booking.endsAt ||
    booking.endsAt.getTime() - booking.startsAt.getTime() !==
      (service?.duration ?? bookingConfig.defaultDurationMinutes) * minute
  )
    throw new PlanError('Длительность изменилась. Выберите другое время');
  await tx.update(P).set({ hostId: booking.id }).where(eq(P.id, p.id));
  const guest = p.guestId;
  return () => alertPlayer(guest, id, 'Соперник записался. Проверьте условия и подтвердите своё место.');
}
