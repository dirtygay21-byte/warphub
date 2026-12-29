import { allowedException, holidayKey } from './holiday';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
  SQL,
  sql,
} from 'drizzle-orm';
import {
  bookingConfig,
  experienceLabel,
  armyLine,
  gameHasPoints,
  gameLabel,
  type TableCapacityProfile,
} from '../../config/booking';
import { db } from '../../db';
import {
  disciplinesTable,
  bookingOperations,
  bookingWaitlistTable,
  notificationOutboxTable,
  reservationDiscountsTable,
  reservationChargesTable,
  notificationMarksTable,
  reservationPricingTable,
  reservationsTable,
  servicesTable,
  tablesTable,
  usersTable,
} from '../../db/schema';
import { getTableBlocks, listHoldsBetween, type TableHoldView } from '../table-holds/service';
import { paintingBookedDuring, tacticalBusyForPainting } from './tactical';
import { closuresAsPoolBookings, getClubClosures } from '../club-closure/service';
import {
  listUserEvents,
  type EventTableBlock,
  type UserUpcomingEventView,
} from '../events/service';
import {
  escapeHtml,
  formatClubDateTime,
  formatUserName,
  notifyAdmins,
  notifyUser,
} from '../notifications/service';
import { notifyKind, notifyKindAdmins, renderKind } from '../notifications/hub';
import { announceMatch } from '../notifications/jobs';
import { isUrgentForAdmins } from '../notifications/admin-schedule';
import { offerNext } from './waitlist';
import { bookingVars, playerLine, tableLabel, tableState, whatOf } from '../notifications/booking-vars';
import {
  checkTableSession,
  DetailsValidationError,
  detailsKindForSlug,
  formatLocalIso,
  getAllowedWeekdays,
  getClubSessionBounds,
  gameFitsTable,
  TABLE_CATEGORY_LABEL,
  groupSessions,
  groupTableGames,
  isDateAllowed,
  isOnSlotGrid,
  overlapsInterval,
  parseDateParam,
  poolFreeSeats,
  toLocalDateParts,
  validateDetails,
  type DateParts,
  type ReservationDetails,
  type TableBooking,
  poolFitEnd,
  tableFitEnd,
  tableGameKey,
  parseCategories,
  clubArmyPointsFor,
  TRAINING_SLUGS,
  WH_PLAYER_SERVICE_SLUGS,
} from './rules';
import { GAME_AREAS, reservationArea, type AdminArea } from '../../config/admin-areas';

export { parseDateParam } from './rules';
import { getAdminTelegramIds } from '../../config/admin';
import { bookingNoticeText } from './notify-text';
import { createReservationPricing, refreshReservationPricing, refreshSessionPricing } from '../pricing/service';

const ACTIVE_RESERVATION_STATUSES = ['pending', 'confirmed'] as const;
const CLUB_VISIT_SLUG = 'club_visit';
const PAINTING_SLUG = 'wh_painting';
const WH_SERVICE_SLUGS = [
  'wh_game',
  'wh_group_training',
  'wh_solo_training',
] as const;

type WhServiceSlug = (typeof WH_SERVICE_SLUGS)[number];

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

type ClubTable = {
  id: number;
  name: string;
  category: 'wh' | 'small';
};

export type TableAvailabilitySegment = {
  startsAt: string;
  endsAt: string;
  freeSeats: number;
};

export type TableAvailabilityEntry = {
  table: {
    id: number;
    name: string;
    seatCapacity: number;
    /** категория стола; у пула мест (покраска, клуб) не задаётся */
    category?: 'wh' | 'small';
  };
  segments: TableAvailabilitySegment[];
};

export type BookingMode = 'table' | 'pool' | 'none';

export type SessionPlayerView = {
  mode?: 'friendly' | 'league';
  firstName: string;
  /** ник в Telegram — для связи насчёт игры (31.10.2026); только для вошедших пользователей, иначе null */
  username: string | null;
  /** игра (40k / aos / kt); null — не игрок Warhammer */
  game: string | null;
  gameLabel: string | null;
  army: string | null;
  points: number | null;
  experienceLevel: string | null;
  experienceLabel: string | null;
};

export type SessionView = {
  hostId?: string;
  tableCategory?: string;
  extraHours: number;
  tableId: number;
  tableName: string;
  startsAt: string;
  endsAt: string;
  occupied: number;
  capacity: number;
  freeSeats: number;
  players: SessionPlayerView[];
};

export type ServiceAvailability = {
  date: string;
  /** Можно ли записаться на эту дату (пт–вс и расписание дисциплины) */
  dateAllowed: boolean;
  allowedWeekdays: number[];
  service: {
    id: number;
    slug: string;
    duration: number;
    visitorsCapacity: number | null;
    tableCapacityProfile: TableCapacityProfile | null;
    mode: BookingMode;
    seatsPerTable: number | null;
    poolCapacity: number | null;
    hasTrainer: boolean;
    /** B1: минимальная длительность укороченной записи, минут (если до следующей занятости меньше полной) */
    minDuration: number;
    /** Макс. вместимость зрителей в клубе (только для club_visit) */
    clubSpectatorCapacity?: number;
  };
  /**
   * Режим table: по элементу на стол, сегменты — когда можно начать НОВУЮ игру.
   * Режим pool: один элемент с общей вместимостью.
   */
  slots: TableAvailabilityEntry[];
  /** Режим table: уже начатые игры (1/2, 2/2) с данными игроков */
  sessions: SessionView[];
  /** клуб закрыт на игру D&D в эти интервалы (с часом после игры) — для подписи «Клуб закрыт» (31.10.2026) */
  closures: { startsAt: string; endsAt: string; title: string }[];
};

type ServiceRow = {
  id: number;
  slug: string;
  title: string | null;
  disciplineId: number;
  duration: number | null;
  visitorsCapacity: number | null;
  tableCapacityProfile: TableCapacityProfile | null;
  seatsPerTable: number | null;
  poolCapacity: number | null;
  hasTrainer: boolean;
  isActive: boolean;
  scheduleWeekdays: number[] | null;
  disciplineActive: boolean | null;
};

function profileCapacity(profile: TableCapacityProfile): number {
  return bookingConfig.tableCapacityByProfile[profile];
}

function resolveMode(service: ServiceRow):
  | { mode: 'table'; seatsPerTable: number }
  | { mode: 'pool'; capacity: number }
  | { mode: 'none' } {
  if (service.poolCapacity !== null || service.slug === CLUB_VISIT_SLUG) {
    return {
      mode: 'pool',
      capacity: service.poolCapacity ?? bookingConfig.clubSpectatorCapacity,
    };
  }

  if (service.seatsPerTable !== null || service.tableCapacityProfile !== null) {
    return {
      mode: 'table',
      seatsPerTable:
        service.seatsPerTable ??
        profileCapacity(service.tableCapacityProfile as TableCapacityProfile),
    };
  }

  return { mode: 'none' };
}

async function loadService(
  executor: Executor,
  serviceId: number,
): Promise<ServiceRow | undefined> {
  const [row] = await executor
    .select({
      id: servicesTable.id,
      slug: servicesTable.slug,
      title: servicesTable.title,
      disciplineId: servicesTable.disciplineId,
      duration: servicesTable.duration,
      visitorsCapacity: servicesTable.visitorsCapacity,
      tableCapacityProfile: servicesTable.tableCapacityProfile,
      seatsPerTable: servicesTable.seatsPerTable,
      poolCapacity: servicesTable.poolCapacity,
      hasTrainer: servicesTable.hasTrainer,
      isActive: servicesTable.isActive,
      scheduleWeekdays: disciplinesTable.scheduleWeekdays,
      disciplineActive: disciplinesTable.isActive,
    })
    .from(servicesTable)
    .leftJoin(
      disciplinesTable,
      eq(servicesTable.disciplineId, disciplinesTable.id),
    )
    .where(eq(servicesTable.id, serviceId))
    .limit(1);

  return row as ServiceRow | undefined;
}

function serviceDuration(service: ServiceRow): number {
  return service.duration ?? bookingConfig.defaultDurationMinutes;
}

function mergeAdjacentSegments(
  segments: TableAvailabilitySegment[],
): TableAvailabilitySegment[] {
  if (segments.length === 0) return [];

  const merged: TableAvailabilitySegment[] = [];
  let current = { ...segments[0]! };

  for (let index = 1; index < segments.length; index++) {
    const next = segments[index]!;

    if (
      next.freeSeats === current.freeSeats &&
      current.endsAt === next.startsAt
    ) {
      current = { ...current, endsAt: next.endsAt };
      continue;
    }

    merged.push(current);
    current = { ...next };
  }

  merged.push(current);
  return merged;
}

/**
 * Сегменты, когда на столе можно начать новую игру: стол полностью свободен
 * (нет записей ни одной услуги и нет ивента).
 */
function getNewSessionSegments(
  tableId: number,
  window: { startsAt: Date; endsAt: Date },
  bookings: TableBooking[],
  eventBlocks: EventTableBlock[],
  seatsPerTable: number,
): TableAvailabilitySegment[] {
  if (window.startsAt >= window.endsAt) return [];

  const busy = [
    ...bookings.filter((booking) => booking.tableId === tableId),
    ...eventBlocks.filter((block) => block.tableId === tableId),
  ].filter((interval) => overlapsInterval(interval, window));

  const boundaries = new Set<number>([
    window.startsAt.getTime(),
    window.endsAt.getTime(),
  ]);
  for (const interval of busy) {
    boundaries.add(Math.max(window.startsAt.getTime(), interval.startsAt.getTime()));
    boundaries.add(Math.min(window.endsAt.getTime(), interval.endsAt.getTime()));
  }

  const sorted = [...boundaries].sort((a, b) => a - b);
  const segments: TableAvailabilitySegment[] = [];

  for (let index = 0; index < sorted.length - 1; index++) {
    const startsAt = new Date(sorted[index]!);
    const endsAt = new Date(sorted[index + 1]!);
    if (startsAt >= endsAt) continue;

    const isBusy = busy.some((interval) =>
      overlapsInterval(interval, { startsAt, endsAt }),
    );

    segments.push({
      startsAt: formatLocalIso(startsAt),
      endsAt: formatLocalIso(endsAt),
      freeSeats: isBusy ? 0 : seatsPerTable,
    });
  }

  return mergeAdjacentSegments(segments);
}

function getPoolSegments(
  window: { startsAt: Date; endsAt: Date },
  bookings: TableBooking[],
  capacity: number,
): TableAvailabilitySegment[] {
  if (window.startsAt >= window.endsAt) return [];

  const boundaries = new Set<number>([
    window.startsAt.getTime(),
    window.endsAt.getTime(),
  ]);

  for (const booking of bookings) {
    if (!overlapsInterval(booking, window)) continue;
    boundaries.add(Math.max(window.startsAt.getTime(), booking.startsAt.getTime()));
    boundaries.add(Math.min(window.endsAt.getTime(), booking.endsAt.getTime()));
  }

  const sorted = [...boundaries].sort((a, b) => a - b);
  const segments: TableAvailabilitySegment[] = [];

  for (let index = 0; index < sorted.length - 1; index++) {
    const startsAt = new Date(sorted[index]!);
    const endsAt = new Date(sorted[index + 1]!);
    if (startsAt >= endsAt) continue;

    const occupied = bookings
      .filter((booking) => overlapsInterval(booking, { startsAt, endsAt }))
      .reduce((sum, booking) => sum + booking.partySize, 0);

    segments.push({
      startsAt: formatLocalIso(startsAt),
      endsAt: formatLocalIso(endsAt),
      freeSeats: Math.max(0, capacity - occupied),
    });
  }

  return mergeAdjacentSegments(segments);
}

async function getActiveTables(executor: Executor = db): Promise<ClubTable[]> {
  return executor
    .select({
      id: tablesTable.id,
      name: tablesTable.name,
      category: tablesTable.category,
    })
    .from(tablesTable)
    .where(eq(tablesTable.isActive, true))
    .orderBy(asc(tablesTable.id));
}

type BookingRow = TableBooking & { id: string; userId: string; extraHours: number };

async function getTableReservations(
  executor: Executor,
  tableIds: number[],
  rangeStart: Date,
  rangeEnd: Date,
): Promise<BookingRow[]> {
  if (tableIds.length === 0) return [];

  const rows = await executor
    .select({
      id: reservationsTable.id,
      extraHours: reservationsTable.extraHours,
      userId: reservationsTable.userId,
      tableId: reservationsTable.tableId,
      serviceId: reservationsTable.serviceId,
      partySize: reservationsTable.partySize,
      startsAt: reservationsTable.startsAt,
      endsAt: reservationsTable.endsAt,
    })
    .from(reservationsTable)
    .where(
      and(
        isNotNull(reservationsTable.tableId),
        inArray(reservationsTable.tableId, tableIds),
        inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
        lt(reservationsTable.startsAt, rangeEnd),
        gt(reservationsTable.endsAt, rangeStart),
      ),
    );

  return rows.filter(
    (row): row is BookingRow =>
      row.tableId !== null &&
      row.partySize !== null &&
      row.startsAt !== null &&
      row.endsAt !== null,
  );
}

