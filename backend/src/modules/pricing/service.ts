import { and, asc, count, desc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  reservationChargesTable,
  reservationDiscountsTable,
  reservationPaymentsTable,
  reservationPricingTable,
  servicePricesTable,
  type PricingBillingMode,
} from '../../db/schema/pricing';
import { reservationsTable } from '../../db/schema/reservations';
import { servicesTable } from '../../db/schema/services';
import { minigameRewardsTable } from '../../db/schema/minigames';
import { pointPromoCodesTable } from '../../db/schema/point-promos';
import { normalizeRewardCode } from '../minigames/rules';
import { clubArmyPointsFor } from '../booking/rules';
import { bookingConfig } from '../../config/booking';
import { armyRentalPriceFor, autoChargeLines, basePriceFor, chargeLine, paymentStatus, roundMoney, servicePricingDefaults, sumCharges, TABLE_CHARGE_TITLE, totalWithDiscounts, validateManualDiscount, type ChargeLine, type PricingDiscountInput } from './rules';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
type ReservationRow = typeof reservationsTable.$inferSelect;

const GROUP_TRAINING_SLUG = 'wh_group_training';
const WH_SERVICE_SLUGS = new Set(['wh_game', 'wh_group_training', 'wh_solo_training']);
export const TRAINING_GAMES_LIMIT = 3;
export const DEFAULT_ARMY_RENTAL_PRICE_PER_1000 = 1000;
/** Kill Team и Warcry: команда/варбанда клуба без очков — аренда по цене 1000 очков (решение владельца 15.11.2026). */
const DEFAULT_KILL_TEAM_RENTAL_POINTS = 1000;
const ACTIVE_RESERVATION_STATUSES = ['pending', 'confirmed'] as const;

export class PricingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
  }
}

export async function currentServicePrice(serviceId: number, executor: Executor = db) {
  const [row] = await executor
    .select()
    .from(servicePricesTable)
    .where(and(eq(servicePricesTable.serviceId, serviceId), lte(servicePricesTable.effectiveFrom, new Date())))
    .orderBy(desc(servicePricesTable.effectiveFrom), desc(servicePricesTable.createdAt), desc(servicePricesTable.id))
    .limit(1);
  return row ?? null;
}

export async function listServicePrices() {
  const services = await db.select().from(servicesTable).orderBy(asc(servicesTable.sortOrder), asc(servicesTable.id));
  return Promise.all(services.map(async (service) => {
    const price = await currentServicePrice(service.id);
    const defaults = servicePricingDefaults(service.slug);
    return {
      id: service.id,
      slug: service.slug,
      title: service.title,
      billingMode: (price?.billingMode ?? defaults.billingMode) as PricingBillingMode,
      unitPrice: price?.unitPrice ?? defaults.unitPrice,
      armyRentalPricePer1000: price?.armyRentalPricePer1000 ?? defaults.armyRentalPricePer1000,
      ownMaterialsPrice: price?.ownMaterialsPrice ?? defaults.ownMaterialsPrice,
      clubMaterialsPrice: price?.clubMaterialsPrice ?? defaults.clubMaterialsPrice,
      thirdGameDiscountPercent: price?.thirdGameDiscountPercent ?? defaults.thirdGameDiscountPercent,
      effectiveFrom: price?.effectiveFrom?.toISOString() ?? null,
    };
  }));
}

export async function upsertServicePrice(input: {
  serviceId: number;
  billingMode: PricingBillingMode;
  unitPrice: number;
  armyRentalPricePer1000?: number;
  ownMaterialsPrice?: number;
  clubMaterialsPrice?: number;
  thirdGameDiscountPercent?: number;
  effectiveFrom?: Date;
  createdBy: string;
}) {
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) {
    throw new PricingError('INVALID_PRICE', 'Цена должна быть неотрицательным числом');
  }
  const [service] = await db.select({ id: servicesTable.id, slug: servicesTable.slug }).from(servicesTable).where(eq(servicesTable.id, input.serviceId)).limit(1);
  if (!service) throw new PricingError('SERVICE_NOT_FOUND', 'Услуга не найдена');
  const defaults = servicePricingDefaults(service.slug);
  const armyRentalPricePer1000 = input.armyRentalPricePer1000 ?? defaults.armyRentalPricePer1000;
  const ownMaterialsPrice = input.ownMaterialsPrice ?? defaults.ownMaterialsPrice;
  const clubMaterialsPrice = input.clubMaterialsPrice ?? defaults.clubMaterialsPrice;
  for (const [code, value, message] of [
    ['INVALID_ARMY_RENTAL_PRICE', armyRentalPricePer1000, 'Цена аренды армии за 1000 очков должна быть неотрицательным числом'],
    ['INVALID_MATERIALS_PRICE', ownMaterialsPrice, 'Цена со своими материалами должна быть неотрицательным числом'],
    ['INVALID_MATERIALS_PRICE', clubMaterialsPrice, 'Цена с материалами клуба должна быть неотрицательным числом'],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) throw new PricingError(code, message);
  }
  const third = input.thirdGameDiscountPercent ?? defaults.thirdGameDiscountPercent;
  if (!Number.isFinite(third) || third < 0 || third > 100) {
    throw new PricingError('INVALID_DISCOUNT', 'Скидка на первые игры должна быть от 0 до 100%');
  }
  const [created] = await db.insert(servicePricesTable).values({
    serviceId: input.serviceId,
    billingMode: input.billingMode,
    unitPrice: roundMoney(input.unitPrice),
    armyRentalPricePer1000: roundMoney(armyRentalPricePer1000),
    ownMaterialsPrice: roundMoney(ownMaterialsPrice),
    clubMaterialsPrice: roundMoney(clubMaterialsPrice),
    thirdGameDiscountPercent: third,
    effectiveFrom: input.effectiveFrom ?? new Date(),
    createdBy: input.createdBy,
  }).returning();
  return created!;
}

