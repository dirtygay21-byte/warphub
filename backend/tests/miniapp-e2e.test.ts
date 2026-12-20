import { describe, test, expect } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import {
  usersTable, tablesTable, disciplinesTable, servicesTable, reservationsTable, eventsTable,
  eventsTablesTable, notificationOutboxTable,
} from '../src/db/schema';
import { createEvent, updateEvent, registerForEvent, cancelEventRegistration, listUserEvents } from '../src/modules/events/service';
import { getUserReservations, createReservation, cancelReservation } from '../src/modules/booking/service';
import { joinWaitlist, leaveWaitlist, myWaitlist } from '../src/modules/booking/waitlist';
import { clubDateKey, processOutbox } from '../src/modules/notifications/hub';
import { masterChoice, createOnlineGame, joinOnlineGame, getOnlineEvents, appendOnlineEvent, masterAction, setLineup } from '../src/modules/online-games/service';
import { readSharedRoster, publicRosterShares, publishShare, activeShares, revokeShare } from '../src/modules/roster/shares';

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

  test('Warhammer transfer preserves the player details and leaves the opponent at the original table', async () => {
    const [a,b] = await players();
    const [disc] = await db.insert(disciplinesTable).values({ slug:'wh', title:'Move game' }).returning();
    const [service] = await db.insert(servicesTable).values({ disciplineId:disc!.id, title:'Audit Warhammer',
      slug:'wh_game', duration:180, seatsPerTable:2 }).returning();
    const [one,two] = await db.insert(tablesTable).values([{ name:'Move A',category:'wh' },{ name:'Move B',category:'wh' }]).returning();
    const details = { game:'40k', army:'Death Guard', points:1000, experienceLevel:'player' };
    const game = { userId:a!.id, serviceId:service!.id, tableId:one!.id, partySize:1,
      seatClubArmyOptions:[false], startsAt:hour(0), details };
    const original = await createReservation(game);
    const opponent = await createReservation({...game, userId:b!.id, details:{ ...details, army:'Necrons' }});
    const old = (await getUserReservations(a!.id)).reservations.find(r=>r.id===original.id)!;
    expect(old.canMove).toBe(true);
    expect(old.tablemates).toHaveLength(1);
    const move = {...game, tableId:two!.id, startsAt:hour(4), replaceId:original.id, operationId:crypto.randomUUID()};
    await expect(createReservation({...move,details:{ ...details,game:'aos' }})).rejects.toThrow();
    const notices=async()=>(await db.select().from(notificationOutboxTable)
      .where(eq(notificationOutboxTable.telegramId,b!.telegramId!))).filter(x=>x.kind==='opponent_moved');
    expect(await notices()).toHaveLength(0);
    const next = await createReservation(move);
    expect((await createReservation(move)).id).toBe(next.id);
    const messages=await notices();
    expect(messages).toHaveLength(1);
    expect(messages[0]!.text).toContain('Вы остались за столом одни');
    expect(messages[0]!.text).toContain('перенёс запись');
    expect(messages[0]!.buttons?.[0]?.path).toBe('/reservations?booking='+opponent.id);
    const mine = (await getUserReservations(a!.id)).reservations;
    expect(mine.find(r=>r.id===original.id)).toMatchObject({ status:'cancelled',canMove:false });
    expect(mine.find(r=>r.id===next.id)).toMatchObject({ status:'confirmed',tableId:two!.id,details });
    const theirs = (await getUserReservations(b!.id)).reservations.find(r=>r.id===opponent.id)!;
    expect(theirs).toMatchObject({ status:'confirmed',tableId:one!.id });
    expect(theirs.tablemates).toHaveLength(0);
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

  test('selected snapshots travel in the game log to both seats and an approved master without a second upload',async()=>{
    const [one,two,guest]=await players();
    const a=one!, b=two!, c=guest!;
    const {id,code}=await createOnlineGame(a);
    await appendOnlineEvent(a,id,0,{type:'game-created',id:'start',seq:1,game:'kt',seat:null});
    const p1={name:'Team 1',code:'kt-a'},p2={name:'Team 2',code:'kt-b'};
    const setup={type:'setup',id:'setup',seq:2,awaitingGuest:true,rosters:{p1:{id:'a',snapshot:p1},p2:{id:''}}};
    await appendOnlineEvent(a,id,1,setup);
    await joinOnlineGame(b,code);
    expect((await getOnlineEvents(b,id,0)).events[1]).toEqual(setup);
    const selection={type:'player-set',id:'guest',seq:3,seat:'p2',rosterId:'b',snapshot:p2};
    await appendOnlineEvent(b,id,2,selection);
    expect((await getOnlineEvents(a,id,2)).events).toEqual([selection]);
    const key=(await masterAction(a,id,'invite'))!.master!.code!;
    await expect(joinOnlineGame(c,key)).rejects.toThrow('Заявка');
    await masterAction(a,id,'approve',key);
    await expect(getOnlineEvents(c,id,0)).rejects.toThrow();
    await masterAction(b,id,'approve',key);
    expect((await getOnlineEvents(c,id,0)).events.slice(1)).toEqual([setup,selection]);
    await masterAction(a,id,'revoke',key);
    await expect(getOnlineEvents(c,id,0)).rejects.toThrow();
  });

  test('an invited master needs two distinct players, can change sides and loses access on revocation', async () => {
    const [one,two,guest]=await players();
    const a=one!, b=two!, c=guest!;
    const room=await createOnlineGame(a);
    const id=room.id;
    await joinOnlineGame(b,room.code);
    await appendOnlineEvent(a,id,0,{type:'game-created',id:'start',seq:1,seat:null});
    await setLineup(a,id,{system:'aos',name:'Army',code:'test'});
    expect((await getOnlineEvents(b,id,0)).game.lineups?.p1?.name).toBe('Army');
    const key=(await masterAction(a,id,'invite'))!.master!.code!;
    await expect(joinOnlineGame(c,key)).rejects.toThrow('Заявка');
    await expect(getOnlineEvents(c,id,0)).rejects.toThrow();
    await masterAction(a,id,'approve',key);
    await expect(masterChoice(a,id,key,'p1',{tacOp:'hidden',primaryOp:null},true)).rejects.toThrow();
    await expect(masterAction(a,id,'approve',key)).rejects.toThrow();
    await expect(appendOnlineEvent(c,id,1,{id:'x',type:'turn',seat:'p1',seq:2})).rejects.toThrow();
    await masterAction(b,id,'approve',key);
    expect((await joinOnlineGame(c,key)).master?.me).toBe(true);
    await masterChoice(a,id,key,'p1',{tacOp:'hidden',primaryOp:null},true);
    expect((await getOnlineEvents(c,id,0)).game.choices?.p1?.tacOp).toBe('hidden');
    expect((await getOnlineEvents(b,id,0)).game.choices?.p1).toBeUndefined();
    await appendOnlineEvent(c,id,1,{type:'turn',id:'m1',seq:2,seat:'p1'});
    await masterAction(c,id,'p2',key);
    await appendOnlineEvent(c,id,2,{type:'turn',id:'m2',seq:3,seat:'p2'});
    await expect(setLineup(c,id,null)).rejects.toThrow();
    await masterAction(b,id,'revoke',key);
    expect((await getOnlineEvents(a,id,0)).game.choices).toBeNull();
    await expect(joinOnlineGame(c,key)).rejects.toThrow();
    await expect(getOnlineEvents(c,id,0)).rejects.toThrow();
    await expect(appendOnlineEvent(c,id,3,{type:'turn',id:'m3',seq:4,seat:'p2'})).rejects.toThrow();
    expect((await getOnlineEvents(a,id,0)).events).toHaveLength(3);
  });

  test('player becomes master only with opponent consent, old confirmations cannot carry over',async()=>{
    const [one,two]=await players();
    const a=one!,b=two!;
    const {id,code}=await createOnlineGame(a);
    await joinOnlineGame(b,code);
    const denied=(await masterAction(b,id,'request'))!.master!.code!;
    await expect(masterAction(b,id,'p1',denied)).rejects.toThrow();
    await masterAction(a,id,'revoke',denied);
    const key=(await masterAction(b,id,'request'))!.master!.code!;
    await expect(masterAction(a,id,'approve',denied)).rejects.toThrow();
    await masterAction(a,id,'approve',key);
    expect((await masterAction(b,id,'p1',key))!.seat).toBe('p1');
    await masterAction(a,id,'revoke',key);
    expect((await getOnlineEvents(b,id,0)).game.seat).toBe('p2');
  });

  test('snapshot is view-only text and only its owner can revoke it',async () => {
    const [a,b]=await players();
    await publishShare(a!.id,{system:'aos',content:'Audit roster · 1000',rosterCode:'private-example'});
    const [snap]=await activeShares(a!.id);
    const read=()=>publicRosterShares.handle(new Request('http://localhost/shared-rosters/'+snap!.id));
    await revokeShare(b!.id,snap!.id);
    const response=await read();
    const plain=await response.text();
    expect(plain).toContain('Audit roster · 1000');
    expect(plain).not.toContain('private-example');
    expect(await readSharedRoster(snap!.id)).toMatchObject({code:'private-example'});
    expect(response.headers.get('cache-control')).toBe('no-store');
    await revokeShare(a!.id,snap!.id);
    expect((await read()).status).toBe(404);
  });
});
