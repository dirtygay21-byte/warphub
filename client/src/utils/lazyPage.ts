import { lazy, type ComponentType } from "react";

/**
 * Экран, который грузится отдельным файлом только при первом открытии (аудит 04.12.2026: стартовый бандл был 3 МБ).
 *
 * После деплоя старые файлы экранов удаляются с сервера: у игрока с открытым старым приложением загрузка экрана
 * падает с «Failed to fetch dynamically imported module». Тогда приложение один раз перезагружается и берёт новую
 * версию; если и после перезагрузки не вышло — ошибку показывает AppErrorBoundary (без бесконечного цикла).
 */
const RELOAD_KEY = "warphub:chunk-reload";

const isChunkLoadError = (error: unknown) =>
  error instanceof Error &&
  /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically imported|ChunkLoadError/i.test(
    `${error.name} ${error.message}`,
  );

function readFlag(): boolean {
  try {
    return sessionStorage.getItem(RELOAD_KEY) === "1";
  } catch {
    return false;
  }
}

function writeFlag(on: boolean) {
  try {
    if (on) sessionStorage.setItem(RELOAD_KEY, "1");
    else sessionStorage.removeItem(RELOAD_KEY);
  } catch {
    /* хранилище недоступно — просто без защиты от повторной перезагрузки */
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().then(
      (module) => {
        writeFlag(false);
        return module;
      },
      (error: unknown) => {
        if (isChunkLoadError(error) && !readFlag()) {
          writeFlag(true);
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
        throw error;
      },
    ),
  );
}