/** Аренда армии клуба: обучающие игры — 1000 очков, игра — очки, выбранные игроком (решение владельца 14.11.2026). */
function rentedArmyPoints(reservation: ReservationRow, slug: string): number {
  const rentedSeats = reservation.seatClubArmyOptions?.filter(Boolean).length ?? 0;
  if (rentedSeats === 0 || reservation.details?.kind !== 'wh_player') return 0;
  const pointsPerArmy = clubArmyPointsFor(slug, reservation.details, true) ?? DEFAULT_KILL_TEAM_RENTAL_POINTS;
  return pointsPerArmy * rentedSeats;
}

async function countTrainingGames(executor: Executor, userId: string): Promise<number> {
  const [row] = await executor.select({ value: count() })
    .from(reservationDiscountsTable)
    .innerJoin(reservationsTable, eq(reservationDiscountsTable.reservationId, reservationsTable.id))
    .where(and(
      eq(reservationsTable.userId, userId),
      eq(reservationDiscountsTable.kind, 'training'),
      inArray(reservationsTable.status, ACTIVE_RESERVATION_STATUSES),
    ));
  return Number(row?.value ?? 0);
}

/** Вариант цены записи: у покраски — свои или клубные краски. */
function priceVariantOf(reservation: ReservationRow) {
  return reservation.details?.kind === 'painting'
    ? reservation.details.paintSource === 'club' ? 'club_materials' as const : 'own_materials' as const
    : 'standard' as const;
}

type SessionKey = { tableId: number | null; serviceId: number; startsAt: Date | null };

/**
 * Игроки одной игры за столом (тот же стол, услуга и начало, активные записи) — id и число мест.
 * Решение владельца 14.11.2026: цена «за стол» делится между игроками за столом; один игрок платит всю цену.
 */
async function sessionParties(executor: Executor, key: SessionKey) {
  if (key.tableId === null || key.startsAt === null) return [];
  return executor
    .select({ id: reservationsTable.id, partySize: reservationsTable.partySize })
    .from(reservationsTable)
    .where(and(
      eq(reservationsTable.tableId, key.tableId),
      eq(reservationsTable.serviceId, key.serviceId),
      eq(reservationsTable.startsAt, key.startsAt),
      inArray(reservationsTable.status, ACTIVE_RESERVATION_STATUSES),
    ));
}

export const EXTRA_HOUR_PRICE = 250;

async function extensionCharge(executor: Executor, reservationId: string) {
  const [reservation] = await executor.select().from(reservationsTable).where(eq(reservationsTable.id, reservationId)).limit(1);
  if (!reservation?.extraHours) return null;
  const party = Math.max(1, reservation.partySize ?? 1);
  const parties = await sessionParties(executor, reservation);
  // Округляем границы долей в стабильном порядке. Сумма за стол всегда точна до копейки.
  parties.sort((a, b) => a.id.localeCompare(b.id));
  const seats = (sum: number, row: { partySize: number | null }) => sum + Math.max(1, row.partySize ?? 1);
  const totalSeats = Math.max(party, parties.reduce(seats, 0));
  const before = parties.slice(0, Math.max(0, parties.findIndex((r) => r.id === reservationId))).reduce(seats, 0);
  const cents = reservation.extraHours * EXTRA_HOUR_PRICE * 100;
  const boundary = (n: number) => Math.round(cents * n / totalSeats);
  return {
    title: `Дополнительное время · ${reservation.extraHours} ч`,
    unitPrice: reservation.extraHours * EXTRA_HOUR_PRICE,
    share: party / totalSeats,
    amount: (boundary(before + party) - boundary(before)) / 100,
  };
}

function baseAmountFor(mode: PricingBillingMode, unitPrice: number, reservation: ReservationRow, tableGuests: number) {
  const party = Math.max(1, reservation.partySize ?? 1);
  if (mode === 'per_table' && reservation.tableId !== null && tableGuests > party) {
    return roundMoney(unitPrice * party / tableGuests);
  }
  return basePriceFor(mode, unitPrice, party);
}

