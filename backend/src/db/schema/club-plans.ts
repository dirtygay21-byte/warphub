import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { usersTable } from './users';
import { servicesTable } from './services';
import { reservationsTable } from './reservations';
import type { WhGame } from '../../config/booking';

export type PlanOptions = {
  game?: WhGame;
  limit?: number;
  beginner?: boolean;
  mode?: 'friendly' | 'league';
  // Canonical club times for tabletop, published game IDs for D&D.
  times: string[];
};
export const clubPlans = pgTable(
  'club_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    guestId: uuid('guest_id').references(() => usersTable.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['find', 'again', 'dnd'] }).notNull(),
    serviceId: integer('service_id').references(() => servicesTable.id),
    settings: jsonb('settings').$type<PlanOptions>().notNull(),
    votes: jsonb('votes').$type<Record<string, string[]>>().notNull().default({}),
    hostId: uuid('host_id').references(() => reservationsTable.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('club_plans_open').on(t.kind, t.expiresAt),
    index('club_plans_owner').on(t.ownerId, t.expiresAt),
    index('club_plans_guest').on(t.guestId, t.expiresAt),
  ],
);
