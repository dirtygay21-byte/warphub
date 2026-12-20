import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { rosterDataDir } from './data';
import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { Elysia, status, t } from 'elysia';
import { db } from '../../db';
import { rosterShares } from '../../db/schema';

const params = t.Object({ id: t.String({ format: 'uuid' }) });
export const publicRosterShares = new Elysia().get('/shared-rosters/:id', async ({ params }) => {
  const [snapshot] = await db.select({ content: rosterShares.content, system: rosterShares.system, date: rosterShares.createdAt })
    .from(rosterShares).where(and(eq(rosterShares.id, params.id), gt(rosterShares.expiresAt, new Date())));
  const headers = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  return snapshot
    ? new Response(['WarpBuilder · ' + snapshot.system.toUpperCase(), snapshot.date.toISOString().slice(0, 10), '', snapshot.content].join('\n'), { headers })
    : new Response('Срок ссылки истёк или владелец отозвал доступ.', { status: 404, headers });
}, { params, detail: { hide: true } });

export const shareParams = params;
export const shareBody = t.Object({
  system: t.Union([t.Literal('40k'), t.Literal('aos'), t.Literal('kt'), t.Literal('warcry')]),
  content: t.String({ minLength: 1, maxLength: 50000 }),
  rosterCode: t.Optional(t.String({ minLength: 1, maxLength: 90000 })),
});

export async function activeShares(userId: string) {
  return db.select({ id: rosterShares.id, system: rosterShares.system, createdAt: rosterShares.createdAt, expiresAt: rosterShares.expiresAt })
    .from(rosterShares).where(and(eq(rosterShares.userId, userId), gt(rosterShares.expiresAt, new Date())))
    .orderBy(desc(rosterShares.createdAt));
}

export async function publishShare(userId: string, body: typeof shareBody.static) {
  const now = new Date();
  await db.delete(rosterShares).where(lte(rosterShares.expiresAt, now));
  // Capture the catalogue label once. This is metadata, not proof of legality.
  const file = path.join(rosterDataDir(), body.system === '40k' ? '' : body.system, 'index.json');
  let label = '';
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    label = [data.edition && 'Редакция ' + data.edition, (data.lastUpdate || data.generatedAt) &&
      'Данные каталога от ' + (data.lastUpdate || data.generatedAt).slice(0, 10)].filter(Boolean).join(' · ');
  } catch { /* Custom installations may not have a catalogue. */ }
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('shares'), hashtext(${userId}))`);
    const existing = await tx.select({ id: rosterShares.id }).from(rosterShares)
      .where(and(eq(rosterShares.userId, userId), gt(rosterShares.expiresAt, now))).limit(30);
    if (existing.length >= 30) return status(409, { error: 'Сначала отзовите одну из действующих ссылок' });
    const [snapshot] = await tx.insert(rosterShares).values({ system: body.system, userId, rosterCode: body.rosterCode,
      content: label ? label + '\n\n' + body.content : body.content, expiresAt: new Date(now.getTime() + 7 * 86400000) })
      .returning({ id: rosterShares.id, expiresAt: rosterShares.expiresAt });
    return snapshot;
  });
}

export async function revokeShare(userId: string, id: string) {
  await db.delete(rosterShares).where(and(eq(rosterShares.userId, userId), eq(rosterShares.id, id)));
  return { ok: true };
}

/** The public URL never returns the structured roster. */
export async function readSharedRoster(id: string) {
  const [row] = await db.select({system: rosterShares.system, code: rosterShares.rosterCode})
    .from(rosterShares).where(and(eq(rosterShares.id,id),gt(rosterShares.expiresAt,new Date())));
  return row ?? status(404,{error:'Срок ссылки истёк или доступ закрыт'});
}