/**
 * Пересчитать базу счёта по текущей записи (14.11.2026): доля стола, аренда армии по очкам и местам,
 * вариант покраски. Тариф берётся из снимка записи; новый вариант покраски — по действующему тарифу.
 * Оплата больше новой суммы не блокирует пересчёт: остаток 0, переплата видна в счёте.
 */
export async function refreshReservationPricing(tx: Tx, reservationId: string) {
  const [reservation] = await tx.select().from(reservationsTable).where(eq(reservationsTable.id, reservationId)).limit(1);
  if (!reservation || reservation.status === 'cancelled') return;
  const [pricing] = await tx.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, reservationId)).limit(1).for('update');
  if (!pricing) return;
  const variant = priceVariantOf(reservation);
  let unitPrice = pricing.unitPrice;
  const [service] = await tx.select({ slug: servicesTable.slug }).from(servicesTable).where(eq(servicesTable.id, reservation.serviceId)).limit(1);
  if (variant !== pricing.priceVariant) {
    const price = await currentServicePrice(reservation.serviceId, tx);
    const defaults = servicePricingDefaults(service?.slug ?? '');
    unitPrice = variant === 'club_materials'
      ? price?.clubMaterialsPrice ?? defaults.clubMaterialsPrice
      : variant === 'own_materials'
        ? price?.ownMaterialsPrice ?? defaults.ownMaterialsPrice
        : price?.unitPrice ?? defaults.unitPrice;
  }
  const parties = await sessionParties(tx, reservation);
  const tableGuests = parties.reduce((sum, row) => sum + Math.max(1, row.partySize ?? 1), 0);
  const armyRentalPoints = rentedArmyPoints(reservation, service?.slug ?? '');
  let baseAmount = baseAmountFor(pricing.billingMode as PricingBillingMode, unitPrice, reservation, tableGuests);
  if (pricing.itemized) {
    // счёт по позициям: свои позиции администратора не трогаем, автоматические — по текущему столу (доли)
    const charges = await tx.select().from(reservationChargesTable).where(eq(reservationChargesTable.reservationId, reservationId)).orderBy(asc(reservationChargesTable.position));
    if (!charges.length || charges.some((c) => c.auto)) {
      const table = charges.find((c) => c.auto && c.kind === 'table');
      const lines = await autoLinesFor(tx, reservation, { unitPrice, billingMode: pricing.billingMode as PricingBillingMode, tableGuests, tableUnitPrice: table?.unitPrice ?? null });
      // Refresh only automatic rows. Added services keep their IDs, tariff and author.
      await tx.delete(reservationChargesTable).where(and(eq(reservationChargesTable.reservationId, reservationId), eq(reservationChargesTable.auto, true)));
      if (lines.length) await tx.insert(reservationChargesTable).values(lines.map((line, position) => ({
        ...line, position, reservationId, auto: true, createdBy: null,
      })));
      baseAmount = sumCharges([...lines, ...charges.filter(c => !c.auto)]);
    } else baseAmount = sumCharges(charges);
  }
  await tx.update(reservationPricingTable).set({
    priceVariant: variant,
    unitPrice,
    baseAmount,
    armyRentalPoints,
    armyRentalAmount: armyRentalPriceFor(armyRentalPoints, pricing.armyRentalPricePer1000),
    updatedAt: new Date(),
  }).where(eq(reservationPricingTable.reservationId, reservationId));
  await recalculateReservationTotal(tx, reservationId, { allowBelowPaid: true });
}

/** Пересчитать счета всех игроков игры за столом (после записи, отмены, переноса). */
export async function refreshSessionPricing(tx: Tx, key: SessionKey) {
  for (const row of await sessionParties(tx, key)) await refreshReservationPricing(tx, row.id);
}

