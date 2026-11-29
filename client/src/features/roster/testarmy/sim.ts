import { dist, unitToUnit, type Placed, type Pt } from './geometry';
import { coherency, COHERENCY_40K, type CoherencyRule } from './deploy';
import type { ShootProfile } from './shooting40k';
import type { TAUnit } from './state';
import { tl } from './lang';

/**
 * Test Army — симулятор игровых моментов (этап 2, 27.11.2026): фазы хода и действия отряда в каждой фазе
 * с настоящими дистанциями. Чистые функции без React; правила системы — объект SimRules (40K — ниже, rules40k).
 *
 * Дистанции меряются по полю (по прямой от исходного места модели), высота и путь вокруг террейна не учитываются.
 */

export type SimPhase = { id: string; label: string; en: string };

/** Что игрок может выбрать для отряда в фазе. */
export type SimActionKind = 'stationary' | 'move' | 'charge' | 'shoot' | 'fight' | 'test' | 'wait' | 'toggle';
export type SimActionDef = {
  id: string;
  label: string;
  en: string;
  kind: SimActionKind;
  /** причина, почему нельзя (по правилам); нет — можно */
  blocked?: string;
  /** подсказка под кнопкой */
  hint?: string;
  /** move: максимальная дистанция — фиксированная (″), или характеристика M (+ бросок) */
  distance?: { fixed?: number; move?: boolean; dice?: number; plus?: number };
  /** после манёвра юнит не должен быть связан боем */
  endUnengaged?: boolean;
  /** манёвр нападения: цели в пределах 12″, после — связан со всеми целями и ни с кем больше */
  chargeTargets?: boolean;
  /** манёвр должен закончиться в пределах этого расстояния от врага (AoS нападение ½″, KT Charge — 1″) */
  endNear?: number;
  /** не по правилам — можно завершить как неудачу (нападение «не удалось») */
  failable?: boolean;
  /** после манёвра отряд должен быть связан боем (40K: сближение, консолидация) */
  endEngaged?: boolean;
  /** каждый враг, связанный с отрядом в начале манёвра, остаётся связанным (40K 12.03, 12.08) */
  keepEngaged?: boolean;
  /** закончить в досягаемости цели и не связанным боем (40K: консолидация на цели, 12.08) */
  endObjective?: boolean;
  /** стоимость в AP / действиях активации (Kill Team, Warcry) */
  ap?: number;
  /** при начале: бросок D3 смертельных ран (AoS Retreat) */
  mortalD3?: boolean;
  /** что отметить у отряда, когда действие выполнено */
  mark?: keyof UnitFlags;
  /** источник правила (раздел основных правил) */
  rule: string;
};

export type UnitFlags = {
  /** манёвр в фазе движения этого хода */
  moved?: 'stationary' | 'normal' | 'advance' | 'fallback';
  charged?: boolean;
  shot?: boolean;
  fought?: boolean;
  pileIn?: boolean;
  consolidated?: boolean;
  /** под боевым шоком (до успешной проверки) */
  shocked?: boolean;
  /** активации (Kill Team, Warcry): потрачено AP / действий, действия этой активации, активация завершена */
  spent?: number;
  did?: string[];
  expended?: boolean;
  /** Kill Team: приказ */
  order?: 'engage' | 'conceal';
  /** Warcry: Wait первым действием — можно активировать ещё раз с 1 действием */
  waiting?: boolean;
  /** больше всего прошла модель отряда в этом ходу, ″ (40K [HEAVY]) */
  dist?: number;
  /** игрок отметил: правило армии (стратагема, аура) разрешает стрелять и нападать после продвижения / отступления */
  ruleAllows?: boolean;
};

export type SimContext = {
  phase: string;
  /** отряд армии, чей сейчас ход */
  active: boolean;
  placed: boolean;
  flags: UnitFlags;
  /** связан боем с врагом (радиус связывания) */
  engaged: boolean;
  /** расстояние до ближайшего вражеского отряда (от края базы до края), нет врагов на столе — null */
  nearestEnemy: number | null;
  /** характеристика M (самая медленная модель) */
  move: number | null;
  leadership: number | null;
  /** есть ли у отряда оружие ближнего боя / дальнего (для «Атаковать») — по умолчанию да */
  canShoot?: boolean;
  /** Kill Team: APL оперативника */
  apl?: number | null;
  /** 40K: оружие, ключевые слова и исключения отряда для стрельбы (нет — неизвестно, только подсказки) */
  shooting?: ShootProfile | null;
  /** до ближайшей цели (маркера), ″ — 40K консолидация на цели */
  objective?: number | null;
  /** AoS: у отряда есть оружие Shoot in Combat (нет — неизвестно) */
  shootInCombat?: boolean;
};