async function getPoolReservations(
  executor: Executor,
  serviceId: number,
  rangeStart: Date,
  rangeEnd: Date,
): Promise<BookingRow[]> {
  const rows = await executor
    .select({
      id: reservationsTable.id,
      userId: reservationsTable.userId,
      tableId: reservationsTable.tableId,
      serviceId: reservationsTable.serviceId,
      partySize: reservationsTable.partySize,
      startsAt: reservationsTable.startsAt,
      endsAt: reservationsTable.endsAt,
    })
    .from(reservationsTable)
    .where(
      and(
        eq(reservationsTable.serviceId, serviceId),
        isNull(reservationsTable.tableId),
        inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
        lt(reservationsTable.startsAt, rangeEnd),
        gt(reservationsTable.endsAt, rangeStart),
      ),
    );

  return rows.filter(
    (row): row is BookingRow =>
      row.partySize !== null && row.startsAt !== null && row.endsAt !== null,
  );
}

/**
 * Записи покраски / посещения + закрытие клуба на D&D (31.10.2026): на время закрытия «заняты все места»,
 * поэтому свободного времени нет, а запись обрезается до начала игры (poolFitEnd).
 */
async function getPoolBusy(
  executor: Executor,
  serviceId: number,
  capacity: number,
  rangeStart: Date,
  rangeEnd: Date,
  blockedByTactical = false,
): Promise<BookingRow[]> {
  const [bookings, closures, tactical] = await Promise.all([
    getPoolReservations(executor, serviceId, rangeStart, rangeEnd),
    getClubClosures(rangeStart, rangeEnd),
    // Tactical Games (столы 3–4) закрывают покраску на время занятия стола (решение 05.11.2026)
    blockedByTactical ? tacticalBusyForPainting(executor, rangeStart, rangeEnd) : Promise.resolve([]),
  ]);
  const closed = closuresAsPoolBookings(closures, capacity).map((c, i) => ({
    ...c,
    extraHours: 0,
    id: `club-closure-${i}`,
    userId: '',
    tableId: null,
    serviceId,
  }));
  const blocked = tactical.map((t, i) => ({
    partySize: capacity,
    startsAt: t.startsAt,
    endsAt: t.endsAt,
    extraHours: 0,
    id: `tactical-${i}`,
    userId: '',
    tableId: null,
    serviceId,
  }));
  return [...bookings, ...closed, ...blocked];
}

/** Окно записи на дату: от открытия (или от «сейчас», если день сегодняшний) до 00:00 */
function getBookingWindow(dateParts: DateParts, now = new Date()) {
  const { openAt, bookingUntil, closeAt } = getClubSessionBounds(dateParts);
  const stepMs = bookingConfig.slotStepMinutes * 60 * 1000;
  const nowCeil = new Date(Math.ceil(now.getTime() / stepMs) * stepMs);
  const startsAt = nowCeil > openAt ? nowCeil : openAt;

  return { startsAt, endsAt: bookingUntil, openAt, closeAt };
}

function toPlayerView(
  firstName: string,
  details: ReservationDetails | null,
  username: string | null = null,
): SessionPlayerView {
  if (details?.kind === 'wh_player') {
    return {
      firstName,
      username,
      game: details.game ?? '40k',
      ...(details.mode ? { mode: details.mode } : {}),
      gameLabel: gameLabel(details.game),
      army: details.army,
      points: gameHasPoints(details.game) ? details.points : null,
      experienceLevel: details.experienceLevel,
      experienceLabel: experienceLabel(details.experienceLevel),
    };
  }

  return {
    firstName,
    username,
    game: null,
    gameLabel: null,
    army: null,
    points: null,
    experienceLevel: null,
    experienceLabel: null,
  };
}

async function loadPlayersByReservation(
  reservationIds: string[],
): Promise<Map<string, { firstName: string; username: string | null; details: ReservationDetails | null }>> {
  const map = new Map<
    string,
    { firstName: string; username: string | null; details: ReservationDetails | null }
  >();
  if (reservationIds.length === 0) return map;

  const rows = await db
    .select({
      id: reservationsTable.id,
      firstName: usersTable.firstName,
      username: usersTable.username,
      details: reservationsTable.details,
    })
    .from(reservationsTable)
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .where(inArray(reservationsTable.id, reservationIds));

  for (const row of rows) {
    map.set(row.id, {
      firstName: row.firstName,
      username: row.username,
      details: (row.details as ReservationDetails | null) ?? null,
    });
  }

  return map;
}

export async function getServiceAvailability(
  serviceId: number,
  date: string,
  viewerId?: string,
): Promise<ServiceAvailability | undefined> {
  const service = await loadService(db, serviceId);
  if (!service || !service.isActive) return undefined;

  const dateParts = parseDateParam(date);
  const durationMinutes = serviceDuration(service);
  const mode = resolveMode(service);
  const allowedWeekdays = getAllowedWeekdays(service.scheduleWeekdays);
  const dateAllowed = isDateAllowed(dateParts, service.scheduleWeekdays) || await allowedException(date, viewerId);

  const base: ServiceAvailability = {
    date,
    dateAllowed,
    allowedWeekdays,
    service: {
      id: service.id,
      slug: service.slug,
      duration: durationMinutes,
      visitorsCapacity: service.visitorsCapacity,
      tableCapacityProfile: service.tableCapacityProfile,
      mode: mode.mode,
      seatsPerTable: mode.mode === 'table' ? mode.seatsPerTable : null,
      poolCapacity: mode.mode === 'pool' ? mode.capacity : null,
      hasTrainer: service.hasTrainer,
      minDuration: Math.min(durationMinutes, bookingConfig.minShortenedMinutes),
      ...(service.slug === CLUB_VISIT_SLUG && mode.mode === 'pool'
        ? { clubSpectatorCapacity: mode.capacity }
        : {}),
    },
    slots: [],
    sessions: [],
    closures: [],
  };

  if (!dateAllowed || mode.mode === 'none') return base;

  const window = getBookingWindow(dateParts);
  base.closures = (await getClubClosures(window.openAt, window.closeAt)).map((c) => ({
    startsAt: formatLocalIso(c.startsAt),
    endsAt: formatLocalIso(c.endsAt),
    title: c.title,
  }));

  if (mode.mode === 'pool') {
    const bookings = await getPoolBusy(
      db,
      service.id,
      mode.capacity,
      window.openAt,
      window.closeAt,
      service.slug === PAINTING_SLUG,
    );

    base.slots = [
      {
        table: {
          id: 0,
          name: service.slug === CLUB_VISIT_SLUG ? 'Клуб' : (service.title ?? 'Места'),
          seatCapacity: mode.capacity,
        },
        segments: getPoolSegments(window, bookings, mode.capacity),
      },
    ];
    return base;
  }

  const tables = await getActiveTables();
  if (tables.length === 0) return base;

  const tableIds = tables.map((table) => table.id);
  const bookings = await getTableReservations(
    db,
    tableIds,
    window.openAt,
    window.closeAt,
  );
  const eventBlocks = await getTableBlocks(
    tableIds,
    window.openAt,
    window.closeAt,
  );

  base.slots = tables.map((table) => ({
    table: { id: table.id, name: table.name, seatCapacity: mode.seatsPerTable, category: table.category },
    segments: getNewSessionSegments(
      table.id,
      window,
      bookings,
      eventBlocks,
      mode.seatsPerTable,
    ),
  }));

  const now = new Date();
  const sessions = groupSessions(bookings, service.id).filter(
    (session) => session.startsAt > now,
  );
  const players = await loadPlayersByReservation(
    sessions.flatMap((session) =>
      session.bookings.map((booking) => booking.id!),
    ),
  );
  const tableNames = new Map(tables.map((table) => [table.id, table.name]));
  const tableCategories = new Map(tables.map((table) => [table.id, table.category]));

  base.sessions = sessions.map((session) => ({
    tableId: session.tableId,
    hostId: session.bookings[0]?.id,
    tableName: tableNames.get(session.tableId) ?? '',
    tableCategory: tableCategories.get(session.tableId) ?? 'wh',
    startsAt: formatLocalIso(session.startsAt),
    endsAt: formatLocalIso(session.endsAt),
    occupied: session.occupied,
    extraHours: (session.bookings[0] as BookingRow | undefined)?.extraHours ?? 0,
    capacity: mode.seatsPerTable,
    freeSeats: Math.max(0, mode.seatsPerTable - session.occupied),
    players: session.bookings.map((booking) => {
      const player = players.get(booking.id!);
      return toPlayerView(player?.firstName ?? 'Игрок', player?.details ?? null, player?.username ?? null);
    }),
  }));

  return base;
}

export type BookingErrorCode =
  | 'SERVICE_NOT_FOUND'
  | 'TOO_MANY_BOOKINGS'
  | 'SERVICE_NOT_BOOKABLE'
  | 'TABLE_REQUIRED'
  | 'TABLE_NOT_ALLOWED'
  | 'TABLE_NOT_FOUND'
  | 'INVALID_PARTY_SIZE'
  | 'INVALID_TIME'
  | 'DATE_NOT_ALLOWED'
  | 'SLOT_UNAVAILABLE'
  | 'INVALID_SEAT_OPTIONS'
  | 'INVALID_BUY_ARMY_OPTIONS'
  | 'INVALID_DETAILS'
  | 'RESERVATION_NOT_FOUND'
  | 'RESERVATION_ALREADY_CANCELLED'
  | 'RESERVATION_ALREADY_CONFIRMED'
  | 'RESERVATION_NOT_PENDING'
  | 'RESERVATION_STARTED'
  | 'INVALID_ENDS_AT';

export class BookingError extends Error {
  readonly code: BookingErrorCode;

  constructor(code: BookingErrorCode, message: string) {
    super(message);
    this.name = 'BookingError';
    this.code = code;
  }
}

export type CreateReservationInput = {
  planId?:string;
  hostId?: string;
  expectedEnd?: string;
  operationId?: string;
  replaceId?: string;
  userId: string;
  serviceId: number;
  startsAt?: Date;
  tableId?: number;
  partySize?: number;
  /** По одному флагу аренды армии на каждое место (только WH game/training) */
  seatClubArmyOptions?: boolean[];
  /** По одному флагу покупки покрашенной армии на каждое место (только wh_painting) */
  buyArmyOptions?: boolean[];
  /** Данные игрока (WH) или формы покраски */
  details?: unknown;
  /** Не проверять лимит будущих записей (администраторы) */
  skipBookingLimit?: boolean;
  extraHours?: number;
  expectedExtraHours?: number;
};

/**
 * Сколько будущих записей может держать один игрок одновременно (решение владельца 04.12.2026: 5; админов не касается).
 * BOOKING_MAX_FUTURE переопределяет — только для e2e в CI, где тестовый игрок делает много записей подряд.
 */
export const MAX_FUTURE_BOOKINGS = Math.max(1, Number(process.env.BOOKING_MAX_FUTURE) || 5);

async function assertBookingLimit(userId: string, executor: Executor = db) {
  const [row] = await executor
    .select({ n: count() })
    .from(reservationsTable)
    .where(
      and(
        eq(reservationsTable.userId, userId),
        inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
        gt(reservationsTable.startsAt, new Date()),
      ),
    );
  if ((row?.n ?? 0) >= MAX_FUTURE_BOOKINGS) {
    throw new BookingError('TOO_MANY_BOOKINGS', `Too many upcoming bookings (max ${MAX_FUTURE_BOOKINGS})`);
  }
}

export type Reservation = typeof reservationsTable.$inferSelect;

export function parseIsoDateTime(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BookingError('INVALID_TIME', 'Invalid startsAt datetime');
  }

  return date;
}

function isWhService(slug: string): slug is WhServiceSlug {
  return WH_SERVICE_SLUGS.includes(slug as WhServiceSlug);
}

function resolveSeatClubArmyOptions(
  slug: string,
  partySize: number,
  seatClubArmyOptions: boolean[] | undefined,
): boolean[] | null {
  if (isWhService(slug)) {
    if (seatClubArmyOptions === undefined) {
      return Array.from({ length: partySize }, () => false);
    }
    if (seatClubArmyOptions.length !== partySize) {
      throw new BookingError(
        'INVALID_SEAT_OPTIONS',
        `seatClubArmyOptions must contain exactly ${partySize} boolean values`,
      );
    }

    return seatClubArmyOptions;
  }

  if (seatClubArmyOptions !== undefined && seatClubArmyOptions.length > 0) {
    throw new BookingError(
      'INVALID_SEAT_OPTIONS',
      'seatClubArmyOptions is only allowed for Warhammer game/training services',
    );
  }

  return null;
}

