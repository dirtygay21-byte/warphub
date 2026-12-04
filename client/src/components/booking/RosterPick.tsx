import { Collapse, LoadingBlock } from "@/components/ui/ds";
import { getRosterAccess } from "@/apiUtils/roster";
import type { BookingRoster, BookingGame } from "@/features/roster/bookingRosters";
import { useAuthStore } from "@/stores/useAuthStore";
import { useQuery } from "@tanstack/react-query";
import { Swords } from "lucide-react";
import { useState } from "react";

/**
 * «Из WarpBuilder» (W6 30.10.2026): выбрать сохранённый ростер выбранной игры — подставляются армия и очки.
 * Только для пользователей с доступом к WarpBuilder; без доступа ничего не показывается.
 * Модуль ростеров грузится динамически — в форму записи не попадает код WarpBuilder.
 */
export function RosterPick({ game, onPick }: { game: BookingGame; onPick: (r: BookingRoster) => void }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const access = useQuery({ queryKey: ["roster-access"], queryFn: getRosterAccess, enabled: isAuthenticated, retry: false });
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<BookingRoster[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<BookingGame | null>(null);
  if (!access.data?.hasAccess) return null;

  const load = async () => {
    setOpen((v) => !v);
    if (loadedFor === game) return;
    setList(null);
    setError(null);
    try {
      const { bookingRosters } = await import("@/features/roster/bookingRosters");
      setList(await bookingRosters(game));
      setLoadedFor(game);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const shown = loadedFor === game ? list : null;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void load()}
        // бирюзовый — цвет WarpBuilder (правила цветов, docs/design-code.md §8): вход в WarpBuilder из записи
        className="ds-press flex min-h-11 w-full items-center gap-2 rounded-xl border border-[#6CF0E6]/35 bg-[#6CF0E6]/10 px-3.5 py-2 text-left text-[15px] font-semibold text-fg"
      >
        <Swords className="size-4 text-[#6CF0E6]" />
        <span className="flex-1">Взять из WarpBuilder</span>
        <span className="text-[13px] font-normal text-fg-2">{open ? "Скрыть" : "мои ростеры"}</span>
      </button>
      <Collapse open={open}>
        <div className="space-y-1 rounded-xl border border-white/10 bg-app-elevated p-1.5">
          {error ? (
            <p className="px-1 py-1 text-sm text-danger">{error}</p>
          ) : !shown ? (
            <LoadingBlock rows={2} title={false} size="sm" />
          ) : !shown.length ? (
            <p className="px-1 py-1 text-sm text-fg-3">Для этой игры сохранённых ростеров нет.</p>
          ) : (
            shown.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => (onPick(r), setOpen(false))}
                className="block min-h-11 w-full rounded-lg px-2.5 py-2 text-left active:bg-white/10"
              >
                <span className="block truncate text-[15px] font-semibold text-fg">{r.name}</span>
                <span className="block truncate text-[13px] text-fg-2">
                  {r.army}
                  {r.points != null ? ` · ${r.points} оч.` : ""}
                </span>
              </button>
            ))
          )}
        </div>
      </Collapse>
    </div>
  );
}
