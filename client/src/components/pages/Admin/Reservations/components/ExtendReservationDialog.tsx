import { formatReservationDateTime } from "@/utils/reservationDisplay";
import { SheetClose } from "@/components/ui/ds/SheetClose";
import { Clock } from "lucide-react";
import { EXTEND_HOUR_OPTIONS } from "../constants";
import { addHoursToEndsAt } from "../utils";
import { useDialogExit } from "@/components/ui/ds/useDialogExit";

type ExtendReservationDialogProps = {
  userLabel: string;
  serviceTitle: string;
  dateLabel: string;
  timeLabel: string;
  paid: boolean;
  currentEndsAt: string;
  hours: number;
  onHoursChange: (hours: number) => void;
  isPending: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

export function ExtendReservationDialog({
  userLabel,
  serviceTitle,
  dateLabel,
  timeLabel,
  currentEndsAt,
  paid,
  hours,
  onHoursChange,
  isPending,
  errorMessage,
  onClose,
  onConfirm,
}: ExtendReservationDialogProps) {
  const newEndsAt = addHoursToEndsAt(currentEndsAt, hours);

  const leaving = useDialogExit();

  return (
    <div
      className={`ds-fade fixed inset-0 z-50 flex items-end justify-center bg-overlay/70 px-4 pb-8 pt-6 sm:items-center${leaving ? " ds-leaving" : ""}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="ds-sheet relative w-full max-w-sm overflow-hidden rounded-2xl border border-white/10 bg-app-elevated"
        onClick={(event) => event.stopPropagation()}
      >
        <SheetClose onClose={onClose} />
        <div className="border-b border-white/10 px-5 py-5 pr-14">
          <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-blue-400/15 text-blue-300">
            <Clock className="size-6" />
          </div>
          <h2 className="text-lg font-semibold">Продлить запись</h2>
          <p className="mt-2 text-sm text-fg-2">{userLabel}</p>
        </div>

        <div className="space-y-4 px-5 py-4 text-sm">
          <div className="space-y-2">
            <p className="font-medium text-fg">{serviceTitle}</p>
            <p className="text-fg-2">
              {dateLabel} · {timeLabel}
            </p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-fg-3">На сколько часов</span>
            <select
              value={hours}
              onChange={(event) => onHoursChange(Number(event.target.value))}
              className="w-full rounded-xl border border-white/10 bg-app-elevated px-3 py-2.5 text-sm text-white outline-none transition-colors focus:border-accent/40"
            >
              {EXTEND_HOUR_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} ч
                </option>
              ))}
            </select>
          </label>

          {paid && (
            <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">
              +{250 * hours} ₽ за стол. Время и счёт изменятся у всех участников. Оплату отметьте отдельно.
            </p>
          )}
          <p className="text-fg-2">
            Новое окончание:{" "}
            <span className="font-medium text-fg">
              {formatReservationDateTime(newEndsAt)}
            </span>
          </p>
        </div>

        {errorMessage && (
          <div className="mx-5 mb-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-400/15 px-4 py-3 text-sm font-semibold text-blue-200 disabled:opacity-60"
          >
            {isPending ? "Продлеваем…" : "Продлить"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="w-full rounded-xl border border-white/10 bg-white/3 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
