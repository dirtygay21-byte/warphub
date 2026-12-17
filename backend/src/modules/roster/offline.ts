import { builderCatalog } from './catalog';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Elysia, status, t } from 'elysia';
import { db } from '../../db';
import { offlineKeys as keys, offlineVersions as revisions } from '../../db/schema';
import { authMiddleware } from '../../plugins/auth-middleware';
import { findUserById } from '../users/service';
import { hasRosterAccess, readRosterData } from './service';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const validUntil = () => new Date(Date.now() + 30 * 86400000);
const dataId = t.String({ pattern: '^[a-z0-9][a-z0-9-]{0,59}$' });
const id = t.String({ pattern: '^[A-Za-z0-9_-]{1,100}$' });
const roster = t.Object(
  {
    system: t.Literal('warcry'),
    id,
    factionId: dataId,
    name: t.String({ maxLength: 80 }),
    createdAt: t.Number(),
    updatedAt: t.Number(),
    dataVersion: t.Nullable(t.String({ maxLength: 80 })),
    fighters: t.Array(
      t.Object(
        {
          uid: id,
          factionId: dataId,
          fighterId: dataId,
          name: t.String({ maxLength: 40 }),
          group: t.Nullable(t.UnionEnum(['dagger', 'shield', 'hammer'])),
          role: t.UnionEnum(['warband', 'ally', 'thrall', 'monster']),
        },
        { additionalProperties: false },
      ),
      { maxItems: 30 },
    ),
  },
  { additionalProperties: false },
);
const change = t.Object({ parent: t.Nullable(t.String({ pattern: '^[a-f0-9]{64}$' })), roster });
const denied = () => status(403, { error: 'Проверьте доступ через Telegram' });
const invalid = () => status(401, { error: 'Запросите новый код в Telegram' });

// One complete snapshot. A missing file must never replace the working copy.
function loadData(key: string) {
  const file = readRosterData(key, 'warcry');
  if (!file) throw new Error('Incomplete Warcry package');
  return JSON.parse(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(file.body))));
}
function rulePack() {
  const index = loadData('index');
  const factions = index.factions.map(({ id }: { id: string }) => loadData(id));
  return { index, factions };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function heads(tx: Tx, owner: string) {
  const child = alias(revisions, 'child');
  const rows = await tx
    .select()
    .from(revisions)
    .where(
      and(
        eq(revisions.owner, owner),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(child)
            .where(and(eq(child.owner, owner), eq(child.parent, revisions.version))),
        ),
      ),
    );
  return rows.map(({ version, payload }) => ({ version, roster: JSON.parse(payload) }));
}

// A hash of a version and its parent makes retries idempotent. Two edits
// sharing a parent produce two visible heads even when device clocks disagree.
async function apply(tx: Tx, owner: string, changes: (typeof change.static)[]) {
  // Keep one transaction per account in flight. Transactions for other
  // accounts can still progress while both devices edit the same roster.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${owner}))`);
  for (const { parent, roster: r } of changes) {
    if (parent) {
      const [base] = await tx
        .select({ id: revisions.rosterId })
        .from(revisions)
        .where(and(eq(revisions.owner, owner), eq(revisions.version, parent)));
      if (base?.id !== r.id) throw new Error('Unknown Warcry revision');
    }
    const payload = JSON.stringify({
      system: r.system,
      id: r.id,
      factionId: r.factionId,
      name: r.name,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      dataVersion: r.dataVersion,
      fighters: r.fighters.map(({ uid, factionId, fighterId, name, group, role }) => ({ uid, factionId, fighterId, name, group, role })),
    });
    const version = digest(JSON.stringify([owner, parent, payload]));
    await tx.insert(revisions).values({ owner, version, parent, rosterId: r.id, payload }).onConflictDoNothing();
  }
  return heads(tx, owner);
}