function resolveBuyArmyOptions(
  slug: string,
  partySize: number,
  buyArmyOptions: boolean[] | undefined,
): boolean[] | null {
  if (slug === PAINTING_SLUG) {
    if (buyArmyOptions === undefined || buyArmyOptions.length === 0) {
      return null;
    }
    if (buyArmyOptions.length !== partySize) {
      throw new BookingError(
        'INVALID_BUY_ARMY_OPTIONS',
        `buyArmyOptions must contain exactly ${partySize} boolean values`,
      );
    }

    return buyArmyOptions;
  }

  if (buyArmyOptions !== undefined && buyArmyOptions.length > 0) {
    throw new BookingError(
      'INVALID_BUY_ARMY_OPTIONS',
      'buyArmyOptions is only allowed for wh_painting',
    );
  }

  return null;
}

function parseDetails(slug: string, raw: unknown): ReservationDetails | null {
  try {
    return validateDetails(detailsKindForSlug(slug), raw, { training: TRAINING_SLUGS.has(slug) });
  } catch (error) {
    if (error instanceof DetailsValidationError) {
      throw new BookingError('INVALID_DETAILS', error.message);
    }
    throw error;
  }
}

async function lockKey(tx: Tx, namespace: number, id: number) {
  // Транзакционная блокировка: две одновременные записи на один стол/услугу
  // выполняются по очереди, поэтому вместимость не может быть превышена.
  await tx.execute(
    sql`select pg_advisory_xact_lock(${namespace}::int, ${id}::int)`,
  );
}

const LOCK_TABLE = 1;
const LOCK_POOL = 2;

async function lockPaintingPool(tx: Tx) {
  const pools = await tx.select({ id: servicesTable.id }).from(servicesTable)
    .where(eq(servicesTable.slug, PAINTING_SLUG)).orderBy(servicesTable.id);
  for (const pool of pools) await lockKey(tx, LOCK_POOL, pool.id);
}


export type CreateReservationResult = Reservation & {
  /** Игрок присоединился к уже начатой игре */
  joinedSession: boolean;
};

export async function createReservation(
  input: CreateReservationInput,
): Promise<CreateReservationResult> {
  const effects: Array<() => void> = [];
  const result = await db.transaction(async (tx) => {
    // All requests from one player share the same limit and replay check.
    await tx.execute(sql`select pg_advisory_xact_lock(3, hashtext(${input.userId}))`);
    if (input.operationId) {
      const [old] = await tx.select({ row: reservationsTable, joined: bookingOperations.joined })
        .from(bookingOperations).innerJoin(reservationsTable, eq(bookingOperations.reservationId, reservationsTable.id))
        .where(and(eq(bookingOperations.userId, input.userId), eq(bookingOperations.key, input.operationId)));
      if (old) {
        if (old.row.status === 'cancelled') throw new BookingError('RESERVATION_ALREADY_CANCELLED', 'Эта запись уже отменена');
        return { ...old.row, joinedSession: old.joined };
      }
    }
    if (input.replaceId) {
      const [original] = await tx.select().from(reservationsTable)
        .where(and(eq(reservationsTable.id, input.replaceId), eq(reservationsTable.userId, input.userId))).for('update');
      if (!original || original.status !== 'confirmed' || !original.startsAt || original.startsAt <= new Date()
          || original.serviceId !== input.serviceId || original.startsAt.getTime() === input.startsAt?.getTime()) {
        throw new BookingError('INVALID_TIME', 'Проверьте исходную запись и выберите другое время');
      }
      const source = original.details as ReservationDetails | null;
      const requested = input.details as ReservationDetails | undefined;
      if (source?.kind === 'wh_player' && (source.game ?? '40k') !== (requested && 'game' in requested ? requested.game ?? '40k' : '40k')) {
        throw new BookingError('INVALID_DETAILS', 'При переносе сохраните игровую систему');
      }
      if (original.tableId !== null && (original.partySize ?? 1) > 1) {
        throw new BookingError('INVALID_DETAILS', 'Групповую бронь стола переносит администратор');
      }
      const [bill] = await tx.select().from(reservationPricingTable).where(eq(reservationPricingTable.reservationId, original.id)).for('update');
      const [discount] = await tx.select().from(reservationDiscountsTable).where(eq(reservationDiscountsTable.reservationId, original.id)).limit(1);
      const [charge] = await tx.select().from(reservationChargesTable).where(and(eq(reservationChargesTable.reservationId, original.id), eq(reservationChargesTable.auto, false))).limit(1);
      if (bill?.paidAmount || bill?.membershipRequestedAt || discount || charge) throw new BookingError('INVALID_DETAILS', 'Запись с оплатой, скидкой или изменённым счётом переносит администратор');
      const [cancelled] = await tx.update(reservationsTable).set({ status: 'cancelled', cancelledAt: new Date() })
        .where(eq(reservationsTable.id, original.id)).returning();
      await refreshSessionPricing(tx, cancelled!);
      await offerNext(tx, cancelled!);
      await queueMoveNotice(tx,cancelled!);
      effects.push(() => void notifyAfterCancel(cancelled!, 'move'));
    }
    const created = await reserve(tx, input, effects);
    if(input.planId){
      const {attachPlan,PlanError}=await import('./plans');
      try{effects.push(await attachPlan(tx,input.userId,input.planId,created,created.joinedSession))}
      catch(e){if(e instanceof PlanError)throw new BookingError('SLOT_UNAVAILABLE',e.message);throw e}
    }
    if (created.startsAt) {
      const completed = await tx.delete(bookingWaitlistTable).where(and(
        eq(bookingWaitlistTable.serviceId, created.serviceId),
        eq(bookingWaitlistTable.offerStart, created.startsAt),
        eq(bookingWaitlistTable.userId, created.userId),
      )).returning({ id: bookingWaitlistTable.id });
      if (completed.length) await tx.delete(notificationOutboxTable)
        .where(inArray(notificationOutboxTable.waitlistId, completed.map(row => row.id)));
    }
    if (input.operationId) await tx.insert(bookingOperations).values({
      userId: input.userId, key: input.operationId, reservationId: created.id, joined: created.joinedSession,
    });
    return created;
  });
  openGamesCache = null;
  for (const effect of effects) effect();
  return result;
}

async function reserve(executor: Tx, input: CreateReservationInput, effects: Array<() => void>): Promise<CreateReservationResult> {
  const within = <T>(run: (tx: Tx) => Promise<T>) => run(executor);
  const service = await loadService(executor, input.serviceId);

  if (!service || !service.isActive || service.disciplineActive === false) {
    throw new BookingError('SERVICE_NOT_FOUND', 'Service not found');
  }

  const mode = resolveMode(service);
  if (mode.mode === 'none') {
    throw new BookingError(
      'SERVICE_NOT_BOOKABLE',
      'This service cannot be booked online',
    );
  }

  const extraHours = input.extraHours ?? 0;
  if (!Number.isInteger(extraHours) || extraHours < 0 || extraHours > 3 ||
      (extraHours > 0 && (mode.mode !== 'table' || !canExtendService(service.slug)))) {
    throw new BookingError('INVALID_DETAILS', 'Дополнительное время недоступно для этой записи');
  }
  if (!input.skipBookingLimit) await assertBookingLimit(input.userId, executor);

  if (input.startsAt === undefined) {
    throw new BookingError(
      'INVALID_TIME',
      'startsAt is required for this service',
    );
  }

  const startsAt = input.startsAt;
  const durationMinutes = serviceDuration(service);
  // полный конец по длительности; ниже он может стать раньше, если до следующей занятости меньше (B1)
  const fullEndsAt = new Date(startsAt.getTime() + durationMinutes * 60 * 1000);

  if (startsAt.getTime() <= Date.now()) {
    throw new BookingError('INVALID_TIME', 'Selected time is in the past');
  }

  if (!isOnSlotGrid(startsAt, fullEndsAt, durationMinutes)) {
    throw new BookingError(
      'INVALID_TIME',
      'Selected time slot is not available',
    );
  }

  const dateParts = toLocalDateParts(startsAt);
  if (!isDateAllowed(dateParts, service.scheduleWeekdays) && !await allowedException(holidayKey(startsAt), input.userId, executor)) {
    throw new BookingError(
      'DATE_NOT_ALLOWED',
      'This activity can only be booked on Friday, Saturday or Sunday',
    );
  }

  const parsedDetails = parseDetails(service.slug, input.details);
  const detailsKind = detailsKindForSlug(service.slug);

  // Игроки WH записываются по одному: у каждого свои армия, очки и опыт.
  const partySize = input.partySize ?? 1;
  if (!Number.isInteger(partySize) || partySize <= 0) {
    throw new BookingError(
      'INVALID_PARTY_SIZE',
      'partySize must be greater than 0',
    );
  }
  if (detailsKind === 'wh_player' && partySize !== 1) {
    throw new BookingError(
      'INVALID_PARTY_SIZE',
      'Each Warhammer player books one place',
    );
  }

  const seatClubArmyOptions = resolveSeatClubArmyOptions(
    service.slug,
    partySize,
    input.seatClubArmyOptions,
  );
  const buyArmyOptions = resolveBuyArmyOptions(
    service.slug,
    partySize,
    input.buyArmyOptions,
  );
  const details = withClubArmyPoints(service.slug, parsedDetails, seatClubArmyOptions?.some(Boolean) ?? false);

  const { openAt, closeAt } = getClubSessionBounds(dateParts);

  if (mode.mode === 'pool') {
    if (input.tableId !== undefined) {
      throw new BookingError(
        'TABLE_NOT_ALLOWED',
        'This activity does not use a table',
      );
    }

    const maxParty = Math.min(
      service.visitorsCapacity ?? mode.capacity,
      mode.capacity,
    );
    if (partySize > maxParty) {
      throw new BookingError(
        'INVALID_PARTY_SIZE',
        `partySize cannot exceed ${maxParty}`,
      );
    }

    const reservation = await within(async (tx) => {
      await lockKey(tx, LOCK_POOL, service.id);
      const bookings = await getPoolBusy(tx, service.id, mode.capacity, openAt, closeAt, service.slug === PAINTING_SLUG);
      const free = poolFreeSeats({ startsAt, endsAt: new Date(startsAt.getTime() + 1) }, bookings, mode.capacity);

      if (free < partySize) {
        throw new BookingError(
          'SLOT_UNAVAILABLE',
          free === 0 ? 'No places left' : `Only ${free} places left`,
        );
      }
      // B1: если мест не хватит на всю длительность — запись короче, но не меньше минимума
      const endsAt = poolFitEnd({
        startsAt,
        fullEnd: fullEndsAt,
        bookings,
        capacity: mode.capacity,
        partySize,
        minMinutes: bookingConfig.minShortenedMinutes,
      });
      if (!endsAt) {
        throw new BookingError('SLOT_UNAVAILABLE', `Less than ${bookingConfig.minShortenedMinutes / 60} hours are free from this time`);
      }

      const [created] = await tx
        .insert(reservationsTable)
        .values({
          userId: input.userId,
          serviceId: service.id,
          partySize,
          buyArmyOptions,
          details,
          startsAt,
          endsAt,
          // подтверждение автоматическое (20.11.2026, решение владельца): запись сразу подтверждена
          status: 'confirmed',
        })
        .returning();

      await createReservationPricing(tx, created!);
      return created!;
    });

    effects.push(() => void notifyAfterCreate(service, reservation, { joined: false, others: [] }));
    return { ...reservation, joinedSession: false };
  }

  if (input.tableId === undefined) {
    throw new BookingError(
      'TABLE_REQUIRED',
      'tableId is required for this service',
    );
  }
  const tableId = input.tableId;

  const result = await within(async (tx) => {
    await lockKey(tx, LOCK_TABLE, tableId);

    const [table] = await tx
      .select({ id: tablesTable.id, category: tablesTable.category })
      .from(tablesTable)
      .where(and(eq(tablesTable.id, tableId), eq(tablesTable.isActive, true)))
      .limit(1);

    if (!table) {
      throw new BookingError('TABLE_NOT_FOUND', 'Table not found');
    }
    if (details?.kind === 'wh_player' && !gameFitsTable(details.game, table.category)) {
      throw new BookingError('INVALID_DETAILS', `Этот стол предназначен для категории «${TABLE_CATEGORY_LABEL[table.category]}»`);
    }

    const bookings = await getTableReservations(tx, [tableId], openAt, closeAt);
    const eventBlocks = await getTableBlocks([tableId], openAt, closeAt, tx);
    // B1: присоединение — время уже идущей сессии; новая игра — полная длительность или до следующей занятости стола
    const session = bookings.find(
      (b) => b.tableId === tableId && b.serviceId === service.id && b.startsAt.getTime() === startsAt.getTime(),
    );
    if ((input.hostId && session?.id !== input.hostId) ||
        (input.expectedEnd && session?.endsAt.getTime() !== Date.parse(input.expectedEnd))) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Игра изменилась. Откройте приглашение заново');
    }
    if (input.expectedExtraHours !== undefined && (!session || input.expectedExtraHours !== session.extraHours)) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Условия записи изменились. Выберите время заново');
    }
    const baseEnd =
      session?.endsAt ??
      tableFitEnd({ tableId, startsAt, fullEnd: fullEndsAt, bookings, blocks: eventBlocks, minMinutes: bookingConfig.minShortenedMinutes });
    if (!baseEnd) {
      throw new BookingError('SLOT_UNAVAILABLE', `Less than ${bookingConfig.minShortenedMinutes / 60} hours are free at this table from this time`);
    }
    const endsAt = new Date(baseEnd.getTime() + extraHours * EXTRA_HOUR_MS);
    if (extraHours && (session || baseEnd.getTime() !== fullEndsAt.getTime() || endsAt > closeAt)) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Дополнительное время уже недоступно');
    }
    if (table.category === 'small' && extraHours) await lockPaintingPool(tx);
    if (table.category === 'small' && (await paintingBookedDuring(tx, startsAt, endsAt))) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Painting is booked at this time');
    }
    const check = checkTableSession({
      tableId,
      serviceId: service.id,
      startsAt,
      endsAt,
      partySize,
      seatsPerTable: mode.seatsPerTable,
      bookings,
      blocks: eventBlocks,
    });

    if (!check.ok) {
      const messages = {
        BLOCKED: 'The table is reserved at this time',
        BUSY: 'The table is already taken at this time',
        FULL: 'This game is already full',
        TOO_MANY: `partySize cannot exceed ${mode.seatsPerTable}`,
      } as const;
      throw new BookingError(
        check.reason === 'TOO_MANY' ? 'INVALID_PARTY_SIZE' : 'SLOT_UNAVAILABLE',
        messages[check.reason],
      );
    }

    if (!check.isJoin && service.slug === 'wh_game' && details?.kind === 'wh_player') details.mode ??= 'friendly';

    // присоединение к игре: игра (40K / AoS / Kill Team) — как у первого игрока за столом
    if (check.isJoin && session && details?.kind === 'wh_player') {
      // A cancellation can race the availability read. Recheck the locked host, not just the slot.
      const [host] = await tx.select({ details: reservationsTable.details }).from(reservationsTable)
        .where(and(eq(reservationsTable.id, session.id),eq(reservationsTable.tableId, tableId),
          eq(reservationsTable.serviceId,service.id),eq(reservationsTable.startsAt,startsAt),
          eq(reservationsTable.endsAt,endsAt),inArray(reservationsTable.status,[...ACTIVE_RESERVATION_STATUSES])))
        .limit(1).for('update');
      if(!host)throw new BookingError('SLOT_UNAVAILABLE','Игра уже изменилась. Выберите время заново');
      const hostGame = host?.details?.kind === 'wh_player' ? (host.details.game ?? '40k') : null;
      if (service.slug === 'wh_game' && host?.details?.kind === 'wh_player') {
        if (host.details.points !== details.points)
          throw new BookingError('INVALID_DETAILS', 'Лимит партии изменился. Проверьте условия стола');
        if (host.details.mode === 'friendly' && !details.mode) details.mode='friendly';
        if ((host.details.mode && host.details.mode !== details.mode) || (!host.details.mode && details.mode==='friendly'))
          throw new BookingError('INVALID_DETAILS', 'Проверьте режим игры с соперником');
        if (!host.details.mode) delete details.mode; // прежняя запись
      }
      if (hostGame && hostGame !== (details.game ?? '40k')) {
        throw new BookingError('INVALID_DETAILS', `This table plays ${gameLabel(hostGame)}`);
      }
    }

    if (
      check.isJoin &&
      bookings.some(
        (booking) =>
          booking.userId === input.userId &&
          booking.startsAt.getTime() === startsAt.getTime(),
      )
    ) {
      throw new BookingError(
        'SLOT_UNAVAILABLE',
        'You are already booked for this game',
      );
    }

    const [created] = await tx
      .insert(reservationsTable)
      .values({
        userId: input.userId,
        serviceId: service.id,
        tableId,
        partySize,
        seatClubArmyOptions,
        buyArmyOptions,
        details,
        startsAt,
        endsAt,
        extraHours: session?.extraHours ?? extraHours,
        status: 'confirmed',
      })
      .returning();

    await createReservationPricing(tx, created!);
    return {
      reservation: created!,
      joined: check.isJoin,
      others: check.others.map((other) => (other as BookingRow).id),
    };
  });

  effects.push(() => void notifyAfterCreate(service, result.reservation, {
    joined: result.joined,
    others: result.others,
    seatsPerTable: mode.seatsPerTable,
  }));

  return { ...result.reservation, joinedSession: result.joined };
}

