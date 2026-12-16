/**
 * Термины Warcry в русском интерфейсе (решение владельца 28.11.2026, вариант А): английское название, перевод в скобках —
 * «Victory condition (Условие победы)». Официального русского Warcry в данных нет, перевод — WarpHub.
 * Тексты правил и способностей (warcry_data, Warcrier) не переводятся: источник один, английский.
 */
const WC_RU: Record<string, string> = {
  Dagger: 'Кинжал',
  Shield: 'Щит',
  Hammer: 'Молот',
  Move: 'Движение',
  Attack: 'Атака',
  Disengage: 'Выход из боя',
  Wait: 'Ожидание',
  Single: 'Одиночный',
  Singles: 'Одиночные',
  Double: 'Двойная',
  Triple: 'Тройная',
  Quad: 'Четверная',
  Reaction: 'Реакция',
  Passive: 'Пассивная',
  'Battle trait': 'Боевая черта',
  Chaos: 'Хаос',
  Death: 'Смерть',
  Destruction: 'Разрушение',
  Order: 'Порядок',
  Tough: 'Стойкость',
  Wounds: 'Раны',
  Leader: 'Лидер',
  'Matched play': 'Турнирная игра',
  Battleplan: 'План битвы',
  'Deployment map': 'Карта расстановки',
  Deployment: 'Расстановка',
  'Deployment groups': 'Группы расстановки',
  'Victory condition': 'Условие победы',
  Twist: 'Поворот сюжета',
  'Battle round': 'Боевой раунд',
  'Initiative phase': 'Фаза инициативы',
  'Reserve phase': 'Фаза резервов',
  'Combat phase': 'Фаза боя',
  'Initiative dice': 'Кубики инициативы',
  'Ability dice': 'Кубики способностей',
  'Wild dice': 'Дикие кубики',
  'Table A': 'Таблица A',
  'Table B': 'Таблица B',
  'Terrain card': 'Карта террейна',
  'Alternative rules': 'Альтернативные правила',
  'Terrain setup': 'Расстановка террейна',
  'Terrain features': 'Элементы террейна',
  'Roll-off': 'Бросок «кто выше»',
};

/** «Victory condition (Условие победы)»; термина нет в словаре — как есть. */
export const wc = (en: string): string => (WC_RU[en] ? `${en} (${WC_RU[en]})` : en);
