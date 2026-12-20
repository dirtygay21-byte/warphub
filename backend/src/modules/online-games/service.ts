/**
 * Игра на двух телефонах (T1, 24.10.2026, вариант A владельца): сервер хранит журнал событий игры и задаёт порядок
 * (seq). Телефон отправляет событие с ожидаемым номером; если журнал ушёл вперёд — конфликт, телефон берёт свежий
 * журнал, проигрывает его движком и сверяет действие. Для Warcry v4 сервер повторно проверяет ход общим движком. Ограничение варианта A: тайный выбор и seed лежат в журнале, их можно увидеть в сырых данных.
 */
import { inArray, and, asc, desc, eq, gt, or, lte, isNull } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rosterDataDir } from '../roster/data';
import { WARCRY_BATTLE_SCHEMA, type WcEvent, type WarcryGameData } from '../../warcry/engine';
import { checkBattle, checkWarcryAppend, checkWarcryTurn } from './warcry';
import { db } from '../../db';
import { reservationsTable, servicesTable, gameEventsTable, gameSessionsTable, usersTable } from '../../db/schema';
import type { User } from '../users/service';
import { checkAppend, generateCode, normalizeCode, type Seat } from './rules';

export class OnlineGameError extends Error {
  constructor(
    public code: 'NOT_FOUND' | 'FORBIDDEN' | 'FULL_GAME' | 'BAD_CODE' | 'CONFLICT' | 'BAD_EVENT' | 'SEAT' | 'TOO_LARGE' | 'FULL',
    message: string,
    public lastSeq?: number,
  ) {
    super(message);
  }
}

type Session = typeof gameSessionsTable.$inferSelect;

const seatOf = (s: Session, user: User): Seat | null => (s.p1UserId === user.id ? 'p1' : s.p2UserId === user.id ? 'p2' : null);

const isMaster = (s: Session, user: User) =>
  !!s.p2UserId && s.masterApprovals === 3 && s.masterUserId === user.id;
const actingSeat = (s: Session, user: User): Seat | null =>
  isMaster(s, user) ? (s.masterSide === 'p2' ? 'p2' : 'p1') : seatOf(s, user);
const openRequest = (s: Session) => !!s.masterCode && !!s.masterUntil && s.masterUntil > new Date() && s.masterApprovals !== 3;
const resetMaster = { masterChoices:null, masterUserId: null, masterUntil: null, masterCode: null, masterApprovals: 0, masterSide: 'p1' };

async function playerInfo(userId: string | null) {
  if (!userId) return null;
  const [u] = await db
    .select({ telegramId: usersTable.telegramId, firstName: usersTable.firstName, lastName: usersTable.lastName, username: usersTable.username })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return u ? { name: [u.firstName, u.lastName].filter(Boolean).join(' '), username: u.username } : null;
}

async function view(s: Session, user: User) {
  return {
    id: s.id,
    code: s.code,
    seat: actingSeat(s, user),
    playerSeat: seatOf(s, user),
    bookingSystem: s.bookingSystem,
    lineups: visibleLineups(s,seatOf(s,user)),
    // Both players explicitly accepted a master. Each player still sees only their own private choices.
    choices: s.masterApprovals === 3 && s.masterUserId && s.p2UserId
      ? isMaster(s,user) ? s.masterChoices : { [seatOf(s,user)!]: s.masterChoices?.[seatOf(s,user)!] }
      : null,
    master: (openRequest(s) || (s.masterUserId && s.masterApprovals === 3)) ? {
      active: s.masterApprovals === 3,
      me: isMaster(s, user),
      code: s.masterCode,
      applicant: (await playerInfo(s.masterUserId))?.name ?? null,
      approved: !!(s.masterApprovals & (seatOf(s,user) === 'p1' ? 1 : 2)),
    } : null,
    lastSeq: s.lastSeq,
    players: { p1: await playerInfo(s.p1UserId), p2: await playerInfo(s.p2UserId) },
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

/** Новая игра: создатель — первый игрок; код для второго. */
export async function createOnlineGame(user: User) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const rows = await db.insert(gameSessionsTable).values({ code: generateCode(), p1UserId: user.id }).onConflictDoNothing().returning();
    if (rows[0]) return view(rows[0], user);
  }
  throw new Error('Не удалось подобрать свободный код игры');
}

