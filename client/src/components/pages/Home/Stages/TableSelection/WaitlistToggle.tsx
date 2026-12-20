import { useState } from "react";
import { getMyWaitlist, joinWaitlist, leaveWaitlist } from "@/apiUtils/booking";
import { useAuthStore } from "@/stores/useAuthStore";
import { toast } from "@/stores/useToastStore";
import { haptic } from "@/utils/haptic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing } from "lucide-react";

/**
 * Лист ожидания (этап 2, 15.11.2026): день занят или удобного времени нет — «напишите, если освободится место».
 * Бот пишет один раз, когда кто-то отменит запись этой услуги на этот день.
 */
export default function WaitlistToggle({ serviceId, date, capacity }: { serviceId: number; date: string; full: boolean; capacity: number }) {
  const [party, setParty] = useState(1);
  const [hour, setHour] = useState(0);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["waitlist"], queryFn: getMyWaitlist, enabled: isAuthenticated });
  const request = list.data?.find((w) => w.serviceId === serviceId && w.date === date);
  const waiting = !!request;
  const mutation = useMutation({
    mutationFn: () => (waiting ? leaveWaitlist(serviceId, date) : joinWaitlist(serviceId, date, party, hour)),
    onSuccess: (r) => {
      haptic.ok();
      toast.success(r.waiting ? "Напишем в боте, если место освободится" : "Больше не ждём этот день");
      void queryClient.invalidateQueries({ queryKey: ["waitlist"] });
    },
    onError: (e) => toast.error((e as Error).message || "Не получилось — попробуйте ещё раз"),
  });
  if (!isAuthenticated) return null;

  const summary = party + " чел. · " + (hour ? "с " + hour + ":00" : "весь день");
  const pending = mutation.isPending || list.isLoading || list.isError;
  const toggle = () => { haptic.tap(); mutation.mutate(); };
  if (list.isError) return <button className="min-h-11 text-warn" onClick={() => void list.refetch()}>Очередь недоступна · Повторить</button>;
  if (waiting) return (
    <button type="button" className="ds-press flex min-h-12 w-full items-center gap-2 rounded-2xl bg-accent/10 px-3 text-sm text-accent"
      onClick={toggle} disabled={pending} aria-label="Отменить ожидание">
      <BellRing className="size-4" /> Ждём · {request.partySize ?? 1} чел. · {request.earliestHour ? "с " + request.earliestHour + ":00" : "весь день"}
      <span className="ml-auto">Отмена</span>
    </button>
  );
  return (
    <details className="rounded-2xl border border-white/10 bg-app-elevated px-3 text-sm">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-semibold">
        <Bell className="size-4 shrink-0 text-accent" /> Лист ожидания
        <span className="ml-auto text-xs text-fg-2">{summary} ›</span>
      </summary>
      <div className="grid grid-cols-[1fr_1.5fr_auto] items-center gap-2 pb-3">
        <select aria-label="Мест от" className="min-h-11 w-full rounded-xl bg-app px-1" value={party} onChange={e => setParty(+e.target.value)}>
          {Array.from({ length: Math.min(100, Math.max(1,capacity)) }, (_, i) => <option key={i} value={i+1}>{i+1} чел.</option>)}
        </select>
        <select aria-label="Время клуба" className="min-h-11 w-full rounded-xl bg-app px-1" value={hour} onChange={e => setHour(+e.target.value)}>
          {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{i ? "с " + i + ":00" : "Весь день"}</option>)}
        </select>
        <button type="button" onClick={toggle} disabled={pending} className="ds-press min-h-11 rounded-xl bg-accent px-2 font-semibold text-black disabled:opacity-60">Уведомить</button>
      </div>
    </details>
  );
}
