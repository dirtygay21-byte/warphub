import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { ErrorBurst, RateLimiter, opsGuard } from '../src/plugins/ops-guard';

describe('ops-guard: частота запросов', () => {
  test('лимит по правилу и по пользователю, окно сдвигается', () => {
    const l = new RateLimiter([{ name: 'b', method: 'POST', path: /^\/reservations$/, limit: 2, windowMs: 1000 }]);
    expect(l.check('POST', '/reservations', 'u1', 0)).toBeNull();
    expect(l.check('POST', '/reservations', 'u1', 10)).toBeNull();
    expect(l.check('POST', '/reservations', 'u1', 20)).toBe(1);
    expect(l.check('POST', '/reservations', 'u2', 20)).toBeNull(); // другой пользователь
    expect(l.check('GET', '/reservations', 'u1', 20)).toBeNull(); // другой метод — без лимита
    expect(l.check('POST', '/reservations', 'u1', 1001)).toBeNull(); // окно прошло
  });

  test('429 через приложение, в том числе для маршрута из другого модуля и с префиксом /api', async () => {
    const module = new Elysia().post('/reservations', () => ({ ok: true }));
    const limiter = new RateLimiter([{ name: 'b', method: 'POST', path: /^\/reservations$/, limit: 1, windowMs: 60_000 }]);
    const app = new Elysia().use(opsGuard({ limiter })).use(module);
    const req = (path: string) => app.handle(new Request(`http://localhost${path}`, { method: 'POST', headers: { authorization: 'Bearer abc' } }));
    expect((await req('/reservations')).status).toBe(200);
    const blocked = await req('/api/reservations');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
  });
});

describe('ops-guard: ошибки сервера', () => {
  test('всплеск: оповещение на 5-й ошибке за 10 минут и не чаще раза в 30 минут', () => {
    const b = new ErrorBurst();
    const t0 = 1_000_000;
    expect([0, 1, 2, 3].map((i) => b.record(t0 + i))).toEqual([false, false, false, false]);
    expect(b.record(t0 + 4)).toBe(true);
    expect(b.record(t0 + 5)).toBe(false);
    expect(b.record(t0 + 31 * 60_000)).toBe(false); // старые ошибки вышли из окна
  });

  test('необработанная ошибка логируется и вызывает оповещение; 404 — нет', async () => {
    const alerts: string[] = [];
    const app = new Elysia()
      .use(opsGuard({ alert: (t) => alerts.push(t), burst: new ErrorBurst(2, 60_000, 60_000) }))
      .use(new Elysia().get('/boom', () => { throw new Error('db down'); }));
    expect((await app.handle(new Request('http://localhost/boom'))).status).toBe(500);
    expect((await app.handle(new Request('http://localhost/missing'))).status).toBe(404);
    expect(alerts.length).toBe(0);
    await app.handle(new Request('http://localhost/boom'));
    expect(alerts.length).toBe(1);
    expect(alerts[0]).toContain('GET /boom');
    expect(alerts[0]).toContain('db down');
  });
});