/** Войти по коду вторым игроком; повторный вход — то же место. */
export async function joinOnlineGame(user: User, rawCode: unknown) {
  if (typeof rawCode === 'string' && /^M[A-Z0-9]{7}$/i.test(rawCode.trim())) {
    const code = rawCode.trim().toUpperCase();
    const s = await db.transaction(async tx => {
      const [room] = await tx.select().from(gameSessionsTable).where(eq(gameSessionsTable.masterCode,code)).for('update');
      if (!room || room.revoked || !room.p2UserId || seatOf(room,user)) throw new OnlineGameError('BAD_CODE','Код мастера недоступен');
      if (isMaster(room,user)) return room;
      if (!openRequest(room) || (room.masterUserId && room.masterUserId !== user.id))
        throw new OnlineGameError('BAD_CODE','Код уже использован или истёк');
      if (!room.masterUserId) await tx.update(gameSessionsTable).set({masterUserId:user.id, masterApprovals:0}).where(eq(gameSessionsTable.id,room.id));
      return null;
    });
    if (!s || s.revoked) throw new OnlineGameError('CONFLICT','Заявка отправлена обоим игрокам. После их согласия нажмите «Войти» ещё раз.');
    return view(s,user);
  }
  const code = normalizeCode(rawCode);
  if (!code) throw new OnlineGameError('BAD_CODE', 'Код игры — 5 символов');
  const [s] = await db.select().from(gameSessionsTable).where(eq(gameSessionsTable.code, code)).limit(1);
  if (s?.revoked) throw new OnlineGameError('FORBIDDEN','Состав стола изменился. Откройте актуальный билет');
  if (!s) throw new OnlineGameError('NOT_FOUND', 'Игра с таким кодом не найдена');
  if (actingSeat(s, user)) return view(s, user);
  if (s.p2UserId || s.bookingA) throw new OnlineGameError('FULL_GAME', 'В этой игре уже два игрока');
  const [joined] = await db
    .update(gameSessionsTable)
    .set({ p2UserId: user.id, updatedAt: new Date() })
    .where(and(eq(gameSessionsTable.id, s.id), eq(gameSessionsTable.p1UserId, s.p1UserId), isNull(gameSessionsTable.p2UserId)))
    .returning();
  if (!joined) {
    const [current] = await db.select().from(gameSessionsTable).where(eq(gameSessionsTable.id, s.id)).limit(1);
    if (current && seatOf(current, user)) return view(current, user);
    throw new OnlineGameError('FULL_GAME', 'В этой игре уже два игрока');
  }
  return view(joined, user);
}

async function memberSession(user: User, id: string) {
  const [s] = await db.select().from(gameSessionsTable).where(eq(gameSessionsTable.id, id)).limit(1);
  if (s?.revoked) throw new OnlineGameError('FORBIDDEN','Состав стола изменился. Откройте актуальный билет');
  if (!s) throw new OnlineGameError('NOT_FOUND', 'Игра не найдена');
  if (!actingSeat(s, user)) throw new OnlineGameError('FORBIDDEN', 'Вы не участник этой игры');
  return s;
}

/** События после номера after (0 — весь журнал) и сведения об игре. */
export async function getOnlineEvents(user: User, id: string, after: number) {
  const s = await memberSession(user, id);
  const rows = await db
    .select({ event: gameEventsTable.event })
    .from(gameEventsTable)
    .where(and(eq(gameEventsTable.gameId, id), gt(gameEventsTable.seq, Math.max(0, after))))
    .orderBy(asc(gameEventsTable.seq));
  return { game: await view(s, user), events: rows.map((r) => r.event) };
}

