import { useLocation, useNavigationType } from "react-router-dom";

/**
 * Класс появления экрана (анимации 2.0, 04.12.2026): направление — по истории браузера,
 * так оно совпадает с кнопкой «Назад» Telegram (она делает navigate(-1) → POP).
 *  - назад (POP)            → ds-pop-back: въезжает слева, 220 ms;
 *  - вперёд, `push`         → ds-push: въезжает справа, 260 ms;
 *  - вперёд, `tab`          → ds-tab: проявление 180 ms (разделы нижнего меню);
 *  - первое открытие приложения (location.key = "default") → ds-tab.
 * При «уменьшить движение» CSS сводит всё к проявлению 120 ms.
 */
export function useScreenMotion(kind: "push" | "tab" = "push"): string {
  const type = useNavigationType();
  const { key } = useLocation();
  if (key === "default") return "ds-tab";
  if (type === "POP") return "ds-pop-back";
  return kind === "tab" ? "ds-tab" : "ds-push";
}
