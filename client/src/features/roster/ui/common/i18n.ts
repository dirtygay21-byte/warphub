import { createContext, useCallback, useContext } from 'react';
import { useRosterLang } from './useRosterLang';

/**
 * Язык интерфейса WarpBuilder 40K (16.11.2026, решение владельца: «на английском — всё на английском, на русском —
 * всё на русском»). Переключатель RU/EN действует только внутри экранов 40K (провайдер Lang40k в App);
 * общие компоненты в AoS, Kill Team и Warcry остаются русскими.
 */
export const Lang40k = createContext(false);

/** true — показывать английский (экран 40K и выбран EN). */
export function useEn(): boolean {
  const scoped = useContext(Lang40k);
  const lang = useRosterLang((s) => s.lang);
  return scoped && lang === 'en';
}

/** t('Русский', 'English') — строка на языке экрана. */
export function useT(): (ru: string, en: string) => string {
  const en = useEn();
  return useCallback((ru: string, e: string) => (en ? e : ru), [en]);
}

/**
 * tx('Русский', 'English') вне хука — для экранов только 40K («Начать игру», Test Army 40K, «Поле боя»): язык берётся из
 * выбора на устройстве. Корневой экран подписывается через useEn(), поэтому при смене языка всё дерево перерисовывается.
 * В общих с AoS / Kill Team / Warcry компонентах — только useT() (там язык всегда русский).
 */
export function tx(ru: string, en: string): string {
  return useRosterLang.getState().lang === 'en' ? en : ru;
}

/** Название из данных с полями name (английский) и nameRu: в режиме en — name, иначе nameRu. */
export function txName(x: { name?: string; nameRu?: string }): string;
export function txName(x: { name?: string; nameRu?: string } | null | undefined): string | undefined;
export function txName(x: { name?: string; nameRu?: string } | null | undefined): string | undefined {
  if (!x) return undefined;
  return tx(x.nameRu ?? x.name ?? '', x.name ?? x.nameRu ?? '');
}

/** Язык 40K вне хука (экраны игры 40K): true — английский. */
export function isEn(): boolean {
  return useRosterLang.getState().lang === 'en';
}
