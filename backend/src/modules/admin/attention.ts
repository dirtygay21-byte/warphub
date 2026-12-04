import { and, count, eq, gte, lt, ne, or, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { gameResultsTable, notificationLogTable, notificationOutboxTable } from '../../db/schema';
import { formatLocalIso } from '../booking/rules';
import { listOpenGamesCached } from '../booking/service';
import { listTableHolds } from '../table-holds/service';

/**
 * «Требует внимания» на входе в админку (аудит 04.12.2026, D2): счётчики из уже существующих данных, без новых таблиц.
 * Только для полных администраторов (кураторам маршрут закрыт правилом по умолчанию).
 */
export type AttentionItem = {
  key: 'disputes' | 'notify_errors' | 'outbox_stuck' | 'open_games' | 'holds_24h';
  count: number;
  /** раздел админки, куда ведёт ссылка */
  to: string;
};

export type AdminAttention = {
  generatedAt: string;
  items: AttentionItem[];
  /** игроки, заблокировавшие бота за сутки (403) — справочно, не тревога */
  blockedBot24h: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getAdminAttention(now = new Date()): Promise<AdminAttention> {
  const since = new Date(now.getTime() - DAY_MS);
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const today = formatLocalIso(now).slice(0, 10);
  const tomorrow = formatLocalIso(new Date(now.getTime() + DAY_MS)).slice(0, 10);

  const [[disputes], [notifyErrors], [blocked], [stuck], openGames, holds] = await Promise.all([
    db.select({ n: count() }).from(gameResultsTable).where(eq(gameResultsTable.status, 'disputed')),
    db
      .select({ n: count() })
      .from(notificationLogTable)
      .where(
        and(
          eq(notificationLogTable.ok, false),
          gte(notificationLogTable.at, since),
          // 403 — игрок не нажал «Старт» или заблокировал бота: это не сбой
          or(isNull(notificationLogTable.status), ne(notificationLogTable.status, 403)),
        ),
      ),
    db
      .select({ n: count() })
      .from(notificationLogTable)
      .where(and(eq(notificationLogTable.ok, false), gte(notificationLogTable.at, since), eq(notificationLogTable.status, 403))),
    db.select({ n: count() }).from(notificationOutboxTable).where(lt(notificationOutboxTable.notBefore, hourAgo)),
    listOpenGamesCached(),
    listTableHolds({ from: now, to: new Date(now.getTime() + DAY_MS) }),
  ]);

  const items: AttentionItem[] = [
    { key: 'disputes', count: disputes?.n ?? 0, to: '/admin/warhammer' },
    { key: 'notify_errors', count: notifyErrors?.n ?? 0, to: '/admin/notifications' },
    { key: 'outbox_stuck', count: stuck?.n ?? 0, to: '/admin/notifications' },
    {
      key: 'open_games',
      count: openGames.filter((g) => g.date === today || g.date === tomorrow).length,
      to: '/admin/warhammer',
    },
    {
      key: 'holds_24h',
      count: holds.length,
      to: '/admin/warhammer',
    },
  ];
  return { generatedAt: now.toISOString(), items, blockedBot24h: blocked?.n ?? 0 };
}
