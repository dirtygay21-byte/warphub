/**
 * Игра на двух телефонах (T1) — сквозная проверка: настоящий сервер + PostgreSQL (CI job «Backend e2e»).
 * Создание, вход по коду, порядок журнала, конфликт отставшего телефона, места, доступ.
 */
import { beforeAll, describe as baseDescribe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';

const E2E = process.env.WARPHUB_E2E === '1' && !!process.env.POSTGRES_URI;
const describe = E2E ? baseDescribe : baseDescribe.skip;
const API = process.env.WARPHUB_E2E_API ?? 'http://127.0.0.1:4100';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '123456:TEST_TOKEN_FOR_LOCAL_RUN';

function initData(user: { id: number; first_name: string }) {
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
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
}

const ID = { anna: 5001, boris: 5002, third: 5003, noaccess: 5004 };
const T: Record<string, string> = {};
let game: { id: string; code: string } = { id: '', code: '' };
const ev = (seq: number, type: string, seat: string | null, extra: object = {}) => ({ id: `ev-${seq}-${Math.random()}`, seq, at: new Date().toISOString(), type, seat, ...extra });
const post = (who: string, expectedSeq: number, event: object) => api('POST', `/roster/games/${game.id}/events`, T[who], { expectedSeq, event });

beforeAll(async () => {
  if (!E2E) return;
  for (const [name, id] of Object.entries(ID)) {
    const r = await api('POST', '/auth/telegram', undefined, { initData: initData({ id, first_name: name }) });
    if (r.status !== 200) console.error(`::error::login ${name} → ${r.status}: ${JSON.stringify(r.json).slice(0, 400)}`);
    T[name] = r.json.token;
  }
  // доступ к Roster Builder — всем, кроме noaccess
  sql(`insert into roster_access (user_id) select id from users where telegram_id in (${ID.anna}, ${ID.boris}, ${ID.third}) on conflict do nothing`);
});

describe('online games (T1)', () => {
  test('without Roster Builder access — 403; not logged in — 401', async () => {
    expect((await api('POST', '/roster/games')).status).toBe(401);
    expect((await api('POST', '/roster/games', T.noaccess)).status).toBe(403);
  });

  test('create: creator is player 1 with a 5-character code', async () => {
    const r = await api('POST', '/roster/games', T.anna);
    if (r.status !== 200) console.error(`::error::create → ${r.status}: ${JSON.stringify(r.json).slice(0, 400)}`);
    expect(r.status).toBe(200);
    expect(r.json.seat).toBe('p1');
    expect(r.json.code).toMatch(/^[A-Z2-9]{5}$/);
    expect(r.json.players.p1.name).toBe('anna');
    expect(r.json.players.p2).toBeNull();
    game = r.json;
  });

  test('join by code (any case); re-join keeps the seat; a third player is refused', async () => {
    expect((await api('POST', '/roster/games/join', T.boris, { code: 'xxxxx' })).status).toBe(404);
    const j = await api('POST', '/roster/games/join', T.boris, { code: game.code.toLowerCase() });
    expect(j.status).toBe(200);
    expect(j.json.seat).toBe('p2');
    expect((await api('POST', '/roster/games/join', T.boris, { code: game.code })).json.seat).toBe('p2');
    expect((await api('POST', '/roster/games/join', T.anna, { code: game.code })).json.seat).toBe('p1');
    expect((await api('POST', '/roster/games/join', T.third, { code: game.code })).status).toBe(409);
  });

  test('journal: in order, own seat or shared; behind phone gets 409 with lastSeq; outsiders refused', async () => {
    expect((await post('anna', 0, ev(1, 'player-set', null))).status).toBe(400); // первое — создание игры
    expect((await post('anna', 0, ev(1, 'game-created', null))).json).toEqual({ lastSeq: 1 });
    expect((await post('boris', 1, ev(2, 'player-set', 'p2'))).json).toEqual({ lastSeq: 2 });
    const behind = await post('anna', 1, ev(2, 'player-set', 'p1'));
    expect(behind.status).toBe(409);
    expect(behind.json).toMatchObject({ code: 'CONFLICT', lastSeq: 2 });
    expect((await post('anna', 2, ev(3, 'player-set', 'p2'))).status).toBe(403); // чужое место
    expect((await post('anna', 2, ev(3, 'dispositions-revealed', null))).json).toEqual({ lastSeq: 3 });
    expect((await post('third', 3, ev(4, 'player-set', null))).status).toBe(403);
    expect((await api('GET', `/roster/games/${game.id}/events`, T.third)).status).toBe(403);
  });

  test('events after N; a roster code up to 32 KB fits, larger is refused', async () => {
    const all = await api('GET', `/roster/games/${game.id}/events?after=0`, T.boris);
    expect(all.status).toBe(200);
    expect(all.json.events.map((e: any) => e.seq)).toEqual([1, 2, 3]);
    expect(all.json.game).toMatchObject({ seat: 'p2', lastSeq: 3 });
    expect((await api('GET', `/roster/games/${game.id}/events?after=2`, T.anna)).json.events.map((e: any) => e.seq)).toEqual([3]);
    expect((await post('boris', 3, ev(4, 'player-set', 'p2', { roster: { code: 'W'.repeat(20_000) } }))).status).toBe(200);
    expect((await post('boris', 4, ev(5, 'player-set', 'p2', { roster: { code: 'W'.repeat(40_000) } }))).status).toBe(413);
  });

  test('my games list', async () => {
    const r = await api('GET', '/roster/games', T.boris);
    expect(r.status).toBe(200);
    expect(r.json.games.some((g: any) => g.id === game.id && g.seat === 'p2')).toBe(true);
  });
});

describe('Warcry · подготовка на двух устройствах', () => {
  test('поочерёдные составы, конфликт версий и восстановление журнала', async () => {
    const room = (await api('POST', '/roster/games', T.anna)).json;
    const path = '/roster/games/' + room.id + '/events';
    const send = (who: string, event: ReturnType<typeof ev>) =>
      api('POST', path, T[who], { expectedSeq: event.seq - 1, event });
    const roster = (color: string) => ({
      id: color, color, fighters: ['a'], groups: { a: 'dagger' },
      fighterData: { a: { name: 'Fighter', fighterId: 'f', factionId: 'skaven', abilities: [] } },
    });
    const plan = { deploymentId: 'first-blood', victoryId: 'treasure-hunters', attacker: 'p1', matchedPlay: true };
    const start = ev(1, 'game-created', null, { game: 'warcry', schema: 3, cooperative: true, seed: 'test', names: { p1: 'A', p2: 'B' } });
    expect((await send('anna', start)).status).toBe(200);
    expect((await api('POST', '/roster/games/join', T.boris, { code: room.code })).json.seat).toBe('p2');
    expect((await send('anna', ev(2, 'setup', null, { rosters: {} }))).status).toBe(400);
    expect((await send('boris', ev(2, 'warband-ready', 'p2', { roster: roster('blue') }))).status).toBe(403);
    const first = ev(2, 'warband-ready', 'p1', { plan, roster: roster('red') });
    expect((await send('anna', first)).status).toBe(200);
    expect((await send('anna', ev(3, 'initiative-roll', null))).status).toBe(400);
    expect((await send('anna', ev(3, 'warband-ready', 'p1', { roster: roster('blue') }))).status).toBe(403);
    expect((await send('boris', ev(3, 'warband-ready', 'p2', { roster: roster('red') }))).status).toBe(400);
    const second = ev(3, 'warband-ready', 'p2', { roster: roster('blue') });
    const replies = await Promise.all([send('boris', second), send('boris', second)]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await send('anna', ev(4, 'player-set', 'p1'))).status).toBe(400);
    expect((await send('anna', ev(4, 'score', 'p2', { points: 3 }))).status).toBe(403);
    expect((await send('anna', ev(4, 'score', null, { points: 3 }))).status).toBe(403);
    const roll = ev(4, 'initiative-roll', null, { manual: { winner: 'p2' } });
    expect((await send('boris', roll)).status).toBe(200);
    for (const token of [T.anna, T.boris]) {
      const session = await api('GET', path + '?after=0', token);
      expect(session.json.events).toEqual([start, first, second, roll]);
    }
    const combat = ev(5, 'phase-advanced', null, { first: 'p1' });
    expect((await send('anna', combat)).status).toBe(403);
    expect((await send('boris', combat)).status).toBe(200);
    expect((await send('boris', ev(6, 'activate', 'p2', { fighterId: 'a' }))).status).toBe(403);
    expect((await send('anna', ev(6, 'activate', 'p1', { fighterId: 'a' }))).status).toBe(200);
    expect((await send('anna', ev(7, 'score', 'p1', { points: 1 }))).status).toBe(200);
    expect((await send('anna', ev(8, 'pass', 'p1'))).status).toBe(403);
    expect((await send('boris', ev(8, 'activate', 'p2', { fighterId: 'a' }))).status).toBe(200);
  });

  test('одно свободное место нельзя занять одновременно с двух аккаунтов', async () => {
    const room = (await api('POST', '/roster/games', T.anna)).json;
    const replies = await Promise.all([T.boris, T.third].map(token =>
      api('POST', '/roster/games/join', token, { code: room.code })));
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  });
});
