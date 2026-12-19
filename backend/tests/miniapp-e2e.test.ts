import { describe, test, expect } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import {
  usersTable, tablesTable, disciplinesTable, servicesTable, reservationsTable, eventsTable,
  eventsTablesTable, tournamentsTable, tournamentPlayersTable, tournamentGamesTable, notificationOutboxTable,
} from '../src/db/schema';
import { createEvent, updateEvent, registerForEvent, cancelEventRegistration, listUserEvents } from '../src/modules/events/service';
import { getUserReservations, createReservation, cancelReservation } from '../src/modules/booking/service';
import { joinWaitlist, leaveWaitlist, myWaitlist } from '../src/modules/booking/waitlist';
import { clubDateKey, processOutbox } from '../src/modules/notifications/hub';
import { reviewGame, getTournament, setGameResult } from '../src/modules/tournaments/service';
import { publicRosterShares, publishShare, activeShares, revokeShare } from '../src/modules/roster/shares';

const suite = process.env.WARPHUB_E2E === '1' ? describe : describe.skip;
const day = new Date(Date.now() + 40 * 86400000);
while (day.getUTCDay() !== 0) day.setUTCDate(day.getUTCDate() + 1);
day.setUTCHours(7, 0, 0, 0);
const hour = (n: number) => new Date(+day + n * 3600000);
const players = async () => db.insert(usersTable).values([0,1,2].map(n => ({
  firstName: 'Audit ' + n, telegramId: Date.now() * 10 + n,
}))).returning();
const event = async (n: number) => {
  const [table] = await db.insert(tablesTable).values({ name: 'Audit '+crypto.randomUUID().slice(0,6), category: 'small' }).returning();
  const [row] = await db.insert(eventsTable).values({ title: 'Audit '+n, seatsPerTable: 1, startsAt: hour(n), endsAt: hour(n+1) }).returning();
  await db.insert(eventsTablesTable).values({ eventId: row!.id, tableId: table!.id });
  return row!.id;
};