/** Добавить событие с ожидаемым номером; один писатель за раз (блокировка строки игры). */
export async function appendOnlineEvent(user: User, id: string, expectedSeq: number, event: unknown) {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(gameSessionsTable).where(eq(gameSessionsTable.id, id)).for('update').limit(1);
    if (s?.revoked) throw new OnlineGameError('FORBIDDEN','Состав стола изменился. Откройте актуальный билет');
  if (!s) throw new OnlineGameError('NOT_FOUND', 'Игра не найдена');
    const seat = actingSeat(s, user);
    if (!seat) throw new OnlineGameError('FORBIDDEN', 'Вы не участник этой игры');
    const err = checkAppend({ lastSeq: s.lastSeq, expectedSeq, authorSeat: seat, event });
    if (err) throw new OnlineGameError(err.code, err.message, s.lastSeq);
    const prefix = s.lastSeq === 0 ? [] : await tx.select({ event: gameEventsTable.event })
      .from(gameEventsTable)
      .where(and(eq(gameEventsTable.gameId, id), lte(gameEventsTable.seq, s.lastSeq === 2 ? 2 : 1)))
      .orderBy(asc(gameEventsTable.seq));
    const header = prefix[0]?.event as { game?: string; cooperative?: boolean; schema?: number } | undefined;
    const host = prefix[1]?.event as { roster?: { color?: string } } | undefined;
    const issue = checkWarcryAppend({ ...header, color: host?.roster?.color }, seat, event as Record<string, unknown>);
    if (issue) throw new OnlineGameError(issue.code, issue.message, s.lastSeq);
    if (header?.game === 'warcry' && header.cooperative === true && header.schema === WARCRY_BATTLE_SCHEMA) {
      // Validate against the same snapshot used for the optimistic sequence check, under the room lock.
      const rows = s.lastSeq <= 2 ? prefix : await tx.select({ event: gameEventsTable.event }).from(gameEventsTable)
        .where(eq(gameEventsTable.gameId, id)).orderBy(asc(gameEventsTable.seq));
      const data = JSON.parse(readFileSync(join(rosterDataDir(), 'warcry/game.json'), 'utf8')) as WarcryGameData;
      const invalid = checkBattle(rows.map(r => r.event as WcEvent), seat, event as WcEvent, data);
      if (invalid) throw new OnlineGameError(invalid.code, invalid.message, s.lastSeq);
    } else if (header?.game === 'warcry' && header.cooperative === true && s.lastSeq >= 4) {
      // Read via Drizzle's JSON decoder, including on older Bun SQL versions.
      for (let cursor = s.lastSeq; cursor >= 4; cursor -= 12) {
        const recent = await tx.select({ event: gameEventsTable.event }).from(gameEventsTable)
          .where(and(eq(gameEventsTable.gameId, id), lte(gameEventsTable.seq, cursor), gt(gameEventsTable.seq, Math.max(3, cursor - 12))))
          .orderBy(desc(gameEventsTable.seq));
        const boundary = recent.map(r => r.event as Record<string, unknown>)
          .find(e => ['initiative-roll', 'phase-advanced', 'activate', 'pass', 'end-round', 'finish'].includes(String(e.type)));
        if (!boundary) continue;
        const turnError = checkWarcryTurn(boundary, seat, event as Record<string, unknown>);
        if (turnError) throw new OnlineGameError(turnError.code, turnError.message, s.lastSeq);
        break;
      }
    }
    const seq = s.lastSeq + 1;
    const e = event as { seat?: Seat | null };
    await tx.insert(gameEventsTable).values({ gameId: id, seq, authorUserId: user.id, seat: e.seat ?? null, event: event as object });
    await tx.update(gameSessionsTable).set({ lastSeq: seq, updatedAt: new Date() }).where(eq(gameSessionsTable.id, id));
    return { lastSeq: seq };
  });
}

/** Мои игры на двух телефонах — последние 20. */
export async function listOnlineGames(user: User) {
  const rows = await db
    .select()
    .from(gameSessionsTable)
    .where(and(eq(gameSessionsTable.revoked,false),or(eq(gameSessionsTable.p1UserId, user.id), eq(gameSessionsTable.p2UserId, user.id),
      and(eq(gameSessionsTable.masterUserId,user.id),eq(gameSessionsTable.masterApprovals,3)))))
    .orderBy(desc(gameSessionsTable.updatedAt))
    .limit(20);
  return { games: await Promise.all(rows.map((s) => view(s, user))) };
}

