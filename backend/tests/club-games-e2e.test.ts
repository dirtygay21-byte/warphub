import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import {
  usersTable,
  tablesTable,
  disciplinesTable,
  servicesTable,
  reservationsTable,
  dndGamesTable,
} from '../src/db/schema';
import { createReservation, resolveGameInvite, cancelReservation } from '../src/modules/booking/service';
import { createPlan, showPlan, votePlan, planTimes } from '../src/modules/booking/plans';
import {
  bookedGame,
  getOnlineEvents,
  listOnlineGames,
  joinOnlineGame,
  setLineup,
} from '../src/modules/online-games/service';
import { formatLocalIso } from '../src/modules/booking/rules';
import type { WhGame } from '../src/config/booking';

const suite = process.env.WARPHUB_E2E === '1' ? describe : describe.skip;
const day = new Date(Date.now() + 18 * 86400000);
while (day.getUTCDay() !== 0) day.setUTCDate(day.getUTCDate() + 1);
day.setUTCHours(7, 0, 0, 0);

async function fixture(game: WhGame) {
  const [x, y, z] = await db
    .insert(usersTable)
    .values([0, 1, 2].map((n) => ({ firstName: 'Club ' + n, telegramId: Date.now() * 100 + n })))
    .returning();
  const [disc] = await db.select().from(disciplinesTable).where(eq(disciplinesTable.slug, 'wh'));
  const discipline =
    disc ?? (await db.insert(disciplinesTable).values({ slug: 'wh', title: 'WH' }).returning())[0]!;
  const [service] = await db
    .insert(servicesTable)
    .values({ disciplineId: discipline.id, slug: 'wh_game', title: 'Club', duration: 180, seatsPerTable: 2 })
    .returning();
  const large = game === '40k' || game === 'aos';
  const [t] = await db
    .insert(tablesTable)
    .values({ name: crypto.randomUUID(), category: large ? 'wh' : 'small' })
    .returning();
  const params = (userId: string) => ({
    userId,
    tableId: t!.id,
    serviceId: service!.id,
    partySize: 1,
    startsAt: day,
    details: { game, mode: 'friendly', army: 'Test', points: large ? 2000 : null, experienceLevel: 'player' },
  });
  return { a: x!, b: y!, c: z!, params, serviceId: service!.id };
}