// The access helpers use the shared pool. Check before taking a transaction
// connection, then atomically recheck the credential inside the transaction.
async function authorized(hash: string, pairing: boolean, owner?: string) {
  const [key] = await db
    .select()
    .from(keys)
    .where(and(eq(keys.hash, hash), eq(keys.pairing, pairing), gt(keys.expires, new Date())));
  if (!key || (owner && key.owner !== owner)) return null;
  const user = await findUserById(key.owner);
  if (user && (await hasRosterAccess(user))) return user;
  await db.delete(keys).where(eq(keys.hash, hash));
  return false;
}

export const offlineModule = new Elysia({ name: 'warcry-offline' })
  .onBeforeHandle(({ set }) => {
    set.headers['cache-control'] = 'private, no-store';
  })
  .post(
    '/warcry-offline/redeem',
    async ({ body }) => {
      const user = await authorized(digest(body.code), true);
      if (!user) return user === false ? denied() : invalid();
      return db.transaction(async (tx) => {
        const [key] = await tx
          .delete(keys)
          .where(and(eq(keys.hash, digest(body.code)), eq(keys.pairing, true), gt(keys.expires, new Date())))
          .returning();
        if (!key) return invalid();
        const token = randomBytes(32).toString('hex');
        const expires = validUntil();
        await tx.insert(keys).values({ owner: user.id, hash: digest(token), pairing: false, expires });
        return { token, owner: user.id, expires: +expires, pack: rulePack(), items: await heads(tx, user.id) };
      });
    },
    { body: t.Object({ code: t.String({ pattern: '^[a-f0-9]{32}$' }) }) },
  )
  .post(
    '/warcry-offline/sync',
    async ({ body, headers }) => {
      const token = headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (!token) return invalid();
      const user = await authorized(digest(token), false, body.owner);
      if (!user) return user === false ? denied() : invalid();
      return db.transaction(async (tx) => {
        const expires = validUntil();
        const [key] = await tx
          .update(keys)
          .set({ expires })
          .where(and(eq(keys.hash, digest(token)), eq(keys.owner, body.owner), eq(keys.pairing, false), gt(keys.expires, new Date())))
          .returning();
        if (!key) return invalid();
        const pack = body.version === loadData('index').source.commit ? undefined : rulePack();
        return { owner: key.owner, expires: +expires, pack, items: await apply(tx, key.owner, body.changes) };
      });
    },
    {
      body: t.Object({
        owner: t.String({ format: 'uuid' }),
        version: t.String({ maxLength: 80 }),
        changes: t.Array(change, { maxItems: 100 }),
      }),
    },
  )
  .post(
    '/warcry-offline/catalog',
    async ({ body, headers }) => {
      const token = headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (!token) return invalid();
      const user = await authorized(digest(token), false, body.owner);
      if (!user) return user === false ? denied() : invalid();
      const catalog = await builderCatalog();
      const responseHeaders = { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/gzip' };
      if (catalog.version === body.version) return new Response(null, { status: 204, headers: responseHeaders });
      return new Response(new Uint8Array(catalog.bytes), { headers: responseHeaders });
    },
    { body: t.Object({ owner: t.String({ format: 'uuid' }), version: t.Optional(t.String({ pattern: '^[a-f0-9]{64}$' })) }) },
  )
  .use(authMiddleware)
  .post(
    '/roster/offline/pair',
    async ({ user, body }) => {
      if (!(await hasRosterAccess(user))) return denied();
      const code = randomBytes(16).toString('hex');
      await db.transaction(async (tx) => {
        await tx.delete(keys).where(or(lt(keys.expires, new Date()), and(eq(keys.owner, user.id), eq(keys.pairing, true))));
        if (body.roster) await apply(tx, user.id, [{ roster: body.roster, parent: null }]);
        await tx.insert(keys).values({ hash: digest(code), owner: user.id, pairing: true, expires: new Date(Date.now() + 600000) });
      });
      return { code };
    },
    { body: t.Object({ roster: t.Optional(roster) }) },
  )
  .get('/roster/offline/copies', async ({ user }) => {
    if (!(await hasRosterAccess(user))) return denied();
    return db.transaction((tx) => heads(tx, user.id));
  })
  .post('/roster/offline/revoke', async ({ user }) => {
    await db.delete(keys).where(eq(keys.owner, user.id));
    return { ok: true };
  });