export async function createReservationPricing(tx: Tx, reservation: ReservationRow) {
  const [price, service] = await Promise.all([
    currentServicePrice(reservation.serviceId, tx),
    tx.select({ slug: servicesTable.slug }).from(servicesTable).where(eq(servicesTable.id, reservation.serviceId)).limit(1).then((rows) => rows[0]),
  ]);
  const defaults = servicePricingDefaults(service?.slug ?? '');
  const billingMode = (price?.billingMode ?? defaults.billingMode) as PricingBillingMode;
  const priceVariant = priceVariantOf(reservation);
  const unitPrice = priceVariant === 'club_materials'
    ? price?.clubMaterialsPrice ?? defaults.clubMaterialsPrice
    : priceVariant === 'own_materials'
      ? price?.ownMaterialsPrice ?? defaults.ownMaterialsPrice
      : price?.unitPrice ?? defaults.unitPrice;
  // новые записи (20.11.2026) — счёт по позициям: услуга + аренда стола
  const parties = reservation.tableId !== null ? await sessionParties(tx, reservation) : [];
  const tableGuests = Math.max(Math.max(1, reservation.partySize ?? 1), parties.reduce((sum, row) => sum + Math.max(1, row.partySize ?? 1), 0));
  const lines = await autoLinesFor(tx, reservation, { unitPrice, billingMode, tableGuests, tableUnitPrice: null });
  const baseAmount = sumCharges(lines);
  const armyRentalPoints = rentedArmyPoints(reservation, service?.slug ?? '');
  const armyRentalPricePer1000 = price?.armyRentalPricePer1000 ?? defaults.armyRentalPricePer1000;
  const armyRentalAmount = armyRentalPriceFor(armyRentalPoints, armyRentalPricePer1000);
  await tx.insert(reservationPricingTable).values({
    reservationId: reservation.id,
    billingMode,
    priceVariant,
    unitPrice,
    baseAmount,
    armyRentalPoints,
    armyRentalPricePer1000,
    armyRentalAmount,
    totalAmount: roundMoney(baseAmount + armyRentalAmount),
    itemized: true,
  });
  await replaceCharges(tx, reservation.id, lines, { auto: true, createdBy: null });

  const thirdPercent = price?.thirdGameDiscountPercent ?? defaults.thirdGameDiscountPercent;
  if (price && service?.slug === GROUP_TRAINING_SLUG && thirdPercent > 0) {
    // Скидки на обучающие игры имеют общий лимит на игрока, поэтому блокировка тоже общая.
    await tx.execute(sql`select pg_advisory_xact_lock(25011, hashtext(${reservation.userId}))`);
    const trainingGamesUsed = await countTrainingGames(tx, reservation.userId);
    if (trainingGamesUsed < TRAINING_GAMES_LIMIT) {
      await tx.insert(reservationDiscountsTable).values({
        reservationId: reservation.id,
        kind: 'training',
        percent: thirdPercent,
        note: `Обучающие игры: скидка ${thirdPercent}%`,
      });
    }
  }
  await recalculateReservationTotal(tx, reservation.id);
  // цена «за стол» делится между игроками — пересчитать всех за этим столом, включая новую запись
  if (reservation.tableId !== null && (billingMode === 'per_table' || reservation.extraHours)) await refreshSessionPricing(tx, reservation);
}

async function lockReservation(tx: Tx, reservationId: string) {
  const [reservation] = await tx.select().from(reservationsTable).where(eq(reservationsTable.id, reservationId)).limit(1).for('update');
  if (!reservation) throw new PricingError('RESERVATION_NOT_FOUND', 'Запись не найдена');
  return reservation;
}

async function createReservationPricingIfMissing(tx: Tx, reservation: ReservationRow) {
  const [existing] = await tx.select({ id: reservationPricingTable.reservationId }).from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, reservation.id)).limit(1);
  if (!existing) await createReservationPricing(tx, reservation);
}

export async function ensureReservationPricing(reservationId: string) {
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    await createReservationPricingIfMissing(tx, reservation);
    // счёт всегда по текущей записи: доля стола, аренда, вариант покраски (старые счета тоже)
    await refreshReservationPricing(tx, reservationId);
    return getReservationPricing(reservationId, tx);
  });
}

async function recalculateReservationTotal(tx: Tx, reservationId: string, options: { allowBelowPaid?: boolean } = {}) {
  const [pricing] = await tx.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, reservationId)).limit(1).for('update');
  if (!pricing) throw new PricingError('PRICING_NOT_FOUND', 'Цена записи не найдена');
  const discounts = await tx.select().from(reservationDiscountsTable).where(eq(reservationDiscountsTable.reservationId, reservationId)).orderBy(asc(reservationDiscountsTable.createdAt), asc(reservationDiscountsTable.id));
  const extra = await extensionCharge(tx, reservationId);
  const totalAmount = roundMoney(totalWithDiscounts(roundMoney(pricing.baseAmount + pricing.armyRentalAmount), discounts) + (extra?.amount ?? 0));
  if (!options.allowBelowPaid && totalAmount + 0.0001 < pricing.paidAmount) {
    throw new PricingError('DISCOUNT_BELOW_PAID', 'Скидка не может уменьшить сумму ниже уже внесённой оплаты');
  }
  const [updated] = await tx.update(reservationPricingTable).set({ totalAmount, updatedAt: new Date() }).where(eq(reservationPricingTable.reservationId, reservationId)).returning();
  return updated!;
}

