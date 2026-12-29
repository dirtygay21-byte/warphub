/**
 * Игра в записи на Warhammer (40K / AoS / Kill Team) — сквозная проверка: настоящий сервер + PostgreSQL (CI job «Backend e2e»).
 * Справочник отдаёт игры, фракции AoS и команды Kill Team; запись Kill Team — без очков; соперник присоединяется
 * только к той же игре, что у первого игрока; в списке сессий видна игра; ники видны только вошедшим;
 * в «Мои записи» — соперники за тем же столом (31.10.2026).
 */
import { beforeAll, describe as baseDescribe, expect, setSystemTime, test } from 'bun:test';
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
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json };
}
function sql(query: string): string {
  const r = Bun.spawnSync(['psql', process.env.POSTGRES_URI!, '-tAq', '-v', 'ON_ERROR_STOP=1', '-c', query]);
  if (r.exitCode !== 0) {
    console.error(`::error::psql: ${r.stderr.toString().replace(/\s+/g, ' ').slice(0, 400)}`);
    throw new Error(r.stderr.toString());
  }
  return r.stdout.toString().trim();
}

// ближайшее воскресенье не раньше чем через 2 дня; время клуба UTC+5
const day = (() => {
  const d = new Date(Date.now() + 2 * 86400_000);
  // Holiday closure is covered separately. Use the next available weekend here.
  while (/^2027-01-0[1-5]$/.test(new Date(d.getTime()+5*3600000).toISOString().slice(0,10)) || new Date(d.getTime() + 5 * 3600_000).getUTCDay() !== 0) d.setTime(d.getTime() + 86400_000);
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
})();
const local = (hh: string) => new Date(`${day}T${hh}:00+05:00`).toISOString();

const T: Record<string, string> = {};
let serviceId = 0;
let tableId = 0;
const book = (who: string, details: Record<string, unknown>) =>
  api('POST', '/reservations', T[who], { serviceId, tableId, startsAt: local('12:00'), partySize: 1, seatClubArmyOptions: [false], details });

beforeAll(async () => {
  if (!E2E) return;
  const existing = sql(`select id from services where slug = 'wh_game' and duration = 240 and seats_per_table = 2 limit 1`);
  if (existing) serviceId = Number(existing);
  else {
    const disc = sql(`select id from disciplines where slug = 'wh' limit 1`) || sql(`insert into disciplines (slug, title) values ('wh', 'E2E WH') returning id`);
    serviceId = Number(sql(`insert into services (discipline_id, slug, title, duration, seats_per_table) values (${disc}, 'wh_game', 'E2E игра', 240, 2) returning id`));
  }
  tableId = Number(sql(`insert into tables (name, category) values ('E2E стол игры', 'small') returning id`));
  for (const [name, id] of Object.entries({ host: 4301, wrong: 4302, right: 4303, admin: 777 })) {
    const r = await api('POST', '/auth/telegram', undefined, { initData: initData({ id, first_name: name, ...(name === 'host' ? { username: 'host_nick' } : {}) }) });
    if (r.status !== 200) console.error(`::error::login ${name} → ${r.status}: ${JSON.stringify(r.json).slice(0, 600)}`);
    T[name] = r.json.token;
  }
});

