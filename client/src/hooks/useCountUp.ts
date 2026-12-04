import { useEffect, useRef, useState } from "react";
import { useFx } from "@/stores/useEffectsStore";

/**
 * Число «досчитывается» до нового значения (анимации 2.0): с прошлого показанного, с замедлением, ~500 ms.
 * При «уменьшить движение» — сразу итог.
 */
export function useCountUp(target: number, durationMs = 500): number {
  const { reduced } = useFx();
  const [shown, setShown] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    if (reduced) return;
    const from = current.current;
    if (from === target) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / durationMs);
      const value = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3)));
      current.current = value;
      setShown(value);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, reduced]);

  return reduced ? target : shown;
}
