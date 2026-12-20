import { bookedRoster } from "@/utils/bookedRoster";
import { useAuthStore } from "@/stores/useAuthStore";
import {PlanButton} from "../../Home/ClubPlans";
import { BookedGame } from "./BookedGame";
import { Send } from "lucide-react";
import { inviteToGame } from "@/utils/openGameShare";
import { canMoveBooking, useStartBooking } from "@/hooks/useStartBooking";
import { EndOffer } from "./EndOffer";
import { ExtraTimePlus } from "@/components/booking/ExtraTime";
import { ExtensionSheet } from "./ExtensionSheet";
import { useNow } from "@/hooks/useNow";
import { DetailRow } from "./DetailRow";
import { supportsExtraTime, hoursLabel } from "@/utils/slots";
import { getSeatsLabel } from "@/utils/plural";
import { isInactiveReservation } from "@/utils/reservation";
import {
  formatTimeRange,
  getStatusLabel,
  getStatusStyle,
  isCancelledReservation,
} from "@/utils/reservationDisplay";
import clsx from "clsx";
import {
  AtSign,
  CalendarClock,
  ChevronDown,
  LoaderCircle,
  PencilLine,
  ReceiptText,
  Table2,
  UsersRound,
  XCircle,
} from "lucide-react";
import { useRef, useState } from "react";
import { motion } from "motion/react";
import { haptic } from "@/utils/haptic";
import { CopyNick, PlayerInfo } from "@/components/booking/PlayerInfo";
import { useBookingOptions } from "@/hooks/useBookingOptions";
import { BookingDetailsRows } from "./BookingDetailsRows";
import { BillSheet } from "./BillSheet";
import { Collapse, DateTile, DsButton } from "@/components/ui/ds";
import { ClubLocation } from "@/components/booking/ClubLocation";
import { detailsKindForSlug, gameLabelOf, isWhPlayerDetails, clubArmyLabel } from "@/apiUtils/booking";
import type { Reservation } from "@/types";
import { getSkeletonColors } from "@/theme/colors";
import Skeleton, { SkeletonTheme } from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";

type ReservationCardProps = {
  reservation: Reservation;
  initiallyOpen?: boolean;
  intent?: "extend" | "finish";
  isPast: boolean;
  serviceTitle?: string;
  /** полная длительность услуги, минут — если запись короче, красная пометка «время ограничено» (B1) */
  serviceDuration?: number | null;
  isServiceLoading: boolean;
  disciplineTitle?: string;
  isCancelling: boolean;
  onCancel: () => void;
  onEdit?: () => void;
};

