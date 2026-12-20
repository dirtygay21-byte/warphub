import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { BellRing, X } from "lucide-react";
import { getMyWaitlist, leaveWaitlist, type WaitlistEntry } from "@/apiUtils/booking";
import { DsButton } from "@/components/ui/ds";
import { canMoveBooking, useStartBooking } from "@/hooks/useStartBooking";
import { useTelegramBack } from "@/hooks/useTelegramBack";
import { useAuthStore } from "@/stores/useAuthStore";
import { formatClubTime, formatClubDate } from "@/utils/clubTime";
import { toast } from "@/stores/useToastStore";
import type { Reservation } from "@/types";

// One dismissal per offer for the lifetime of the Mini App. A new slot gets its own key.
const dismissed = new Set<string>();
function scheduleExpiry(until: string, callback: () => void) {
  return window.setTimeout(callback, Math.max(0, Date.parse(until) - Date.now()) + 30);
}

export function WaitlistOffer({ reservations }: { reservations: Reservation[] }) {
  const account = useAuthStore(s => s.user?.id);
  const waiting = useQuery({ refetchOnMount: "always", queryKey: ["waitlist"], queryFn: getMyWaitlist, refetchInterval: 60_000 });
  const [now, setNow] = useState(() => Date.now());
  const [hidden, setHidden] = useState(() => new Set(dismissed));
  const keyOf = (item: WaitlistEntry) => [account, item.serviceId, item.offerStart, item.offerUntil].join("|");
  const offer = waiting.data?.find(item => item.offerStart && item.offerUntil &&
    Date.parse(item.offerUntil) > now && !hidden.has(keyOf(item)));
  const until = offer?.offerUntil;
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    document.addEventListener("visibilitychange", refresh);
    const timer = until ? scheduleExpiry(until, refresh) : undefined;
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [until]);

  if (!offer || waiting.isError || !waiting.isFetchedAfterMount) return null;
  const key = keyOf(offer);
  const matches = reservations.filter(r => r.serviceId === offer.serviceId && canMoveBooking(r, now) &&
    Date.parse(r.startsAt) !== Date.parse(offer.offerStart!));
  return <OfferDialog key={key} item={offer} bookings={matches} onDismiss={() => {
    dismissed.add(key);
    setHidden(new Set(dismissed));
  }} refresh={() => void waiting.refetch()} />;
}

function OfferDialog({ item, bookings, onDismiss, refresh }: {
  item: WaitlistEntry; bookings: Reservation[]; onDismiss: () => void; refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { start, busy } = useStartBooking();
  const [leaving, setLeaving] = useState(false);
  const [choice, setChoice] = useState("");
  const locked = busy || leaving;
  const move = bookings.find(b => b.id === choice);
  const close = () => { if (!locked) onDismiss(); };
  useTelegramBack(close);
  useEffect(() => {
    const el = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => { el.close(); document.body.style.overflow = previous; };
  }, []);
  const decline = async () => {
    setLeaving(true);
    try {
      await leaveWaitlist(item.serviceId, item.date);
      onDismiss();
      refresh();
    } catch { toast.error("Не удалось обновить очередь"); }
    finally { setLeaving(false); }
  };
  return createPortal(
    <dialog ref={dialog} aria-labelledby="waitlist-title" onCancel={e => { e.preventDefault(); close(); }}
      onClick={e => { if (e.target === e.currentTarget) close(); }}
      className="ds-sheet fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-32px)] max-w-sm overflow-y-auto rounded-[20px] border border-white/10 bg-app-elevated p-0 text-fg shadow-xl backdrop:bg-black/75">
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <BellRing className="size-6 shrink-0 text-accent" />
          <h2 id="waitlist-title" className="grow font-display text-[22px] font-semibold uppercase leading-tight">Освободилось место</h2>
          <button type="button" aria-label="Закрыть предложение" className="ds-hit grid place-items-center text-fg-2" onClick={close}><X /></button>
        </div>
        <div>
          <p className="text-lg font-bold">{item.serviceTitle ?? "Запись в клуб"}</p>
          <p>{formatClubDate(item.offerStart!)} · {formatClubTime(item.offerStart!)}</p>
          <p className="mt-2 text-sm text-fg-2">До {formatClubTime(item.offerUntil!)} можно проверить место. Бронь появится после подтверждения.</p>
        </div>
        {bookings.length > 0 && <label className="block text-sm text-fg-2">Что хотите сделать?
          <select className="mt-1 block min-h-12 w-full rounded-[14px] bg-app px-3 text-fg" value={choice}
            disabled={locked} onChange={e => setChoice(e.target.value)}>
            <option value="">Записаться отдельно</option>
            {bookings.map(r => <option key={r.id} value={r.id}>Перенести · {formatClubDate(r.startsAt)} · {formatClubTime(r.startsAt)}{r.tableName ? " · " + r.tableName : ""}</option>)}
          </select>
        </label>}
        <div className="space-y-2">
          <DsButton variant="primary" className="w-full" disabled={locked || (!!choice && !move)}
            onClick={() => void start({ serviceId: item.serviceId, suggestedStart: item.offerStart, expires: item.offerUntil,
              date: item.date, partySize: item.partySize, ...(move ? { move } : {}) }).then(opened => { if (opened) onDismiss(); })}>
            {move ? "Перейти к переносу" : "Выбрать время"}
          </DsButton>
          <DsButton className="w-full" disabled={locked} onClick={() => void decline()}>Отказаться от места</DsButton>
        </div>
      </div>
    </dialog>, document.body);
}