export type MasterAction = 'invite' | 'request' | 'approve' | 'revoke' | 'p1' | 'p2';
export async function masterAction(user: User, id: string, action: MasterAction, code?: string) {
  const room = await db.transaction(async tx => {
    const [s] = await tx.select().from(gameSessionsTable).where(eq(gameSessionsTable.id,id)).for('update');
    if (!s || s.revoked || !s.p2UserId || !actingSeat(s,user)) throw new OnlineGameError('FORBIDDEN','Нужны два участника игры');
    const side = seatOf(s,user);
    const bit = side === 'p1' ? 1 : 2;
    let changes: Partial<Session>;
    if (action === 'invite' || action === 'request') {
      if (!side || openRequest(s) || (s.masterApprovals === 3 && s.masterUserId))
        throw new OnlineGameError('CONFLICT','Сначала закройте текущую заявку или завершите режим мастера');
      const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      changes = { ...resetMaster, masterCode: 'M'+Array.from({length:7},()=>alphabet[randomInt(alphabet.length)]).join(''),
        masterUntil: new Date(Date.now()+600000), masterUserId: action === 'request' ? user.id : null,
        masterApprovals: action === 'request' ? bit : 0, masterSide: side };
    } else {
      if (!code || code !== s.masterCode) throw new OnlineGameError('CONFLICT','Заявка уже изменилась');
      if (action === 'revoke') changes = resetMaster;
      else if (action === 'approve') {
        if (!side || !openRequest(s) || !s.masterUserId || (s.masterApprovals & bit))
          throw new OnlineGameError('FORBIDDEN','Согласие недоступно');
        changes = {masterApprovals: s.masterApprovals | bit};
      } else {
        if (!isMaster(s,user)) throw new OnlineGameError('FORBIDDEN','Нужен подтверждённый мастер');
        changes = {masterSide:action};
      }
    }
    const [updated]=await tx.update(gameSessionsTable).set({...changes,updatedAt:new Date()}).where(eq(gameSessionsTable.id,id)).returning();
    return updated!;
  });
  return actingSeat(room,user) ? view(room,user) : null;
}

export async function setLineup(user: User, id: string, lineup: NonNullable<Session['lineups']>['p1'] | null) {
  return db.transaction(async tx => {
    const [s] = await tx.select().from(gameSessionsTable).where(eq(gameSessionsTable.id,id)).for('update');
    const side = s && seatOf(s,user);
    if (!s || s.revoked || !side) throw new OnlineGameError('FORBIDDEN','Поделиться может только сам игрок');
    if (lineup && s.bookingSystem && lineup.system !== s.bookingSystem)
      throw new OnlineGameError('CONFLICT','Выберите ростер этой игровой системы');
    const lineups = {...s.lineups};
    if (s.bookingSystem && lineups.p1 && lineups.p2 && lineup && lineup.code !== lineups[side]?.code)
      throw new OnlineGameError('CONFLICT','Сначала закройте обмен составами');
    if (!lineup && s.bookingSystem && lineups.p1 && lineups.p2) {
      delete lineups.p1;
      delete lineups.p2;
    }
    if (lineup) lineups[side]=lineup;
    else delete lineups[side];
    await tx.update(gameSessionsTable).set({lineups,updatedAt:new Date()}).where(eq(gameSessionsTable.id,id));
    return {ok:true};
  });
}

export async function masterChoice(user: User, id:string, code:string, side:Seat, choice:NonNullable<NonNullable<Session['masterChoices']>['p1']>, initial=false) {
  return db.transaction(async tx=>{
    const [s]=await tx.select().from(gameSessionsTable).where(eq(gameSessionsTable.id,id)).for('update');
    if (!s || s.revoked || !s.p2UserId || !s.masterUserId || s.masterApprovals!==3 || s.masterCode!==code ||
        (initial ? seatOf(s,user) : actingSeat(s,user))!==side)
      throw new OnlineGameError('FORBIDDEN','Мастер или активная сторона изменились');
    if(!initial || !s.masterChoices?.[side]){
      await tx.update(gameSessionsTable).set({masterChoices:{...s.masterChoices,[side]:choice}}).where(eq(gameSessionsTable.id,id));
    }
    return {ok:true};
  });
}

