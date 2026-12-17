import { describe as baseDescribe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';

const E2E = process.env.WARPHUB_E2E === '1' && !!process.env.POSTGRES_URI;
const describe = E2E ? baseDescribe : baseDescribe.skip;
const API = process.env.WARPHUB_E2E_API ?? 'http://127.0.0.1:4100';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '123456:TEST_TOKEN_FOR_LOCAL_RUN';

function initData(user: { id: number; first_name: string }) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAE' + user.id,
    user: JSON.stringify(user),
  });
  const check = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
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

describe('Warcry offline', () => {
  test('one-use pairing, scoped device keys, branching, replay, renewal and revocation', async () => {
    const id = 97281;
    const otherId = 97282;
    const user = async (id: number) =>
      (await api('POST', '/auth/telegram', undefined, { initData: initData({ id, first_name: 'Offline' }) })).json.token;
    const token = await user(id);
    const other = await user(otherId);
    sql('insert into roster_access(user_id) select id from users where telegram_id = 97281 on conflict do nothing');
    sql('delete from warcry_offline_versions where owner in (select id from users where telegram_id = 97281)');
    const pair = (jwt: string) => api('POST', '/roster/offline/pair', jwt, {});
    const redeem = (code: string) => api('POST', '/warcry-offline/redeem', undefined, { code });
    expect((await pair(other)).status).toBe(403);
    expect((await pair('')).status).toBe(401);
    const code = (await pair(token)).json.code;
    const results = await Promise.all([redeem(code), redeem(code)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    const a = results.find((r) => r.status === 200)!.json;
    const b = (await redeem((await pair(token)).json.code)).json;
    expect(a.pack.index.factions.length).toBe(a.pack.factions.length);
    expect(a.pack.factions.some((f: { id: string }) => f.id === 'skaven')).toBe(true);
    expect(a.expires - Date.now()).toBeGreaterThan(29 * 86400000);
    expect(a.expires - Date.now()).toBeLessThanOrEqual(30 * 86400000);
    expect((await api('GET', '/roster/access', a.token)).status).toBe(401);
    const catalog = (key: string, owner = a.owner, version?: string) =>
      fetch(API + '/warcry-offline/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ owner, version }),
      });
    expect((await catalog(a.token, crypto.randomUUID())).status).toBe(401);
    expect((await catalog(code)).status).toBe(401);
    const response = await catalog(a.token);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const version = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    const files = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(bytes)));
    for (const prefix of ['', 'aos/', 'kt/']) {
      const index = JSON.parse(files[prefix + 'index']);
      for (const f of prefix === 'kt/' ? index.teams : index.factions) expect(JSON.parse(files[prefix + f.id])).toBeTruthy();
    }
    for (const key of ['ru-SM', 'battlefield', 'dominatus', 'missions', 'glossary', 'aos/battlepack', 'kt/game', 'warcry/game'])
      expect(JSON.parse(files[key])).toBeTruthy();
    expect((await catalog(b.token, b.owner, version)).status).toBe(204);
    const change = (name: string, parent: string | null = null) => ({
      parent,
      roster: { id: 'local-1', name, system: 'warcry', factionId: 'skaven', dataVersion: null, createdAt: 1, updatedAt: 2, fighters: [] },
    });
    const send = (key: string, changes: unknown[], owner = a.owner) =>
      api('POST', '/warcry-offline/sync', key, { owner, changes, version: a.pack.index.source.commit });
    expect((await send(a.token, [], crypto.randomUUID())).status).toBe(401);
    const start = await send(a.token, [change('first')]);
    expect(start.status).toBe(200);
    const parent = start.json.items[0].version;
    await Promise.all([send(a.token, [change('A', parent)]), send(b.token, [change('B', parent)])]);
    const retried = await send(a.token, [change('A', parent)]);
    expect(retried.json.items.map((r: { roster: { name: string } }) => r.roster.name).sort()).toEqual(['A', 'B']);
    expect(retried.json.pack).toBeUndefined();
    expect((await api('GET', '/roster/offline/copies', other)).status).toBe(403);
    await api('POST', '/roster/offline/revoke', token, {});
    expect((await catalog(a.token)).status).toBe(401);
    expect((await send(a.token, [])).status).toBe(401);
    expect((await send(b.token, [])).status).toBe(401);
    const renewed = (await redeem((await pair(token)).json.code)).json;
    expect(renewed.items.length).toBe(2);
    sql('delete from roster_access where user_id in (select id from users where telegram_id=97281)');
    expect((await send(renewed.token, [])).status).toBe(403);
  });
});
