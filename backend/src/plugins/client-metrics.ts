import { Elysia, t } from 'elysia';

// Only aggregated counts go to the server log. Values have fixed cardinality except
// the build ID, so cap the number of buckets even if multiple clients send junk.
const samples = new Map<string, number>();
function flush() {
  if (samples.size) console.info('[client-metrics]', JSON.stringify(Object.fromEntries(samples)));
  samples.clear();
}
setInterval(flush, 60000).unref();

export const clientMetrics = new Elysia().post('/client-metrics', ({ body }) => {
  const ms = [500, 1000, 2000, 4000, 8000, 15000, 60000].find(n => n >= body.elapsed);
  const key = [body.revision, body.screen, body.signal, ms].join('/');
  if (samples.has(key) || samples.size < 512) samples.set(key, (samples.get(key) ?? 0) + 1);
  return { ok: true };
}, {
  body: t.Object({
    revision: t.String({ pattern: '^[0-9a-f]{7,40}$' }),
    screen: t.String({ pattern: '^(home|profile|admin|games|news|reservations|league|tournament|learn|roster)$' }),
    signal: t.String({ pattern: '^(ready|screen_error|auth_failed|auth_ready|partial|booking_received)$' }),
    elapsed: t.Integer({ minimum: 0, maximum: 60000 }),
  }), detail: { hide: true },
});
