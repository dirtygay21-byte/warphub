import { sql } from "drizzle-orm";
import { boolean, uniqueIndex, index, integer, jsonb, pgTable, primaryKey, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { usersTable } from './users';

/**
 * Игра «Начать игру» на двух телефонах (T1, 24.10.2026). Сервер хранит журнал событий и задаёт их порядок;
 * правила проверяет движок игры на каждом телефоне (вариант A: сервер содержимое событий не разбирает).
 */
export const gameSessionsTable = pgTable(
  'game_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingA: uuid('booking_a'),
    bookingB: uuid('booking_b'),
    bookingSystem: varchar('booking_system',{length:12}),
    revoked: boolean('revoked').notNull().default(false),
    /** код для второго игрока (5 символов) */
    code: varchar('code', { length: 8 }).notNull().unique(),
    p1UserId: uuid('p1_user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    p2UserId: uuid('p2_user_id').references(() => usersTable.id, { onDelete: 'set null' }),
    masterCode: varchar('master_code', { length: 8 }).unique(),
    masterUntil: timestamp('master_until', { withTimezone: true }),
    masterUserId: uuid('master_user_id').references(() => usersTable.id, { onDelete: 'set null' }),
    masterApprovals: integer('master_approvals').notNull().default(0),
    masterChoices: jsonb('master_choices').$type<Partial<Record<'p1' | 'p2',{tacOp:string;primaryOp:'crit'|'kill'|'tac'|null}>>>(),
    masterSide: varchar('master_side', { length: 2 }).notNull().default('p1'),
    lineups: jsonb('lineups').$type<Partial<Record<'p1' | 'p2', { system: string; code: string; name: string }>>>(),
    /** номер последнего события журнала (0 — пусто) */
    lastSeq: integer('last_seq').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('game_sessions_booking_pair').on(t.bookingA,t.bookingB).where(sql`${t.revoked} = false`),
    index('game_sessions_p1_idx').on(t.p1UserId), index('game_sessions_p2_idx').on(t.p2UserId)],
);

export const gameEventsTable = pgTable(
  'game_events',
  {
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessionsTable.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    authorUserId: uuid('author_user_id').references(() => usersTable.id, { onDelete: 'set null' }),
    /** p1 | p2 | null (общее событие) */
    seat: varchar('seat', { length: 2 }),
    event: jsonb('event').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.seq] })],
);
