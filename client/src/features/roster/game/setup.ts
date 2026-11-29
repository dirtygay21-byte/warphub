/**
 * Шаги подготовки к битве (G2.1) — в порядке правил колоды миссий Chapter Approved 2026-27:
 * игроки → типы армий (тайно, затем раскрытие) → раскладка → атакующий и защитник (бросок, победитель выбирает) →
 * вторичные миссии (тайно, затем раскрытие) → первый ход (бросок, победитель ходит первым) → начало битвы.
 * Экран подготовки и движок берут список шагов отсюда, поэтому «чего не хватает» везде одинаково.
 * Dominatus (DM1): + «Кампания» (фаза, локация, альянсы) после игроков и «Agenda и улучшения» после типов армий.
 */
import { tr } from '../engine/lang';
import { SEATS, type GameState } from './types';

export type SetupStepId = 'players' | 'campaign' | 'dispositions' | 'agendas' | 'layout' | 'roles' | 'secondaries' | 'first-turn';

export interface SetupStep {
  id: SetupStepId;
  title: string;
  done: boolean;
  /** чего не хватает для этого шага (пусто, если сделан) */
  missing: string[];
}

export function setupSteps(s: GameState): SetupStep[] {
  const name = (seat: 'p1' | 'p2') => s.players[seat].name;
  const disp = SEATS.filter((seat) => !s.players[seat].disposition).map((seat) => `${name(seat)}: ${tr('тип армии', 'Force Disposition')}`);
  const sec = SEATS.filter((seat) => !s.players[seat].secondaryMode).map((seat) => `${name(seat)}: ${tr('режим вторичных миссий', 'secondary mission mode')}`);
  const step = (id: SetupStepId, title: string, missing: string[]): SetupStep => ({ id, title, done: missing.length === 0, missing });
  const d = s.dominatus;
  // Dominatus (DM1): фаза и локация, альянсы — до типов армий; Agenda (по Briefing) и улучшения — после раскрытия
  const campaign = d
    ? [
        ...(d.locationId ? [] : [tr('фаза кампании и локация', 'campaign phase and location')]),
        ...SEATS.filter((seat) => !d.players[seat].alliance).map((seat) => `${name(seat)}: ${tr('альянс', 'alliance')}`),
        ...(d.players.p1.alliance && d.players.p1.alliance === d.players.p2.alliance ? [tr('игроки должны быть из разных альянсов', 'players must be from different alliances')] : []),
      ]
    : [];
  const agendas = d
    ? [
        ...SEATS.filter((seat) => d.players[seat].attempt === null).map((seat) => `${name(seat)}: ${tr('играть ли Agenda', 'play an Agenda or not')}`),
        ...(d.players.p1.attempt && d.players.p2.attempt ? SEATS.filter((seat) => !d.players[seat].agenda).map((seat) => `${name(seat)}: Agenda`) : []),
      ]
    : [];
  return [
    // G2.12: у каждого игрока должен быть ростер (свой или по коду)
    step('players', tr('Игроки и ростеры', 'Players and rosters'), SEATS.filter((seat) => s.players[seat].roster.source === 'none').map((seat) => `${name(seat)}: ${tr('ростер', 'roster')}`)),
    ...(d ? [step('campaign', tr('Кампания: фаза, локация, альянсы', 'Campaign: phase, location, alliances'), campaign)] : []),
    step('dispositions', tr('Типы армий', 'Force Dispositions'), s.dispositionsRevealed ? [] : disp.length ? disp : [tr('раскрытие типов армий', 'reveal Force Dispositions')]),
    ...(d ? [step('agendas', tr('Agenda и улучшения', 'Agendas and upgrades'), s.dispositionsRevealed ? agendas : [tr('раскрытие типов армий', 'reveal Force Dispositions')])] : []),
    step('layout', tr('Раскладка', 'Layout'), s.layoutId ? [] : [tr('раскладка', 'layout')]),
    step('roles', tr('Атакующий и защитник', 'Attacker and Defender'), s.players.p1.role ? [] : [tr('атакующий и защитник', 'Attacker and Defender')]),
    step('secondaries', tr('Вторичные миссии', 'Secondary missions'), s.secondariesRevealed ? [] : sec.length ? sec : [tr('раскрытие режимов вторичных', 'reveal secondary modes')]),
    step('first-turn', tr('Первый ход', 'First turn'), s.firstTurn ? [] : [tr('кто ходит первым', 'who goes first')]),
  ];
}

/** Первый несделанный шаг (null — всё готово, можно начинать битву). */
export function currentSetupStep(s: GameState): SetupStepId | null {
  return setupSteps(s).find((x) => !x.done)?.id ?? null;
}

/** Чего не хватает для начала битвы (пусто — можно начинать). */
export function setupMissing(s: GameState): string[] {
  return setupSteps(s).flatMap((x) => x.missing);
}
