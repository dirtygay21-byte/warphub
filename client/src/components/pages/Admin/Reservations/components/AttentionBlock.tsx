import { getAdminAttention, type AdminAttentionKey } from "@/apiUtils/admin";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

const LABELS: Record<AdminAttentionKey, string> = {
  disputes: "Спорные результаты лиги",
  notify_errors: "Сбои уведомлений за сутки",
  outbox_stuck: "Уведомления застряли в очереди",
  open_games: "Ищут соперника сегодня и завтра",
  holds_24h: "Брони столов на ближайшие сутки",
};

/**
 * «Требует внимания»: показываются только ненулевые счётчики со ссылкой на раздел.
 * Ошибка или 403 (куратор) — блок не показывается, вход в админку от него не зависит.
 */
export function AttentionBlock() {
  const query = useQuery({
    queryKey: ["admin", "attention"],
    queryFn: getAdminAttention,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
  const items = query.data?.items.filter((item) => item.count > 0) ?? [];
  if (query.isError || items.length === 0) return null;
  return (
    <div className="mb-4 rounded-2xl border border-amber-400/30 bg-amber-400/5 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-300">
        <AlertTriangle className="size-4" />
        Требует внимания
      </div>
      <ul className="space-y-1">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              to={item.to}
              className="flex items-center gap-3 rounded-xl px-2 py-2 text-sm text-fg-2 transition-colors active:bg-white/10"
            >
              <span className="min-w-0 flex-1">{LABELS[item.key] ?? item.key}</span>
              <span className="rounded-lg bg-white/10 px-2 py-0.5 font-semibold text-white">{item.count}</span>
              <ChevronRight className="size-4 shrink-0 text-fg-3" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