export type SimRules = {
  system: string;
  title: string;
  phases: SimPhase[];
  /** радиус связывания, ″ (по горизонтали) */
  engagement: number;
  /** фаза, в которой обе армии действуют (40K — бой) */
  bothArmies?: string[];
  actions: (ctx: SimContext) => SimActionDef[];
  source: string;
  /** активации по одному отряду, игроки по очереди (Kill Team, Warcry): фаза и бюджет AP / действий */
  activation?: { phase: string; budget: (ctx: SimContext) => number; unit: string };
  /** правило строя отряда (40K, AoS); нет — у отрядов одна модель (Kill Team, Warcry) */
  coherency?: CoherencyRule;
};

// ---------- кубы ----------

export const rollDice = (n: number, rnd: () => number = Math.random): number[] => Array.from({ length: n }, () => 1 + Math.floor(rnd() * 6));
export const diceSum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);

/** «6"» → 6, «20+"» → 20, «-» → null */
export function parseInches(s: string | null | undefined): number | null {
  const m = /(\d+(?:[.,]\d+)?)/.exec(s ?? '');
  return m ? Number(m[1]!.replace(',', '.')) : null;
}
/** «6+» → 6 */
export function parseTarget(s: string | null | undefined): number | null {
  const m = /(\d+)\s*\+?/.exec(s ?? '');
  return m ? Number(m[1]) : null;
}

// ---------- манёвр с ограничением ----------

/** Начало манёвра: где стояла каждая модель и сколько ей можно пройти. */
export type ActiveMove = {
  uid: string;
  action: SimActionDef;
  start: Record<string, Pt>;
  max: Record<string, number>;
  roll?: number[];
  /** цели нападения (uid) */
  targets?: string[];
  /** снимок отряда до манёвра — для «Отменить» */
  before: TAUnit;
  /** враги, связанные с отрядом в начале манёвра (uid) — для keepEngaged */
  startEngaged?: string[];
};

export function startMove(unit: TAUnit, action: SimActionDef, moves: (number | null)[], roll?: number[]): ActiveMove | null {
  const start: Record<string, Pt> = {};
  const max: Record<string, number> = {};
  const extra = roll ? diceSum(roll) : 0;
  const fallback = moves.find((x) => x != null) ?? null;
  unit.models.forEach((m, i) => {
    if (!m.at) return;
    start[m.id] = m.at;
    const d = action.distance ?? {};
    if (d.fixed != null) max[m.id] = d.fixed;
    else if (d.move) {
      const mv = moves[i] ?? fallback;
      if (mv != null) max[m.id] = mv + extra + (d.plus ?? 0);
    } else if (d.dice) max[m.id] = extra;
  });
  if (!Object.keys(start).length) return null;
  return { uid: unit.uid, action, start, max, ...(roll ? { roll } : {}), before: unit };
}

/** Сколько уже прошла модель (по прямой от начала манёвра). */
export const moved = (am: ActiveMove, id: string, at: Pt | null) => (at && am.start[id] ? dist(am.start[id]!, at) : 0);

/**
 * Сдвиг (dx, dy) от позиций `from`, урезанный так, чтобы ни одна из моделей `ids` не ушла дальше своего максимума
 * от начала манёвра. Возвращает долю s ∈ [0, 1] сдвига.
 */