export function ReservationCard({
  reservation,
  initiallyOpen = false,
  intent,
  isPast,
  serviceTitle,
  serviceDuration,
  isServiceLoading,
  disciplineTitle,
  isCancelling,
  onCancel,
  onEdit,
}: ReservationCardProps) {
  // B1: запись короче полной длительности услуги
  const bookedMinutes =
    reservation.startsAt && reservation.endsAt
      ? Math.round((new Date(reservation.endsAt).getTime() - new Date(reservation.startsAt).getTime()) / 60_000)
      : null;
  const limitedMinutes = serviceDuration && bookedMinutes != null && bookedMinutes < serviceDuration ? bookedMinutes : null;

  const cancelled = isCancelledReservation(reservation);
  const [extensionOpen, setExtensionOpen] = useState(false);
  const offer = !cancelled && !isPast && reservation.replyUntil;
  const canExtend = !offer && !cancelled && !isPast && reservation.status === "confirmed" && supportsExtraTime(reservation.serviceSlug) && !!reservation.startsAt;

  const clubArmyCount = reservation.seatClubArmyOptions.filter(Boolean).length;
  const isInactive = isInactiveReservation(reservation);
  const now = useNow();
  const canEdit =
    !isInactive &&
    onEdit != null &&
    detailsKindForSlug(reservation.serviceSlug) != null &&
    new Date(reservation.startsAt).getTime() > now;

  // 31.10.2026: карточка свёрнута; нажатие раскрывает все подробности на месте (без отдельного экрана)
  const [open, setOpen] = useState(initiallyOpen);
  const { start, busy } = useStartBooking();
  const [billOpen, setBillOpen] = useState(false);
  // свайп влево (анимации 2.0): под карточкой «Изменить» и «Отменить» — те же действия, что в раскрытой карточке
  const swipeable = !offer && !isPast && !isInactive && !isServiceLoading;
  const actionsWidth = canEdit ? 176 : 88;
  const [revealed, setRevealed] = useState(false);
  const dragged = useRef(false);
  const options = useBookingOptions();
  const mates = reservation.tablemates ?? [];
  const atTable = reservation.tableId != null;
  const isPlayer = isWhPlayerDetails(reservation.details);
  const viewer=useAuthStore(s=>s.user?.id);
  const attached=viewer && open ? bookedRoster(viewer,reservation.id) : null;
  const summary = [
    limitedMinutes != null ? "⚠️ время ограничено" : null,
    reservation.tableName,
    isWhPlayerDetails(reservation.details) ? gameLabelOf(options, reservation.details.game) : null,
    atTable && !cancelled
      ? mates.length > 0
        ? `${mates.length === 1 ? "соперник" : "за столом"}: ${mates.map((m) => m.firstName).join(", ")}`
        : isPlayer
          ? "ждём соперника"
          : null
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <SkeletonTheme baseColor={getSkeletonColors().baseColor} highlightColor={getSkeletonColors().highlightColor}>
      <article
        className={clsx(
          "ds-enter overflow-hidden rounded-[18px] border bg-app-elevated",
          isPast && "border-white/[0.08] opacity-60",
          !isPast && cancelled && "border-white/[0.08] opacity-75",
          !isPast && !cancelled && "border-white/10",
        )}
      >
        <div id={`booking-${reservation.id}`} className="relative">
        {swipeable && (
          <div aria-hidden="true" className="absolute inset-y-0 right-0 flex" style={{ width: actionsWidth }}>
            {canEdit && (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => (setRevealed(false), onEdit?.())}
                className="flex flex-1 flex-col items-center justify-center gap-1 bg-field text-[12px] font-semibold text-fg"
              >
                <PencilLine className="size-5" />
                Изменить
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              disabled={isCancelling}
              onClick={() => (setRevealed(false), onCancel())}
              className="flex flex-1 flex-col items-center justify-center gap-1 border-l border-white/[0.06] bg-field text-[12px] font-semibold text-danger"
            >
              <XCircle className="size-5" />
              Отменить
            </button>
          </div>
        )}
        <motion.div
          className="relative bg-app-elevated"
          drag={swipeable ? "x" : false}
          dragDirectionLock
          dragConstraints={{ left: -actionsWidth, right: 0 }}
          dragElastic={0.08}
          dragMomentum={false}
          animate={{ x: revealed ? -actionsWidth : 0 }}
          transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          onDragStart={() => {
            dragged.current = true;
          }}
          onDragEnd={(_, info) => {
            const open = info.offset.x < -48 || (revealed && info.offset.x < 24);
            if (open && !revealed) haptic.select();
            setRevealed(open);
          }}
        >
        <div className="relative flex w-full items-center gap-3 p-3 text-left">
        <button
          type="button"
          onClick={() => {
            if (dragged.current) {
              dragged.current = false;
              return;
            }
            if (revealed) {
              setRevealed(false);
              return;
            }
            haptic.tap();
            setOpen((value) => !value);
          }}
          aria-expanded={open}
          className="absolute inset-0 z-[1] rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          aria-label={open ? "Свернуть запись" : "Раскрыть запись"}
        />
          {/* дата плиткой слева (15.11.2026): список читается по датам; цвет плитки = статус */}
          <DateTile
            date={reservation.startsAt}
            tone={isPast ? "muted" : cancelled ? "danger" : "lime"}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-bold leading-tight">
              {isServiceLoading ? <Skeleton width={140} height={16} /> : serviceTitle ?? disciplineTitle ?? "Запись"}
            </span>
            <span className="mt-1 flex items-center gap-2">
              {canExtend ? (
                <button type="button" className="relative z-[2] inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded text-[14px] text-fg before:absolute before:-inset-y-2.5 before:inset-x-0"
                  aria-label={`Продлить время игры, ${formatTimeRange(reservation.startsAt, reservation.endsAt)}`}
                  onPointerDown={(event) => event.stopPropagation()} onClick={() => setExtensionOpen(true)}>
                  {formatTimeRange(reservation.startsAt, reservation.endsAt)}
                  <span className="grid size-5 place-items-center rounded-full border border-accent/70 bg-field"><ExtraTimePlus /></span>
                </button>
              ) : <span className="whitespace-nowrap text-[14px] text-fg">{formatTimeRange(reservation.startsAt, reservation.endsAt)}</span>}
              {!offer && !isServiceLoading && (
                <span className={clsx("inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-[8px] px-2 text-[11.5px] font-semibold", getStatusStyle(reservation.status))}>
                  {getStatusLabel(reservation.status)}
                </span>
              )}
            </span>
            <span className="mt-0.5 block truncate text-[13px] text-fg-2">{summary || disciplineTitle || "Подробности"}</span>
          </span>
          <ChevronDown className={clsx("size-5 shrink-0 text-fg-3 transition-transform duration-200", open && "rotate-180")} />
        </div>
        </motion.div>
        </div>

        {offer && <EndOffer key={offer + (intent ?? "")} id={reservation.id} end={reservation.endsAt} until={offer} intent={intent} />}
        <Collapse open={open}>
        <div className="border-t border-white/[0.06]">
        <div className="space-y-2.5 px-4 py-3 text-sm">
          <DetailRow
            icon={<UsersRound className="size-4" />}
            label="Мест"
            value={String(reservation.partySize)}
            isLoading={isServiceLoading}
          />
          {reservation.tableName && (
            <DetailRow icon={<Table2 className="size-4" />} label="Стол" value={reservation.tableName} isLoading={false} />
          )}
          {limitedMinutes != null && serviceDuration && (
            <p className="rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-[13px] font-semibold text-danger">
              ⚠️ Время ограничено: {hoursLabel(limitedMinutes)} вместо {hoursLabel(serviceDuration)}. Если не успеете — попросим освободить место к следующей записи; если будет свободно — постараемся продлить.
            </p>
          )}
          <BookingDetailsRows details={reservation.details} />
              {isWhPlayerDetails(reservation.details) && reservation.details.mode && <p className="text-sm text-fg-2">
                {reservation.details.mode==="league"?"Игра в лигу":"Без рейтинга"}
                {reservation.details.points && attached?.points!=null ? " · ростер при записи "+attached.points+" / "+reservation.details.points : ""}
              </p>}
          {clubArmyCount > 0 && (
            <DetailRow
              icon={<UsersRound className="size-4" />}
              label={clubArmyLabel(isWhPlayerDetails(reservation.details) ? reservation.details.game : null)}
              value={`${clubArmyCount} ${getSeatsLabel(clubArmyCount)}`}
              isLoading={isServiceLoading}
            />
          )}
          {isPlayer && (
            <div className="flex items-center gap-3">
              <span className="text-accent">
                <AtSign className="size-4" />
              </span>
              <span className="text-fg-3">Ваш ник</span>
              <span className="ml-auto min-w-0">
                <CopyNick username={reservation.username} />
              </span>
            </div>
          )}
        </div>

        {atTable && !cancelled && (isPlayer || mates.length > 0) && (
          <section className="px-4 pb-3">
            <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.08em] text-fg-3">За столом</h3>
            {mates.length > 0 ? (
              <ul className="space-y-2">
                {mates.map((player, index) => (
                  <li key={index}>
                    <PlayerInfo player={player} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-sm text-fg-2">Пока никого — ждём соперника.</p>
            )}
          </section>
        )}

        {/* где клуб (05.12.2026) — у предстоящих записей */}
        {!isPast && !cancelled && (
          <div className="px-4 pb-3">
            <ClubLocation />
          </div>
        )}

        {/* счёт (21.11.2026): суммы — только после записи, в отдельном окне */}
        {!cancelled && (
          <div className="px-4 pb-2">
            <DsButton variant="secondary" className="w-full" onClick={() => setBillOpen(true)}>
              <ReceiptText className="size-4" />
              Счёт и скидки
            </DsButton>
          </div>
        )}
        {billOpen && <BillSheet reservationId={reservation.id} title={serviceTitle ?? "Запись"} onClose={() => setBillOpen(false)} />}

        {open && isPast && reservation.status==="confirmed" && reservation.serviceSlug==="wh_game" && mates.length===1 && isWhPlayerDetails(reservation.details) &&
          <div className="px-4 pb-2"><PlanButton kind="again" serviceId={reservation.serviceId} reservationId={reservation.id} details={reservation.details}/></div>}
        {open && !isPast && reservation.status==="confirmed" && reservation.serviceSlug==="wh_game" && mates.length===1 && isWhPlayerDetails(reservation.details) &&
          <BookedGame id={reservation.id} details={reservation.details} />}
        {open && !isPast && !isInactive && canMoveBooking(reservation, now) && (
          <div className="flex items-center gap-2 px-4 pb-2">
            {isPlayer && reservation.tableId && !reservation.tablemates?.length && reservation.serviceSlug === 'wh_game' &&
              <button type="button" className="ds-press grid size-11 shrink-0 place-items-center rounded-full border border-white/10" aria-label="Позвать соперника в Telegram" title="Позвать соперника в Telegram"
                onClick={()=>inviteToGame({serviceTitle: reservation.serviceTitle ?? null, startsAt:reservation.startsAt, endsAt:reservation.endsAt, hostId:reservation.id,player:isWhPlayerDetails(reservation.details)?reservation.details:undefined})}>
                <Send className="size-5"/>
              </button>}
            <DsButton variant="secondary" className="w-full" disabled={busy || isCancelling}
              onClick={() => void start({ serviceId: reservation.serviceId, move: reservation })}>
              <CalendarClock className="size-4" />Перенести запись
            </DsButton>
          </div>
        )}
        {!offer && !isInactive && (
          <div className={clsx("grid gap-2 px-4 pb-4", canEdit && !isServiceLoading ? "grid-cols-2" : "grid-cols-1")}>
            {canEdit && !isServiceLoading && (
              <DsButton variant="secondary" onClick={onEdit} aria-label={detailsKindForSlug(reservation.serviceSlug) === "painting" ? "Изменить данные покраски" : "Изменить армию, очки, опыт"} title={detailsKindForSlug(reservation.serviceSlug) === "painting" ? "Изменить данные покраски" : "Изменить армию, очки, опыт"}>
                <PencilLine className="size-4" />
                Изменить
              </DsButton>
            )}
            {isServiceLoading ? (
              <Skeleton height={44} />
            ) : (
              <DsButton variant="danger" onClick={onCancel} disabled={isCancelling}>
                {isCancelling ? <LoaderCircle className="size-4 animate-spin" /> : <XCircle className="size-4" />}
                {isCancelling ? "Отменяем…" : "Отменить"}
              </DsButton>
            )}
          </div>
        )}
        </div>
        </Collapse>
        {extensionOpen && canExtend && reservation.startsAt && <ExtensionSheet id={reservation.id} startsAt={reservation.startsAt} onClose={() => setExtensionOpen(false)} />}
      </article>
    </SkeletonTheme>
  );
}
