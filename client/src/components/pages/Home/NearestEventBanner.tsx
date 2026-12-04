import { getUpcomingEvents } from "@/apiUtils/events";
import ContentImage from "@/components/ui/ContentImage";
import EventRegistrationModal from "@/components/pages/Home/EventRegistrationModal";
import { formatEventPeriod } from "@/utils/eventDisplay";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Badge, Skeleton } from "@/components/ui/ds";
import { haptic } from "@/utils/haptic";
import { getSeatsLabel } from "@/utils/plural";
import { AnimatePresence } from "motion/react";
import { ChevronRight } from "lucide-react";
import { useFx } from "@/stores/useEffectsStore";
import type { Event } from "@/types";

/** листать сами каждые 5 с; после касания пальцем — пауза 10 с */
const AUTOPLAY_MS = 5000;
const PAUSE_AFTER_TOUCH_MS = 10000;

const freeSeatsOf = (event: Event) => event.freeSeats ?? event.capacity;

/**
 * Ближайшие ивенты на главной (анимации 2.0, 04.12.2026): один — баннер, как раньше; несколько — карусель:
 * листается пальцем (scroll-snap) и сама каждые 5 с, полоски внизу показывают ивент и время до следующего.
 * При «уменьшить движение» сама не листается.
 */
export default function NearestEventBanner() {
  const [modalEvent, setModalEvent] = useState<Event | null>(null);

  // ключ начинается с «nearest-event» — запись на ивент и правки админки обновляют и карусель
  const eventsQuery = useQuery({
    queryKey: ["nearest-event", "upcoming"],
    queryFn: getUpcomingEvents,
  });

  if (eventsQuery.isLoading) {
    return <Skeleton className="aspect-[2/1] w-full rounded-[18px]" />;
  }

  if (eventsQuery.isError) {
    return (
      <div className="flex min-h-[64px] w-full items-center justify-center rounded-[18px] border border-white/10 bg-app-elevated px-4 text-center text-sm text-fg-2">
        Не удалось загрузить ближайший ивент
      </div>
    );
  }

  const events = eventsQuery.data ?? [];

  if (events.length === 0) {
    return (
      <div className="flex min-h-[64px] w-full items-center justify-center rounded-[18px] border border-white/10 bg-app-elevated px-4 text-center text-sm text-fg-2">
        Ближайших ивентов пока нет
      </div>
    );
  }

  return (
    <>
      {events.length === 1 ? (
        <EventCard event={events[0]} onOpen={setModalEvent} />
      ) : (
        <EventCarousel events={events} onOpen={setModalEvent} />
      )}

      <AnimatePresence>
        {modalEvent && (
          <EventRegistrationModal
            eventId={modalEvent.id}
            initialFreeSeats={freeSeatsOf(modalEvent)}
            onClose={() => setModalEvent(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function EventCarousel({ events, onOpen }: { events: Event[]; onOpen: (event: Event) => void }) {
  const { reduced } = useFx();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [pausedUntil, setPausedUntil] = useState(0);
  const autoplay = !reduced && pausedUntil === 0;

  // какой баннер сейчас виден — по прокрутке (и после свайпа, и после автолистания)
  const onScroll = () => {
    const el = track.current;
    if (!el || el.clientWidth === 0) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== index) setIndex(Math.max(0, Math.min(events.length - 1, next)));
  };

  const goTo = (i: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: reduced ? "auto" : "smooth" });
  };

  const advance = useEffectEvent(() => goTo((index + 1) % events.length));
  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(advance, AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, index]);

  useEffect(() => {
    if (pausedUntil === 0) return;
    const timer = window.setTimeout(() => setPausedUntil(0), Math.max(0, pausedUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pausedUntil]);

  const pause = () => setPausedUntil(Date.now() + PAUSE_AFTER_TOUCH_MS);

  return (
    <div>
      <div
        ref={track}
        onScroll={onScroll}
        onPointerDown={pause}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[18px]"
        aria-roledescription="карусель"
      >
        {events.map((event, i) => (
          <div key={event.id} className="w-full shrink-0 snap-center">
            <EventCard event={event} onOpen={onOpen} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5 px-1">
        {events.map((event, i) => (
          <button
            key={event.id}
            type="button"
            onClick={() => {
              haptic.select();
              pause();
              goTo(i);
            }}
            aria-label={`Ивент ${i + 1} из ${events.length}: ${event.title}`}
            aria-current={i === index}
            className="flex h-8 flex-1 items-center"
          >
            <span className="block h-[3px] w-full overflow-hidden rounded-full bg-white/15">
              {i < index && <span className="block h-full bg-accent" />}
              {i === index && (
                <span
                  key={`${index}-${autoplay}`}
                  className={clsx("block h-full origin-left bg-accent", autoplay && "ds-fill")}
                  style={autoplay ? { animationDuration: `${AUTOPLAY_MS}ms` } : undefined}
                />
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EventCard({ event, onOpen }: { event: Event; onOpen: (event: Event) => void }) {
  const freeSeats = freeSeatsOf(event);
  const canRegister = freeSeats >= 1;
  return (
    <button
      type="button"
      onClick={() => {
        if (!canRegister) return;
        haptic.tap();
        onOpen(event);
      }}
      disabled={!canRegister}
      aria-label={canRegister ? `Записаться на ивент «${event.title}»` : "Мест нет"}
      className={clsx(
        // баннер во всю ширину, 2:1 — как обложки новостей (16.11.2026): картинка видна целиком, GIF играет на главной
        "block w-full overflow-hidden rounded-[18px] border border-white/10 bg-app-elevated text-left",
        canRegister ? "ds-press cursor-pointer" : "cursor-not-allowed"
      )}
    >
      <span className="relative block aspect-[2/1] w-full overflow-hidden bg-accent">
        {event.bannerUrl ? (
          <ContentImage src={event.bannerUrl} alt="" crop={event.bannerCrop} className="absolute inset-0 size-full" />
        ) : (
          <span className="absolute inset-0 flex items-end p-4">
            <span className="line-clamp-2 font-display text-[28px] uppercase leading-none text-accent-foreground">{event.title}</span>
          </span>
        )}
      </span>
      <span className="flex items-center gap-3 px-4 pb-3.5 pt-3">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[17px] font-bold leading-tight text-fg">{event.title}</span>
          <span className="mt-1 block text-[13px] text-fg-2">{formatEventPeriod(event.startsAt, event.endsAt)}</span>
          <span className="mt-2 block">
            {canRegister ? (
              <Badge tone="accent">
                Свободно {freeSeats} {getSeatsLabel(freeSeats)}
              </Badge>
            ) : (
              <Badge tone="danger">Мест нет</Badge>
            )}
          </span>
        </span>
        {canRegister && <ChevronRight aria-hidden className="size-5 shrink-0 text-fg-3" />}
      </span>
    </button>
  );
}