export function clampShift(am: ActiveMove, from: Record<string, Pt>, ids: string[], dx: number, dy: number): number {
  const ok = (s: number) => ids.every((id) => {
    const p = from[id];
    const st = am.start[id];
    const mx = am.max[id];
    if (!p || !st || mx == null) return true;
    return dist(st, [p[0] + dx * s, p[1] + dy * s]) <= mx + 1e-6;
  });
  if (ok(1)) return 1;
  if (!ok(0)) return 0;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Расстояние между отрядами (от края базы до края) или null, если кто-то не на столе. */
export const unitGap = (a: readonly Placed[], b: readonly Placed[]) => (a.length && b.length ? unitToUnit([...a], [...b]).d : null);

/** Проверка конца манёвра: список нарушений (пусто — всё по правилам). */
export function checkMove(
  am: ActiveMove,
  rules: SimRules,
  unitBases: readonly Placed[],
  enemies: readonly { uid: string; name: string; bases: readonly Placed[] }[],
  /** ближайшая цель (маркер) после манёвра — для консолидации на цели */
  objective?: { inRange: boolean } | null,
): string[] {
  const out: string[] = [];
  const er = rules.engagement;
  const engagedWith = enemies.filter((e) => {
    const d = unitGap(unitBases, e.bases);
    return d != null && d <= er + 1e-6;
  });
  if (am.action.endUnengaged && engagedWith.length) out.push(tl(`ближе ${er}″ к врагу (${engagedWith.map((e) => e.name).join(', ')}) — нельзя закончить связанным боем`, `within ${er}″ of an enemy (${engagedWith.map((e) => e.name).join(', ')}) — cannot end engaged`));
  if (am.action.endNear != null) {
    const near = enemies.some((e) => {
      const d = unitGap(unitBases, e.bases);
      return d != null && d <= am.action.endNear! + 1e-6;
    });
    if (!near) out.push(tl(`нужно закончить в пределах ${String(am.action.endNear).replace('0.5', '½')}″ от врага`, `must end within ${String(am.action.endNear).replace('0.5', '½')}″ of an enemy`));
  }
  if (am.action.endEngaged && !engagedWith.length) out.push(tl(`нужно закончить связанным боем (в ${er}″ от врага)`, `must end engaged (within ${er}″ of an enemy)`));
  if (am.action.keepEngaged) {
    const lost = enemies.filter((e) => am.startEngaged?.includes(e.uid) && !engagedWith.includes(e));
    if (lost.length) out.push(tl(`нужно остаться в бою с: ${lost.map((e) => e.name).join(', ')}`, `must stay engaged with: ${lost.map((e) => e.name).join(', ')}`));
  }
  if (am.action.endObjective && !objective?.inRange) out.push(tl('нужно закончить в досягаемости цели', 'must end within range of an objective'));
  // строй (40K 03, AoS 15.1): отряд из нескольких моделей заканчивает манёвр в боевом построении
  if (rules.coherency && unitBases.length > 1) {
    const c = coherency(unitBases, rules.coherency);
    if (!c.ok) out.push(
        tl(
          `строй разорван: ${c.bad.length === 1 ? 'модель' : 'модели'} ${c.bad.map((i) => i + 1).join(', ')} — нужно ${String(rules.coherency.range).replace('0.5', '½').replace('.', ',')}″${rules.coherency.all ? ` и до каждой ${rules.coherency.all}″` : ''}`,
          `coherency broken: ${c.bad.length === 1 ? 'model' : 'models'} ${c.bad.map((i) => i + 1).join(', ')} — needs ${String(rules.coherency.range).replace('0.5', '½')}″${rules.coherency.all ? ` and ${rules.coherency.all}″ to every model` : ''}`,
        ),
      );
  }
  if (am.action.chargeTargets) {
    const targets = am.targets ?? [];
    const missing = enemies.filter((e) => targets.includes(e.uid) && !engagedWith.includes(e));
    const others = engagedWith.filter((e) => !targets.includes(e.uid));
    if (missing.length) out.push(tl(`не связан боем с целью: ${missing.map((e) => e.name).join(', ')}`, `not engaged with target: ${missing.map((e) => e.name).join(', ')}`));
    if (others.length) out.push(tl(`связан боем не с целью: ${others.map((e) => e.name).join(', ')}`, `engaged with a non-target: ${others.map((e) => e.name).join(', ')}`));
  }
  return out;
}

// ---------- Warhammer 40,000, 11-я редакция ----------

const ER_40K = 2;
const CORE = () => tl('Основные правила 40K, 11-я ред. (wh-rules.ru, данные 995)', 'Warhammer 40,000 Core Rules, 11th ed. (wh-rules.ru data 995)');

const PHASES_40K: SimPhase[] = [
  { id: 'command', get label() { return tl('Командование', 'Command'); }, en: 'Command' },
  { id: 'movement', get label() { return tl('Движение', 'Movement'); }, en: 'Movement' },
  { id: 'shooting', get label() { return tl('Стрельба', 'Shooting'); }, en: 'Shooting' },
  { id: 'charge', get label() { return tl('Нападение', 'Charge'); }, en: 'Charge' },
  { id: 'fight', get label() { return tl('Бой', 'Fight'); }, en: 'Fight' },
];

/** Переключатель: правило армии с условием (стратагема, аура, способность) разрешает стрелять и нападать после продвижения / отступления. */
function allowToggle(f: UnitFlags, sh: ShootProfile | null | undefined): SimActionDef {
  const names = sh?.conditional.length ? `: ${sh.conditional.join(', ')}` : tl(' (стратагема, аура)', ' (Stratagem, aura)');
  return { id: 'rule-allows', label: f.ruleAllows ? tl('Правило армии: да ✓', 'Army rule: yes ✓') : tl('Правило армии разрешает', 'Army rule allows'), en: 'Rule allows', kind: 'toggle', hint: f.moved === 'advance' ? tl(`стрелять и нападать после продвижения${names}`, `shoot and charge after Advancing${names}`) : tl(`стрелять и нападать после отступления${names}`, `shoot and charge after Falling Back${names}`), rule: '09.06, 09.07 «unless stated otherwise»' };
}

function actions40k(c: SimContext): SimActionDef[] {
  const f = c.flags;
  const notPlaced = c.placed ? undefined : tl('отряд не на столе', 'unit not on the table');
  const notActive = c.active ? undefined : tl('сейчас ход другой армии', "it is the other army's turn");
  const first = (...xs: (string | undefined | false)[]) => xs.find((x): x is string => !!x);
  switch (c.phase) {
    case 'command':
      return [
        {
          id: 'battleshock',
          label: tl('Проверка боевого шока', 'Battle-shock test'),
          en: 'Battle-shock roll',
          kind: 'test',
          blocked: first(notActive, c.leadership == null && tl('нет характеристики Ld', 'no Ld characteristic')),
          // 08.03: проверку делают отряды под боевым шоком и на половине численности или ниже; потери Test Army не считает
          hint: c.leadership != null ? `2D6 ≥ Ld ${c.leadership}+${f.shocked ? tl(' · сейчас под боевым шоком', ' · currently Battle-shocked') : tl(' · только если отряд на половине численности или ниже (08.03)', ' · only if the unit is Below Half-strength (08.03)')}` : undefined,
          rule: '08.03 Battle-shock; 01.07',
        },
      ];
    case 'movement': {
      const done = f.moved ? tl('отряд уже выбран для движения в этой фазе', 'unit already selected to move this phase') : undefined;
      const m = c.move != null ? `${c.move}″` : 'M';
      const sh = c.shooting;
      const advShoot = sh ? (sh.afterAdvance.shoot ? tl(`стрелять можно (${sh.afterAdvance.shoot})`, `can shoot (${sh.afterAdvance.shoot})`) : sh.assault ? tl('стрелять — только [ASSAULT]', 'shoot — [ASSAULT] only') : tl('стрелять нельзя: нет [ASSAULT]', 'cannot shoot: no [ASSAULT]')) : tl('стрелять — только [ASSAULT]', 'shoot — [ASSAULT] only');
      return [
        { id: 'normal', label: tl('Обычный манёвр', 'Normal move'), en: 'Normal move', kind: 'move', distance: { move: true }, endUnengaged: true, mark: 'moved', blocked: first(notPlaced, notActive, done, c.engaged && tl('отряд связан боем — только отступление', 'unit is engaged — Fall Back only'), c.move == null && tl('нет характеристики M', 'no M characteristic')), hint: tl(`до ${m}, закончить не ближе ${ER_40K}″ к врагу`, `up to ${m}, end more than ${ER_40K}″ from enemies`), rule: '09.05 Normal Move' },
        { id: 'advance', label: tl('Продвижение', 'Advance'), en: 'Advance move', kind: 'move', distance: { move: true, dice: 1 }, endUnengaged: true, mark: 'moved', blocked: first(notPlaced, notActive, done, c.engaged && tl('отряд связан боем', 'unit is engaged'), c.move == null && tl('нет характеристики M', 'no M characteristic')), hint: tl(`до ${m} + D6; потом ${sh?.afterAdvance.charge ? 'нападать можно' : 'нельзя нападать'}, ${advShoot} (10.05)`, `up to ${m} + D6; then ${sh?.afterAdvance.charge ? 'can charge' : 'cannot charge'}, ${advShoot} (10.05)`), rule: '09.06 Advance Move; 10.05' },
        { id: 'fallback', label: tl('Отступление', 'Fall Back'), en: 'Fall-back move', kind: 'move', distance: { move: true }, endUnengaged: true, mark: 'moved', blocked: first(notPlaced, notActive, done, !c.engaged && tl('только для отряда, связанного боем', 'only for an engaged unit'), c.move == null && tl('нет характеристики M', 'no M characteristic')), hint: tl(
          `до ${m}; потом ${sh?.afterFallBack.shoot ? `стрелять можно (${sh.afterFallBack.shoot})` : 'стрелять нельзя'}, ${sh?.afterFallBack.charge ? `нападать можно (${sh.afterFallBack.charge})` : 'нападать нельзя'}${f.shocked ? '; под боевым шоком — Desperate Escape: проверка опасности за каждую модель' : ''}`,
          `up to ${m}; then ${sh?.afterFallBack.shoot ? `can shoot (${sh.afterFallBack.shoot})` : 'cannot shoot'}, ${sh?.afterFallBack.charge ? `can charge (${sh.afterFallBack.charge})` : 'cannot charge'}${f.shocked ? '; Battle-shocked — Desperate Escape: a test for each model' : ''}`,
        ), rule: '09.07 Fall-back Move' },
        { id: 'stationary', label: tl('Остаться на месте', 'Remain Stationary'), en: 'Remain stationary', kind: 'stationary', mark: 'moved', blocked: first(notPlaced, notActive, done), rule: '09.04 Remain Stationary' },
      ];
    }
    case 'shooting': {
      const sh = c.shooting;
      const rule = f.ruleAllows;
      const advanced = f.moved === 'advance' && !sh?.afterAdvance.shoot && !rule;
      const fell = f.moved === 'fallback' && !sh?.afterFallBack.shoot && !rule;
      const why = first(
        notPlaced,
        notActive,
        f.shot && tl('отряд уже стрелял в этой фазе', 'unit already shot this phase'),
        fell && tl('после отступления стрелять нельзя (09.07)', 'cannot shoot after Falling Back (09.07)'),
        advanced && c.engaged && tl('продвигался и связан боем — стрелять нельзя (10.05, 10.06)', 'Advanced and engaged — cannot shoot (10.05, 10.06)'),
        advanced && !!sh && !sh.assault && tl('после продвижения — только штурмовая стрельба, а у отряда нет [ASSAULT] (10.05)', 'after Advancing — assault shooting only, and the unit has no [ASSAULT] (10.05)'),
        !advanced && c.engaged && !!sh && !sh.closeQuarters && !sh.monsterVehicle && tl('связан боем — нужна стрельба в ближнем бою: нет [CLOSE-QUARTERS] / [PISTOL] (10.06)', 'engaged — needs close-quarters shooting: no [CLOSE-QUARTERS] / [PISTOL] (10.06)'),
      );
      const note = advanced
        ? tl('штурмовая стрельба — только оружие [ASSAULT] (10.05)', 'assault shooting — [ASSAULT] weapons only (10.05)')
        : c.engaged
          ? sh?.monsterVehicle
            ? tl('стрельба в ближнем бою: MONSTER/VEHICLE — −1 к попаданию, кроме [CLOSE-QUARTERS] по своим противникам (10.06)', 'shooting while engaged: MONSTER/VEHICLE — −1 to hit, except [CLOSE-QUARTERS] against its opponents (10.06)')
            : tl('стрельба в ближнем бою: только [CLOSE-QUARTERS] / [PISTOL] и только по противникам в бою (10.06)', 'shooting while engaged: [CLOSE-QUARTERS] / [PISTOL] only, and only at engaged opponents (10.06)')
          : f.moved === 'advance' || f.moved === 'fallback'
            ? tl(
                `обычная стрельба по правилу «${(f.moved === 'advance' ? sh?.afterAdvance.shoot : sh?.afterFallBack.shoot) ?? 'армии'}»`,
                `normal shooting under the “${(f.moved === 'advance' ? sh?.afterAdvance.shoot : sh?.afterFallBack.shoot) ?? 'army'}” rule`,
              )
            : tl('выберите цель на столе', 'select a target on the table');
      const out: SimActionDef[] = [{ id: 'shoot', label: tl('Стрелять', 'Shoot'), en: 'Shoot', kind: 'shoot', mark: 'shot', blocked: why, hint: note, rule: '10.02–10.06 Shooting' }];
      if ((f.moved === 'advance' || f.moved === 'fallback') && !f.shot) out.push(allowToggle(f, sh));
      return out;
    }
    case 'charge': {
      const sh = c.shooting;
      const why = first(
        notPlaced,
        notActive,
        f.charged && tl('отряд уже нападал в этой фазе', 'unit already charged this phase'),
        c.engaged && tl('отряд связан боем', 'unit is engaged'),
        f.moved === 'advance' && !sh?.afterAdvance.charge && !f.ruleAllows && tl('после продвижения нападать нельзя (09.06)', 'cannot charge after Advancing (09.06)'),
        f.moved === 'fallback' && !sh?.afterFallBack.charge && !f.ruleAllows && tl('после отступления нападать нельзя (09.07)', 'cannot charge after Falling Back (09.07)'),
        (c.nearestEnemy == null || c.nearestEnemy > 12) && tl('нет врага в пределах 12″', 'no enemy within 12″'),
      );
      const out: SimActionDef[] = [
        { id: 'charge', label: tl('Нападение', 'Charge'), en: 'Charge', kind: 'charge', distance: { dice: 2 }, chargeTargets: true, failable: true, mark: 'charged', blocked: why, hint: tl('выберите цели в пределах 12″, бросок 2D6 — дистанция; закончить в бою со всеми целями (11.04)', 'select targets within 12″, roll 2D6 for distance; end engaged with every target (11.04)'), rule: '11.02 Charge; 11.04 Charge Move' },
      ];
      if ((f.moved === 'advance' || f.moved === 'fallback') && !f.charged) out.push(allowToggle(f, sh));
      return out;
    }
    case 'fight': {
      const canFight = c.engaged || f.charged;
      // 12.08: режим консолидации — по обстановке в её начале
      const er3 = c.nearestEnemy != null && c.nearestEnemy <= 3;
      const obj3 = c.objective != null && c.objective <= 3;
      const cons: Pick<SimActionDef, 'endEngaged' | 'keepEngaged' | 'endObjective' | 'endUnengaged' | 'hint'> = c.engaged
        ? { endEngaged: true, keepEngaged: true, hint: tl('продолжающаяся: до 3″, остаться в бою со всеми противниками', 'ongoing: up to 3″, stay engaged with all opponents') }
        : er3
          ? { endEngaged: true, hint: tl('боевая: до 3″, закончить в бою с врагом в 3″', 'engaging: up to 3″, end engaged with an enemy within 3″') }
          : obj3
            ? { endObjective: true, endUnengaged: true, hint: tl('на цели: до 3″, закончить в досягаемости цели, не в бою', 'objective: up to 3″, end within range of an objective, not engaged') }
            : { hint: tl('нет врага и цели в пределах 3″', 'no enemy or objective within 3″') };
      return [
        { id: 'pilein', label: tl('Сближение', 'Pile In'), en: 'Pile-in move', kind: 'move', distance: { fixed: 3 }, mark: 'pileIn', endEngaged: true, keepEngaged: true, blocked: first(notPlaced, f.pileIn && tl('уже было сближение', 'already piled in'), !canFight && tl('только связанный боем или нападавший отряд', 'only an engaged or charging unit')), hint: c.engaged ? tl('до 3″ к ближайшей цели; остаться в бою со всеми', 'up to 3″ toward the closest target; stay engaged with all') : tl('до 3″ к врагу в 5″; закончить связанным боем', 'up to 3″ toward an enemy within 5″; end engaged'), rule: '12.03 Pile-In Move' },
        { id: 'fight', label: tl('Сражаться', 'Fight'), en: 'Fight', kind: 'fight', mark: 'fought', blocked: first(notPlaced, f.fought && tl('отряд уже сражался', 'unit already fought'), !canFight && tl('отряд не связан боем', 'unit is not engaged')), hint: f.charged ? tl('нападал в этом ходу — Fights First', 'charged this turn — Fights First') : tl('выберите цель рядом', 'select a nearby target'), rule: '12.04–12.06 Fight' },
        { id: 'consolidate', label: tl('Консолидация', 'Consolidate'), en: 'Consolidation move', kind: 'move', distance: { fixed: 3 }, mark: 'consolidated', ...cons, blocked: first(notPlaced, f.consolidated && tl('уже была консолидация', 'already consolidated'), !(canFight || f.fought) && tl('только отряд, который мог сражаться', 'only a unit that was eligible to fight'), !c.engaged && !er3 && !obj3 && tl('нет врага и цели в пределах 3″ — консолидация невозможна (12.08)', 'no enemy or objective within 3″ — cannot consolidate (12.08)')), rule: '12.08 Consolidation Move' },
      ];
    }
    default:
      return [];
  }
}

export const rules40k: SimRules = {
  system: '40k',
  title: 'Warhammer 40,000',
  phases: PHASES_40K,
  engagement: ER_40K,
  bothArmies: ['fight'],
  actions: actions40k,
  get source() {
    return CORE();
  },
  coherency: COHERENCY_40K,
};