// ----------------------------------------------------------------------------
// Уведомления о записях
// ----------------------------------------------------------------------------

type UserBrief = {
  id: string;
  telegramId: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
};

/** Очки армии клуба в данных записи: обучение — 1000, игра — выбор игрока (решение владельца 14.11.2026). */
function withClubArmyPoints(slug: string, details: ReservationDetails | null, wantsClubArmy: boolean): ReservationDetails | null {
  if (details?.kind !== 'wh_player') return details;
  const rest = { ...details };
  delete rest.clubArmyPoints;
  const points = clubArmyPointsFor(slug, details, wantsClubArmy);
  return points === null ? rest : { ...rest, clubArmyPoints: points };
}

/** Пересчёт счёта не должен ломать отмену или правку записи: ошибка — в лог. */
async function refreshPricingSafely(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    console.warn('[pricing] refresh failed:', (error as Error).message);
  }
}

async function loadUsersForReservations(
  reservationIds: string[], executor: Executor = db,
): Promise<Array<{ reservationId: string; user: UserBrief; details: ReservationDetails | null }>> {
  if (reservationIds.length === 0) return [];

  const rows = await executor
    .select({
      reservationId: reservationsTable.id,
      details: reservationsTable.details,
      id: usersTable.id,
      telegramId: usersTable.telegramId,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      username: usersTable.username,
    })
    .from(reservationsTable)
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .where(inArray(reservationsTable.id, reservationIds));

  return rows.map((row) => ({
    reservationId: row.reservationId,
    details: (row.details as ReservationDetails | null) ?? null,
    user: {
      id: row.id,
      telegramId: row.telegramId,
      firstName: row.firstName,
      lastName: row.lastName,
      username: row.username,
    },
  }));
}

/** Подпись стола для уведомлений: «Стол 1 · полномасштабный варгейм» (20.11.2026 — тип стола везде). */
async function getTableName(tableId: number | null, executor: Executor = db): Promise<string> {
  if (tableId === null) return '—';
  const [table] = await executor
    .select({ name: tablesTable.name, category: tablesTable.category })
    .from(tablesTable)
    .where(eq(tablesTable.id, tableId))
    .limit(1);
  return table ? tableLabel(table.name, table.category) : `#${tableId}`;
}

function describePlayer(user: UserBrief, details: ReservationDetails | null) {
  const lines = [`Игрок: ${escapeHtml(formatUserName(user))}`];
  if (details?.kind === 'wh_player') {
    lines.push(
      `Игра: ${escapeHtml(gameLabel(details.game))}`,
      escapeHtml(armyLine(details.game, details.army)),
      ...(details.points != null && gameHasPoints(details.game) ? [`Очки: ${details.points}`] : []),
      `Опыт: ${escapeHtml(experienceLabel(details.experienceLevel))}`,
    );
  }
  return lines.join('\n');
}

function serviceTitle(service: { slug: string; title: string | null }) {
  return escapeHtml(service.title ?? service.slug);
}

async function notifyAfterCreate(
  service: ServiceRow,
  reservation: Reservation,
  context: { joined: boolean; others: string[]; seatsPerTable?: number },
  reason: 'created' | 'help-requested' = 'created',
): Promise<void> {
  try {
    const [booker] = await loadUsersForReservations([reservation.id]);
    if (!booker) return;

    const details = (reservation.details as ReservationDetails | null) ?? null;
    const seats = context.seatsPerTable;
    const atTable = !!seats && seats >= 2 && reservation.tableId !== null;
    const others = atTable && context.joined ? await loadUsersForReservations(context.others) : [];

    // соперникам за столом — что к их игре присоединились
    const tableName = reservation.tableId !== null ? await getTableName(reservation.tableId) : null;
    const vars = bookingVars({ service, details, startsAt: reservation.startsAt, endsAt: reservation.endsAt, tableName });
    for (const other of others) {
      void notifyKind('opponent_joined', other.user.telegramId, {
        ...bookingVars({ service, details: other.details, startsAt: reservation.startsAt, endsAt: reservation.endsAt, tableName }),
        соперник: describePlayer(booker.user, details),
      });
    }

    // самому записавшемуся — подтверждение (администратор и так получает полное сообщение ниже)
    if (reason === 'created' && booker.user.telegramId && !getAdminTelegramIds().includes(String(booker.user.telegramId))) {
      const table = atTable ? { occupied: others.length + 1, seats: seats! } : null;
      void notifyKind('booking_created', booker.user.telegramId, {
        ...vars,
        соперник: others.map((o) => playerLine(o.user, o.details)).join('\n'),
        стол_статус: !table
          ? ''
          : service.hasTrainer
            ? `За столом: ${table.occupied}/${table.seats} + тренер${table.occupied >= table.seats ? ' — группа собрана.' : '.'}`
            : table.occupied >= table.seats
              ? `Соперник уже есть — стол собран (${table.occupied}/${table.seats}).`
              : `Стол ждёт соперника (${table.occupied}/${table.seats}) — напишем, когда он запишется.`,
      });
    }

    // поиск соперника (14.11.2026): за столом осталось место — подписчикам этой игры
    if (reason === 'created' && atTable && others.length + 1 < seats! && reservation.startsAt) {
      void announceMatch('match_new', {
        reservationId: reservation.id,
        user: { id: booker.user.id, firstName: booker.user.firstName, lastName: booker.user.lastName ?? null, username: booker.user.username ?? null },
        details,
        startsAt: reservation.startsAt,
        endsAt: reservation.endsAt,
        tableName,
        otherUserIds: others.map((o) => o.user.id),
      }).catch((error) => console.warn('[notify] match announce failed', (error as Error).message));
    }

    // администраторам — одно полное сообщение о каждой записи (N1)
    const text = bookingNoticeText({
      reason,
      serviceTitle: service.title ?? service.slug,
      serviceSlug: service.slug,
      hasTrainer: service.hasTrainer,
      startsAt: reservation.startsAt,
      endsAt: reservation.endsAt,
      createdAt: reservation.createdAt,
      tableName,
      user: booker.user,
      partySize: reservation.partySize,
      seatClubArmyOptions: reservation.seatClubArmyOptions,
      buyArmyOptions: reservation.buyArmyOptions,
      details,
      table: atTable ? { occupied: others.length + 1, seats: seats! } : null,
      fullMinutes: serviceDuration(service),
    });
    const playersAtTable = others.map((other) => describePlayer(other.user, other.details));
    // 17.11.2026: сразу — только если игра сегодня или раньше следующей сводки; остальное — в сводках 12:00 и 20:00
    if (!isUrgentForAdmins(reservation.startsAt, new Date())) return;
    void notifyKindAdmins('admin_booking', { текст: playersAtTable.length ? `${text}\n— за столом также:\n${playersAtTable.join('\n')}` : text }, reservationArea(service.slug, details));
  } catch (error) {
    console.warn('[notify] booking notification failed', error);
  }
}

/** Игроку о его записи: подтверждена / время изменено (14.11.2026). */
async function notifyPlayerOf(reservation: Reservation, kind: 'booking_time_changed') {
  try {
    const service = await loadService(db, reservation.serviceId);
    const [booker] = await loadUsersForReservations([reservation.id]);
    if (!service || !booker) return;
    const tableName = reservation.tableId !== null ? await getTableName(reservation.tableId) : null;
    await notifyKind(kind, booker.user.telegramId, {
      ...bookingVars({ service, details: (reservation.details as ReservationDetails | null) ?? null, startsAt: reservation.startsAt, endsAt: reservation.endsAt, tableName }),
    });
  } catch (error) {
    console.warn('[notify] player notification failed', (error as Error).message);
  }
}

