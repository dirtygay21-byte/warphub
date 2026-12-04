import { useEffect, useRef, Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import PageFallback from "@/components/PageFallback";
import { useScreenMotion } from "@/hooks/useScreenMotion";

/**
 * Мини-игры: полный экран без нижнего меню (чтобы не нажать его случайно во время игры).
 * На планшете и компьютере игра — в колонке по центру, как остальное приложение.
 */
export default function GamesLayout() {
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const screenMotion = useScreenMotion("push");
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname]);
  return (
    <div ref={scroller} className="relative h-dvh w-full overflow-x-hidden overflow-y-auto bg-app-bg">
      <div className="mx-auto w-full md:max-w-xl">
        <div key={pathname} className={screenMotion}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
