import { supportsExtraTime } from "@/utils/slots";
import { getServiceById } from "@/apiUtils/disciplines";
import { useRegistrationStageStore } from "@/stores/useRegistrationStageStore";
import { useReservationStore } from "@/stores/useReservationStore";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { CalendarPlus, House, RotateCcw, Send } from "lucide-react";
import { formatClubTime, formatClubTimeRange } from "@/utils/clubTime";
import { hoursLabel } from "@/utils/slots";
import { getServiceDetailsMeta } from "./ServiceDetails/utils";
import { formatSelectedDate } from "@/utils/date";
import { DsButton, LimeHero, SkeletonText, SparkBurst } from "@/components/ui/ds";
import { useEffect } from "react";
import { haptic } from "@/utils/haptic";
import { ConfirmTicket } from "@/components/booking/ConfirmTicket";
import { ClubLocation } from "@/components/booking/ClubLocation";
import { s3Url } from "@/utils/s3utils";
import { pluralizeRu } from "@/utils/plural";
import { downloadFile } from "@/utils/telegramApp";
import { inviteToGame, gameTerms } from "@/utils/openGameShare";

type ConfirmationStatus = "Success" | "Succes" | "Error";


export default function ConfirmationStage({
  status = "Success",
}: {
  status?: ConfirmationStatus;
}) {
  const {
    disciplineId,
    resetReservation,
    selectedDate,
    selectedTable,
    serviceId,
    lastBooking,
    selectedSlot,
  } = useReservationStore();
  const { resetStages, previousStage } = useRegistrationStageStore();
  const navigate = useNavigate();

  const serviceQuery = useQuery({
    queryKey: ["service", serviceId],
    queryFn: () => getServiceById(serviceId!),
    enabled: serviceId !== null,
  });

  const apiService = serviceQuery.data;

  const { discipline, activity } = getServiceDetailsMeta({
    disciplineId,
    apiService,
    selectedTable,
  });

  const isSuccess = status !== "Error";
  // вибрация: успех — в момент штампа на билете (2.4 с), ошибка — сразу (анимации 2.0)
  useEffect(() => {
    if (!isSuccess) {
      haptic.error();
      return;
    }
    const timer = window.setTimeout(() => haptic.ok(), 2400);
    return () => window.clearTimeout(timer);
  }, [isSuccess]);
  const time = lastBooking?.startsAt
    ? formatClubTimeRange(lastBooking.startsAt, lastBooking.endsAt)
    : "—";
  // B1: запись короче полной длительности услуги — красное предупреждение
  const fullMinutes = apiService?.duration ?? null;
  const bookedMinutes =
    lastBooking?.startsAt && lastBooking.endsAt
      ? Math.round((new Date(lastBooking.endsAt).getTime() - new Date(lastBooking.startsAt).getTime()) / 60_000)
      : null;
  const limited = fullMinutes && bookedMinutes && bookedMinutes < fullMinutes ? bookedMinutes : null;
  const placeLabel = selectedSlot?.kind === "new" ? selectedSlot.label : selectedSlot?.kind === "join" ? "игра с соперником" : null;
  const placesLabel = lastBooking?.joined
    ? "Стол собран — вы играете вдвоём"
    : `${lastBooking?.partySize ?? 1} ${pluralizeRu(lastBooking?.partySize ?? 1, { one: "место", few: "места", many: "мест" })}`;

  const resetRegistrationFlow = () => {
    resetStages();
    resetReservation();
  };

  const handleMyRecordsClick = () => {
    resetRegistrationFlow();
    navigate(lastBooking?.id ? `/reservations?booking=${encodeURIComponent(lastBooking.id)}` : "/reservations");
  };

  const canInvite = !!lastBooking?.startsAt && !lastBooking.joined && selectedSlot?.kind === "new" &&
    selectedSlot.capacity > (lastBooking.partySize ?? 1);
  const iconClass = "ds-press grid size-12 place-items-center rounded-full border border-white/10 bg-app-elevated text-fg";
  const handleHomeClick = () => {
    resetRegistrationFlow();
    navigate("/");
  };

  return (
    <div className="ds-enter mx-auto flex max-w-sm flex-col gap-3 overflow-hidden px-5 pb-8 pt-3 text-fg">
      {isSuccess ? (
        <>
          {/* итоговый билет (17.11.2026): падает, корешок отрывается, штамп клуба — см. booking/ConfirmTicket.tsx */}
          <div className="pt-3 text-center">
            <h2 className="font-display text-[34px] font-bold uppercase leading-none">{lastBooking?.moved ? "Запись перенесена" : lastBooking?.joined ? "Ты в игре!" : "Ты записан!"}</h2>
            <p className="cf-late mt-2 text-sm text-fg-2">Мы напомним тебе за 1 час до начала игры.</p>
          </div>
          <div className="relative mt-4">
            {/* в момент штампа (2.4 с) из-за билета разлетаются лаймовые искры, вибрация «успех» */}
            <SparkBurst rx={190} ry={130} delayMs={2400} />
            <div className="relative">
            <ConfirmTicket
              image={apiService?.slug ? s3Url(`services/${apiService.slug}.webp`) : null}
              kicker={serviceQuery.isLoading ? <SkeletonText className="w-32" /> : [activity ?? discipline ?? "Запись", placeLabel].filter(Boolean).join(" · ")}
              title={formatSelectedDate(selectedDate)}
              facts={[
                { label: "Время", value: time },
                ...(lastBooking?.player ? [{label:"Формат",value:gameTerms(lastBooking.player)
                  +(lastBooking.cost!=null && lastBooking.player.points?" · мой ростер "+lastBooking.cost:"")}] : []),
                { label: lastBooking?.joined ? "Игроки" : "Места", value: placesLabel },
              ]}
              stub={
                lastBooking?.startsAt ? (
                  <>
                    <span className="text-[10.5px] font-extrabold uppercase tracking-[0.12em] opacity-60">Начало</span>
                    <span className="mt-1 font-display text-[26px] font-bold leading-none tabular-nums">{formatClubTime(lastBooking.startsAt)}</span>
                    {lastBooking.endsAt && <span className="mt-1 text-[12px] font-bold">до {formatClubTime(lastBooking.endsAt)}</span>}
                  </>
                ) : (
                  <span className="text-[12px] font-bold">Готово</span>
                )
              }
            />
            </div>
          </div>
        </>
      ) : (
        <LimeHero tone="danger" kicker="Ошибка" title="Запись не создана" className="ds-pop">
          <p>Не удалось подтвердить запись. Попробуй еще раз.</p>
        </LimeHero>
      )}

      {isSuccess && limited && fullMinutes && lastBooking?.endsAt && (
        <div role="status" className="cf-late rounded-[14px] border border-white/10 bg-app-elevated px-4 py-3 text-sm text-fg">
          <p className="font-semibold text-warn">
            Время ограничено: {hoursLabel(limited)} вместо {hoursLabel(fullMinutes)} — до {formatClubTime(lastBooking.endsAt)}
          </p>
          <p className="mt-1 text-fg-2">
            Если не успеете, попросим освободить место к следующей записи; если будет свободно — постараемся продлить.
          </p>
        </div>
      )}

      {/* где клуб (05.12.2026): адрес, этаж и фото здания */}
      {isSuccess && <ClubLocation className="cf-late" />}

      <div className="mt-3 flex flex-col gap-2.5">
        {isSuccess ? (
          // на экране уже есть лаймовый билет — кнопка не лаймовая (правило «одна большая лаймовая заливка»)
          <DsButton variant="secondary" size="lg" onClick={handleMyRecordsClick} className="w-full">
            Мои записи
          </DsButton>
        ) : (
          <DsButton variant="primary" size="lg" onClick={previousStage} className="w-full">
            <RotateCcw className="size-5" />
            Попробовать снова
          </DsButton>
        )}
        {isSuccess && <p className="text-center text-sm font-semibold leading-snug text-fg">
          Раскройте запись для переноса{supportsExtraTime(apiService?.slug) && " или продления"}.
          <span className="mt-1 block text-[13px] font-medium text-fg-2">
            {canInvite && "Позвать в Telegram · "}{lastBooking?.id && "В календарь · "}На главную
          </span>
        </p>}
        <div className="flex items-center justify-center gap-4">
          {isSuccess && canInvite && <button type="button" className={iconClass} title="Позвать соперника в Telegram" aria-label="Позвать соперника в Telegram"
            onClick={() => inviteToGame({ serviceTitle: activity ?? null, startsAt: lastBooking.startsAt!, endsAt: lastBooking.endsAt ?? lastBooking.startsAt!, hostId: lastBooking.id, player:lastBooking.player })}>
            <Send className="size-5" />
          </button>}
          {isSuccess && lastBooking?.id && <button type="button" className={iconClass} title="Добавить в календарь" aria-label="Добавить в календарь"
            onClick={() => downloadFile(import.meta.env.VITE_BACKEND_API_URL + "/reservations/" + lastBooking.id + "/calendar.ics", "warphub.ics")}>
            <CalendarPlus className="size-5" />
          </button>}
          <button type="button" className={iconClass} onClick={handleHomeClick} title="На главную" aria-label="На главную"><House className="size-5" /></button>
        </div>

      </div>
    </div>
  );
}