suite('WarpHub · совместные игры', () => {
  for (const game of ['40k', 'aos', 'kt', 'warcry'] as const)
    test(game + ' — вход из двух билетов, обмен и замена соперника', async () => {
      const { a, b, c, params } = await fixture(game);
      const host = await createReservation(params(a.id));
      expect((await resolveGameInvite(a.id, host.id)).status).toBe('mine');
      const invitation = await resolveGameInvite(b.id, host.id);
      expect(invitation.status).toBe('open');
      const join = { ...params(b.id), hostId: host.id, expectedEnd: host.endsAt!.toISOString() };
      await expect(createReservation({ ...join, hostId: crypto.randomUUID() })).rejects.toThrow();
      await expect(createReservation({ ...join, details: { ...join.details, mode: 'league' } })).rejects.toThrow();
      if (join.details.points)
        await expect(createReservation({ ...join, details: { ...join.details, points: 1985 } })).rejects.toThrow();
      const other = await createReservation(join);
      const [one, two] = await Promise.all([bookedGame(a, host.id), bookedGame(b, other.id)]);
      expect(one.id).toBe(two.id);
      expect(one.playerSeat).not.toBe(two.playerSeat);
      expect(one.bookingSystem).toBe(game);
      expect((await getOnlineEvents(a, one.id, 0)).events).toHaveLength(1);
      await expect(bookedGame(c, other.id)).rejects.toThrow();
      await expect(joinOnlineGame(c, one.code)).rejects.toThrow();
      await setLineup(a, one.id, { system: game, name: 'My army', code: 'test-a' });
      expect((await getOnlineEvents(b, two.id, 0)).game.lineups).toBeNull();
      await setLineup(b, two.id, { system: game, name: 'My army', code: 'test-b' });
      expect(Object.keys((await joinOnlineGame(a, one.code)).lineups!)).toHaveLength(2);
      await setLineup(a, one.id, null);
      expect((await getOnlineEvents(b, two.id, 0)).game.lineups).toBeNull();
      await cancelReservation(b.id, other.id);
      await expect(getOnlineEvents(b, two.id, 0)).rejects.toThrow();
      expect((await listOnlineGames(a)).games).toHaveLength(0);
      const next = await createReservation({ ...join, userId: c.id });
      expect((await bookedGame(c, next.id)).id).not.toBe(one.id);
    });
  test('поиск не резервирует место, учитывает обе заявки и ведёт на обычную запись', async () => {
    const { a, b, c, params, serviceId } = await fixture('40k');
    const { times } = await planTimes('40k', formatLocalIso(day).slice(0, 10), serviceId);
    const find = (user: string, i: number) =>
      createPlan(user, {
        kind: 'find',
        serviceId,
        game: '40k',
        limit: 2000,
        times: times.slice(i, i + 2).map((t) => t.startsAt),
      });
    const [p, q] = await Promise.all([find(a.id, 0), find(b.id, 1)]);
    expect(p.id).toBeTruthy();
    expect(p.id).toBe(q.id);
    await expect(showPlan(c.id, p.id!)).rejects.toThrow();
    await expect(votePlan(b.id, p.id!, [times[0]!.startsAt])).rejects.toThrow();
    await Promise.all([a, b].map((user) => votePlan(user.id, p.id!, [times[1]!.startsAt])));
    const ready = await showPlan(a.id, p.id!);
    expect(ready.common).toEqual([times[1]!.startsAt]);
    const [owner, guest] = ready.owner ? [a, b] : [b, a];
    const req = {
      ...params(owner.id),
      planId: p.id,
      tableId: ready.table[0]!.tableId,
      startsAt: new Date(ready.common[0]!),
    };
    await expect(createReservation({ ...req, userId: guest.id })).rejects.toThrow();
    const host = await createReservation(req);
    expect((await showPlan(guest.id, p.id!)).invite).toBe(host.id);
    await createReservation({ ...params(guest.id), tableId: req.tableId, startsAt: req.startsAt, hostId: host.id });
    const past = new Date(Date.now() - 86400000);
    await db
      .update(reservationsTable)
      .set({ startsAt: past, endsAt: new Date(+past + 3600000) })
      .where(eq(reservationsTable.serviceId, serviceId));
    const rematch = await createPlan(owner.id, {
      kind: 'again',
      reservationId: host.id,
      game: '40k',
      serviceId,
      limit: 2000,
      times: [times[0]!.startsAt],
    });
    await expect(showPlan(c.id, rematch.id!)).rejects.toThrow();
    await votePlan(guest.id, rematch.id!, [times[0]!.startsAt]);
    expect((await showPlan(owner.id, rematch.id!)).common).toEqual([times[0]!.startsAt]);
  });
  test('D&D — повторный ответ заменяет голос, закрытая ссылка недоступна', async () => {
    const { a, b } = await fixture('kt');
    const dnd = await db
      .insert(dndGamesTable)
      .values(
        [1, 2].map((n) => ({
          title: 'D&D ' + n,
          gameType: 'oneshot',
          capacity: 6,
          startsAt: new Date(+day + n * 3600000),
          status: 'open' as const,
        })),
      )
      .returning();
    const times = dnd.map((g) => String(g.id));
    const poll = await createPlan(a.id, { kind: 'dnd', times });
    await votePlan(b.id, poll.id!, times);
    await votePlan(b.id, poll.id!, [times[0]!]);
    const result = await showPlan(a.id, poll.id!);
    expect(result.responded).toBe(2);
    expect(result.totals[times[1]!]).toBe(1);
    expect(result.totals[times[0]!]).toBe(2);
    await votePlan(a.id, poll.id!, null);
    await expect(showPlan(b.id, poll.id!)).rejects.toThrow();
  });
});