export async function getReservationPricing(reservationId: string, executor: Executor = db) {
  const [pricing] = await executor.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, reservationId)).limit(1);
  if (!pricing) return null;
  const [reservation] = await executor.select({ userId: reservationsTable.userId, serviceSlug: servicesTable.slug })
    .from(reservationsTable)
    .innerJoin(servicesTable, eq(reservationsTable.serviceId, servicesTable.id))
    .where(eq(reservationsTable.id, reservationId))
    .limit(1);
  if (!reservation) throw new PricingError('RESERVATION_NOT_FOUND', 'Запись не найдена');
  const extraTime = await extensionCharge(executor, reservationId);
  const [charges, discounts, payments, trainingGamesUsed] = await Promise.all([
    executor.select().from(reservationChargesTable).where(eq(reservationChargesTable.reservationId, reservationId)).orderBy(asc(reservationChargesTable.position)),
    executor.select().from(reservationDiscountsTable).where(eq(reservationDiscountsTable.reservationId, reservationId)).orderBy(asc(reservationDiscountsTable.createdAt), asc(reservationDiscountsTable.id)),
    executor.select().from(reservationPaymentsTable).where(eq(reservationPaymentsTable.reservationId, reservationId)).orderBy(asc(reservationPaymentsTable.createdAt), asc(reservationPaymentsTable.id)),
    countTrainingGames(executor, reservation.userId),
  ]);
  return {
    ...pricing,
    serviceSlug: reservation.serviceSlug,
    status: paymentStatus(pricing.totalAmount, pricing.paidAmount),
    remainingAmount: roundMoney(Math.max(0, pricing.totalAmount - pricing.paidAmount)),
    overpaidAmount: roundMoney(Math.max(0, pricing.paidAmount - pricing.totalAmount)),
    trainingGamesUsed,
    trainingGamesRemaining: Math.max(0, TRAINING_GAMES_LIMIT - trainingGamesUsed),
    charges,
    extraTime,
    chargesEdited: charges.some((c) => !c.auto),
    discounts,
    payments,
  };
}

export async function applyManualDiscount(reservationId: string, input: PricingDiscountInput & { createdBy: string }) {
  if (input.kind !== 'membership' && input.kind !== 'manual') {
    throw new PricingError('INVALID_DISCOUNT', 'Здесь можно добавить только скидку за членство или ручную скидку');
  }
  try {
    validateManualDiscount(input);
  } catch (error) {
    throw new PricingError('INVALID_DISCOUNT', (error as Error).message);
  }
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    await createReservationPricingIfMissing(tx, reservation);
    if (input.kind === 'membership') {
      const [existing] = await tx.select({ id: reservationDiscountsTable.id }).from(reservationDiscountsTable).where(and(
        eq(reservationDiscountsTable.reservationId, reservationId),
        eq(reservationDiscountsTable.kind, 'membership'),
      )).limit(1);
      if (existing) throw new PricingError('MEMBERSHIP_DISCOUNT_EXISTS', 'Скидка за членство уже применена к этой записи');
    }
    await tx.insert(reservationDiscountsTable).values({
      reservationId,
      kind: input.kind,
      percent: input.percent ?? null,
      amount: input.amount ?? null,
      note: input.note.trim(),
      createdBy: input.createdBy,
    });
    await recalculateReservationTotal(tx, reservationId);
    return getReservationPricing(reservationId, tx);
  });
}

export async function applyTrainingDiscount(reservationId: string, createdBy: string) {
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    const [service] = await tx.select({ slug: servicesTable.slug }).from(servicesTable).where(eq(servicesTable.id, reservation.serviceId)).limit(1);
    if (!service || !WH_SERVICE_SLUGS.has(service.slug)) {
      throw new PricingError('TRAINING_SERVICE', 'Обучающие игры доступны только для Warhammer-записей');
    }
    await createReservationPricingIfMissing(tx, reservation);
    await tx.execute(sql`select pg_advisory_xact_lock(25011, hashtext(${reservation.userId}))`);
    const [existing] = await tx.select({ id: reservationDiscountsTable.id }).from(reservationDiscountsTable).where(and(
      eq(reservationDiscountsTable.reservationId, reservationId),
      eq(reservationDiscountsTable.kind, 'training'),
    )).limit(1);
    if (existing) throw new PricingError('TRAINING_DISCOUNT_EXISTS', 'Скидка на обучающую игру уже применена к этой записи');
    const trainingGamesUsed = await countTrainingGames(tx, reservation.userId);
    if (trainingGamesUsed >= TRAINING_GAMES_LIMIT) {
      throw new PricingError('TRAINING_LIMIT_REACHED', 'У игрока уже есть три обучающие игры со скидкой');
    }
    await tx.insert(reservationDiscountsTable).values({
      reservationId,
      kind: 'training',
      percent: 50,
      note: 'Обучающие игры: скидка 50%',
      createdBy,
    });
    await recalculateReservationTotal(tx, reservationId);
    return getReservationPricing(reservationId, tx);
  });
}