// Enqueue under the booking transaction: a conflict or a retried operation cannot send a false notice.
async function queueMoveNotice(tx: Tx, original: Reservation) {
  if (original.tableId === null || !original.startsAt) return;
  const service = await loadService(tx, original.serviceId);
  if (!service || !isWhService(service.slug)) return;
  const mode = resolveMode(service);
  if (mode.mode !== 'table' || mode.seatsPerTable < 2) return;
  const rows = await tx.select({id:reservationsTable.id}).from(reservationsTable).where(and(
    eq(reservationsTable.tableId,original.tableId), eq(reservationsTable.serviceId,original.serviceId),
    eq(reservationsTable.startsAt,original.startsAt), ne(reservationsTable.userId,original.userId),
    inArray(reservationsTable.status,[...ACTIVE_RESERVATION_STATUSES])
  ));
  if (!rows.length) return;
  const [booker] = await loadUsersForReservations([original.id], tx);
  const remaining = await loadUsersForReservations(rows.map(r=>r.id),tx);
  const tableName = await getTableName(original.tableId,tx);
  for (const mate of remaining) {
    if (!mate.user.telegramId) continue;
    const text = await renderKind('opponent_moved',{
      ...bookingVars({service,details:mate.details,startsAt:original.startsAt,endsAt:original.endsAt,tableName}),
      соперник:booker ? playerLine(booker.user,booker.details) : 'Игрок',
      подсказка:remaining.length === 1
        ? 'Вы остались за столом одни. Позовите нового соперника в чат клуба.'
        : 'Остальные игроки остаются за столом. Предложите свободное место в чате клуба.',
    }, tx);
    if (text) await tx.insert(notificationOutboxTable).values({
      telegramId:mate.user.telegramId, kind:'opponent_moved', text,
      buttons:[{text:'Открыть мою игру',path:'/reservations?booking='+mate.reservationId}],
    });
  }
}