// Players opt in individually. The first snapshot stays private, including from the master.
export function visibleLineups(room:Pick<Session,'bookingSystem'|'lineups'>, side:Seat|null){
  const pair=room.lineups;
  if (!room.bookingSystem || (pair?.p1 && pair.p2)) return pair;
  return side && pair?.[side] ? { [side]:pair[side] } : null;
}

const versions:Record<string,number> = {'40k':1, aos:1, kt:2, warcry:WARCRY_BATTLE_SCHEMA};
export async function bookedGame(user:User, reservationId:string) {
  const R=reservationsTable;
  const result=await db.transaction(async tx=>{
    const fail=()=>new OnlineGameError('FORBIDDEN','Для начала нужны две подтверждённые записи за одним столом');
    const [mine]=await tx.select({table:R.tableId,start:R.startsAt,service:R.serviceId}).from(R)
      .innerJoin(servicesTable,eq(servicesTable.id,R.serviceId))
      .where(and(eq(R.id,reservationId),eq(R.userId,user.id),eq(servicesTable.slug,'wh_game'),eq(servicesTable.hasTrainer,false)));
    if (!mine?.start || !mine.table) throw fail();
    const rows=await tx.select().from(R).where(and(eq(R.tableId,mine.table),eq(R.serviceId,mine.service),
      eq(R.startsAt,mine.start),inArray(R.status,['pending','confirmed']))).orderBy(asc(R.id)).for('update');
    const [a,b]=rows;
    if (rows.length!==2 || !a || !b || a.userId===b.userId || !rows.some(r=>r.id===reservationId && r.userId===user.id)
        || rows.some(r=>r.status!=='confirmed' || (r.partySize??1)!==1 || r.details?.kind!=='wh_player')) throw fail();
    const system=a.details?.kind==='wh_player' ? (a.details.game ?? '40k') : '';
    if (!versions[system] || b.details?.kind!=='wh_player' || (b.details.game??'40k')!==system) throw fail();
    const [existing]=await tx.select().from(gameSessionsTable).where(and(eq(gameSessionsTable.bookingA,a.id),
      eq(gameSessionsTable.bookingB,b.id),eq(gameSessionsTable.revoked,false)));
    if (existing) return existing;
    if (!a.endsAt || a.endsAt.getTime()<Date.now()) throw new OnlineGameError('CONFLICT','Время игры прошло');
    const people=await tx.select({id:usersTable.id,name:usersTable.firstName}).from(usersTable)
      .where(inArray(usersTable.id,[a.userId,b.userId]));
    const names={p1:people.find(p=>p.id===a.userId)?.name||'Игрок 1',p2:people.find(p=>p.id===b.userId)?.name||'Игрок 2'};
    for(let i=0;i<8;i++){
      const [room]=await tx.insert(gameSessionsTable).values({bookingA:a.id,bookingB:b.id,bookingSystem:system,
        code:generateCode(),p1UserId:a.userId,p2UserId:b.userId,lastSeq:1}).onConflictDoNothing().returning();
      if(!room)continue;
      // Use the existing game-created wire format of each engine.
      const event={type:'game-created',id:crypto.randomUUID(),seq:1,at:new Date().toISOString(),
        seed:randomInt(1,2147483647),names,schema:versions[system],
        ...(system==='aos'?{system,seat:null}:system==='40k'?{seat:null}:{game:system}),
        ...(system==='warcry'?{cooperative:true}:{})};
      await tx.insert(gameEventsTable).values({gameId:room.id,seq:1,authorUserId:user.id,event});
      return room;
    }
    throw new OnlineGameError('CONFLICT','Повторите вход в партию');
  });
  return view(result,user);
}