suite('Mini App · проверка целостности', () => {
  test('only one last seat, later registrations and independent cancellation', async () => {
    const [a,b] = await players();
    const first = await event(1), second = await event(2);
    const results = await Promise.allSettled([a!,b!].map(p => registerForEvent(p.id, second)));
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    const user = results[0]!.status === 'fulfilled' ? a! : b!;
    expect((await getUserReservations(user.id)).event?.id).toBe(second);
    await registerForEvent(user.id, first);
    expect((await listUserEvents(user.id)).map(x => x.id)).toEqual([first,second]);
    await cancelEventRegistration(user.id, first);
    expect((await listUserEvents(user.id)).map(x => x.id)).toEqual([second]);
  });

  test('a group and a lower limit cannot both claim the same capacity', async () => {
    const [a,b] = await players();
    const id = await event(6);
    await updateEvent(id, {seatsPerTable: 3});
    await registerForEvent(a!.id, id, 1);
    const outcomes = await Promise.allSettled([
      registerForEvent(b!.id, id, 2),
      updateEvent(id, {seatsPerTable: 2}),
    ]);
    expect(outcomes.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const [row] = await listUserEvents(a!.id);
    expect(row!.registeredCount).toBeLessThanOrEqual(row!.capacity);
    expect(row!.registeredCount).toBe(outcomes[0]!.status === 'fulfilled' ? 3 : 1);
  });

  test('two events cannot take the same table at the same time', async () => {
    const [table] = await db.insert(tablesTable).values({ name: 'Test ' + crypto.randomUUID().slice(0,6), category:'small' }).returning();
    const input={title:'Group game', seatsPerTable:2, tableIds:[table!.id], startsAt:hour(5), endsAt:hour(6)};
    const results=await Promise.allSettled([createEvent(input),createEvent(input)]);
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  });

  test('operation replay, atomic transfer, cancellation and one queue entry', async () => {
    const [a,b,c] = await players();
    const [club] = await db.insert(disciplinesTable).values({ slug:'club', title:'Club audit' }).returning();
    const [service] = await db.insert(servicesTable).values({ disciplineId:club!.id, title:'Audit', slug:'club_visit', duration:180, poolCapacity:1 }).returning();
    const input = { userId:a!.id, operationId:crypto.randomUUID(), serviceId:service!.id, startsAt:hour(0) };
    const [one,two] = await Promise.all([createReservation(input),createReservation(input)]);
    expect(one.id).toBe(two.id);
    await createReservation({ ...input, userId:b!.id, startsAt:hour(4) });
    await expect(createReservation({ ...input, operationId:crypto.randomUUID(), replaceId:one.id, startsAt:hour(4) })).rejects.toThrow();
    expect((await db.select().from(reservationsTable).where(eq(reservationsTable.id,one.id)))[0]!.status).toBe('confirmed');
    const changed = await createReservation({ ...input, operationId:crypto.randomUUID(), replaceId:one.id, startsAt:hour(8) });
    const date=clubDateKey(hour(8));
    await joinWaitlist(b!.id,service!.id,date,2);
    await joinWaitlist(c!.id,service!.id,date);
    const replies=await Promise.allSettled([cancelReservation(a!.id,changed.id),cancelReservation(a!.id,changed.id)]);
    expect(replies.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    const jobs=await db.select().from(notificationOutboxTable).where(eq(notificationOutboxTable.telegramId,c!.telegramId));
    expect(jobs.filter(j => j.kind==='waitlist_free')).toHaveLength(1);
    expect((await myWaitlist(b!.id))[0]!.offerUntil).toBeNull();
    await joinWaitlist(b!.id,service!.id,date,1,18);
    await leaveWaitlist(c!.id,service!.id,date);
    expect((await myWaitlist(b!.id))[0]!.offerStart).toEqual(hour(8));
    await db.insert(reservationsTable).values(Array.from({ length:51 },(_,i)=>({
      userId:a!.id, serviceId:service!.id, startsAt:hour(-2000-i), endsAt:hour(-1999-i), status:'cancelled' as const,
    })));
    expect((await getUserReservations(a!.id)).reservations.length).toBeGreaterThan(50);
  });

  test('delivery retries after an outage, leases work and stop after success', async () => {
    // A separate time range prevents processing jobs from other test scenarios.
    const start = new Date('2001-02-01T12:00:00Z');
    const [job] = await db.insert(notificationOutboxTable).values({
      telegramId: 12345, kind: 'audit', text: 'demo', notBefore: start,
    }).returning();
    const item = () => db.select().from(notificationOutboxTable).where(eq(notificationOutboxTable.id,job!.id));
    let calls = 0;
    const run = (minutes: number) => processOutbox(new Date(+start + minutes * 60000),1,async () => {
      calls++;
      if (calls === 1) return {ok:false, reason:'network'};
      if (calls === 2) return {ok:false, reason:'telegram', status:429};
      return {ok:true};
    });
    await Promise.all([run(0),run(0)]);
    expect(calls).toBe(1);
    expect((await item())[0]!.attempts).toBe(1);
    await run(4);
    expect(calls).toBe(1);
    await run(6);
    expect((await item())[0]!.attempts).toBe(2);
    expect(await run(12)).toBe(1);
    expect(await item()).toHaveLength(0);
    expect(await run(20)).toBe(0);
  });

  test('opponent confirmation, spectator exclusion, dispute and pending round',async () => {
    const [a,b,c] = await players(), id=await event(3);
    const [t] = await db.insert(tournamentsTable).values({eventId:id, game:'40k', rounds:2, status:'running', seed:1}).returning();
    const [x,y] = await db.insert(tournamentPlayersTable).values([a!,b!].map(p=>({tournamentId:t!.id,userId:p.id,name:p.firstName}))).returning();
    const [g] = await db.insert(tournamentGamesTable).values({tournamentId:t!.id,round:1,tableNo:1,playerA:x!.id,playerB:y!.id}).returning();
    const score={a:72,b:65};
    await reviewGame(id,g!.id,a!.id,{...score,action:'submit'});
    for(const p of [c!,a!])await expect(reviewGame(id,g!.id,p.id,{...score,action:'confirm'})).rejects.toThrow();
    await expect(reviewGame(id,g!.id,b!.id,{...score,b:70,action:'confirm'})).rejects.toThrow();
    const reviewed=await reviewGame(id,g!.id,b!.id,{...score,action:'confirm'});
    expect(reviewed!.roundComplete).toBe(true);
    const [next] = await db.insert(tournamentGamesTable).values({tournamentId:t!.id,round:2,tableNo:1,playerA:x!.id,playerB:y!.id}).returning();
    await reviewGame(id,next!.id,a!.id,{...score,action:'submit'});
    await reviewGame(id,next!.id,b!.id,{...score,action:'dispute'});
    expect((await getTournament(id,null))!.roundComplete).toBe(false);
    await expect(reviewGame(id,next!.id,b!.id,{...score,action:'confirm'})).rejects.toThrow();
    const judged = await setGameResult(id,next!.id,{result:'draw',vpA:68,vpB:68});
    expect(judged!.pairings.find(r => r.round === 2)!.games[0]!.scoreHistory.map(x => x.by)).toEqual(['submit','dispute','admin']);
    expect(judged!.roundComplete).toBe(true);
  });

  test('snapshot is view-only text and only its owner can revoke it',async () => {
    const [a,b]=await players();
    await publishShare(a!.id,{system:'aos',content:'Audit roster · 1000'});
    const [snap]=await activeShares(a!.id);
    const read=()=>publicRosterShares.handle(new Request('http://localhost/shared-rosters/'+snap!.id));
    await revokeShare(b!.id,snap!.id);
    const response=await read();
    expect(await response.text()).toContain('Audit roster · 1000');
    expect(response.headers.get('cache-control')).toBe('no-store');
    await revokeShare(a!.id,snap!.id);
    expect((await read()).status).toBe(404);
  });
});
