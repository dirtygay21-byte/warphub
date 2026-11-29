/**
 * Язык сообщений Test Army (RU/EN 40K, 29.11.2026). Модули стола — чистые функции и общие для 40K, AoS, Kill Team и
 * Warcry, поэтому язык задаёт экран стола: Board выставляет его на каждом рендере (en — только в 40K в режиме EN,
 * в остальных системах всегда ru). По умолчанию — русский (тесты и прежнее поведение).
 */
export type TestArmyLang = 'ru' | 'en';
let current: TestArmyLang = 'ru';

export function setTestArmyLang(lang: TestArmyLang): void {
  current = lang;
}

/** Русская или английская строка — по языку стола. */
export const tl = (ru: string, en: string): string => (current === 'en' ? en : ru);