export async function applyRewardDiscount(reservationId: string, rawCode: string, adminUserId: string) {
  const code = normalizeRewardCode(rawCode);
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    const [promo] = await tx.select().from(pointPromoCodesTable).where(and(
      eq(pointPromoCodesTable.code, code),
      eq(pointPromoCodesTable.userId, reservation.userId),
    )).limit(1).for('update');
    if (promo) {
      if (promo.usedAt) throw new PricingError('REWARD_USED', 'Промокод уже использован');
      if (promo.expiresAt.getTime() <= Date.now()) throw new PricingError('REWARD_EXPIRED', 'Срок действия промокода истёк');
      await createReservationPricingIfMissing(tx, reservation);
      await tx.insert(reservationDiscountsTable).values({
        reservationId,
        kind: 'reward',
        percent: promo.percent,
        amount: null,
        rewardId: null,
        note: promo.label,
        createdBy: adminUserId,
      });
      const [used] = await tx.update(pointPromoCodesTable).set({ usedAt: new Date(), usedBy: adminUserId }).where(and(
        eq(pointPromoCodesTable.id, promo.id),
        isNull(pointPromoCodesTable.usedAt),
      )).returning();
      if (!used) throw new PricingError('REWARD_USED', 'Промокод уже использован');
      await recalculateReservationTotal(tx, reservationId);
      return getReservationPricing(reservationId, tx);
    }
    const [reward] = await tx.select().from(minigameRewardsTable).where(and(
      eq(minigameRewardsTable.code, code),
      eq(minigameRewardsTable.userId, reservation.userId),
    )).limit(1).for('update');
    if (!reward) throw new PricingError('REWARD_NOT_FOUND', 'Награда не найдена для этого пользователя');
    if (reward.usedAt) throw new PricingError('REWARD_USED', 'Награда уже использована');
    if (reward.expiresAt.getTime() <= Date.now()) throw new PricingError('REWARD_EXPIRED', 'Срок действия награды истёк');
    if (reward.rewardType !== 'percent_discount' && reward.rewardType !== 'fixed_discount') {
      throw new PricingError('REWARD_TYPE', 'Этот тип награды не даёт денежную скидку');
    }
    const [duplicate] = await tx.select({ id: reservationDiscountsTable.id }).from(reservationDiscountsTable).where(eq(reservationDiscountsTable.rewardId, reward.id)).limit(1);
    if (duplicate) throw new PricingError('REWARD_USED', 'Награда уже применена к записи');

    await createReservationPricingIfMissing(tx, reservation);
    await tx.insert(reservationDiscountsTable).values({
      reservationId,
      kind: 'reward',
      percent: reward.rewardType === 'percent_discount' ? reward.rewardValue : null,
      amount: reward.rewardType === 'fixed_discount' ? reward.rewardValue : null,
      rewardId: reward.id,
      note: reward.label,
      createdBy: adminUserId,
    });
    const [used] = await tx.update(minigameRewardsTable).set({ usedAt: new Date(), usedBy: adminUserId }).where(and(
      eq(minigameRewardsTable.id, reward.id),
      isNull(minigameRewardsTable.usedAt),
    )).returning();
    if (!used) throw new PricingError('REWARD_USED', 'Награда уже использована');
    await recalculateReservationTotal(tx, reservationId);
    return getReservationPricing(reservationId, tx);
  });
}

export async function removeManualDiscount(discountId: string) {
  return db.transaction(async (tx) => {
    const [initial] = await tx.select().from(reservationDiscountsTable).where(eq(reservationDiscountsTable.id, discountId)).limit(1);
    if (!initial) throw new PricingError('DISCOUNT_NOT_FOUND', 'Скидка не найдена');
    await lockReservation(tx, initial.reservationId);
    const [discount] = await tx.select().from(reservationDiscountsTable).where(eq(reservationDiscountsTable.id, discountId)).limit(1);
    if (!discount) throw new PricingError('DISCOUNT_NOT_FOUND', 'Скидка не найдена');
    if (discount.kind === 'reward') throw new PricingError('REWARD_USED', 'Использованная награда не восстанавливается');
    await tx.delete(reservationDiscountsTable).where(eq(reservationDiscountsTable.id, discountId));
    await recalculateReservationTotal(tx, discount.reservationId);
    return getReservationPricing(discount.reservationId, tx);
  });
}

export async function addReservationPayment(input: {
  reservationId: string;
  amount: number;
  method: 'cash' | 'card' | 'transfer' | 'other';
  note?: string;
  createdBy: string;
}) {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new PricingError('INVALID_PAYMENT', 'Сумма оплаты должна быть больше нуля');
  }
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, input.reservationId);
    await createReservationPricingIfMissing(tx, reservation);
    const [pricing] = await tx.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, input.reservationId)).limit(1).for('update');
    if (!pricing) throw new PricingError('PRICING_NOT_FOUND', 'Цена записи не найдена');
    const paidAmount = roundMoney(pricing.paidAmount + input.amount);
    if (paidAmount > pricing.totalAmount + 0.0001) {
      throw new PricingError('PAYMENT_EXCEEDED', 'Оплата превышает остаток к оплате');
    }
    await tx.insert(reservationPaymentsTable).values({
      reservationId: input.reservationId,
      amount: roundMoney(input.amount),
      method: input.method,
      note: input.note?.trim() || null,
      createdBy: input.createdBy,
    });
    await tx.update(reservationPricingTable).set({ paidAmount, updatedAt: new Date() }).where(eq(reservationPricingTable.reservationId, input.reservationId));
    return getReservationPricing(input.reservationId, tx);
  });
}


