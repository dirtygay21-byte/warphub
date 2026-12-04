import { Elysia } from 'elysia';

/**
 * Надёжность API (аудит 04.12.2026):
 * 1) ограничение частоты запросов на ключевых POST-маршрутах (в памяти процесса; сбрасывается при перезапуске);
 * 2) журнал необработанных ошибок (500) и оповещение владельцев в Telegram при всплеске ошибок.
 * В журнал не пишутся тело запроса, query-строка и заголовки.
 */

export type RateRule = { method: string; path: RegExp; limit: number; windowMs: number; name: string };

/** Лимиты щедрые: защищают от зацикленного клиента и спама, обычный игрок до них не дойдёт. */
export const RATE_RULES: RateRule[] = [
  { name: 'auth', method: 'POST', path: /^\/auth\/telegram$/, limit: 20, windowMs: 60_000 },
  { name: 'booking', method: 'POST', path: /^\/(reservations|waitlist|dnd\/games\/[^/]+\/bookings|dnd\/trial-requests|events\/[^/]+\/register)$/, limit: 10, windowMs: 60_000 },
  { name: 'league', method: 'POST', path: /^\/results\/[^/]+\/(report|confirm|dispute)$/, limit: 20, windowMs: 60_000 },
  { name: 'minigames', method: 'POST', path: /^\/minigames\//, limit: 60, windowMs: 60_000 },
  { name: 'notify-test', method: 'POST', path: /^\/me\/notifications\/test$/, limit: 3, windowMs: 60_000 },
];

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly rules: RateRule[] = RATE_RULES) {}

  /** null — можно; иначе — через сколько секунд повторить */
  check(method: string, path: string, who: string, now = Date.now()): number | null {
    const rule = this.rules.find((r) => r.method === method && r.path.test(path));
    if (!rule) return null;
    const key = `${rule.name}|${who}`;
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - rule.windowMs);
    if (list.length >= rule.limit) {
      this.hits.set(key, list);
      return Math.max(1, Math.ceil((list[0]! + rule.windowMs - now) / 1000));
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.prune(now);
    return null;
  }

  private prune(now: number) {
    const maxWindow = Math.max(...this.rules.map((r) => r.windowMs));
    for (const [k, v] of this.hits) if (!v.some((t) => t > now - maxWindow)) this.hits.delete(k);
  }
}

/** Всплеск ошибок: `threshold` ошибок за `windowMs` → одно оповещение, не чаще раза в `cooldownMs`. */
export class ErrorBurst {
  private times: number[] = [];
  private lastAlert = -Infinity;
  constructor(
    readonly threshold = 5,
    readonly windowMs = 10 * 60_000,
    readonly cooldownMs = 30 * 60_000,
  ) {}

  /** true — пора оповестить */
  record(now = Date.now()): boolean {
    this.times = this.times.filter((t) => t > now - this.windowMs);
    this.times.push(now);
    if (this.times.length >= this.threshold && now - this.lastAlert >= this.cooldownMs) {
      this.lastAlert = now;
      return true;
    }
    return false;
  }

  count(now = Date.now()) {
    return this.times.filter((t) => t > now - this.windowMs).length;
  }
}

/** Кто делает запрос: токен входа (для вошедших) или IP от Nginx; токен в памяти не хранится целиком. */
function requester(request: Request, ip: string | undefined): string {
  const auth = request.headers.get('authorization');
  if (auth?.startsWith('Bearer ')) return 't:' + Bun.hash(auth.slice(7)).toString(36);
  return 'ip:' + (request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ip ?? 'unknown');
}

const IGNORED_ERRORS = new Set(['NOT_FOUND', 'VALIDATION', 'PARSE', 'INVALID_COOKIE_SIGNATURE', 'INVALID_FILE_TYPE']);

export function opsGuard(options: { alert?: (text: string) => void; limiter?: RateLimiter; burst?: ErrorBurst } = {}) {
  // RATE_LIMIT=off — без ограничений (e2e в CI создаёт много записей подряд одним пользователем)
  const limiter = options.limiter ?? ((process.env.RATE_LIMIT ?? 'on').toLowerCase() === 'off' ? null : new RateLimiter());
  const burst = options.burst ?? new ErrorBurst();
  return new Elysia({ name: 'ops-guard' })
    .onRequest(({ request, set, server }) => {
      if (!limiter) return;
      const path = new URL(request.url).pathname.replace(/^\/api(?=\/)/, '');
      const retry = limiter.check(request.method, path, requester(request, server?.requestIP(request)?.address));
      if (retry === null) return;
      set.status = 429;
      set.headers['retry-after'] = String(retry);
      return { error: `Слишком много запросов. Повторите через ${retry} с.` };
    })
    .onError({ as: 'global' }, ({ code, error, request }) => {
      if (IGNORED_ERRORS.has(String(code))) return;
      const status = (error as { status?: number })?.status;
      if (typeof status === 'number' && status < 500) return;
      const path = new URL(request.url).pathname;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[api-error] ${request.method} ${path} code=${String(code)} ${message.slice(0, 300)}`);
      if (burst.record()) {
        options.alert?.(
          `⚠️ WarpHub API: ${burst.count()} ошибок сервера за 10 минут.\nПоследняя: ${request.method} ${path} — ${message.slice(0, 200)}`,
        );
      }
    });
}
