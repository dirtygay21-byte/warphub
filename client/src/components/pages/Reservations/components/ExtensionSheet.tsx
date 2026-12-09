import { HOUR_MS } from "@/utils/slots";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extendBooking, getBookingExtension } from "@/apiUtils/booking";
import { ExtraTimeNotice } from "@/components/booking/ExtraTime";
import { DsButton } from "@/components/ui/ds";
import { SheetClose } from "@/components/ui/ds/SheetClose";
import { formatClubTimeRange } from "@/utils/clubTime";

export function ExtensionSheet({ id, startsAt, onClose }: { id: string; startsAt: string; onClose: () => void }) {
  const client = useQueryClient();
  const key = ["booking-extension", id];
  const availability = useQuery({ queryKey: key, queryFn: () => getBookingExtension(id), staleTime: 0 });
  const [picked, setPicked] = useState(0);
  const max = availability.data?.maxHours ?? 0;
  const hours = Math.min(max, picked);
  const end = availability.data?.endsAt;
  const mutation = useMutation({
    mutationFn: () => {
      if (!end || hours < 1) throw new Error("Выберите время");
      return extendBooking(id, hours, end);
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["reservations"] }),
        client.invalidateQueries({ queryKey: ["my-bill", id] }),
        client.invalidateQueries({ queryKey: ["service-availability"] }),
      ]);
      onClose();
    },
    onError: () => { setPicked(0); void availability.refetch(); },
  });
  const close = () => { if (!mutation.isPending) onClose(); };
  return createPortal(
    <div className="ds-fade fixed inset-0 z-50 flex items-end justify-center bg-overlay/70 px-3 pb-3" onClick={close}>
      <section role="dialog" aria-modal="true" aria-labelledby="extension-title"
        className="ds-sheet relative w-full max-w-md space-y-3 rounded-[22px] border border-white/10 bg-app-elevated p-4 text-fg"
        onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
        <div className="flex items-center justify-between">
          <h2 id="extension-title" className="font-display text-[22px] font-bold uppercase">Продлить игру</h2>
          <SheetClose onClose={close} disabled={mutation.isPending} />
        </div>
        {availability.isPending && <p role="status" className="text-sm text-fg-2">Проверяем свободное время…</p>}
        {availability.isError && <p role="alert" className="text-sm text-danger">{availability.error.message}</p>}
        {end && <strong className="block text-sm tabular-nums">{formatClubTimeRange(startsAt, new Date(new Date(end).getTime() + hours * HOUR_MS).toISOString())}</strong>}
        {max > 0 && (
          <>
            <input autoFocus type="range" min={0} max={max} step={1} value={hours} onChange={(event) => setPicked(Number(event.target.value))}
              className="h-10 w-full accent-accent" aria-label="Дополнительные часы" aria-valuetext={`${hours} ч`} disabled={mutation.isPending} />
            <ExtraTimeNotice hours={hours} />
          </>
        )}
        {end && max === 0 && <p className="text-sm text-fg-2">На следующий час стол недоступен.</p>}
        {mutation.isError && <p role="alert" className="text-sm text-danger">{mutation.error.message}</p>}
        {max > 0 && <DsButton className="w-full" disabled={!hours || mutation.isPending || availability.isFetching} onClick={() => mutation.mutate()}>Продлить</DsButton>}
      </section>
    </div>, document.body,
  );
}
