import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRegistrationStageStore } from "@/stores/useRegistrationStageStore";

type Host = {
  onEvent?: (name: string, handler: () => void) => void;
  offEvent?: (name: string, handler: () => void) => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
};

const volatile = new Set(["reservations", "my-dnd", "open-games", "waitlist", "service-availability", "nearest-event",
  "tournament", "admin-tournament", "my-results", "minigames", "admin-reservations"]);

export function useMiniAppResume() {
  const cache = useQueryClient();
  const editing = useRegistrationStageStore(s => s.currentStage === "ServiceDetails");
  const host = window.Telegram?.WebApp as Host | undefined;
  useEffect(() => {
    let last = 0;
    const resume = () => {
      if (document.hidden || Date.now() - last < 1500) return;
      last = Date.now();
      void cache.invalidateQueries({ predicate: q => volatile.has(String(q.queryKey[0])), refetchType: "active" }, { cancelRefetch: false });
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    host?.onEvent?.("activated", resume);
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      host?.offEvent?.("activated", resume);
    };
  }, [cache, host]);
  useEffect(() => {
    if (!editing) return;
    host?.enableClosingConfirmation?.();
    return () => host?.disableClosingConfirmation?.();
  }, [editing, host]);
}
