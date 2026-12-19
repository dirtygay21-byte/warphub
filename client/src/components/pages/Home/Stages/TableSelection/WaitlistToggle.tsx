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
export default function WaitlistToggle({ serviceId, date, full, capacity }: { serviceId: number; date: string; full: boolean; capacity: number }) {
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

  return (
    <section className="space-y-2">
    {!waiting && <details className="rounded-2xl border border-white/10 bg-app-elevated px-4 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Лист ожидания · {party} чел. · {hour ? "с " + hour + ":00" : "весь день"}</summary>
      <div className="mb-3 grid grid-cols-2 gap-3">
        <label>Мест от
          <select className="mt-1 block min-h-11 w-full rounded-xl bg-app px-2" value={party} onChange={e => setParty(+e.target.value)}>
            {Array.from({ length: Math.min(100, Math.max(1,capacity)) }, (_, i) => <option key={i} value={i+1}>{i+1}</option>)}
          </select>
        </label>
        <label>Время клуба
          <select className="mt-1 block min-h-11 w-full rounded-xl bg-app px-2" value={hour} onChange={e => setHour(+e.target.value)}>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{i ? "с " + i + ":00" : "Весь день"}</option>)}
          </select>
        </label>
      </div>
    </details>}
    <button
      type="button"
      disabled={mutation.isPending || list.isLoading || list.isError}
      onClick={() => (haptic.tap(), mutation.mutate())}
      aria-pressed={waiting}
      className={`ds-press flex w-full items-center gap-3 rounded-[16px] border px-4 py-3 text-left disabled:opacity-60 ${
        waiting ? "border-accent bg-accent/10" : "border-white/10 bg-app-elevated"
      }`}
    >
      {waiting ? <BellRing className="size-5 shrink-0 text-accent" /> : <Bell className="size-5 shrink-0 text-accent" />}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-fg">
          {waiting ? "Ждём место — напишем в боте" : full ? "Всё занято? Напишем, если освободится" : "Нет удобного времени?"}
        </span>
        <span className="mt-0.5 block text-[13px] text-fg-2">
          {waiting ? (request.partySize ?? 1) + " чел. · " + (request.earliestHour ? "с " + request.earliestHour + ":00" : "весь день") + " · Нажмите для отмены" : "Сообщить в боте о подходящей отмене. Запись только после подтверждения."}
        </span>
      </span>
    </button>
    {list.isError && <button className="min-h-11 text-warn" onClick={() => void list.refetch()}>Очередь недоступна · Повторить</button>}
    </section>
  );
}
