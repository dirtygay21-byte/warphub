import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { isWhPlayerDetails } from "@/apiUtils/booking";
import { getServiceById } from "@/apiUtils/disciplines";
import { useRegistrationStageStore } from "@/stores/useRegistrationStageStore";
import { useReservationStore } from "@/stores/useReservationStore";
import { toast } from "@/stores/useToastStore";
import type { Reservation } from "@/types";
import { haptic } from "@/utils/haptic";

export function canMoveBooking(r: Reservation, now: number) {
  return r.canMove === true && r.status === "confirmed" && !r.cancelledAt && !r.replyUntil &&
    Date.parse(r.startsAt) > now + (r.serverOffsetMs ?? 0) && (!r.tableId || r.partySize <= 1);
}

type Start = { serviceId: number; date?: string; partySize?: number; expires?: string; suggestedStart?: string } &
  ({ move: Reservation; repeat?: never } | { repeat?: Reservation; move?: never });

/** Open the existing slot picker. Only an explicit move can replace a booking. */
export function useStartBooking() {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const start = async ({ serviceId, date, suggestedStart, move, repeat, partySize, expires }: Start) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    haptic.tap();
    const origin = window.location.href;
    const stage = useRegistrationStageStore.getState().currentStage;
    try {
      const service = await cache.fetchQuery({ queryKey: ["service", serviceId], queryFn: () => getServiceById(serviceId) });
      if (origin !== window.location.href || stage !== useRegistrationStageStore.getState().currentStage) return;
      if (move && (move.serviceId !== service.id || !canMoveBooking(move, Date.now()))) {
        toast.error("Проверьте статус исходной записи");
        return;
      }
      if ((expires && Date.parse(expires) <= Date.now()) || (suggestedStart && Date.parse(suggestedStart) <= Date.now())) {
        toast.error("Это время уже прошло");
        return;
      }
      const source = move ?? repeat;
      const store = useReservationStore.getState();
      store.resetReservation();
      useReservationStore.setState({
        disciplineId: service.disciplineId, serviceId: service.id, moving: move ?? null,
        suggestedStart: suggestedStart ?? null,
        partyCount: source?.partySize ?? partySize ?? 1,
        prefillDetails: isWhPlayerDetails(source?.details) ? source.details : null,
      });
      if (date) store.setSelectedDate(new Date(date + "T00:00:00"));
      const steps = useRegistrationStageStore.getState();
      steps.resetStages();
      steps.nextStage();
      steps.nextStage();
      navigate("/");
      return true;
    } catch {
      toast.error("Не удалось открыть расписание. Попробуйте ещё раз.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return { start, busy };
}