async function notifyAfterCancel(
  reservation: Reservation,
  cancelledBy: 'user' | 'admin' | 'move',
): Promise<void> {
  try {
    const service = await loadService(db, reservation.serviceId);
    if (!service || !isWhService(service.slug)) return;
    if (!reservation.startsAt || reservation.startsAt.getTime() < Date.now()) {
      return;
    }

    const [booker] = await loadUsersForReservations([reservation.id]);
    const when = formatClubDateTime(reservation.startsAt, reservation.endsAt);
    const mode = resolveMode(service);
    const seats = mode.mode === 'table' ? mode.seatsPerTable : 0;

    const cancelTable = reservation.tableId !== null ? await getTableName(reservation.tableId) : null;
    let remaining: Awaited<ReturnType<typeof loadUsersForReservations>> = [];
    if (reservation.tableId !== null && seats >= 2) {
      const sessionMates = await db
        .select({ id: reservationsTable.id })
        .from(reservationsTable)
        .where(
          and(
            eq(reservationsTable.tableId, reservation.tableId),
            eq(reservationsTable.serviceId, reservation.serviceId),
            eq(reservationsTable.startsAt, reservation.startsAt),
            inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
            ne(reservationsTable.id, reservation.id),
          ),
        );
      remaining = await loadUsersForReservations(sessionMates.map((r) => r.id));

      if (cancelledBy !== 'move') for (const mate of remaining) {
        void notifyKind('opponent_cancelled', mate.user.telegramId, {
          ...bookingVars({ service, details: mate.details, startsAt: reservation.startsAt, endsAt: reservation.endsAt, tableName: cancelTable }),
          соперник: booker ? playerLine(booker.user, booker.details) : '',
          за_столом: `${remaining.length}/${seats}`,
        });
      }
    }

    if (cancelledBy === 'admin' && booker) {
      void notifyKind('booking_cancelled_admin', booker.user.telegramId, {
        ...bookingVars({ service, details: booker.details, startsAt: reservation.startsAt, endsAt: reservation.endsAt, tableName: cancelTable }),
      });
    }

    // 17.11.2026: сразу — только игра сегодня или раньше следующей сводки; остальное — в сводках 12:00 и 20:00
    if (!isUrgentForAdmins(reservation.startsAt, new Date())) return;
    void notifyKindAdmins('admin_booking', {
      текст: [
        `ℹ️ <b>${cancelledBy === 'move' ? 'Перенос' : 'Отмена'}: ${escapeHtml(whatOf(service, booker?.details ?? (reservation.details as ReservationDetails | null)))}</b>${
          cancelledBy === 'admin' ? ' (отменил администратор)' : cancelledBy === 'move' ? '' : ' (отменил игрок)'
        }`,
        `Когда: ${when}`,
        cancelTable ? `Стол: ${escapeHtml(cancelTable)}` : '',
        booker ? describePlayer(booker.user, booker.details) : '',
        seats >= 2 && reservation.tableId !== null ? `Теперь: ${tableState(remaining.length, seats, service.hasTrainer)}` : '',
        remaining.length ? `За столом: ${remaining.map((m) => playerLine(m.user, m.details)).join('; ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }, reservationArea(service.slug, (reservation.details as ReservationDetails | null) ?? null));
  } catch (error) {
    console.warn('[notify] cancel notification failed', error);
  }
}

// ----------------------------------------------------------------------------
// Просмотр записей
// ----------------------------------------------------------------------------

export type UserReservationView = {
  canMove?: boolean;
  id: string;
  userId: string;
  serviceId: number;
  serviceSlug: string;
  serviceTitle: string | null;
  tableId: number | null;
  tableName: string | null;
  partySize: number | null;
  seatClubArmyOptions: boolean[] | null;
  buyArmyOptions: boolean[] | null;
  details: ReservationDetails | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'pending' | 'confirmed' | 'cancelled';
  cancelledAt: string | null;
  createdAt: string;
  user: {
    telegramId: number;
    firstName: string;
    lastName: string | null;
    username: string | null;
  };
};

/** Другие игроки той же игры (стол + начало + услуга), без отменённых; для «Мои записи» (31.10.2026) */
export type ReservationWithTablemates = UserReservationView & { tablemates: SessionPlayerView[] };

export type UserMyReservationsView = {
  serverNow: string;
  reservations: (ReservationWithTablemates & { replyUntil?: string })[];
  event: UserUpcomingEventView | null;
  events: UserUpcomingEventView[];
};

export type ListReservationsFilters = {
  date?: string;
  serviceId?: number;
  tableId?: number;
  status?: 'pending' | 'confirmed' | 'cancelled';
  /** Категории через запятую: pending, confirmed, cancelled, past (rules.inCategory) */
  categories?: string;
  /** Момент «сейчас» для категорий (тесты) */
  now?: Date;
  userId?: string;
  startsAt?: string;
  endsAt?: string;
  sortBy?: 'startsAt' | 'createdAt' | 'status';
  sortOrder?: 'asc' | 'desc';
  /** Максимум записей на странице (по умолчанию 50, максимум 100) */
  limit?: number;
  /** Смещение от начала выборки */
  offset?: number;
  /** Направления куратора (17.11.2026): только записи этих направлений; не задано — все */
  areas?: AdminArea[] | null;
};

/** SQL-условие «запись одного из направлений» — то же, что reservationArea (config/admin-areas.ts). Нужен join услуг. */
function areasCondition(areas: AdminArea[]): SQL {
  const parts: SQL[] = [];
  const games = areas.filter((a) => GAME_AREAS.includes(a));
  if (games.length) {
    parts.push(
      and(
        inArray(servicesTable.slug, [...WH_PLAYER_SERVICE_SLUGS]),
        inArray(sql`coalesce(${reservationsTable.details}->>'game', '40k')`, games),
      )!,
    );
  }
  if (areas.includes('painting')) parts.push(eq(servicesTable.slug, 'wh_painting'));
  if (areas.includes('club')) parts.push(like(servicesTable.slug, 'club%'));
  if (areas.includes('dnd')) parts.push(like(servicesTable.slug, 'dnd%'));
  return parts.length ? or(...parts)! : sql`false`;
}

export function toReservationResponse(reservation: Reservation) {
  return {
    id: reservation.id,
    serviceId: reservation.serviceId,
    tableId: reservation.tableId,
    partySize: reservation.partySize,
    seatClubArmyOptions: reservation.seatClubArmyOptions,
    buyArmyOptions: reservation.buyArmyOptions,
    details: reservation.details ?? null,
    startsAt: reservation.startsAt?.toISOString() ?? null,
    endsAt: reservation.endsAt?.toISOString() ?? null,
    status: reservation.status,
  };
}

function buildReservationFilters(filters: ListReservationsFilters): SQL[] {
  const conditions: SQL[] = [];

  if (filters.areas) conditions.push(areasCondition(filters.areas));

  if (filters.serviceId !== undefined) {
    conditions.push(eq(reservationsTable.serviceId, filters.serviceId));
  }

  if (filters.tableId !== undefined) {
    conditions.push(eq(reservationsTable.tableId, filters.tableId));
  }

  if (filters.status !== undefined) {
    conditions.push(eq(reservationsTable.status, filters.status));
  }

  if (filters.userId !== undefined) {
    conditions.push(eq(reservationsTable.userId, filters.userId));
  }

  const categories = parseCategories(filters.categories);
  if (categories.length > 0) {
    const now = filters.now ?? new Date();
    const parts = categories.map((category) => {
      if (category === 'cancelled') return eq(reservationsTable.status, 'cancelled');
      if (category === 'past') return and(ne(reservationsTable.status, 'cancelled'), lt(reservationsTable.endsAt, now))!;
      return and(eq(reservationsTable.status, category), gte(reservationsTable.endsAt, now))!;
    });
    conditions.push(or(...parts)!);
  }

  if (filters.date !== undefined) {
    const dateParts = parseDateParam(filters.date);
    const { openAt, closeAt } = getClubSessionBounds(dateParts);
    // Пересечение с клубной сменой даты: 12:00 → 10:00 следующего дня
    conditions.push(
      and(
        lt(reservationsTable.startsAt, closeAt),
        gt(reservationsTable.endsAt, openAt),
      )!,
    );
  }

  if (filters.startsAt !== undefined) {
    conditions.push(
      gte(reservationsTable.startsAt, parseIsoDateTime(filters.startsAt)),
    );
  }

  if (filters.endsAt !== undefined) {
    conditions.push(
      lte(reservationsTable.endsAt, parseIsoDateTime(filters.endsAt)),
    );
  }

  return conditions;
}

function buildReservationOrderBy(filters: ListReservationsFilters) {
  const sortBy = filters.sortBy ?? 'startsAt';
  const sortOrder = filters.sortOrder ?? 'desc';

  const column =
    sortBy === 'createdAt'
      ? reservationsTable.createdAt
      : sortBy === 'status'
        ? reservationsTable.status
        : reservationsTable.startsAt;

  return sortOrder === 'asc' ? asc(column) : desc(column);
}

export async function listReservations(
  filters: ListReservationsFilters = {},
): Promise<UserReservationView[]> {
  const conditions = buildReservationFilters(filters);
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);

  const query = db
    .select({
      canMove: filters.userId ? sql<boolean>`case when
        ${reservationsTable.status} = 'confirmed' and ${reservationsTable.startsAt} > now()
        and ${servicesTable.isActive} and ${servicesTable.slug} <> 'dnd_game'
        and (${servicesTable.slug} = 'club_visit' or ${servicesTable.poolCapacity} is not null
          or ${servicesTable.seatsPerTable} is not null or ${servicesTable.tableCapacityProfile} is not null)
        and (${reservationsTable.tableId} is null or ${reservationsTable.partySize} = 1)
        then not exists (select 1 from ${reservationPricingTable} where ${reservationPricingTable.reservationId} = ${reservationsTable.id}
              and (${reservationPricingTable.paidAmount} <> 0 or ${reservationPricingTable.membershipRequestedAt} is not null))
          and not exists (select 1 from ${reservationDiscountsTable} where ${reservationDiscountsTable.reservationId} = ${reservationsTable.id})
          and not exists (select 1 from ${reservationChargesTable} where ${reservationChargesTable.reservationId} = ${reservationsTable.id}
              and ${reservationChargesTable.auto} = false)
        else false end` : sql<boolean>`false`,
      id: reservationsTable.id,
      userId: reservationsTable.userId,
      serviceId: reservationsTable.serviceId,
      serviceSlug: servicesTable.slug,
      serviceTitle: servicesTable.title,
      tableId: reservationsTable.tableId,
      tableName: tablesTable.name,
      partySize: reservationsTable.partySize,
      seatClubArmyOptions: reservationsTable.seatClubArmyOptions,
      buyArmyOptions: reservationsTable.buyArmyOptions,
      details: reservationsTable.details,
      startsAt: reservationsTable.startsAt,
      endsAt: reservationsTable.endsAt,
      status: reservationsTable.status,
      cancelledAt: reservationsTable.cancelledAt,
      createdAt: reservationsTable.createdAt,
      telegramId: usersTable.telegramId,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      username: usersTable.username,
    })
    .from(reservationsTable)
    .innerJoin(servicesTable, eq(reservationsTable.serviceId, servicesTable.id))
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .leftJoin(tablesTable, eq(reservationsTable.tableId, tablesTable.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(buildReservationOrderBy(filters), desc(reservationsTable.id))
    .offset(offset);
  const rows = await (filters.userId && filters.limit == null ? query : query.limit(limit));

  return rows.map((row) => ({
    ...(filters.userId ? { canMove: row.canMove } : {}),
    id: row.id,
    userId: row.userId,
    serviceId: row.serviceId,
    serviceSlug: row.serviceSlug,
    serviceTitle: row.serviceTitle,
    tableId: row.tableId,
    tableName: row.tableName,
    partySize: row.partySize,
    seatClubArmyOptions: row.seatClubArmyOptions,
    buyArmyOptions: row.buyArmyOptions,
    details: (row.details as ReservationDetails | null) ?? null,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    status: row.status as UserReservationView['status'],
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    user: {
      telegramId: row.telegramId,
      firstName: row.firstName,
      lastName: row.lastName,
      username: row.username,
    },
  }));
}

export async function countReservations(
  filters: ListReservationsFilters = {},
): Promise<number> {
  const conditions = buildReservationFilters(filters);

  const [row] = await db
    .select({ value: count() })
    .from(reservationsTable)
    .innerJoin(servicesTable, eq(reservationsTable.serviceId, servicesTable.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined);

  return Number(row?.value ?? 0);
}

export async function getUserReservations(
  userId: string,
): Promise<UserMyReservationsView> {
  const [reservations, events] = await Promise.all([
    listReservations({ userId }),
    listUserEvents(userId),
  ]);

  const items = await withTablemates(userId, reservations);
  const now = Date.now();
  const result = [];
  for (const r of items) {
    const end = Date.parse(r.endsAt ?? '');
    if (r.status === 'confirmed' && r.tableId && canExtendService(r.serviceSlug) && end <= now && now < end + END_REPLY_MS) {
      try {
        const offer = await playerExtension(userId, r.id);
        if (offer.maxHours && offer.endsAt === r.endsAt) {
          result.push({ ...r, replyUntil: new Date(end + END_REPLY_MS).toISOString() });
          continue;
        }
      } catch (error) {
        if (!(error instanceof BookingError)) throw error;
      }
    }
    result.push(r);
  }
  return { reservations: result, serverNow: new Date(now).toISOString(), events, event: events.find(e => Date.parse(e.startsAt) > now) ?? null };
}

/** Соперники за тем же столом в той же игре — как сессии в доступности (groupSessions: стол + начало + услуга). */
async function withTablemates(
  userId: string,
  reservations: UserReservationView[],
): Promise<ReservationWithTablemates[]> {
  const tableBookings = reservations.filter(
    (r) => r.tableId !== null && r.startsAt !== null && r.status !== 'cancelled',
  );
  if (tableBookings.length === 0) return reservations.map((r) => ({ ...r, tablemates: [] }));

  const rows = await db
    .select({
      serviceId: reservationsTable.serviceId,
      tableId: reservationsTable.tableId,
      startsAt: reservationsTable.startsAt,
      createdAt: reservationsTable.createdAt,
      userId: reservationsTable.userId,
      details: reservationsTable.details,
      firstName: usersTable.firstName,
      username: usersTable.username,
    })
    .from(reservationsTable)
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .where(
      and(
        inArray(reservationsTable.tableId, [...new Set(tableBookings.map((r) => r.tableId!))]),
        inArray(reservationsTable.startsAt, [...new Set(tableBookings.map((r) => r.startsAt!))].map((iso) => new Date(iso))),
        inArray(reservationsTable.status, ['pending', 'confirmed']),
        ne(reservationsTable.userId, userId),
      ),
    )
    .orderBy(asc(reservationsTable.createdAt));

  const key = (serviceId: number, tableId: number | null, startsAt: Date | string | null) =>
    `${serviceId}:${tableId}:${startsAt ? new Date(startsAt).getTime() : ''}`;
  const byGame = new Map<string, SessionPlayerView[]>();
  for (const row of rows) {
    const k = key(row.serviceId, row.tableId, row.startsAt);
    const list = byGame.get(k) ?? [];
    list.push(toPlayerView(row.firstName, (row.details as ReservationDetails | null) ?? null, row.username));
    byGame.set(k, list);
  }

  return reservations.map((r) => ({
    ...r,
    tablemates: r.status === 'cancelled' || r.tableId === null ? [] : (byGame.get(key(r.serviceId, r.tableId, r.startsAt)) ?? []),
  }));
}

/** Участник игры за столом (админка): кто, статус записи, что выбрал. */
export type AdminTableGamePlayer = {
  reservationId: string;
  userId: string;
  firstName: string;
  lastName: string | null;
  username: string | null;
  status: string;
  partySize: number;
  details: ReservationDetails | null;
  createdAt: string;
};

/** Игра за столом, к которой относится запись: места, занято, все участники (в том числе с других страниц списка). */
export type AdminTableGame = { key: string; seats: number; occupied: number; players: AdminTableGamePlayer[] };

export type AdminReservationView = UserReservationView & { game: AdminTableGame | null };

/**
 * Админка «Все записи» (13.11.2026): каждой записи за столом с местами на двоих и больше — её игра целиком,
 * чтобы администратор видел группу «кто с кем играет», а не сверял отдельные строки.
 */
export async function withTableGames(reservations: UserReservationView[]): Promise<AdminReservationView[]> {
  const atTables = reservations.filter((r) => r.status !== 'cancelled' && tableGameKey(r.serviceId, r.tableId, r.startsAt));
  if (atTables.length === 0) return reservations.map((r) => ({ ...r, game: null }));

  const serviceIds = [...new Set(atTables.map((r) => r.serviceId))];
  const services = await db
    .select({ id: servicesTable.id, seatsPerTable: servicesTable.seatsPerTable, tableCapacityProfile: servicesTable.tableCapacityProfile })
    .from(servicesTable)
    .where(inArray(servicesTable.id, serviceIds));
  const seatsOf = new Map(
    services.map((s) => [s.id, s.seatsPerTable ?? (s.tableCapacityProfile ? profileCapacity(s.tableCapacityProfile as TableCapacityProfile) : 0)]),
  );
  const games = atTables.filter((r) => (seatsOf.get(r.serviceId) ?? 0) >= 2);
  if (games.length === 0) return reservations.map((r) => ({ ...r, game: null }));

  const rows = await db
    .select({
      reservationId: reservationsTable.id,
      userId: reservationsTable.userId,
      serviceId: reservationsTable.serviceId,
      tableId: reservationsTable.tableId,
      startsAt: reservationsTable.startsAt,
      status: reservationsTable.status,
      partySize: reservationsTable.partySize,
      details: reservationsTable.details,
      createdAt: reservationsTable.createdAt,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      username: usersTable.username,
    })
    .from(reservationsTable)
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .where(
      and(
        inArray(reservationsTable.serviceId, [...new Set(games.map((r) => r.serviceId))]),
        inArray(reservationsTable.tableId, [...new Set(games.map((r) => r.tableId!))]),
        inArray(reservationsTable.startsAt, [...new Set(games.map((r) => r.startsAt!))].map((iso) => new Date(iso))),
        inArray(reservationsTable.status, ['pending', 'confirmed']),
      ),
    )
    .orderBy(asc(reservationsTable.createdAt));

  const grouped = groupTableGames(rows);
  return reservations.map((r) => {
    const key = r.status === 'cancelled' ? null : tableGameKey(r.serviceId, r.tableId, r.startsAt);
    const seats = seatsOf.get(r.serviceId) ?? 0;
    const members = key && seats >= 2 ? grouped.get(key) : undefined;
    if (!key || !members) return { ...r, game: null };
    return {
      ...r,
      game: {
        key,
        seats,
        occupied: members.reduce((sum, m) => sum + (m.partySize ?? 1), 0),
        players: members.map((m) => ({
          reservationId: m.reservationId,
          userId: m.userId,
          firstName: m.firstName,
          lastName: m.lastName,
          username: m.username,
          status: m.status,
          partySize: m.partySize ?? 1,
          details: (m.details as ReservationDetails | null) ?? null,
          createdAt: m.createdAt.toISOString(),
        })),
      },
    };
  });
}

async function getReservationById(
  reservationId: string,
): Promise<Reservation | undefined> {
  const [reservation] = await db
    .select()
    .from(reservationsTable)
    .where(eq(reservationsTable.id, reservationId))
    .limit(1);

  return reservation;
}

export async function cancelReservation(
  userId: string,
  reservationId: string,
): Promise<Reservation> {
  const [reservation] = await db
    .select()
    .from(reservationsTable)
    .where(
      and(
        eq(reservationsTable.id, reservationId),
        eq(reservationsTable.userId, userId),
      ),
    )
    .limit(1);

  if (!reservation) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  }

  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is already cancelled',
    );
  }
  // начавшуюся или прошедшую запись игрок не отменяет (кнопку скрывает и клиент); администратор — отдельным путём
  if (reservation.startsAt && reservation.startsAt.getTime() <= Date.now()) {
    throw new BookingError('RESERVATION_STARTED', 'The booking has already started');
  }

  const updated = await db.transaction(async tx => {
    const [updated] = await tx
      .update(reservationsTable)
      .set({
        status: 'cancelled',
        cancelledAt: new Date(),
      })
      .where(and(eq(reservationsTable.id, reservationId), ne(reservationsTable.status, 'cancelled')))
      .returning();
    if (!updated) throw new BookingError('RESERVATION_ALREADY_CANCELLED', 'Reservation is already cancelled');
    await offerNext(tx, updated);
    return updated;
  });
  await refreshPricingSafely(() => db.transaction((tx) => refreshSessionPricing(tx, updated)));
  openGamesCache = null;
  void notifyAfterCancel(updated!, 'user');

  return updated!;
}

/** Пользователь меняет армию/очки/опыт или данные покраски до начала записи */
export async function updateReservationDetails(
  userId: string,
  reservationId: string,
  rawDetails: unknown,
): Promise<Reservation> {
  const [row] = await db
    .select({
      reservation: reservationsTable,
      slug: servicesTable.slug,
    })
    .from(reservationsTable)
    .innerJoin(servicesTable, eq(reservationsTable.serviceId, servicesTable.id))
    .where(
      and(
        eq(reservationsTable.id, reservationId),
        eq(reservationsTable.userId, userId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  }

  const { reservation, slug } = row;

  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is cancelled',
    );
  }

  if (!reservation.startsAt || reservation.startsAt.getTime() <= Date.now()) {
    throw new BookingError(
      'RESERVATION_STARTED',
      'The booking has already started',
    );
  }

  if (detailsKindForSlug(slug) === null) {
    throw new BookingError(
      'INVALID_DETAILS',
      'This booking has no editable details',
    );
  }

  const previous = (reservation.details as ReservationDetails | null) ?? null;
  const edited = parseDetails(slug, rawDetails);
  // форма правки может не прислать очки армии клуба — сохраняем выбранные при записи
  if (edited?.kind === 'wh_player' && edited.clubArmyPoints == null && previous?.kind === 'wh_player' && previous.clubArmyPoints != null) {
    edited.clubArmyPoints = previous.clubArmyPoints;
  }
  const details = withClubArmyPoints(slug, edited, reservation.seatClubArmyOptions?.some(Boolean) ?? false);

  if (slug === 'wh_game' && previous?.kind === 'wh_player' && details?.kind === 'wh_player') {
    // Условия стола нельзя изменить у одного из двух участников через редактирование армии.
    if (previous.mode) details.mode = previous.mode;
    else delete details.mode;
  }
  if (details?.kind === 'wh_player' && reservation.tableId !== null) {
    const [table] = await db.select({ category: tablesTable.category }).from(tablesTable).where(eq(tablesTable.id, reservation.tableId)).limit(1);
    if (table && !gameFitsTable(details.game, table.category)) {
      throw new BookingError('INVALID_DETAILS', `Этот стол предназначен для категории «${TABLE_CATEGORY_LABEL[table.category]}»`);
    }
  }

  const updated = await db.transaction(async tx => {
    if (reservation.tableId !== null && slug === 'wh_game' && details?.kind === 'wh_player') {
      await lockKey(tx, LOCK_TABLE, reservation.tableId);
      const [other] = await tx.select({ details: reservationsTable.details }).from(reservationsTable)
        .where(and(eq(reservationsTable.tableId,reservation.tableId), eq(reservationsTable.startsAt,reservation.startsAt!),
          eq(reservationsTable.serviceId, reservation.serviceId), ne(reservationsTable.id,reservationId),
          inArray(reservationsTable.status,['pending','confirmed']))).limit(1);
      if (other?.details?.kind === 'wh_player' && ((other.details.game ?? '40k') !== (details.game ?? '40k') || other.details.points !== details.points))
        throw new BookingError('INVALID_DETAILS','За столом уже есть соперник. Сохраните систему и лимит партии');
    }
    const [row] = await tx.update(reservationsTable).set({ details })
      .where(and(eq(reservationsTable.id,reservationId),ne(reservationsTable.status,'cancelled'))).returning();
    if (!row) throw new BookingError('RESERVATION_ALREADY_CANCELLED','Запись уже отменена');
    return row;
  });
  openGamesCache = null;
  await refreshPricingSafely(() => db.transaction((tx) => refreshReservationPricing(tx, reservationId)));

  if (
    details?.kind === 'painting' &&
    details.needsHelp &&
    !(previous?.kind === 'painting' && previous.needsHelp)
  ) {
    const service = await loadService(db, reservation.serviceId);
    if (service) {
      void notifyAfterCreate(service, updated!, { joined: false, others: [] }, 'help-requested');
    }
  }

  return updated!;
}

export async function confirmReservation(
  reservationId: string,
): Promise<Reservation> {
  const reservation = await getReservationById(reservationId);

  if (!reservation) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  }

  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is cancelled',
    );
  }

  if (reservation.status === 'confirmed') {
    throw new BookingError(
      'RESERVATION_ALREADY_CONFIRMED',
      'Reservation is already confirmed',
    );
  }

  const [updated] = await db
    .update(reservationsTable)
    .set({ status: 'confirmed' })
    .where(eq(reservationsTable.id, reservationId))
    .returning();

  // 20.11.2026: подтверждение автоматическое — отдельного «Запись подтверждена» игроку больше нет
  return updated!;
}

export async function rejectReservation(
  reservationId: string,
): Promise<Reservation> {
  const reservation = await getReservationById(reservationId);

  if (!reservation) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  }

  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is already cancelled',
    );
  }

  const updated = await db.transaction(async tx => {
    const [updated] = await tx
      .update(reservationsTable)
      .set({
        status: 'cancelled',
        cancelledAt: new Date(),
      })
      .where(and(eq(reservationsTable.id, reservationId), ne(reservationsTable.status, 'cancelled')))
      .returning();
    if (!updated) throw new BookingError('RESERVATION_ALREADY_CANCELLED', 'Reservation is already cancelled');
    await offerNext(tx, updated);
    return updated;
  });
  await refreshPricingSafely(() => db.transaction((tx) => refreshSessionPricing(tx, updated)));
  void notifyAfterCancel(updated!, 'admin');

  return updated!;
}

const EXTRA_HOUR_MS = 60 * 60 * 1000;
export const END_REPLY_MS = 5 * 60_000;
export const extensionServices = ['wh_game', 'wh_group_training', 'wh_solo_training'] as const;
const canExtendService = (slug: string) => extensionServices.some((s) => s === slug);

type ExtensionAction =
  | { kind: 'quote' }
  | { kind: 'finish'; expectedEnd: string }
  | { kind: 'extend'; expectedEnd: string; hours: number; admin?: boolean };

const finishKey = (id: string, end: Date) => 'booking-finished:' + id + ':' + end.getTime();
const changed = () => new BookingError('SLOT_UNAVAILABLE', 'Время или доступность стола изменились. Обновите запись.');

/** Все решения за столом сериализуются с бронированием и переносом. Ожидание ответа стол не занимает. */
async function resolveExtension(target: Reservation, action: ExtensionAction) {
  const tableId = target.tableId;
  if (!tableId || !target.startsAt) throw changed();
  const startsAt = target.startsAt;
  return db.transaction(async (tx) => {
    await lockKey(tx, LOCK_TABLE, tableId);
    const group = await tx.select().from(reservationsTable).where(and(
      eq(reservationsTable.tableId, tableId), eq(reservationsTable.serviceId, target.serviceId),
      eq(reservationsTable.startsAt, startsAt), inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
    )).orderBy(asc(reservationsTable.id)).for('update');
    const row = group.find((r) => r.id === target.id && r.userId === target.userId);
    const service = await loadService(tx, target.serviceId);
    if (!row?.endsAt || row.status !== 'confirmed' || row.attendance === 'no_show' ||
        !service || !canExtendService(service.slug)) throw changed();
    const end = row.endsAt;
    const ids = group.map((r) => r.id);
    const keys = ids.map((id) => finishKey(id, end));
    const [finished] = await tx.select().from(notificationMarksTable).where(inArray(notificationMarksTable.key, keys)).limit(1);
    const deadline = end.getTime() + END_REPLY_MS;
    if (finished || Date.now() >= deadline || (action.kind !== 'quote' && action.expectedEnd !== end.toISOString())) throw changed();
    if (group.some((r) => r.endsAt?.getTime() !== end.getTime() || r.extraHours !== row.extraHours)) throw changed();

    if (action.kind === 'finish') {
      if (Date.now() < end.getTime()) throw changed();
      await tx.insert(notificationMarksTable).values(keys.map((key) => ({ key }))).onConflictDoNothing();
      return { endsAt: end.toISOString(), maxHours: 0, updated: [] };
    }

    const [table] = await tx.select().from(tablesTable).where(eq(tablesTable.id, tableId));
    if (!table?.isActive) throw changed();
    if (action.kind === 'extend' && table.category === 'small') await lockPaintingPool(tx);
    const { openAt, closeAt } = getClubSessionBounds(toLocalDateParts(startsAt));
    const bookings = await getTableReservations(tx, [tableId], openAt, closeAt);
    const others = bookings.filter((b) => !ids.includes(b.id));
    const blocks = await getTableBlocks([tableId], openAt, closeAt, tx);
    const prices = await tx.select({ id: reservationPricingTable.reservationId }).from(reservationPricingTable)
      .where(inArray(reservationPricingTable.reservationId, ids)).orderBy(asc(reservationPricingTable.reservationId)).for('update');
    const complete = service.isActive && service.disciplineActive && startsAt >= openAt &&
      isDateAllowed(toLocalDateParts(startsAt), service.scheduleWeekdays) && prices.length === ids.length && group.every((r) => r.status === 'confirmed' && r.attendance !== 'no_show');
    const limit = action.kind === 'extend' && action.admin ? 6 : 3;
    let maxHours = 0;
    for (let hours = 1; complete && hours <= limit; hours++) {
      const after = new Date(end.getTime() + hours * EXTRA_HOUR_MS);
      if (after > closeAt || [...others, ...blocks].some((slot) => slot.startsAt < after && slot.endsAt > end) ||
          (table.category === 'small' && await paintingBookedDuring(tx, end, after))) break;
      maxHours = hours;
    }
    const now = Date.now();
    if (now >= deadline) throw changed();
    if (now >= end.getTime()) maxHours = Math.min(1, maxHours);
    if (action.kind === 'quote') return { endsAt: end.toISOString(), maxHours, updated: [] };
    if (!Number.isInteger(action.hours) || action.hours < 1 || action.hours > maxHours) throw changed();
    const endsAt = new Date(end.getTime() + action.hours * EXTRA_HOUR_MS);
    const updated = await tx.update(reservationsTable).set({ endsAt, extraHours: row.extraHours + action.hours })
      .where(inArray(reservationsTable.id, ids)).returning();
    await refreshSessionPricing(tx, row);
    return { endsAt: endsAt.toISOString(), maxHours: 0, updated };
  });
}

async function ownBooking(userId: string, id: string) {
  const target = await getReservationById(id);
  if (!target || target.userId !== userId || !target.tableId) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Запись не найдена');
  }
  return target;
}

export async function playerExtension(userId: string, id: string, request?: { hours: number; expectedEnd: string }) {
  const target = await ownBooking(userId, id);
  const { endsAt, maxHours, updated } = await resolveExtension(target, request ? { kind: 'extend', hours: request.hours, expectedEnd: request.expectedEnd } : { kind: 'quote' });
  if (updated.length) openGamesCache = null;
  return { endsAt, maxHours };
}

export async function finishBooking(userId: string, id: string, expectedEnd: string) {
  await resolveExtension(await ownBooking(userId, id), { kind: 'finish', expectedEnd });
  return { finished: true };
}

export async function extendReservation(reservationId: string, endsAt: Date, expectedEnd?: string): Promise<Reservation> {
  const reservation = await getReservationById(reservationId);
  if (!reservation) throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  const service = await loadService(db, reservation.serviceId);
  if (service && canExtendService(service.slug) && reservation.tableId) {
    // Старое окно администратора не должно незаметно изменить стоимость или продлить повторно.
    if (!expectedEnd || !reservation.endsAt || Date.parse(expectedEnd) !== reservation.endsAt.getTime()) throw changed();
    const { updated } = await resolveExtension(reservation, {
      kind: 'extend', admin: true, expectedEnd: reservation.endsAt.toISOString(),
      hours: (endsAt.getTime() - reservation.endsAt.getTime()) / EXTRA_HOUR_MS,
    });
    openGamesCache = null;
    for (const player of updated) void notifyPlayerOf(player, 'booking_time_changed');
    return updated.find((r) => r.id === reservationId)!;
  }

  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is cancelled',
    );
  }

  if (!reservation.startsAt) {
    throw new BookingError('INVALID_ENDS_AT', 'Reservation has no start time');
  }

  if (endsAt.getTime() <= reservation.startsAt.getTime()) {
    throw new BookingError('INVALID_ENDS_AT', 'endsAt must be after startsAt');
  }

  const dateParts = toLocalDateParts(reservation.startsAt);
  const { closeAt } = getClubSessionBounds(dateParts);

  if (endsAt.getTime() > closeAt.getTime()) {
    throw new BookingError(
      'INVALID_ENDS_AT',
      'endsAt cannot be later than club closing time',
    );
  }

  const [updated] = await db
    .update(reservationsTable)
    .set({ endsAt })
    .where(eq(reservationsTable.id, reservationId))
    .returning();

  void notifyPlayerOf(updated!, 'booking_time_changed');
  return updated!;
}

// ----------------------------------------------------------------------------
// Администратор: столы Warhammer и покраска
// ----------------------------------------------------------------------------

export type AdminPlayerView = {
  reservationId: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  partySize: number;
  details: ReservationDetails | null;
  seatClubArmyOptions: boolean[] | null;
  /** посещение (B4): null — не отмечено */
  attendance: Attendance | null;
  /** неявки игрока за последние NO_SHOW_WINDOW_DAYS дней */
  noShows: number;
  user: {
    id: string;
    telegramId: number;
    firstName: string;
    lastName: string | null;
    username: string | null;
  };
};

export type AdminSessionView = {
  serviceId: number;
  serviceSlug: string;
  serviceTitle: string | null;
  hasTrainer: boolean;
  tableId: number;
  tableName: string;
  startsAt: string;
  endsAt: string;
  occupied: number;
  capacity: number;
  freeSeats: number;
  players: AdminPlayerView[];
};

export type AdminPoolBookingView = AdminPlayerView & {
  serviceId: number;
  serviceSlug: string;
  serviceTitle: string | null;
  startsAt: string;
  endsAt: string;
};

export type AdminWarhammerDayView = {
  date: string;
  tables: Array<{ id: number; name: string }>;
  sessions: AdminSessionView[];
  painting: AdminPoolBookingView[];
  paintingCapacity: number | null;
  /** брони столов администратором в эту смену */
  holds: TableHoldView[];
};

export async function getAdminWarhammerDay(
  date: string,
): Promise<AdminWarhammerDayView> {
  const dateParts = parseDateParam(date);
  const { openAt, closeAt } = getClubSessionBounds(dateParts);
  const tables = await getActiveTables();
  const tableNames = new Map(tables.map((table) => [table.id, table.name]));

  const services = await db
    .select({ id: servicesTable.id })
    .from(servicesTable)
    .where(inArray(servicesTable.slug, [...WH_SERVICE_SLUGS, PAINTING_SLUG]));
  const serviceRows = (
    await Promise.all(services.map((s) => loadService(db, s.id)))
  ).filter((s): s is ServiceRow => Boolean(s));

  const rows = await db
    .select({
      id: reservationsTable.id,
      serviceId: reservationsTable.serviceId,
      tableId: reservationsTable.tableId,
      partySize: reservationsTable.partySize,
      startsAt: reservationsTable.startsAt,
      endsAt: reservationsTable.endsAt,
      status: reservationsTable.status,
      details: reservationsTable.details,
      seatClubArmyOptions: reservationsTable.seatClubArmyOptions,
      attendance: reservationsTable.attendance,
      userId: usersTable.id,
      telegramId: usersTable.telegramId,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      username: usersTable.username,
    })
    .from(reservationsTable)
    .innerJoin(usersTable, eq(reservationsTable.userId, usersTable.id))
    .where(
      and(
        inArray(
          reservationsTable.serviceId,
          serviceRows.map((s) => s.id),
        ),
        inArray(reservationsTable.status, [...ACTIVE_RESERVATION_STATUSES]),
        lt(reservationsTable.startsAt, closeAt),
        gt(reservationsTable.endsAt, openAt),
      ),
    )
    .orderBy(asc(reservationsTable.startsAt));

  const noShows = await countNoShows([...new Set(rows.map((row) => row.userId))]);
  const toPlayer = (row: (typeof rows)[number]): AdminPlayerView => ({
    reservationId: row.id,
    status: row.status as AdminPlayerView['status'],
    partySize: row.partySize ?? 1,
    details: (row.details as ReservationDetails | null) ?? null,
    seatClubArmyOptions: row.seatClubArmyOptions,
    attendance: row.attendance ?? null,
    noShows: noShows.get(row.userId) ?? 0,
    user: {
      id: row.userId,
      telegramId: row.telegramId,
      firstName: row.firstName,
      lastName: row.lastName,
      username: row.username,
    },
  });

  const sessions: AdminSessionView[] = [];
  const painting: AdminPoolBookingView[] = [];
  let paintingCapacity: number | null = null;

  for (const service of serviceRows) {
    const mode = resolveMode(service);
    const serviceBookings = rows.filter(
      (row) =>
        row.serviceId === service.id &&
        row.startsAt !== null &&
        row.endsAt !== null,
    );

    if (mode.mode === 'pool') {
      if (service.slug === PAINTING_SLUG) paintingCapacity = mode.capacity;
      for (const row of serviceBookings) {
        painting.push({
          ...toPlayer(row),
          serviceId: service.id,
          serviceSlug: service.slug,
          serviceTitle: service.title,
          startsAt: formatLocalIso(row.startsAt!),
          endsAt: formatLocalIso(row.endsAt!),
        });
      }
      continue;
    }

    if (mode.mode !== 'table') continue;

    const grouped = groupSessions(
      serviceBookings
        .filter((row) => row.tableId !== null)
        .map((row) => ({
          id: row.id,
          tableId: row.tableId,
          serviceId: row.serviceId,
          partySize: row.partySize ?? 1,
          startsAt: row.startsAt!,
          endsAt: row.endsAt!,
        })),
      service.id,
    );

    for (const session of grouped) {
      const ids = new Set(session.bookings.map((booking) => booking.id));
      sessions.push({
        serviceId: service.id,
        serviceSlug: service.slug,
        serviceTitle: service.title,
        hasTrainer: service.hasTrainer,
        tableId: session.tableId,
        tableName:
          tableNames.get(session.tableId) ?? `Неактивный стол #${session.tableId}`,
        startsAt: formatLocalIso(session.startsAt),
        endsAt: formatLocalIso(session.endsAt),
        occupied: session.occupied,
        capacity: mode.seatsPerTable,
        freeSeats: Math.max(0, mode.seatsPerTable - session.occupied),
        players: rows.filter((row) => ids.has(row.id)).map(toPlayer),
      });
    }
  }

  sessions.sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || a.tableId - b.tableId,
  );

  const holds = await listHoldsBetween(openAt, closeAt);

  return { date, tables, sessions, painting, paintingCapacity, holds };
}