// ---------- позиции счёта (20.11.2026) ----------

/** Мест за столом у услуги (как в записи: seats_per_table, иначе профиль стола). */
function seatsOfService(service: { seatsPerTable: number | null; tableCapacityProfile: string | null }) {
  if (service.seatsPerTable !== null) return service.seatsPerTable;
  if (service.tableCapacityProfile) return (bookingConfig.tableCapacityByProfile as Record<string, number>)[service.tableCapacityProfile] ?? 0;
  return 0;
}

/** Цена аренды стола — тариф «Игра Warhammer» (решение владельца 20.11.2026). */
async function tableTariff(executor: Executor) {
  const [game] = await executor.select({ id: servicesTable.id }).from(servicesTable).where(eq(servicesTable.slug, 'wh_game')).orderBy(asc(servicesTable.id)).limit(1);
  if (!game) return { serviceId: null, unitPrice: servicePricingDefaults('wh_game').unitPrice };
  const price = await currentServicePrice(game.id, executor);
  return { serviceId: game.id, unitPrice: price?.unitPrice ?? servicePricingDefaults('wh_game').unitPrice };
}

async function autoLinesFor(
  executor: Executor,
  reservation: ReservationRow,
  opts: { unitPrice: number; billingMode: PricingBillingMode; tableGuests: number; tableUnitPrice: number | null },
): Promise<ChargeLine[]> {
  const [service] = await executor
    .select({ id: servicesTable.id, slug: servicesTable.slug, title: servicesTable.title, seatsPerTable: servicesTable.seatsPerTable, tableCapacityProfile: servicesTable.tableCapacityProfile })
    .from(servicesTable)
    .where(eq(servicesTable.id, reservation.serviceId))
    .limit(1);
  if (!service) return [];
  const table = await tableTariff(executor);
  return autoChargeLines({
    slug: service.slug,
    service: { id: service.id, title: service.title ?? service.slug, unitPrice: opts.unitPrice, billingMode: opts.billingMode },
    table: { serviceId: table.serviceId, unitPrice: opts.tableUnitPrice ?? table.unitPrice },
    partySize: reservation.partySize ?? 1,
    seats: seatsOfService(service),
    tableGuests: opts.tableGuests,
    atTable: reservation.tableId !== null,
  });
}

async function replaceCharges(tx: Tx, reservationId: string, lines: ChargeLine[], opts: { auto: boolean; createdBy: string | null }) {
  await tx.delete(reservationChargesTable).where(eq(reservationChargesTable.reservationId, reservationId));
  if (!lines.length) return;
  await tx.insert(reservationChargesTable).values(
    lines.map((l, i) => ({ reservationId, kind: l.kind, serviceId: l.serviceId, title: l.title, unitPrice: l.unitPrice, share: l.share, amount: l.amount, auto: opts.auto, position: i, createdBy: opts.createdBy })),
  );
}

export type ChargeCatalogItem = { id: string; kind: 'service' | 'table'; serviceId: number | null; title: string; unitPrice: number };

/** Что можно поставить в счёт: аренда стола и все услуги с их текущими ценами (у покраски — три варианта). */
export async function listChargeCatalog(): Promise<ChargeCatalogItem[]> {
  const [prices, table] = await Promise.all([listServicePrices(), tableTariff(db)]);
  const items: ChargeCatalogItem[] = [{ id: 'table', kind: 'table', serviceId: table.serviceId, title: TABLE_CHARGE_TITLE, unitPrice: table.unitPrice }];
  for (const p of prices) {
    const title = p.title ?? p.slug;
    items.push({ id: `svc:${p.id}`, kind: 'service', serviceId: p.id, title, unitPrice: p.unitPrice });
    if (p.slug === 'wh_game') {
      items.push({ id: 'army:1000', kind: 'service', serviceId: p.id, title: 'Аренда армии · 1000 очков', unitPrice: p.armyRentalPricePer1000 });
    }
    if (p.slug === 'wh_painting') {
      items.push({ id: `svc:${p.id}:own`, kind: 'service', serviceId: p.id, title: `${title} · свои краски`, unitPrice: p.ownMaterialsPrice });
      items.push({ id: `svc:${p.id}:club`, kind: 'service', serviceId: p.id, title: `${title} · краски клуба`, unitPrice: p.clubMaterialsPrice });
    }
  }
  return items;
}

