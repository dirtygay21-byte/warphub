/**
 * Термины Kill Team в русском интерфейсе (решение владельца 28.11.2026, вариант А): английское название, перевод в скобках —
 * «Crit Op (Критическая операция)». Официального русского Kill Team в данных нет, перевод — WarpHub.
 * Тексты правил (ktdash, Wahapedia) не переводятся: источник один, английский.
 */
const KT_RU: Record<string, string> = {
  'Crit Op': 'Критическая операция',
  'Crit Ops': 'Критические операции',
  'Kill Op': 'Операция уничтожения',
  'Tac Op': 'Тактическая операция',
  'Tac Ops': 'Тактические операции',
  'Primary op': 'Основная операция',
  'Primary ops': 'Основные операции',
  'Turning point': 'Поворотный момент',
  'Turning points': 'Поворотные моменты',
  'Strategy phase': 'Фаза стратегии',
  'Firefight phase': 'Фаза перестрелки',
  Strategy: 'Стратегия',
  Firefight: 'Перестрелка',
  Killzone: 'Зона боя',
  'Drop zone': 'Зона высадки',
  'Kill team': 'Команда',
  'Initiative cards': 'Карты инициативы',
  'Re-roll initiative': 'Переброс инициативы',
  'Roll-off': 'Бросок «кто выше»',
  Incapacitated: 'Выведен из строя',
  Contest: 'Оспаривание',
  Claim: 'Заявка',
  Inert: 'Неактивный',
  Move: 'Движение',
  Save: 'Спасбросок',
  Wounds: 'Раны',
  Home: 'Свой',
  Centre: 'Центр',
  Enemy: 'Вражеский',
  Crit: 'Критическая',
  Kill: 'Уничтожение',
  Tac: 'Тактическая',
  'Tac VP': 'ПО тактической операции',
  Rout: 'Разгром',
  Secure: 'Захват',
  Loot: 'Сбор трофеев',
  'Initiate Transmission': 'Начать передачу',
  'Move Orb': 'Переместить сферу',
  Download: 'Загрузка',
  'Compile Data': 'Сбор данных',
  'Send Data': 'Отправка данных',
  Reboot: 'Перезагрузка',
  Reposition: 'Перемещение',
  Dash: 'Рывок',
  'Fall Back': 'Отход',
  Charge: 'Нападение',
  Shoot: 'Стрельба',
  Fight: 'Бой',
  'control range': 'дистанция контроля',
  Conceal: 'Скрытность',
  Engage: 'Вступить в бой',
};

/** «Crit Op (Критическая операция)»; термина нет в словаре — как есть. */
export const kt = (en: string): string => (KT_RU[en] ? `${en} (${KT_RU[en]})` : en);

/** Только перевод (для мест, где английское название уже стоит рядом). */
export const ktRu = (en: string): string | undefined => KT_RU[en];
