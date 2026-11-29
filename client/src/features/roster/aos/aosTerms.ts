// Age of Sigmar в русском интерфейсе (вариант А, как Kill Team и Warcry): «Regiment of Renown (Полк славы)» —
// английский термин правил GW, перевод WarpHub в скобках. Тексты правил остаются английскими (источник — Wahapedia).
const AOS_RU: Record<string, string> = {
  // армия и ростер
  Regiment: 'Полк',
  "General's Regiment": 'Полк генерала',
  'Regiment of Renown': 'Полк славы',
  'Battle Formation': 'Боевое построение',
  General: 'Генерал',
  'Regiment leader': 'Лидер полка',
  'Auxiliary units': 'Вспомогательные юниты',
  Enhancements: 'Улучшения',
  'Army enhancements': 'Улучшения армии',
  'Unit enhancements': 'Улучшения юнита',
  'Battle Traits': 'Боевые черты',
  'Faction Battle Trait': 'Боевая черта фракции',
  'Faction rules': 'Правила фракции',
  Abilities: 'Способности',
  Spells: 'Заклинания',
  Prayers: 'Молитвы',
  Manifestations: 'Манифестации',
  Manifestation: 'Манифестация',
  Summoning: 'Призыв',
  'Faction Terrain': 'Террейн фракции',
  Terrain: 'Террейн',
  Warscroll: 'Варскролл',
  'Terrain warscroll': 'Варскролл террейна',
  Reinforced: 'Усиление',
  reinforced: 'усилен',
  'Points limit': 'Лимит очков',
  Season: 'Сезон',
  // роли юнитов
  Heroes: 'Герои',
  Hero: 'Герой',
  Infantry: 'Пехота',
  Cavalry: 'Кавалерия',
  Beasts: 'Звери',
  Monsters: 'Монстры',
  'War Machines': 'Машины',
  Other: 'Прочие',
  'Auxiliary unit': 'Вспомогательный юнит',
  // великие альянсы
  Order: 'Порядок',
  Chaos: 'Хаос',
  Death: 'Смерть',
  Destruction: 'Разрушение',
  // игра
  Battleplan: 'Батлплан',
  'Priority roll': 'Бросок приоритета',
  Underdog: 'Отстающий',
  CP: 'Очки команд',
  Fury: 'Уровень ярости',
  'Rage dice': 'Кубы ярости',
  Attacker: 'Атакующий',
  Defender: 'Защитник',
};

/** «English (Русский)»; термин без перевода — как есть. */
export function aos(en: string): string {
  const ru = AOS_RU[en];
  return ru ? `${en} (${ru})` : en;
}

/** Только русский перевод термина (для текста внутри предложения). */
export function aosRu(en: string): string {
  return AOS_RU[en] ?? en;
}
