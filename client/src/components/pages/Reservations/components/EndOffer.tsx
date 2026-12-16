import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { extendBooking, finishBooking } from "@/apiUtils/booking";
import { DsButton } from "@/components/ui/ds";
import { toast } from "@/stores/useToastStore";
import { formatClubTime } from "@/utils/clubTime";
import { HOUR_MS } from "@/utils/slots";

type Decision = "extend" | "finish";

export function EndOffer({ id, end, until, intent }: {
  id: string;
  end: string;
  until: string;
  intent?: Decision;
}) {
  const client = useQueryClient();
  // Telegram only selects a decision. A link never changes a booking on its own.
  const [selected, select] = useState<Decision | undefined>(intent);
  const next = formatClubTime(new Date(Date.parse(end) + HOUR_MS));
  const decision = useMutation({
    mutationFn: async (choice: Decision) => {
      if (choice === "finish") await finishBooking(id, end);
      else await extendBooking(id, 1, end);
    },
    onSuccess: (_, choice) => toast.success(choice === "finish"
      ? "Игра завершена без доплаты"
      : "Игра продлена до " + next + ". К счёту за стол добавлено 250 ₽"),
    onError: (error) => toast.error(error.message),
    onSettled: async () => {
      await Promise.all(["reservations", "my-bill", "booking-extension", "service-availability", "admin-reservations", "admin-reservation-pricing"]
        .map((key) => client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const busy = decision.isPending || decision.isSuccess;
  return (
    <section className="mx-3 mb-3 space-y-2 rounded-xl border border-accent/30 bg-accent/5 p-3" aria-label="Окончание игры">
      <p className="text-sm font-bold text-accent">Ожидает ответа до {formatClubTime(until)}</p>
      <p className="text-sm leading-snug text-fg">
        {selected === "finish" ? "Завершить игру для всех за столом без доплаты?" :
          "Вы ещё играете? Продлите до " + next + " за 250 ₽ за стол."}
      </p>
      {selected !== "finish" && <p className="text-xs text-fg-2">Проверим стол при подтверждении. Без ответа доплаты нет.</p>}
      <div className="flex flex-wrap gap-2">
        {selected ? (
          <>
            <DsButton variant="primary" disabled={busy} onClick={() => decision.mutate(selected)}>
              {decision.isPending ? "Проверяем…" : selected === "finish" ? "Завершить игру" : "Продлить за 250 ₽"}
            </DsButton>
            <DsButton variant="secondary" disabled={busy} onClick={() => select(undefined)}>Назад</DsButton>
          </>
        ) : (
          <>
            <DsButton variant="primary" onClick={() => select("extend")}>+1 час</DsButton>
            <DsButton variant="secondary" onClick={() => select("finish")}>Завершить</DsButton>
          </>
        )}
      </div>
    </section>
  );
}
