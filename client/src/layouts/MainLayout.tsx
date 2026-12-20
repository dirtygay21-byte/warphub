import { useReservationStore } from "@/stores/useReservationStore";
import { Link } from "react-router-dom";
import Home from "@/components/pages/Home/Home";
import Header from "@/components/ui/Header/Header";
import Navigation from "@/components/ui/Navigation/Navigation";
import Sidebar, { SIDEBAR_CLASS } from "@/components/ui/Navigation/Sidebar";
import { useRegistrationStageStore } from "@/stores/useRegistrationStageStore";
import clsx from "clsx";
import { useEffect, useRef, Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import PageFallback from "@/components/PageFallback";
import { useScreenMotion } from "@/hooks/useScreenMotion";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useFx } from "@/stores/useEffectsStore";
import { RefreshCw } from "lucide-react";

/**
 * Каркас приложения.
 * Телефон и узкое окно — контент на всю ширину, снизу панель разделов; «Записаться» — в контенте главной (A1:
 * плавающая кнопка закрывала список услуг).
 * Планшет (≥768 px) — контент по центру в колонке. Компьютер (≥1024 px) — боковая панель слева
 * вместо нижней, контент в широкой колонке по центру.
 */
export default function MainLayout() {
  const receivedId = useReservationStore(s => s.receivedId);
  const { pathname } = useLocation();
  const isHomeRoute = pathname === "/";

  const { currentStage } = useRegistrationStageStore();
  // разделы нижнего меню — проявление; возврат «Назад» из полноэкранного раздела — въезд слева
  const screenMotion = useScreenMotion("tab");

  // новый раздел или шаг записи открывается сверху, а не там, где была прокрутка прошлого экрана (U2)
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname, currentStage]);

  // обновление потягиванием вниз (05.12.2026); в полноэкранном режиме Telegram выключено
  const indicator = useRef<HTMLDivElement>(null);
  const { refreshing } = usePullToRefresh(scroller, indicator);
  const { reduced } = useFx();

  return (
    <div ref={scroller} className={clsx("relative h-dvh w-full overflow-x-hidden overflow-y-scroll bg-app-bg pb-20 lg:pb-0", SIDEBAR_CLASS)}>
      <Sidebar />

      <div
        ref={indicator}
        aria-hidden={!refreshing}
        role="status"
        aria-label={refreshing ? "Обновляем" : undefined}
        className="pointer-events-none fixed left-1/2 top-2 z-40 flex size-9 items-center justify-center rounded-full border border-white/10 bg-app-elevated text-fg-2 opacity-0 shadow-lg data-[ready=1]:text-accent"
        style={{ transform: "translate(-50%, -44px)" }}
      >
        <RefreshCw className={clsx("size-[18px]", refreshing && !reduced && "animate-spin")} />
      </div>

      <div className="mx-auto w-full md:max-w-2xl lg:max-w-[1120px] lg:px-4">
        <Header />

        <div
          className={clsx(!isHomeRoute && "hidden", "relative z-[1]", screenMotion)}
          aria-hidden={!isHomeRoute}
        >
          {(isHomeRoute || currentStage !== "Home") && <Home />}
        </div>

        {!isHomeRoute && (
          <div key={pathname} className={screenMotion}>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </div>
        )}
      </div>

      {receivedId && <div role="status" className="fixed inset-x-4 bottom-24 z-[60] mx-auto flex max-w-md items-center justify-between gap-3 rounded-[18px] border border-accent/60 bg-app-elevated p-4 text-fg shadow-xl">
        <Link className="ds-hit font-semibold text-accent" to="/reservations" onClick={() => useReservationStore.setState({ receivedId: null })}>Запись принята · Открыть записи</Link>
        <button type="button" className="ds-hit text-sm" onClick={() => useReservationStore.setState({ receivedId: null })}>Закрыть</button>
      </div>}
      <div className="fixed bottom-0 left-0 right-0 z-[2] lg:hidden">
        <Navigation />
      </div>
    </div>
  );
}
