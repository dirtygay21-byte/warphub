import {pgTable, uuid, integer, bigint, text, boolean, timestamp, jsonb, primaryKey, index, check} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
import {usersTable} from './users';

export const orderEvents = pgTable('wh_order_events',{
  id:uuid('id').primaryKey().defaultRandom(),
  ownerId:uuid('owner_id').notNull().references(()=>usersTable.id),
  title:text('title').notNull(),
  discount:integer('discount').notNull(),
  days:integer('days').notNull(),
  deadline:timestamp('deadline',{withTimezone:true}).notNull(),
  active:boolean('active').notNull().default(true),
  created:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, t=>[check('wh_order_events_discount_check',sql`${t.discount} between 0 and 100`),
  check('wh_order_events_days_check',sql`${t.days} between 1 and 365`)]);
export const playerOrders = pgTable('wh_orders',{
  id:uuid('id').primaryKey(), campaign:uuid('campaign').notNull().references(()=>orderEvents.id),
  player:uuid('player').notNull().references(()=>usersTable.id),
  items:jsonb('items').notNull(), subtotal:bigint('subtotal',{mode:'number'}).notNull(),
  total:bigint('total',{mode:'number'}).notNull(), discount:integer('discount').notNull(),
  days:integer('days').notNull(), note:text('note').notNull(), state:text('state').notNull().default('new'),
  created:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('wh_orders_by_player').on(t.player,t.created.desc())]);
export const januaryAccess=pgTable('wh_january_access',{
  player:uuid('player').notNull().references(()=>usersTable.id),day:text('day').notNull(),
},t=>[primaryKey({columns:[t.player,t.day]}),check('wh_january_access_day_check',sql`${t.day} ~ '^2027-01-0[1-5]$'`)]);
export const orderDelivery=pgTable('wh_delivery',{
  key:text('key').primaryKey(),recipient:bigint('recipient',{mode:'number'}).notNull(),body:text('body').notNull(),
  tries:integer('tries').notNull().default(0),nextTry:timestamp('next_try',{withTimezone:true}).notNull().defaultNow(),
  sent:timestamp('sent_at',{withTimezone:true}),
},t=>[index('wh_delivery_pending').on(t.nextTry).where(sql`${t.sent} is null`)]);