/** Администратор задаёт позиции счёта сам: услуга из списка и доля (1, ½, 2…). Цена — текущая цена из списка. */
export async function setReservationCharges(reservationId: string, input: Array<{ catalogId: string; share: number }>, createdBy: string) {
  if (!input.length) throw new PricingError('CHARGES_EMPTY', 'Добавьте хотя бы одну позицию');
  if (input.length > 10) throw new PricingError('CHARGES_TOO_MANY', 'Не больше 10 позиций');
  const catalog = await listChargeCatalog();
  const lines = input.map((row) => {
    const item = catalog.find((c) => c.id === row.catalogId);
    if (!item) throw new PricingError('CHARGE_UNKNOWN', 'Такой услуги нет в списке');
    if (!Number.isFinite(row.share) || row.share <= 0 || row.share > 10) throw new PricingError('CHARGE_SHARE', 'Доля должна быть больше 0 и не больше 10');
    return chargeLine({ kind: item.kind, serviceId: item.serviceId, title: item.title, unitPrice: item.unitPrice, share: row.share });
  });
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    await createReservationPricingIfMissing(tx, reservation);
    await replaceCharges(tx, reservationId, lines, { auto: false, createdBy });
    await tx.update(reservationPricingTable).set({ itemized: true, baseAmount: sumCharges(lines), updatedAt: new Date() }).where(eq(reservationPricingTable.reservationId, reservationId));
    await recalculateReservationTotal(tx, reservationId, { allowBelowPaid: true });
    return getReservationPricing(reservationId, tx);
  });
}

/** Вернуть автоматический расчёт позиций (по текущим ценам и столу). */
export async function resetReservationCharges(reservationId: string) {
  return db.transaction(async (tx) => {
    const reservation = await lockReservation(tx, reservationId);
    await createReservationPricingIfMissing(tx, reservation);
    const [pricing] = await tx.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, reservationId)).limit(1);
    const parties = await sessionParties(tx, reservation);
    const tableGuests = Math.max(Math.max(1, reservation.partySize ?? 1), parties.reduce((sum, row) => sum + Math.max(1, row.partySize ?? 1), 0));
    const lines = await autoLinesFor(tx, reservation, { unitPrice: pricing!.unitPrice, billingMode: pricing!.billingMode as PricingBillingMode, tableGuests, tableUnitPrice: null });
    await replaceCharges(tx, reservationId, lines, { auto: true, createdBy: null });
    await tx.update(reservationPricingTable).set({ itemized: true, baseAmount: sumCharges(lines), updatedAt: new Date() }).where(eq(reservationPricingTable.reservationId, reservationId));
    await recalculateReservationTotal(tx, reservationId, { allowBelowPaid: true });
    return getReservationPricing(reservationId, tx);
  });
}

/** Add services without re-pricing the player's existing lines. */
export async function appendReservationCharges(reservationId: string, input: {
  lines: Array<{ catalogId: string; share: number; unitPrice: number }>;
  manualIds: string[];
  baseAmount: number;
  paidAmount: number;
  totalAmount: number;
}, createdBy: string) {
  const catalog = await listChargeCatalog();
  const stale = () => new PricingError('BILL_CHANGED', 'Счёт или тариф изменился. Откройте счёт заново.');
  const lines = input.lines.map(row => {
    const item = catalog.find(c => c.id === row.catalogId);
    if (!item || item.unitPrice !== row.unitPrice) throw stale();
    if (!(row.share > 0 && row.share <= 10)) throw new PricingError('CHARGE_SHARE', 'Проверьте количество');
    return chargeLine({ kind: item.kind, serviceId: item.serviceId, title: item.title, unitPrice: item.unitPrice, share: row.share });
  });
  return db.transaction(async tx => {
    await lockReservation(tx, reservationId);
    const bill = await getReservationPricing(reservationId, tx);
    if (!bill?.charges.length || bill.baseAmount !== input.baseAmount || bill.paidAmount !== input.paidAmount) throw stale();
    const ids = bill.charges.filter(c => !c.auto).map(c => c.id);
    if (ids.length !== input.manualIds.length || ids.some((id, i) => id !== input.manualIds[i])) throw stale();
    if (!lines.length || bill.charges.length + lines.length > 10) throw new PricingError('CHARGES_TOO_MANY', 'В счёте допускается до 10 позиций');
    const start = Math.max(10, ...bill.charges.map(c => c.position + 1));
    await tx.insert(reservationChargesTable).values(lines.map((line, i) => ({
      ...line, reservationId, createdBy, auto: false, position: start + i,
    })));
    const baseAmount = sumCharges([...bill.charges, ...lines]);
    await tx.update(reservationPricingTable).set({ baseAmount, updatedAt: new Date() })
      .where(eq(reservationPricingTable.reservationId, reservationId));
    const result = await recalculateReservationTotal(tx, reservationId, { allowBelowPaid: true });
    if (result.totalAmount !== input.totalAmount) throw stale();
    return getReservationPricing(reservationId, tx);
  });
}
