import { beforeAll, describe as baseDescribe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';

const E2E = process.env.WARPHUB_E2E === '1' && !!process.env.POSTGRES_URI;
const describe = E2E ? baseDescribe : baseDescribe.skip;
const API = process.env.WARPHUB_E2E_API ?? 'http://127.0.0.1:4100';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '123456:TEST_TOKEN_FOR_LOCAL_RUN';

function initData(user: { id: number; first_name: string; username?: string }) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAE' + user.id, user: JSON.stringify(user) });
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  params.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest()).update(check).digest('hex'));
  return params.toString();
}

async function api(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

function sql(query: string): string {
  const result = Bun.spawnSync(['psql', process.env.POSTGRES_URI!, '-tAq', '-v', 'ON_ERROR_STOP=1', '-c', query]);
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

const day = (() => {
  const date = new Date(Date.now() + 2 * 86_400_000);
  // Holiday closure is covered separately. Use the next available weekend here.
  while (/^2027-01-0[1-5]$/.test(new Date(date.getTime()+5*3600000).toISOString().slice(0,10)) || new Date(date.getTime() + 5 * 3_600_000).getUTCDay() !== 0) date.setTime(date.getTime() + 86_400_000);
  return new Date(date.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
})();
const local = (hh: string) => new Date(`${day}T${hh}:00+05:00`).toISOString();
const paintDetails = { faction: 'Orks', model: 'Boyz', paintSource: 'own', needsHelp: false };
const trainingDetails = { game: 'kt', army: 'Pathfinders', experienceLevel: 'player' };

const T: Record<string, string> = {};
const IDS = { admin: 777, player: 8801, other: 8802, raceTraining: 8803, rent40: 8804, rentKt: 8805, rentCustom: 8806, manualTraining: 8807, paintClub: 8808, split1: 8809, split2: 8810, rentGame: 8811, limit: 8812 };
let trainingServiceId = 0;
let gameServiceId = 0;
let paintingServiceId = 0;
let tableId = 0;
const reservation: Record<string, string> = {};

function insertReward(code: string, telegramId: number, type: 'fixed_discount' | 'percent_discount' | 'badge', value: number, expires = "now() + interval '7 days'") {
  return sql(`insert into minigame_rewards (user_id, game, week_key, tier_rank, score, reward_type, reward_value, label, code, expires_at)
    select id, 'runner', 'pricing-e2e-${code}', 1, 100, '${type}', ${value}, 'Награда ${code}', '${code}', ${expires} from users where telegram_id = ${telegramId} returning id`);
}

async function createPainting(hh: string, partySize: number, key: string) {
  const response = await api('POST', '/reservations', T.player, {
    serviceId: paintingServiceId,
    startsAt: local(hh),
    partySize,
    details: paintDetails,
  });
  expect(response.status).toBe(200);
  reservation[key] = response.json.id;
}

async function createTraining(hh: string, key: string) {
  const response = await api('POST', '/reservations', T.player, {
    serviceId: trainingServiceId,
    tableId,
    startsAt: local(hh),
    partySize: 1,
    seatClubArmyOptions: [false],
    details: trainingDetails,
  });
  expect(response.status).toBe(200);
  reservation[key] = response.json.id;
}

beforeAll(async () => {
  if (!E2E) return;
  for (const [name, id] of Object.entries(IDS)) {
    const response = await api('POST', '/auth/telegram', undefined, {
      initData: initData({ id, first_name: name, username: `pricing_${name}` }),
    });
    expect(response.status).toBe(200);
    T[name] = response.json.token;
  }
  const discipline = sql(`select id from disciplines where slug = 'wh' order by id limit 1`) || sql(`insert into disciplines (slug, title) values ('wh', 'E2E pricing') returning id`);
  trainingServiceId = Number(sql(`insert into services (discipline_id, slug, title, duration, seats_per_table, has_trainer)
    values (${discipline}, 'wh_group_training', 'E2E тренировка с ценой', 60, 2, true) returning id`));
  gameServiceId = Number(sql(`insert into services (discipline_id, slug, title, duration, seats_per_table)
    values (${discipline}, 'wh_game', 'E2E игра с ценой', 60, 2) returning id`));
  paintingServiceId = Number(sql(`insert into services (discipline_id, slug, title, duration, visitors_capacity, pool_capacity)
    values (${discipline}, 'wh_painting', 'E2E покраска с ценой', 120, 10, 10) returning id`));
  tableId = Number(sql(`insert into tables (name, category) values ('E2E стол цен', 'small') returning id`));

  expect((await api('PUT', `/admin/pricing/services/${gameServiceId}`, T.admin, {
    billingMode: 'per_table', unitPrice: 1000,
  })).status).toBe(200);
  expect((await api('PUT', `/admin/pricing/services/${trainingServiceId}`, T.admin, {
    billingMode: 'per_table', unitPrice: 1000, thirdGameDiscountPercent: 50,
  })).status).toBe(200);
  expect((await api('PUT', `/admin/pricing/services/${paintingServiceId}`, T.admin, {
    billingMode: 'per_guest', unitPrice: 100, ownMaterialsPrice: 100, clubMaterialsPrice: 1000,
  })).status).toBe(200);
});

describe('pricing: тарифы и создание записей', () => {
  test('только админ управляет тарифами; список содержит услуги', async () => {
    expect((await api('GET', '/admin/pricing/services', T.player)).status).toBe(403);
    const response = await api('GET', '/admin/pricing/services', T.admin);
    expect(response.status).toBe(200);
    expect(response.json.some((item: any) => item.id === trainingServiceId && item.thirdGameDiscountPercent === 50)).toBe(true);
    const services = await api('GET', '/services');
    expect(services.status).toBe(200);
    expect(services.json.some((item: any) => item.id === trainingServiceId)).toBe(true);
    const publicPrice = await api('GET', `/services/${trainingServiceId}/pricing`);
    expect(publicPrice.status).toBe(200);
    expect(publicPrice.json).toMatchObject({ serviceId: trainingServiceId, billingMode: 'per_table', unitPrice: 1000, armyRentalPricePer1000: 1000 });
  });

  test('pool: цена за гостя сохраняется в записи', async () => {
    await createPainting('16:00', 3, 'guest');
    const response = await api('GET', `/admin/reservations/${reservation.guest}/pricing`, T.admin);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ billingMode: 'per_guest', unitPrice: 100, baseAmount: 300, totalAmount: 300, paidAmount: 0, remainingAmount: 300, status: 'unpaid' });
  });

  test('смена тарифа: за пару и за стол; старый счёт не пересчитывается', async () => {
    expect((await api('PUT', `/admin/pricing/services/${paintingServiceId}`, T.admin, {
      billingMode: 'per_pair', unitPrice: 100, ownMaterialsPrice: 100, clubMaterialsPrice: 1000,
    })).status).toBe(200);
    await createPainting('18:00', 3, 'pair');
    const pair = await api('GET', `/admin/reservations/${reservation.pair}/pricing`, T.admin);
    expect(pair.json).toMatchObject({ billingMode: 'per_pair', baseAmount: 200, totalAmount: 200 });

    expect((await api('PUT', `/admin/pricing/services/${paintingServiceId}`, T.admin, {
      billingMode: 'per_table', unitPrice: 750, ownMaterialsPrice: 750, clubMaterialsPrice: 1000,
    })).status).toBe(200);
    await createPainting('20:00', 4, 'table');
    const table = await api('GET', `/admin/reservations/${reservation.table}/pricing`, T.admin);
    expect(table.json).toMatchObject({ billingMode: 'per_table', baseAmount: 750, totalAmount: 750 });
    const old = await api('GET', `/admin/reservations/${reservation.guest}/pricing`, T.admin);
    expect(old.json.totalAmount).toBe(300);
  });

  test('первые три групповые игры получают 50%, четвёртая — без скидки', async () => {
    await createTraining('12:00', 'training1');
    await createTraining('13:00', 'training2');
    await createTraining('14:00', 'training3');
    await createTraining('15:00', 'training4');
    const first = await api('GET', `/admin/reservations/${reservation.training1}/pricing`, T.admin);
    const second = await api('GET', `/admin/reservations/${reservation.training2}/pricing`, T.admin);
    const third = await api('GET', `/admin/reservations/${reservation.training3}/pricing`, T.admin);
    const fourth = await api('GET', `/admin/reservations/${reservation.training4}/pricing`, T.admin);
    for (const priced of [first, second, third]) {
      expect(priced.json.baseAmount).toBe(1000);
      expect(priced.json.totalAmount).toBe(500);
      expect(priced.json.discounts).toHaveLength(1);
      expect(priced.json.discounts[0]).toMatchObject({ kind: 'training', percent: 50 });
    }
    expect(third.json.trainingGamesUsed).toBe(3);
    expect(third.json.trainingGamesRemaining).toBe(0);
    expect(fourth.json.totalAmount).toBe(1000);
    expect(fourth.json.discounts).toHaveLength(0);
  });

  test('три одновременные групповые игры получают каждая свою скидку', async () => {
    const tableIds = [1, 2, 3].map((index) => Number(sql(`insert into tables (name, category) values ('E2E параллельная тренировка ${index}', 'wh') returning id`)));
    const responses = await Promise.all(tableIds.map((id) => api('POST', '/reservations', T.raceTraining, {
      serviceId: trainingServiceId,
      tableId: id,
      startsAt: local('12:00'),
      partySize: 1,
      seatClubArmyOptions: [false],
      details: { game: '40k', army: 'Orks', points: 1000, experienceLevel: 'player' },
    })));
    expect(responses.map((item) => item.status)).toEqual([200, 200, 200]);
    const pricing = await Promise.all(responses.map((item) => api('GET', `/admin/reservations/${item.json.id}/pricing`, T.admin)));
    expect(pricing.map((item) => item.json.totalAmount).sort((a, b) => a - b)).toEqual([500, 500, 500]);
    expect(pricing.flatMap((item) => item.json.discounts).filter((item) => item.kind === 'training')).toHaveLength(3);
  });

  test('обучающая игра: армия клуба всегда 1000 очков (14.11.2026), аренда входит в сумму до скидок', async () => {
    expect((await api('PUT', `/admin/pricing/services/${trainingServiceId}`, T.admin, {
      billingMode: 'per_table', unitPrice: 1000, thirdGameDiscountPercent: 0,
    })).status).toBe(200);
    const rentalTable = Number(sql(`insert into tables (name, category) values ('E2E аренда 1500', 'wh') returning id`));
    const created = await api('POST', '/reservations', T.rent40, {
      serviceId: trainingServiceId,
      tableId: rentalTable,
      startsAt: local('15:00'),
      partySize: 1,
      seatClubArmyOptions: [true],
      details: { game: '40k', army: 'Orks', points: 1500, experienceLevel: 'player' },
    });
    expect(created.status).toBe(200);
    reservation.rent40 = created.json.id;
    const priced = await api('GET', `/admin/reservations/${reservation.rent40}/pricing`, T.admin);
    expect(priced.json).toMatchObject({
      baseAmount: 1000,
      armyRentalPoints: 1000,
      armyRentalPricePer1000: 1000,
      armyRentalAmount: 1000,
      totalAmount: 2000,
    });
    const discounted = await api('POST', `/admin/reservations/${reservation.rent40}/discounts`, T.admin, {
      kind: 'membership', percent: 10, note: 'Членство с арендой',
    });
    expect(discounted.json.totalAmount).toBe(1800);
    // членство — одна скидка на запись
    const again = await api('POST', `/admin/reservations/${reservation.rent40}/discounts`, T.admin, {
      kind: 'membership', percent: 10, note: 'Членство ещё раз',
    });
    expect(again.status).toBe(409);
    expect(again.json.code).toBe('MEMBERSHIP_DISCOUNT_EXISTS');
  });

  test('Kill Team использует базовые 1000 очков аренды', async () => {
    const rentalTable = Number(sql(`insert into tables (name, category) values ('E2E аренда KT', 'small') returning id`));
    const created = await api('POST', '/reservations', T.rentKt, {
      serviceId: trainingServiceId,
      tableId: rentalTable,
      startsAt: local('15:00'),
      partySize: 1,
      seatClubArmyOptions: [true],
      details: { game: 'kt', army: 'Pathfinders', experienceLevel: 'player' },
    });
    expect(created.status).toBe(200);
    const priced = await api('GET', `/admin/reservations/${created.json.id}/pricing`, T.admin);
    expect(priced.json).toMatchObject({ baseAmount: 1000, armyRentalPoints: 1000, armyRentalAmount: 1000, totalAmount: 2000 });
  });

  test('редактируемый тариф аренды применяется к новым записям и не меняет старые', async () => {
    expect((await api('PUT', `/admin/pricing/services/${trainingServiceId}`, T.admin, {
      billingMode: 'per_table', unitPrice: 1000, thirdGameDiscountPercent: 0, armyRentalPricePer1000: 500,
    })).status).toBe(200);
    const publicPrice = await api('GET', `/services/${trainingServiceId}/pricing`);
    expect(publicPrice.json.armyRentalPricePer1000).toBe(500);

    const rentalTable = Number(sql(`insert into tables (name, category) values ('E2E аренда по тарифу 500', 'wh') returning id`));
    const created = await api('POST', '/reservations', T.rentCustom, {
      serviceId: trainingServiceId,
      tableId: rentalTable,
      startsAt: local('16:00'),
      partySize: 1,
      seatClubArmyOptions: [true],
      details: { game: '40k', army: 'Orks', points: 1500, experienceLevel: 'player' },
    });
    expect(created.status).toBe(200);
    const priced = await api('GET', `/admin/reservations/${created.json.id}/pricing`, T.admin);
    expect(priced.json).toMatchObject({ armyRentalPoints: 1000, armyRentalPricePer1000: 500, armyRentalAmount: 500, totalAmount: 1500 });
    const old = await api('GET', `/admin/reservations/${reservation.rent40}/pricing`, T.admin);
    expect(old.json.armyRentalPricePer1000).toBe(1000);
    expect(old.json.armyRentalAmount).toBe(1000);
    expect(old.json.totalAmount).toBe(1800);
  });

  test('обычная игра: армия клуба на выбранные игроком очки, по умолчанию — очки игры', async () => {
    const chosenTable = Number(sql(`insert into tables (name, category) values ('E2E аренда на выбор', 'wh') returning id`));
    const chosen = await api('POST', '/reservations', T.rentGame, {
      serviceId: gameServiceId,
      tableId: chosenTable,
      startsAt: local('17:00'),
      partySize: 1,
      seatClubArmyOptions: [true],
      details: { game: '40k', army: 'Orks', points: 2000, experienceLevel: 'player', clubArmyPoints: 1500 },
    });
    expect(chosen.status).toBe(200);
    expect(chosen.json.details.clubArmyPoints).toBe(1500);
    const priced = await api('GET', `/admin/reservations/${chosen.json.id}/pricing`, T.admin);
    expect(priced.json).toMatchObject({ baseAmount: 1000, armyRentalPoints: 1500, armyRentalAmount: 1500, totalAmount: 2500 });

    const defaultTable = Number(sql(`insert into tables (name, category) values ('E2E аренда по очкам игры', 'wh') returning id`));
    const byGame = await api('POST', '/reservations', T.rentGame, {
      serviceId: gameServiceId,
      tableId: defaultTable,
      startsAt: local('19:00'),
      partySize: 1,
      seatClubArmyOptions: [true],
      details: { game: '40k', army: 'Orks', points: 2000, experienceLevel: 'player' },
    });
    expect(byGame.status).toBe(200);
    const pricedByGame = await api('GET', `/admin/reservations/${byGame.json.id}/pricing`, T.admin);
    expect(pricedByGame.json).toMatchObject({ armyRentalPoints: 2000, armyRentalAmount: 2000 });

    const noArmyTable = Number(sql(`insert into tables (name, category) values ('E2E без армии клуба', 'wh') returning id`));
    const noArmy = await api('POST', '/reservations', T.rentGame, {
      serviceId: gameServiceId,
      tableId: noArmyTable,
      startsAt: local('21:00'),
      partySize: 1,
      seatClubArmyOptions: [false],
      details: { game: '40k', army: 'Orks', points: 2000, experienceLevel: 'player', clubArmyPoints: 1500 },
    });
    expect(noArmy.status).toBe(200);
    expect(noArmy.json.details.clubArmyPoints).toBeUndefined();
  });

  test('цена за стол делится между игроками; отмена возвращает полную цену; переплата не блокирует', async () => {
    const splitTable = Number(sql(`insert into tables (name, category) values ('E2E общий стол', 'wh') returning id`));
    const book = (token: string) => api('POST', '/reservations', token, {
      serviceId: gameServiceId,
      tableId: splitTable,
      startsAt: local('14:00'),
      partySize: 1,
      seatClubArmyOptions: [false],
      details: { game: '40k', army: 'Orks', points: 1000, experienceLevel: 'player' },
    });
    const first = await book(T.split1);
    expect(first.status).toBe(200);
    expect((await api('GET', `/admin/reservations/${first.json.id}/pricing`, T.admin)).json.totalAmount).toBe(1000);
    // первый игрок заплатил всю цену до прихода соперника
    expect((await api('POST', `/admin/reservations/${first.json.id}/payments`, T.admin, { amount: 1000, method: 'cash' })).status).toBe(200);

    const second = await book(T.split2);
    expect(second.status).toBe(200);
    const a = await api('GET', `/admin/reservations/${first.json.id}/pricing`, T.admin);
    const b = await api('GET', `/admin/reservations/${second.json.id}/pricing`, T.admin);
    expect(a.json).toMatchObject({ baseAmount: 500, totalAmount: 500, paidAmount: 1000, remainingAmount: 0, overpaidAmount: 500, status: 'paid' });
    expect(b.json).toMatchObject({ baseAmount: 500, totalAmount: 500, remainingAmount: 500 });

    const path = `/admin/reservations/${first.json.id}/charges/add`;
    const item = (await api('GET', '/admin/pricing/charge-catalog', T.admin)).json.find((c: any) => c.id === 'army:1000');
    const add = { manualIds: [], baseAmount: 500, paidAmount: 1000, totalAmount: 500 + item.unitPrice,
      lines: [{ catalogId: item.id, share: 1, unitPrice: item.unitPrice }] };
    expect((await api('POST', path, T.split1, add)).status).toBe(403);
    expect((await api('POST', path, T.admin, { ...add, totalAmount: 1 })).status).toBe(409);
    const results = await Promise.all([api('POST', path, T.admin, add), api('POST', path, T.admin, add)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await api('GET', `/admin/reservations/${second.json.id}/pricing`, T.admin)).json.totalAmount).toBe(500);
    expect((await api('DELETE', `/reservations/${second.json.id}/cancel`, T.split2)).status).toBe(200);
    const changed = await api('GET', `/admin/reservations/${first.json.id}/pricing`, T.admin);
    expect(changed.json.totalAmount).toBe(1000 + item.unitPrice);
    expect(changed.json.charges).toHaveLength(2);
    expect((await api('POST', `/admin/reservations/${first.json.id}/charges/reset`, T.admin, {})).status).toBe(200);
    const alone = await api('GET', `/admin/reservations/${first.json.id}/pricing`, T.admin);
    expect(alone.json).toMatchObject({ baseAmount: 1000, totalAmount: 1000, overpaidAmount: 0, status: 'paid' });

    // начавшуюся запись игрок отменить не может (04.12.2026)
    sql(`update reservations set starts_at = now() - interval '10 minutes', ends_at = now() + interval '50 minutes' where id = '${first.json.id}'`);
    const late = await api('DELETE', `/reservations/${first.json.id}/cancel`, T.split1);
    expect(late.status).toBe(400);
    expect(sql(`select status from reservations where id = '${first.json.id}'`)).not.toBe('cancelled');
  });

  test('лимит будущих записей игрока (04.12.2026; в CI BOOKING_MAX_FUTURE=10)', async () => {
    if (!E2E) return;
    const max = Number(process.env.BOOKING_MAX_FUTURE) || 5;
    sql(`insert into reservations (user_id, service_id, party_size, starts_at, ends_at, status)
      select u.id, ${paintingServiceId}, 1, now() + (g || ' days')::interval, now() + (g || ' days')::interval + interval '2 hours', 'confirmed'
      from users u, generate_series(30, ${29 + max}) g where u.telegram_id = ${IDS.limit}`);
    const blocked = await api('POST', '/reservations', T.limit, { serviceId: paintingServiceId, startsAt: local('16:00'), partySize: 1, details: paintDetails });
    expect(blocked.status).toBe(409);
    expect(String(blocked.json.error)).toContain('Too many upcoming bookings');
    // админа лимит не касается
    sql(`insert into reservations (user_id, service_id, party_size, starts_at, ends_at, status)
      select u.id, ${paintingServiceId}, 1, now() + (g || ' days')::interval, now() + (g || ' days')::interval + interval '2 hours', 'confirmed'
      from users u, generate_series(30, ${29 + max}) g where u.telegram_id = ${IDS.admin}`);
    const admin = await api('POST', '/reservations', T.admin, { serviceId: paintingServiceId, startsAt: local('16:00'), partySize: 1, details: paintDetails });
    expect(admin.status).toBe(200);
  });
});

describe('pricing: скидки, награды и оплата', () => {
  test('членство и код применяются последовательно; код одноразовый', async () => {
    const membership = await api('POST', `/admin/reservations/${reservation.training3}/discounts`, T.admin, {
      kind: 'membership', percent: 10, note: 'Членство в клубе',
    });
    expect(membership.status).toBe(200);
    expect(membership.json.totalAmount).toBe(450);

    insertReward('WH-PRZA50', IDS.player, 'fixed_discount', 50);
    const reward = await api('POST', `/admin/reservations/${reservation.training3}/reward`, T.admin, { code: 'prza50' });
    expect(reward.status).toBe(200);
    expect(reward.json.totalAmount).toBe(400);
    expect(reward.json.discounts.some((item: any) => item.kind === 'reward' && item.amount === 50)).toBe(true);
    expect(sql(`select used_at is not null from minigame_rewards where code = 'WH-PRZA50'`)).toBe('t');
    expect((await api('POST', `/admin/reservations/${reservation.training3}/reward`, T.admin, { code: 'WH-PRZA50' })).status).toBe(409);
  });

  test('чужой, истёкший и неденежный код не применяется', async () => {
    insertReward('WH-OTHR50', IDS.other, 'fixed_discount', 50);
    const foreign = await api('POST', `/admin/reservations/${reservation.training3}/reward`, T.admin, { code: 'WH-OTHR50' });
    expect(foreign.status).toBe(404);
    expect(foreign.json.code).toBe('REWARD_NOT_FOUND');

    insertReward('WH-OLDX50', IDS.player, 'fixed_discount', 50, "now() - interval '1 minute'");
    const expired = await api('POST', `/admin/reservations/${reservation.training3}/reward`, T.admin, { code: 'WH-OLDX50' });
    expect(expired.status).toBe(400);
    expect(expired.json.code).toBe('REWARD_EXPIRED');

    insertReward('WH-BADGE5', IDS.player, 'badge', 1);
    const badge = await api('POST', `/admin/reservations/${reservation.training3}/reward`, T.admin, { code: 'WH-BADGE5' });
    expect(badge.status).toBe(400);
    expect(badge.json.code).toBe('REWARD_TYPE');
  });

  test('ручные оплаты дают остаток; переплата и скидка ниже оплаченного запрещены', async () => {
    const first = await api('POST', `/admin/reservations/${reservation.training3}/payments`, T.admin, {
      amount: 150, method: 'cash', note: 'Аванс',
    });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ paidAmount: 150, remainingAmount: 250, status: 'partial' });
    const second = await api('POST', `/admin/reservations/${reservation.training3}/payments`, T.admin, {
      amount: 250, method: 'transfer',
    });
    expect(second.status).toBe(200);
    expect(second.json).toMatchObject({ paidAmount: 400, remainingAmount: 0, status: 'paid' });
    expect(second.json.payments).toHaveLength(2);

    const exceeded = await api('POST', `/admin/reservations/${reservation.training3}/payments`, T.admin, { amount: 1, method: 'cash' });
    expect(exceeded.status).toBe(409);
    expect(exceeded.json.code).toBe('PAYMENT_EXCEEDED');
    const discount = await api('POST', `/admin/reservations/${reservation.training3}/discounts`, T.admin, {
      kind: 'manual', percent: 10, note: 'Поздняя скидка',
    });
    expect(discount.status).toBe(409);
    expect(discount.json.code).toBe('DISCOUNT_BELOW_PAID');
  });

  test('две одновременные оплаты не превышают остаток', async () => {
    const responses = await Promise.all([
      api('POST', `/admin/reservations/${reservation.guest}/payments`, T.admin, { amount: 200, method: 'card' }),
      api('POST', `/admin/reservations/${reservation.guest}/payments`, T.admin, { amount: 200, method: 'cash' }),
    ]);
    expect(responses.map((item) => item.status).sort()).toEqual([200, 409]);
    const current = await api('GET', `/admin/reservations/${reservation.guest}/pricing`, T.admin);
    expect(current.json.paidAmount).toBe(200);
    expect(current.json.remainingAmount).toBe(100);
    expect(current.json.payments).toHaveLength(1);
  });

  test('один код нельзя одновременно применить к двум записям', async () => {
    await createPainting('22:00', 2, 'race1');
    await createPainting('22:00', 2, 'race2');
    expect(reservation.race1).not.toBe(reservation.race2);
    const rewardId = insertReward('WH-RACE10', IDS.player, 'percent_discount', 10);
    const responses = await Promise.all([
      api('POST', `/admin/reservations/${reservation.race1}/reward`, T.admin, { code: 'WH-RACE10' }),
      api('POST', `/admin/reservations/${reservation.race2}/reward`, T.admin, { code: 'WH-RACE10' }),
    ]);
    expect(responses.map((item) => item.status).sort()).toEqual([200, 409]);
    expect(Number(sql(`select count(*) from reservation_discounts where reward_id = '${rewardId}'`))).toBe(1);
    expect(Number(sql(`select count(*) from minigame_rewards where id = '${rewardId}' and used_at is not null`))).toBe(1);
  });

  test('кнопка обучающих игр: 50%, общий лимит три и освобождение после удаления', async () => {
    const ids: string[] = [];
    for (const [index, hh] of ['12:00', '13:00', '14:00', '15:00'].entries()) {
      const gameTable = Number(sql(`insert into tables (name, category) values ('E2E обучающая игра ${index + 1}', 'wh') returning id`));
      const created = await api('POST', '/reservations', T.manualTraining, {
        serviceId: gameServiceId,
        tableId: gameTable,
        startsAt: local(hh),
        partySize: 1,
        seatClubArmyOptions: [false],
        details: { game: '40k', army: 'Orks', points: 1000, experienceLevel: 'player' },
      });
      expect(created.status).toBe(200);
      ids.push(created.json.id);
    }
    const [first, second, third, fourth] = ids;
    const applied = await api('POST', `/admin/reservations/${first}/training-game`, T.admin);
    expect(applied.status).toBe(200);
    expect(applied.json).toMatchObject({ totalAmount: 500, trainingGamesUsed: 1, trainingGamesRemaining: 2 });
    const duplicate = await api('POST', `/admin/reservations/${first}/training-game`, T.admin);
    expect(duplicate.status).toBe(409);
    expect(duplicate.json.code).toBe('TRAINING_DISCOUNT_EXISTS');
    expect((await api('POST', `/admin/reservations/${second}/training-game`, T.admin)).status).toBe(200);
    expect((await api('POST', `/admin/reservations/${third}/training-game`, T.admin)).status).toBe(200);
    const limited = await api('POST', `/admin/reservations/${fourth}/training-game`, T.admin);
    expect(limited.status).toBe(409);
    expect(limited.json.code).toBe('TRAINING_LIMIT_REACHED');

    const firstPricing = await api('GET', `/admin/reservations/${first}/pricing`, T.admin);
    const trainingDiscount = firstPricing.json.discounts.find((item: any) => item.kind === 'training');
    const removed = await api('DELETE', `/admin/reservations/discounts/${trainingDiscount.id}`, T.admin);
    expect(removed.status).toBe(200);
    expect(removed.json.totalAmount).toBe(1000);
    expect(removed.json.trainingGamesRemaining).toBe(1);
    const reopened = await api('POST', `/admin/reservations/${fourth}/training-game`, T.admin);
    expect(reopened.status).toBe(200);
    expect(reopened.json.totalAmount).toBe(500);
    expect(reopened.json.trainingGamesRemaining).toBe(0);
  });

  test('ручная скидка удаляется с пересчётом; автоматическая и награда защищены', async () => {
    const added = await api('POST', `/admin/reservations/${reservation.table}/discounts`, T.admin, {
      kind: 'manual', amount: 50, note: 'Проверка удаления',
    });
    expect(added.status).toBe(200);
    expect(added.json.totalAmount).toBe(700);
    const manual = added.json.discounts.find((item: any) => item.kind === 'manual');
    const removed = await api('DELETE', `/admin/reservations/discounts/${manual.id}`, T.admin);
    expect(removed.status).toBe(200);
    expect(removed.json.totalAmount).toBe(750);

    const third = await api('GET', `/admin/reservations/${reservation.training3}/pricing`, T.admin);
    const training = third.json.discounts.find((item: any) => item.kind === 'training');
    const reward = third.json.discounts.find((item: any) => item.kind === 'reward');
    const removedTraining = await api('DELETE', `/admin/reservations/discounts/${training.id}`, T.admin);
    expect(removedTraining.status).toBe(200);
    expect(removedTraining.json.totalAmount).toBe(850);
    expect((await api('DELETE', `/admin/reservations/discounts/${reward.id}`, T.admin)).status).toBe(409);
  });

  test('краски клуба: вариант и цена сохраняются в счёте', async () => {
    expect((await api('PUT', `/admin/pricing/services/${paintingServiceId}`, T.admin, {
      billingMode: 'per_guest', unitPrice: 500, ownMaterialsPrice: 500, clubMaterialsPrice: 1000,
    })).status).toBe(200);
    const created = await api('POST', '/reservations', T.paintClub, {
      serviceId: paintingServiceId,
      startsAt: local('17:00'),
      partySize: 2,
      details: { ...paintDetails, paintSource: 'club' },
    });
    expect(created.status).toBe(200);
    const priced = await api('GET', `/admin/reservations/${created.json.id}/pricing`, T.admin);
    expect(priced.json).toMatchObject({
      billingMode: 'per_guest',
      priceVariant: 'club_materials',
      unitPrice: 1000,
      baseAmount: 2000,
      totalAmount: 2000,
    });
    const old = await api('GET', `/admin/reservations/${reservation.guest}/pricing`, T.admin);
    expect(old.json.priceVariant).toBe('own_materials');
    expect(old.json.unitPrice).toBe(100);
    expect(old.json.totalAmount).toBe(300);
  });

  test('позиции счёта (20.11.2026): тренировка + стол пополам; администратор меняет услугу и долю; сброс возвращает расчёт', async () => {
    const priced = await api('GET', `/admin/reservations/${reservation.training4}/pricing`, T.admin);
    expect(priced.json.charges.map((c: any) => [c.kind, c.share, c.amount])).toEqual([['service', 0.5, 500], ['table', 0.5, 500]]);
    expect(priced.json.chargesEdited).toBe(false);
    const catalog = await api('GET', '/admin/pricing/charge-catalog', T.admin);
    expect(catalog.status).toBe(200);
    expect(catalog.json[0]).toMatchObject({ id: 'table', title: 'Аренда стола' });
    expect((await api('GET', '/admin/pricing/charge-catalog', T.player)).status).toBe(403);
    const painting = catalog.json.find((c: any) => c.id === `svc:${paintingServiceId}:club`);
    expect(painting).toBeTruthy();
    const edited = await api('PUT', `/admin/reservations/${reservation.training4}/charges`, T.admin, {
      lines: [{ catalogId: 'table', share: 1 }, { catalogId: painting.id, share: 1 }],
    });
    expect(edited.status).toBe(200);
    expect(edited.json).toMatchObject({ chargesEdited: true, baseAmount: 1000 + painting.unitPrice, totalAmount: 1000 + painting.unitPrice });
    // пересчёт при открытии счёта ручные позиции не трогает
    expect((await api('GET', `/admin/reservations/${reservation.training4}/pricing`, T.admin)).json.baseAmount).toBe(1000 + painting.unitPrice);
    expect((await api('PUT', `/admin/reservations/${reservation.training4}/charges`, T.admin, { lines: [{ catalogId: 'nope', share: 1 }] })).status).toBe(400);
    const reset = await api('POST', `/admin/reservations/${reservation.training4}/charges/reset`, T.admin);
    expect(reset.json).toMatchObject({ chargesEdited: false, baseAmount: 1000 });
  });

  test('счёт игрока (21.11.2026): только свой; обучающая игра применяется сразу, «член клуба» — просьба администратору', async () => {
    expect((await api('GET', `/reservations/${reservation.rent40}/bill`, T.other)).status).toBe(404);
    const bill = await api('GET', `/reservations/${reservation.rent40}/bill`, T.rent40);
    expect(bill.status).toBe(200);
    expect(bill.json.cancelled).toBe(false);
    expect(bill.json.lines.length).toBeGreaterThan(0);
    expect(bill.json.army).toMatchObject({ points: 1000, amount: 1000 });
    expect(bill.json.offers.training).toMatchObject({ eligible: true, applied: false, remaining: 3, limit: 3 });
    const applied = await api('POST', `/reservations/${reservation.rent40}/bill/training`, T.rent40);
    expect(applied.status).toBe(200);
    expect(applied.json.discounts.some((d: any) => d.kind === 'training')).toBe(true);
    expect(applied.json.totalAmount).toBeLessThan(bill.json.totalAmount);
    expect((await api('POST', `/reservations/${reservation.rent40}/bill/training`, T.rent40)).status).toBe(409);
    expect((await api('POST', `/reservations/${reservation.rent40}/bill/reward`, T.rent40, { code: 'NOPE-0000' })).status).toBe(404);

    const asked = await api('POST', `/reservations/${reservation.training4}/bill/membership`, T.player);
    expect(asked.status).toBe(200);
    expect(asked.json.offers.membership).toMatchObject({ requested: true, applied: false, percent: 10 });
    expect(asked.json.discounts.some((d: any) => d.kind === 'membership')).toBe(false);
    const admin = await api('GET', `/admin/reservations/${reservation.training4}/pricing`, T.admin);
    expect(admin.json.membershipRequestedAt).toBeTruthy();
  });
});
