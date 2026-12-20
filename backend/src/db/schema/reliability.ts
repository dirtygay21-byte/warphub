import { pgTable, uuid, timestamp, text, boolean, primaryKey, index } from 'drizzle-orm/pg-core';
import { usersTable } from './users';
import { reservationsTable } from './reservations';

export const bookingOperations = pgTable('booking_operations', {
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  key: uuid('key').notNull(),
  reservationId: uuid('reservation_id').notNull().references(() => reservationsTable.id, { onDelete: 'cascade' }),
  joined: boolean('joined').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.key] })]);

export const rosterShares = pgTable('roster_shares', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  system: text('system').notNull(),
  content: text('content').notNull(),
  rosterCode: text('roster_code'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, t => [index('shares_by_owner').on(t.userId, t.expiresAt)]);