describe('игра в записи на Warhammer', () => {
  test('справочник: игры, фракции AoS из данных, команды Kill Team', async () => {
    const r = await api('GET', '/booking-options');
    expect(r.status).toBe(200);
    expect(r.json.games.map((g: { value: string }) => g.value)).toEqual(['40k', 'aos', 'kt', 'warcry']);
    expect(r.json.killTeams).toContain('Pathfinders');
    expect(Array.isArray(r.json.aosFactions)).toBe(true);
  });

  test('Kill Team без очков; соперник с другой игрой — отказ, с той же — присоединяется', async () => {
    const host = await book('host', { game: 'kt', army: 'Pathfinders', experienceLevel: 'player' });
    if (host.status !== 200) console.error(`::error::host → ${host.status}: ${JSON.stringify(host.json).slice(0, 600)}`);
    expect(host.status).toBe(200);
    expect(host.json.details.points).toBeNull();
    const wrong = await book('wrong', { game: '40k', army: 'Orks', points: 1000, experienceLevel: 'player' });
    expect(wrong.status).toBe(400);
    // стол категории Tactical Games: 40K здесь не принимается (решение 05.11.2026)
    expect(String(wrong.json.error)).toContain('Тактические игры');
    const right = await book('right', { game: 'kt', army: 'Kasrkin', experienceLevel: 'beginner' });
    if (right.status !== 200) console.error(`::error::join → ${right.status}: ${JSON.stringify(right.json).slice(0, 600)}`);
    expect(right.status).toBe(200);
    expect(right.json.joinedSession).toBe(true);
    // подтверждение автоматическое (17.11 / 20.11.2026): запись сразу подтверждена
    expect(host.json.status).toBe('confirmed');
    expect(right.json.status).toBe('confirmed');
  });

  test('админка «Все записи»: у каждой записи — её игра целиком (оба игрока, места, выбор) (13.11.2026)', async () => {
    const r = await api('GET', `/admin/reservations?tableId=${tableId}&limit=50&offset=0`, T.admin);
    if (r.status !== 200) console.error(`::error::admin list → ${r.status}: ${JSON.stringify(r.json).slice(0, 600)}`);
    expect(r.status).toBe(200);
    const items = (r.json as Array<{ id: string; status: string; game: { key: string; seats: number; occupied: number; players: Array<{ firstName: string; details: { army?: string } | null }> } | null }>).filter((x) => x.status !== 'cancelled');
    expect(items.length).toBe(2);
    const [a, b] = items;
    expect(a!.game?.key).toBe(b!.game?.key);
    expect(a!.game).toMatchObject({ seats: 2, occupied: 2 });
    expect(a!.game!.players.map((p) => p.firstName)).toEqual(['host', 'right']);
    expect(a!.game!.players.map((p) => p.details?.army)).toEqual(['Pathfinders', 'Kasrkin']);
    expect((await api('GET', `/admin/reservations?limit=5&offset=0`, T.host)).status).toBe(403);
    // категории: игра впереди и подтверждения ждёт — есть в pending, нет в past; count — по тем же фильтрам
    const cat = async (c: string) => (await api('GET', `/admin/reservations?tableId=${tableId}&categories=${c}&limit=50&offset=0`, T.admin)).json as Array<{ status: string }>;
    const pending = await cat('pending');
    const confirmed = await cat('confirmed');
    expect(pending.length + confirmed.length).toBe(2);
    expect((await cat('past')).length).toBe(0);
    expect((await cat('pending,confirmed')).length).toBe(2);
    expect([400, 422]).toContain((await api('GET', `/admin/reservations?categories=bogus&limit=5&offset=0`, T.admin)).status);
  });

  test('в сессиях стола видна игра игроков', async () => {
    const r = await api('GET', `/services/${serviceId}/availability?date=${day}`, T.host);
    expect(r.status).toBe(200);
    const s = JSON.stringify(r.json);
    expect(s).toContain('"game":"kt"');
    expect(s).toContain('Kill Team');
  });

  test('ник Telegram игрока: виден вошедшим, скрыт без входа', async () => {
    const withLogin = await api('GET', `/services/${serviceId}/availability?date=${day}`, T.right);
    expect(JSON.stringify(withLogin.json)).toContain('"username":"host_nick"');
    const anonymous = await api('GET', `/services/${serviceId}/availability?date=${day}`);
    expect(anonymous.status).toBe(200);
    expect(JSON.stringify(anonymous.json)).not.toContain('host_nick');
  });

  test('«Мои записи»: соперники за тем же столом с ником, армией и опытом', async () => {
    const mine = await api('GET', '/reservations/my', T.right);
    expect(mine.status).toBe(200);
    const game = mine.json.reservations.find((r: { tableId: number | null }) => r.tableId === tableId);
    expect(game).toBeDefined();
    expect(game.tablemates).toHaveLength(1);
    expect(game.tablemates[0]).toMatchObject({ firstName: 'host', username: 'host_nick', game: 'kt', army: 'Pathfinders', experienceLevel: 'player' });
    const hosts = await api('GET', '/reservations/my', T.host);
    const hostGame = hosts.json.reservations.find((r: { tableId: number | null }) => r.tableId === tableId);
    expect(hostGame.tablemates.map((p: { firstName: string }) => p.firstName)).toEqual(['right']);
  });

  // Остальные e2e создают глобальные закрытия и покраску на ближайшие выходные.
  const extensionDay = new Date(Date.parse(day) + 20 * 7 * 86400_000).toISOString().slice(0, 10);
  const extensionStart = new Date(`${extensionDay}T12:00:00+05:00`);
  const extensionTable = () => Number(sql("insert into tables (name, category) values ('E2E продление', 'wh') returning id"));
  const bookExtension = (who: string, table: number, startsAt: Date, extraHours = 0) =>
    api('POST', '/reservations', T[who], {
      serviceId, tableId: table, startsAt: startsAt.toISOString(), partySize: 1, extraHours,
      details: { game: '40k', army: 'Orks', points: 1000, experienceLevel: 'player' },
    });

  test('общее продление обновляет обе записи и делит дополнительный час пополам', async () => {
    const table = extensionTable();
    const host = await bookExtension('host', table, extensionStart);
    const other = await bookExtension('right', table, extensionStart);
    expect(host.status).toBe(200);
    expect(other.status).toBe(200);
    const path = `/reservations/${host.json.id}/extension`;
    expect((await api('GET', path, T.wrong)).status).toBe(404);
    const quote = await api('GET', path, T.host);
    expect(quote.status).toBe(200);
    expect(quote.json.maxHours).toBeGreaterThan(0);
    const request = { hours: 1, expectedEnd: quote.json.endsAt };
    const result = await api('POST', path, T.host, request);
    expect(result.status).toBe(200);
    expect(Date.parse(result.json.endsAt) - Date.parse(request.expectedEnd)).toBe(3600000);
    expect((await api('POST', path, T.host, request)).status).toBe(409);
    for (const [name, id] of [['host', host.json.id], ['right', other.json.id]]) {
      const owned = await api('GET', '/reservations/my', T[name!]);
      const updated = owned.json.reservations.find((r: { id: string }) => r.id === id);
      expect(Date.parse(updated.endsAt)).toBe(Date.parse(result.json.endsAt));
      const bill = await api('GET', `/reservations/${id}/bill`, T[name!]);
      expect(bill.status).toBe(200);
      expect(bill.json.lines).toContainEqual(expect.objectContaining({ title: 'Дополнительное время · 1 ч', amount: 125 }));
    }
  });

  test('при создании можно купить свободный час, соседняя бронь блокирует следующий', async () => {
    const table = extensionTable();
    const duration = Number(sql(`select coalesce(duration, 60) from services where id = ${serviceId}`));
    const nextStart = new Date(extensionStart.getTime() + (duration + 60) * 60000);
    expect((await bookExtension('wrong', table, nextStart)).status).toBe(200);
    expect((await bookExtension('host', table, extensionStart, 2)).status).toBe(409);
    const created = await bookExtension('host', table, extensionStart, 1);
    expect(created.status).toBe(200);
    expect(Date.parse(created.json.endsAt)).toBe(nextStart.getTime());
    const quote = await api('GET', `/reservations/${created.json.id}/extension`, T.host);
    expect(quote.json.maxHours).toBe(0);
    const bill = await api('GET', `/reservations/${created.json.id}/bill`, T.host);
    expect(bill.json.lines).toContainEqual(expect.objectContaining({ title: 'Дополнительное время · 1 ч', amount: 250 }));
  });
});

