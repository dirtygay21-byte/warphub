import { useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { haptic } from "@/utils/haptic";
import { isFullscreen, onFullscreenChanged, setVerticalSwipes } from "@/utils/telegramApp";

/** сколько тянуть (после замедления), чтобы обновить */
export const PULL_TRIGGER = 70;
const PULL_MAX = 110;
const MIN_SPIN_MS = 600;

/**
 * Обновление потягиванием вниз (05.12.2026) для главных разделов: главная, запись, новости, профиль.
 * Жест начинается, только если раздел прокручен в самый верх; горизонтальные свайпы (карусель, карточки записи),
 * открытые окна и шторки не трогаются. Обновляются данные открытых экранов (react-query), без перезагрузки.
 * Полноэкранный режим Telegram — жест выключен. В обычном режиме свайп Telegram «вниз — свернуть» выключается,
 * пока открыт каркас, иначе Telegram забирает жест себе (решение владельца: вариант A).
 * indicator — элемент значка: его положение меняется напрямую, без перерисовки раздела на каждое движение пальца.
 */
export function usePullToRefresh(scroller: RefObject<HTMLElement | null>, indicator: RefObject<HTMLElement | null>) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [fullscreen, setFullscreen] = useState(isFullscreen);
  const busy = useRef(false);

  useEffect(() => onFullscreenChanged(() => setFullscreen(isFullscreen())), []);

  // свайп Telegram «вниз — свернуть» выключен в обычном режиме, пока открыт каркас
  useEffect(() => {
    if (fullscreen) return;
    const was = setVerticalSwipes(false);
    return () => {
      if (was) setVerticalSwipes(true);
    };
  }, [fullscreen]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || fullscreen) return;
    let startX = 0;
    let startY = 0;
    let pull = 0;
    let mode: "idle" | "maybe" | "pull" | "skip" = "idle";

    const show = (dist: number, animate: boolean) => {
      const dot = indicator.current;
      if (!dot) return;
      dot.style.transition = animate ? "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 220ms" : "none";
      dot.style.transform = `translate(-50%, ${dist - 44}px) rotate(${dist * 3}deg)`;
      dot.style.opacity = String(Math.min(1, dist / PULL_TRIGGER));
      dot.dataset.ready = dist >= PULL_TRIGGER ? "1" : "";
    };

    const onStart = (e: TouchEvent) => {
      mode = "idle";
      if (busy.current || e.touches.length !== 1 || el.scrollTop > 0) return;
      const target = e.target as HTMLElement | null;
      // открытое окно, шторка (прокрутка страницы заблокирована) или элемент со своим жестом
      if (target?.closest('[role="dialog"], [data-no-ptr]') || document.body.style.overflow === "hidden") return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      pull = 0;
      mode = "maybe";
    };

    const onMove = (e: TouchEvent) => {
      if (mode === "idle" || mode === "skip") return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (mode === "maybe") {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // горизонтальный свайп или прокрутка вверх — не наш жест
        mode = dy > 0 && Math.abs(dy) > Math.abs(dx) && el.scrollTop <= 0 ? "pull" : "skip";
        if (mode === "skip") return;
      }
      pull = Math.min(PULL_MAX, Math.max(0, dy) * 0.5);
      if (pull > 0 && e.cancelable) e.preventDefault();
      const wasReady = indicator.current?.dataset.ready === "1";
      show(pull, false);
      if (!wasReady && pull >= PULL_TRIGGER) haptic.select();
    };

    const onEnd = async () => {
      if (mode !== "pull") {
        mode = "idle";
        return;
      }
      mode = "idle";
      if (pull < PULL_TRIGGER) {
        show(0, true);
        return;
      }
      busy.current = true;
      haptic.tap();
      show(PULL_TRIGGER * 0.8, true);
      setRefreshing(true);
      const started = Date.now();
      try {
        await queryClient.refetchQueries({ type: "active" });
      } finally {
        await new Promise((r) => setTimeout(r, Math.max(0, MIN_SPIN_MS - (Date.now() - started))));
        setRefreshing(false);
        busy.current = false;
        show(0, true);
      }
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [scroller, indicator, fullscreen, queryClient]);

  return { refreshing, enabled: !fullscreen };
}
