import { setAdminAttendance, type AdminPlayer, type Attendance } from "@/apiUtils/adminWarhammer";
import { useNow } from "@/hooks/useNow";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, UserX } from "lucide-react";

/** Счётчик неявок игрока (за 180 дней) рядом с именем; ноль не показывается. */
export function NoShowBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      title="Неявки за последние 180 дней"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-400/15 px-2 py-0.5 text-[11px] font-semibold text-red-300"
    >
      <UserX className="size-3" />
      неявок: {count}
    </span>
  );
}

const OPTIONS: Array<{ value: Attendance; label: string; icon: typeof Check; active: string }> = [
  { value: "came", label: "Пришёл", icon: Check, active: "border-green-400/50 bg-green-400/15 text-green-300" },
  { value: "no_show", label: "Не пришёл", icon: UserX, active: "border-red-400/50 bg-red-400/15 text-red-300" },
];

/**
 * Посещение (B4): кнопки появляются после начала записи. Повторное нажатие на выбранную — снять отметку.
 */
export function AttendanceControl({ player, startsAt }: { player: AdminPlayer; startsAt: string }) {
  const queryClient = useQueryClient();
  const now = useNow();
  const mutation = useMutation({
    mutationFn: (value: Attendance | null) => setAdminAttendance(player.reservationId, value),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-warhammer-day"] }),
  });
  if (player.status === "cancelled" || new Date(startsAt).getTime() > now) return null;
  const current = mutation.isPending ? mutation.variables : player.attendance;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        {OPTIONS.map(({ value, label, icon: Icon, active }) => (
          <button
            key={value}
            type="button"
            disabled={mutation.isPending}
            aria-pressed={current === value}
            onClick={() => mutation.mutate(current === value ? null : value)}
            className={clsx(
              "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60",
              current === value ? active : "border-white/10 text-white/80 active:bg-white/10",
            )}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        ))}
      </div>
      {mutation.isError && <p className="mt-1 text-xs text-red-300">{mutation.error.message}</p>}
    </div>
  );
}