// An isolated future club day and the real booking service. Only the local process clock is moved.
describe('окончание брони', () => {
  const hour = 3600000;
  const start = Date.parse(day) + 32 * 7 * 86400000 + 7 * hour; // 12:00 Екатеринбург
  const at = (hours: number) => new Date(start + hours * hour);
  const end = at(4).toISOString();
  const newTable = () => Number(sql("insert into tables (name,category) values ('E2E ответ','wh') returning id"));
  const user = (tg: number) => sql('select id from users where telegram_id=' + tg);
  function add(table: number, userId: string, from = 0, to = 4, extra = 0, price = true) {
    const id = sql(`insert into reservations(user_id, service_id, table_id, party_size, starts_at, ends_at, extra_hours, status)
      values ('${userId}', ${serviceId}, ${table}, 1, '${at(from).toISOString()}', '${at(to).toISOString()}', ${extra}, 'confirmed') returning id`);
    if (price) sql(`insert into reservation_pricing(reservation_id,billing_mode,unit_price,base_amount,total_amount,paid_amount)
      values ('${id}','per_table',1000,1000,1000,100)`);
    return id;
  }
  const clock = async (ms: number, check: () => Promise<void>) => {
    setSystemTime(new Date(at(4).getTime() + ms));
    try { await check(); } finally { setSystemTime(); }
  };
  const submit = { hours: 1, expectedEnd: end };
  test('5 минут от фактического конца, затем история без начисления', async () => {
    const { getUserReservations, playerExtension, finishBooking } = await import('../src/modules/booking/service');
    const me = user(4301), id = add(newTable(), me);
    const item = async () => (await getUserReservations(me)).reservations.find((r) => r.id === id);
    await clock(-1, async () => {
      expect((await item())?.replyUntil).toBeUndefined();
      await expect(finishBooking(me, id, end)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
    });
    await clock(0, async () => {
      expect((await item())?.replyUntil).toBe(new Date(+at(4) + 300000).toISOString());
      expect((await playerExtension(me, id)).maxHours).toBe(1);
      await expect(playerExtension(me, id, { ...submit, hours: 2 })).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
    });
    await clock(299999, async () => { expect((await playerExtension(me, id)).maxHours).toBe(1); });
    await clock(300000, async () => {
      expect((await item())?.replyUntil).toBeUndefined();
      await expect(playerExtension(me, id, submit)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      expect(sql(`select total_amount from reservation_pricing where reservation_id='${id}'`)).toBe('1000');
    });
  });
  test('общий отказ не отменяет партию, чужой пользователь не может ответить', async () => {
    const { playerExtension, finishBooking } = await import('../src/modules/booking/service');
    const table = newTable(), me = user(4301), other = user(4303);
    const id = add(table, me), second = add(table, other);
    await clock(60000, async () => {
      await expect(finishBooking(other, id, end)).rejects.toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
      await finishBooking(me, id, end);
      await expect(playerExtension(other, second, submit)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      expect(sql(`select count(*) from reservations where table_id=${table} and status='confirmed' and extra_hours=0`)).toBe('2');
    });
  });
  test('одновременные запросы двух игроков и администратора меняют оба счёта ровно раз', async () => {
    const { playerExtension, extendReservation } = await import('../src/modules/booking/service');
    const table = newTable(), me = user(4301), other = user(4303);
    const id = add(table, me), second = add(table, other);
    await clock(90000, async () => {
      const results = await Promise.allSettled([
        playerExtension(me, id, submit), playerExtension(other, second, submit), extendReservation(id, at(5), end),
      ]);
      expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      await expect(extendReservation(id, at(6), end)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      expect(sql(`select count(*) from reservations r join reservation_pricing p on p.reservation_id=r.id
        where r.table_id=${table} and ends_at='${at(5).toISOString()}' and extra_hours=1 and total_amount=625 and paid_amount=100`)).toBe('2');
    });
  });
  test('поздняя бронь и отсутствие счёта блокируют также админку', async () => {
    const { playerExtension, extendReservation } = await import('../src/modules/booking/service');
    const table = newTable(), me = user(4301), id = add(table, me);
    await clock(1000, async () => {
      expect((await playerExtension(me, id)).maxHours).toBe(1);
      add(table, user(4302), 4.5, 8.5);
      await expect(playerExtension(me, id, submit)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      await expect(extendReservation(id, at(5), end)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      const missing = add(newTable(), me, 0, 4, 0, false);
      await expect(extendReservation(missing, at(5), end)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      expect(sql(`select count(*) from reservations where id in ('${id}','${missing}') and extra_hours=0`)).toBe('2');
    });
  });
  test('админка делит платный час до копейки и не меняет внесённые платежи', async () => {
    const { extendReservation } = await import('../src/modules/booking/service');
    const table = newTable(), id = add(table, user(4301));
    add(table, user(4302));
    add(table, user(4303));
    await clock(5000, async () => {
      await extendReservation(id, at(5), end);
      expect(sql(`select sum(round(((total_amount-base_amount)*100)::numeric))::int, sum(paid_amount)::int
        from reservations r join reservation_pricing p on p.reservation_id=r.id where table_id=${table}`)).toBe('25000|300');
    });
  });
  test('поздний резерв стола, неявка и закрытие клуба исключают платный час', async () => {
    const { playerExtension } = await import('../src/modules/booking/service');
    const me = user(4301), table = newTable(), id = add(table, me);
    const absent = add(newTable(), me);
    sql(`update reservations set attendance='no_show' where id='${absent}'`);
    await clock(1000, async () => {
      await expect(playerExtension(me, absent, submit)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      expect((await playerExtension(me, id)).maxHours).toBe(1);
      sql(`insert into table_holds(table_id,starts_at,ends_at,purpose,title,created_by_telegram_id)
        values (${table},'${at(4.5).toISOString()}','${at(6).toISOString()}','other','E2E hold',777)`);
      await expect(playerExtension(me, id, submit)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' });
      const late = add(newTable(), me, 11, 21.5);
      expect((await playerExtension(me, late)).maxHours).toBe(0);
    });
  });
  test('HTTP: только администратор продлевает общий стол, старое время отклоняется', async () => {
    const table = newTable(), me = user(4301), id = add(table, me), other = add(table, user(4303));
    const path = '/admin/reservations/' + id + '/extend';
    const payment = { expectedEnd: end, endsAt: at(5).toISOString() };
    expect((await api('PATCH', path, T.host, payment)).status).toBe(403);
    expect((await api('POST', '/reservations/' + id + '/finish', T.right, { expectedEnd: end })).status).toBe(404);
    expect((await api('POST', '/reservations/' + id + '/finish', T.host, { expectedEnd: end })).status).toBe(409);
    expect((await api('PATCH', path, T.admin, payment)).status).toBe(200);
    expect((await api('PATCH', path, T.admin, payment)).status).toBe(409);
    const bill = await api('GET', '/reservations/' + other + '/bill', T.right);
    expect(bill.status).toBe(200);
    expect(bill.json.lines).toContainEqual(expect.objectContaining({ title: 'Дополнительное время · 1 ч', amount: 125 }));
  });
  test('после заранее добавленного часа уведомление на новое окончание, дубли исключены', async () => {
    const { notifyBookingEnds } = await import('../src/modules/notifications/jobs');
    const { playerExtension } = await import('../src/modules/booking/service');
    const me = user(4301), id = add(newTable(), me, 0, 5, 1);
    const busy = newTable(), other = user(4302);
    add(busy, other, 0, 5, 1);
    add(busy, user(4303), 5, 9);
    const sent: string[] = [];
    const send: Parameters<typeof notifyBookingEnds>[0] = async (chat, text, kind, extra) => {
      sent.push(JSON.stringify({ chat, text, kind, buttons: extra?.buttons }));
      return { ok: true };
    };
    await clock(0, async () => {
      await notifyBookingEnds(send);
      expect(sent.some((s) => s.includes(id))).toBe(false);
    });
    sent.length = 0;
    await clock(hour, async () => {
      await Promise.all([notifyBookingEnds(send), notifyBookingEnds(send)]);
      const own = sent.filter((s) => s.includes(id));
      expect(own).toHaveLength(1);
      expect(own[0]).toContain('17:05');
      expect(own[0]).toContain('decision=finish');
      expect(own[0]).toContain('decision=extend');
      expect(sent.some((s) => s.includes('booking_end_closed') && s.includes('"buttons":[]'))).toBe(true);
      await playerExtension(me, id, { hours: 1, expectedEnd: at(5).toISOString() });
    });
    await clock(2 * hour, async () => {
      await notifyBookingEnds(send);
      expect(sent.filter((s) => s.includes(id))).toHaveLength(2);
    });
  });
});