/** Администратор пересаживает игрока за другой стол (то же время) */
export type Attendance = 'came' | 'no_show';

/** Окно подсчёта неявок для администратора (B4): старые неявки не тянутся за игроком вечно. */
export const NO_SHOW_WINDOW_DAYS = 180;

/** Неявки по игрокам за последние NO_SHOW_WINDOW_DAYS дней (только отмеченные администратором «не пришёл»). */
export async function countNoShows(userIds: string[], now = new Date()): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const since = new Date(now.getTime() - NO_SHOW_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ userId: reservationsTable.userId, n: count() })
    .from(reservationsTable)
    .where(
      and(
        inArray(reservationsTable.userId, userIds),
        eq(reservationsTable.attendance, 'no_show'),
        gte(reservationsTable.startsAt, since),
      ),
    )
    .groupBy(reservationsTable.userId);
  return new Map(rows.map((row) => [row.userId, Number(row.n)]));
}

/**
 * Отметка посещения (B4, 04.12.2026): только активная запись и только после её начала; null — снять отметку.
 */
export async function setReservationAttendance(
  reservationId: string,
  attendance: Attendance | null,
  now = new Date(),
): Promise<{ reservationId: string; attendance: Attendance | null; attendanceAt: string | null }> {
  const reservation = await getReservationById(reservationId);
  if (!reservation) throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  if (reservation.status === 'cancelled') throw new BookingError('RESERVATION_ALREADY_CANCELLED', 'Reservation is cancelled');
  if (!reservation.startsAt || reservation.startsAt.getTime() > now.getTime()) {
    throw new BookingError('INVALID_TIME', 'Attendance can be marked only after the reservation starts');
  }
  const attendanceAt = attendance ? now : null;
  await db.update(reservationsTable).set({ attendance, attendanceAt }).where(eq(reservationsTable.id, reservationId));
  return { reservationId, attendance, attendanceAt: attendanceAt?.toISOString() ?? null };
}

