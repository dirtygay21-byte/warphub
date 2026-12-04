import { CalendarX2 } from "lucide-react";
import { formatScheduleWeekdays } from "./utils";

type ScheduleUnavailableMessageProps = {
  disciplineTitle?: string;
  scheduleWeekdays?: number[];
};

export default function ScheduleUnavailableMessage({
  disciplineTitle,
  scheduleWeekdays,
}: ScheduleUnavailableMessageProps) {
  const availableDays =
    scheduleWeekdays && scheduleWeekdays.length > 0
      ? formatScheduleWeekdays(scheduleWeekdays)
      : null;

  return (
    <div className="rounded-xl border border-danger/25 bg-danger/10 px-4 py-5 text-sm text-fg-2">
      <div className="flex items-start gap-3">
        <CalendarX2 className="mt-0.5 size-5 shrink-0 text-danger" />
        <div className="space-y-2">
          <p className="font-medium text-fg">
            {disciplineTitle
              ? `${disciplineTitle} недоступен в этот день`
              : "Услуга недоступна в этот день"}
          </p>
          {availableDays && (
            <p className="text-fg-2">
              Бронирование возможно: {availableDays}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