export async function moveReservationToTable(
  reservationId: string,
  targetTableId: number,
): Promise<Reservation> {
  const reservation = await getReservationById(reservationId);

  if (!reservation) {
    throw new BookingError('RESERVATION_NOT_FOUND', 'Reservation not found');
  }
  if (reservation.status === 'cancelled') {
    throw new BookingError(
      'RESERVATION_ALREADY_CANCELLED',
      'Reservation is cancelled',
    );
  }
  if (!reservation.startsAt || !reservation.endsAt) {
    throw new BookingError('INVALID_TIME', 'Reservation has no time');
  }
  if (reservation.tableId === targetTableId) {
    return reservation;
  }

  const service = await loadService(db, reservation.serviceId);
  const mode = service ? resolveMode(service) : { mode: 'none' as const };
  if (!service || mode.mode !== 'table') {
    throw new BookingError(
      'TABLE_NOT_ALLOWED',
      'Only table bookings can be moved',
    );
  }

  const startsAt = reservation.startsAt;
  const endsAt = reservation.endsAt;
  const { openAt, closeAt } = getClubSessionBounds(toLocalDateParts(startsAt));
  const lockIds = [targetTableId, reservation.tableId ?? targetTableId].sort(
    (a, b) => a - b,
  );

  const updated = await db.transaction(async (tx) => {
    for (const id of new Set(lockIds)) {
      await lockKey(tx, LOCK_TABLE, id);
    }

    const [table] = await tx
      .select({ id: tablesTable.id, category: tablesTable.category })
      .from(tablesTable)
      .where(
        and(eq(tablesTable.id, targetTableId), eq(tablesTable.isActive, true)),
      )
      .limit(1);
    if (!table) {
      throw new BookingError('TABLE_NOT_FOUND', 'Table not found');
    }
    if (reservation.details?.kind === 'wh_player' && !gameFitsTable(reservation.details.game, table.category)) {
      throw new BookingError('INVALID_DETAILS', `Этот стол предназначен для категории «${TABLE_CATEGORY_LABEL[table.category]}»`);
    }
    if (table.category === 'small' && (await paintingBookedDuring(tx, startsAt, endsAt))) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Painting is booked at this time');
    }

    const bookings = (
      await getTableReservations(tx, [targetTableId], openAt, closeAt)
    ).filter((booking) => booking.id !== reservation.id);
    const blocks = await getTableBlocks([targetTableId], openAt, closeAt, tx);
    const check = checkTableSession({
      tableId: targetTableId,
      serviceId: reservation.serviceId,
      startsAt,
      endsAt,
      partySize: reservation.partySize ?? 1,
      seatsPerTable: mode.seatsPerTable,
      bookings,
      blocks,
    });

    if (!check.ok) {
      throw new BookingError(
        'SLOT_UNAVAILABLE',
        'The target table is not free for this game',
      );
    }

    const [row] = await tx
      .update(reservationsTable)
      .set({ tableId: targetTableId })
      .where(eq(reservationsTable.id, reservation.id))
      .returning();

    // доля стола меняется и у старых соседей, и у новых
    await refreshSessionPricing(tx, reservation);
    await refreshSessionPricing(tx, row!);
    return row!;
  });

  void (async () => {
    const [booker] = await loadUsersForReservations([reservation.id]);
    if (!booker) return;
    notifyUser(
      booker.user.telegramId,
      [
        `🔁 <b>Новый стол: ${serviceTitle(service)}</b>`,
        `🗓 ${formatClubDateTime(startsAt, endsAt)}`,
        'Администратор пересадил вас за другой стол.',
        'Время игры не изменилось. Подробности — в разделе «Мои записи».',
      ].join('\n'),
    );
  })().catch((error) => console.warn('[notify] move notification failed', error));

  return updated;
}

// ----------------------------------------------------------------------------
// Доска «Ищут соперника» (этап 2, 15.11.2026)
// ----------------------------------------------------------------------------

export type OpenGameView = SessionView & {
  serviceId: number;
  serviceTitle: string | null;
  disciplineId: number;
  date: string;
  hasTrainer: boolean;
  tableCategory?: string;
};

/**
 * Начатые игры за столом, где есть свободное место, на ближайшие `days` дней клуба — по тем же данным,
 * что выбор времени при записи (getServiceAvailability), поэтому присоединение работает так же.
 */
// доска «Ищут соперника» (этап 2, 15.11.2026): обход услуг × 7 дней — кэш на 30 с, чтобы главная не грузила базу
let openGamesCache: { at: number; data: OpenGameView[] } | null = null;
export async function listOpenGamesCached(): Promise<OpenGameView[]> {
  const now = Date.now();
  if (openGamesCache && now - openGamesCache.at < 30_000) return openGamesCache.data;
  const data = await listOpenGames(new Date(now));
  openGamesCache = { at: now, data };
  return data;
}

export async function listOpenGames(now = new Date(), days = 7): Promise<OpenGameView[]> {
  const services = await db
    .select({ id: servicesTable.id, title: servicesTable.title, disciplineId: servicesTable.disciplineId })
    .from(servicesTable)
    .where(eq(servicesTable.isActive, true));
  const out: OpenGameView[] = [];
  for (let i = 0; i < days; i++) {
    const date = formatLocalIso(new Date(now.getTime() + i * 24 * 60 * 60 * 1000)).slice(0, 10);
    for (const s of services) {
      const a = await getServiceAvailability(s.id, date);
      if (!a || !a.dateAllowed || a.service.mode !== 'table') continue;
      for (const session of a.sessions) {
        if (session.occupied < 1 || session.freeSeats < 1) continue;
        if (Date.parse(session.startsAt) <= now.getTime()) continue;
        out.push({ ...session, serviceId: s.id, serviceTitle: s.title, disciplineId: s.disciplineId, date, hasTrainer: a.service.hasTrainer });
      }
    }
  }
  return out.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

/** The reservation identifies the host, never just the reusable table/time. */
export async function resolveGameInvite(userId: string, id: string) {
  const [host] = await db.select({ r: reservationsTable, title: servicesTable.title, disciplineId: servicesTable.disciplineId })
    .from(reservationsTable).innerJoin(servicesTable,eq(servicesTable.id,reservationsTable.serviceId))
    .where(and(eq(reservationsTable.id,id),eq(servicesTable.isActive,true)));
  const r = host?.r;
  if (!host || !r?.startsAt || !r.tableId || r.details?.kind !== 'wh_player') return { status: 'unavailable' };
  const date = formatLocalIso(r.startsAt).slice(0,10);
  const target = r.details;
  if (r.status !== 'cancelled') {
    const [already] = await db.select({id:reservationsTable.id}).from(reservationsTable).where(and(
      eq(reservationsTable.serviceId,r.serviceId),eq(reservationsTable.startsAt,r.startsAt),
      eq(reservationsTable.tableId,r.tableId),eq(reservationsTable.userId,userId),
      inArray(reservationsTable.status,['pending','confirmed'])));
    if (already) return {status:'mine',reservationId:already.id};
    if (r.startsAt > new Date()) {
      const current = await getServiceAvailability(r.serviceId,date);
      const session = current?.sessions.find(s=>s.hostId===id && s.freeSeats>0);
      if (current?.dateAllowed && session) return {status:'open',game:{...session,serviceId:r.serviceId,
        disciplineId:host.disciplineId,serviceTitle:host.title,date,hasTrainer:current.service.hasTrainer}};
    }
  }
  const alternatives = (await listOpenGamesCached()).filter(g=>{
    const p = g.players[0];
    return g.hostId && g.hostId !== id && g.serviceId === r.serviceId && Date.parse(g.startsAt)>Date.now()
      && p?.game === (target.game ?? '40k') && p.points === target.points && p.mode === target.mode;
  }).slice(0,3);
  return {status:r.status==='cancelled'?'moved':r.startsAt<=new Date()?'past':'full',alternatives};
}
