/**
 * Ядро игры (G1.3): применение одного события к состоянию и проигрывание журнала.
 * Чистые функции: исходное состояние не меняется, ошибки возвращаются (ApplyResult), исключений нет.
 *
 * Права (основа для двух телефонов): событие с seat = null — общее (один телефон, подготовка);
 * событие с seat = p1/p2 может менять только данные своего места, а ходовые события — только активный игрок.
 */
import {
  GAME_SCHEMA,
  ROUNDS,
  SEATS,
  type ApplyResult,
  type DominatusPlayer,
  type DominatusState,
  type GameCatalog,
  type GameMode,
  type GameEvent,
  type GameState,
  type PlayerState,
  type PrimaryAt,
  type Round,
  type RollKey,
  type RollRef,
  type RollResult,
  type Seat,
} from './types';
import { commandPhasePending, drawCards, initDecks, noteCard, redrawWhenDrawn, swapCard } from './decks';
import { blockTurnOk, cardVp, primaryAtOk, primaryContext } from './scoring';
import { setupMissing } from './setup';
import { layoutPick, rollD6, rollOff } from './rng';
import { tr } from '../engine/lang';

export const other = (s: Seat): Seat => (s === 'p1' ? 'p2' : 'p1');

function newPlayer(seat: Seat, name: string): PlayerState {
  return {
    seat,
    name,
    roster: { source: 'none' },
    disposition: null,
    role: null,
    secondaryMode: null,
    fixed: null,
    battleReady: false,
    cp: 0,
    deck: [],
    shuffles: 0,
    active: [],
    drawn: 0,
    discarded: [],
    discardLog: [],
    scored: [],
    swapUsed: false,
    primaryScored: [],
    adjustments: [],
  };
}

/** Agenda Dominatus в игре: оба игрока решили играть Agenda (иначе — основные миссии колоды у обоих). */
export function agendasActive(state: GameState): boolean {
  const d = state.dominatus;
  return !!d && d.players.p1.attempt === true && d.players.p2.attempt === true;
}

const newDomPlayer = (): DominatusPlayer => ({ alliance: null, attempt: null, agenda: null, upgrades: [], achieved: null });

/**
 * Основная миссия места: по паре типов армий (null — пара не выбрана или не найдена);
 * в Dominatus, если оба играют Agenda, — выбранная Agenda игрока (правила Dominatus: Agenda заменяет основную миссию).
 */
export function primaryFor(state: GameState, seat: Seat, catalog: GameCatalog): string | null {
  if (agendasActive(state)) return state.dominatus!.players[seat].agenda;
  const a = state.players[seat].disposition;
  const b = state.players[other(seat)].disposition;
  if (!a || !b) return null;
  return matchupMission(catalog.matchups, a, b);
}

/** Основная миссия игрока с типом армии you против foe (таблица пар battlefield.json; «Поле боя» и игра — одна функция). */
export function matchupMission(matchups: GameCatalog['matchups'], you: string, foe: string): string | null {
  return matchups.find((m) => m.you === you && m.foe === foe)?.mission ?? null;
}

/** Раскладки пары типов армий (в battlefield.json пара хранится отсортированной). */
export function layoutsFor(state: GameState, catalog: GameCatalog): GameCatalog['layouts'] {
  const a = state.players.p1.disposition;
  const b = state.players.p2.disposition;
  if (!a || !b) return [];
  const key = [a, b].sort().join('|');
  return catalog.layouts.filter((l) => l.pair.join('|') === key).sort((x, y) => x.variant - y.variant);
}

const fail = (error: string): ApplyResult => ({ ok: false, error });

/** Состояние из первого события журнала (game-created). */
export function createGame(ev: GameEvent): ApplyResult {
  if (ev.type !== 'game-created') return fail(tr('Журнал должен начинаться с создания игры', 'The log must start with game creation'));
  if (ev.schema !== GAME_SCHEMA) return fail(tr(`Неизвестная версия игры: ${ev.schema} (ожидается ${GAME_SCHEMA})`, `Unknown game version: ${ev.schema} (expected ${GAME_SCHEMA})`));
  if (ev.seq !== 1) return fail(tr('Создание игры должно быть событием №1', 'Game creation must be event #1'));
  if (!ev.seed) return fail(tr('Нет seed игры', 'No game seed'));
  const mode: GameMode = ev.mode ?? 'standard';
  if (mode !== 'standard' && mode !== 'dominatus') return fail(tr('Неизвестный режим игры', 'Unknown game mode'));
  const dominatus: DominatusState | null =
    mode === 'dominatus'
      ? { phase: null, locationId: null, locationSource: null, locationRoll: null, locationDraws: 0, players: { p1: newDomPlayer(), p2: newDomPlayer() } }
      : null;
  return {
    ok: true,
    state: {
      schema: GAME_SCHEMA,
      mode,
      dominatus,
      id: ev.id,
      seed: ev.seed,
      createdAt: ev.at,
      stage: 'setup',
      players: { p1: newPlayer('p1', ev.names.p1 || tr('Игрок 1', 'Player 1')), p2: newPlayer('p2', ev.names.p2 || tr('Игрок 2', 'Player 2')) },
      primary: { p1: null, p2: null },
      layoutId: null,
      deploymentId: null,
      dispositionsRevealed: false,
      secondariesRevealed: false,
      rolls: {},
      rollCount: { roles: 0, 'first-turn': 0 },
      layoutDraws: 0,
      rolesSource: null,
      firstTurnSource: null,
      firstTurn: null,
      round: 1,
      activeSeat: null,
      step: 'start',
      drawsThisPhase: 0,
      discardCpTaken: false,
      endReason: null,
      concededBy: null,
      lastSeq: 1,
      reverted: [],
    },
  };
}

/** Применить событие. Порядок, права и этап проверяются здесь; логика колод и очков — в G1.4–G1.6. */
export function applyEvent(state: GameState, ev: GameEvent, catalog: GameCatalog): ApplyResult {
  if (ev.type === 'game-created') return fail(tr('Игра уже создана', 'The game is already created'));
  if (ev.seq !== state.lastSeq + 1) return fail(tr(`Нарушен порядок журнала: ожидалось событие №${state.lastSeq + 1}, пришло №${ev.seq}`, `Log order broken: expected event #${state.lastSeq + 1}, got #${ev.seq}`));
  if (ev.seat !== null && !SEATS.includes(ev.seat)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
  // после битвы — только итоги: «Конец битвы» основной миссии, поправки ПО, имя и Battle Ready
  if (state.stage === 'finished' && !['player-set', 'primary-scored', 'vp-adjusted', 'dom-achieved'].includes(ev.type)) return fail(tr('Битва уже закончена', 'The battle is already over'));

  const s = structuredClone(state) as GameState;
  s.lastSeq = ev.seq;
  const own = (target: Seat) => ev.seat === null || ev.seat === target;
  const inSetup = s.stage === 'setup';
  const refreshPrimary = () => {
    s.primary = { p1: primaryFor(s, 'p1', catalog), p2: primaryFor(s, 'p2', catalog) };
    // раскладка относится к паре типов армий: другая пара — раскладку нужно выбрать заново
    if (s.layoutId && !layoutsFor(s, catalog).some((l) => l.id === s.layoutId)) {
      s.layoutId = null;
      s.deploymentId = null;
    }
  };

  switch (ev.type) {
    case 'player-set': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Можно менять только свои данные', 'You can only change your own data'));
      const p = s.players[ev.target];
      const { name, roster, disposition, battleReady } = ev.patch;
      if ((roster !== undefined || disposition !== undefined) && !inSetup) return fail(tr('Ростер и тип армии меняются только до начала битвы', 'Roster and Force Disposition can only change before the battle'));
      if ((roster !== undefined || disposition !== undefined) && s.dispositionsRevealed) return fail(tr('Типы армий уже раскрыты — ростер и тип армии не меняются', 'Force Dispositions are revealed — roster and Force Disposition can no longer change'));
      if (disposition != null && !catalog.matchups.some((m) => m.you === disposition)) return fail(tr(`Неизвестный тип армии: ${disposition}`, `Unknown Force Disposition: ${disposition}`));
      // G2.12: ростер обязателен; типы армий — только те, что дают его детачменты
      if (roster !== undefined && roster.source !== 'none') {
        if (!roster.dispositions?.length) return fail(tr('В ростере нет детачмента с типом армии (Force Disposition)', 'The roster has no Detachment with a Force Disposition'));
        const bad = roster.dispositions.find((d) => !catalog.matchups.some((m) => m.you === d));
        if (bad) return fail(tr(`Неизвестный тип армии в ростере: ${bad}`, `Unknown Force Disposition in the roster: ${bad}`));
      }
      const nextRoster = roster ?? p.roster;
      if (disposition != null) {
        if (nextRoster.source === 'none') return fail(tr('Сначала выберите ростер игрока', 'Choose the player roster first'));
        if (!nextRoster.dispositions?.includes(disposition)) return fail(tr('Этот тип армии не даёт ни один детачмент ростера', 'No Detachment in the roster gives this Force Disposition'));
      }
      if (name !== undefined) p.name = name.trim() || p.name;
      if (roster !== undefined) {
        p.roster = roster;
        // прежний тип армии, которого новый ростер не даёт, сбрасывается
        if (disposition === undefined && p.disposition && !roster.dispositions?.includes(p.disposition)) {
          p.disposition = null;
          refreshPrimary();
        }
      }
      if (battleReady !== undefined) p.battleReady = battleReady;
      if (disposition !== undefined) {
        p.disposition = disposition;
        refreshPrimary();
      }
      break;
    }
    case 'secondary-chosen': {
      if (!inSetup) return fail(tr('Вторичные миссии выбираются до начала битвы', 'Secondary missions are chosen before the battle'));
      if (!own(ev.target)) return fail(tr('Можно выбрать только свои вторичные миссии', 'You can only choose your own secondary missions'));
      if (!s.players.p1.role) return fail(tr('Сначала определите атакующего и защитника', 'Determine the Attacker and Defender first'));
      if (s.secondariesRevealed) return fail(tr('Выбор вторичных уже раскрыт', 'Secondary choices are already revealed'));
      const p = s.players[ev.target];
      if (ev.mode === 'fixed') {
        const f = ev.fixed;
        if (!f || f.length !== 2 || f[0] === f[1]) return fail(tr('Для фиксированного режима выберите две разные карты', 'Choose two different cards for Fixed mode'));
        for (const id of f) {
          const c = catalog.cards.find((x) => x.id === id);
          if (!c || c.type !== 'secondary') return fail(tr(`Нет вторичной миссии ${id}`, `No secondary mission ${id}`));
          if (!c.modes?.includes('fixed')) return fail(tr(`${c.name} нельзя взять фиксированной`, `${c.name} cannot be taken as Fixed`));
        }
        p.fixed = [f[0], f[1]];
      } else if (ev.mode === 'tactical') {
        if (ev.fixed) return fail(tr('В тактическом режиме фиксированные карты не выбираются', 'Fixed cards are not chosen in Tactical mode'));
        p.fixed = null;
      } else return fail(tr('Неизвестный режим вторичных миссий', 'Unknown secondary mission mode'));
      p.secondaryMode = ev.mode;
      break;
    }
    case 'dom-location-set': {
      const d = s.dominatus;
      if (!d || !catalog.dominatus) return fail(tr('Это не битва Dominatus', 'This is not a Dominatus battle'));
      if (!inSetup) return fail(tr('Локация выбирается до начала битвы', 'The location is chosen before the battle'));
      if (ev.seat !== null) return fail(tr('Фазу и локацию задаёт Warmaster — общее событие', 'Phase and location are set by the Warmaster — a shared event'));
      if (![1, 2, 3].includes(ev.phase)) return fail(tr('Фаза кампании — 1, 2 или 3', 'Campaign phase is 1, 2 or 3'));
      const loc = catalog.dominatus.locations.find((l) => l.id === ev.locationId);
      if (!loc) return fail(tr('Неизвестная локация', 'Unknown location'));
      if (loc.phase !== ev.phase) return fail(tr('Эта локация из другой фазы кампании', 'This location is from another campaign phase'));
      let roll: number | null = null;
      if (ev.source === 'random') {
        if (!ev.roll || ev.roll.attempt !== d.locationDraws) return fail(tr(`Ожидался бросок №${d.locationDraws + 1}`, `Expected roll #${d.locationDraws + 1}`));
        roll = rollD6(s.seed, `location-${ev.phase}`, ev.roll.attempt);
        if (roll < loc.rolls[0] || roll > loc.rolls[1]) return fail(tr('Локация не совпадает с броском D6', 'The location does not match the D6 roll'));
        d.locationDraws += 1;
      } else if (ev.roll) return fail(tr('Бросок указан, а выбор отмечен как ручной', 'A roll is given but the choice is marked manual'));
      // другая фаза — выбранные Agenda больше не подходят
      if (d.phase !== ev.phase) for (const seat of SEATS) d.players[seat].agenda = null;
      d.phase = ev.phase;
      d.locationId = loc.id;
      d.locationSource = ev.source;
      d.locationRoll = roll;
      refreshPrimary();
      break;
    }
    case 'dom-player-set': {
      const d = s.dominatus;
      if (!d || !catalog.dominatus) return fail(tr('Это не битва Dominatus', 'This is not a Dominatus battle'));
      if (!inSetup) return fail(tr('Альянс, Agenda и улучшения выбираются до начала битвы', 'Alliance, Agenda and upgrades are chosen before the battle'));
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Менять можно только свои данные', 'You can only change your own data'));
      const p = d.players[ev.target];
      const patch = ev.patch;
      if ('achieved' in patch) return fail(tr('Agenda Achieved отмечается после битвы', 'Agenda Achieved is marked after the battle'));
      if (patch.alliance !== undefined) {
        if (patch.alliance !== null && !catalog.dominatus.alliances.includes(patch.alliance)) return fail(tr('Неизвестный альянс', 'Unknown alliance'));
        if (patch.alliance !== p.alliance) p.agenda = null;
        p.alliance = patch.alliance;
      }
      if (patch.attempt !== undefined) {
        if (patch.attempt !== null && typeof patch.attempt !== 'boolean') return fail(tr('Решение по Agenda — да или нет', 'The Agenda decision is yes or no'));
        p.attempt = patch.attempt;
        if (patch.attempt === false) p.agenda = null;
      }
      if (patch.agenda !== undefined) {
        if (patch.agenda !== null) {
          if (!s.dispositionsRevealed) return fail(tr('Agenda выбирается после раскрытия типов армий (Briefing)', 'The Agenda is chosen after Force Dispositions are revealed (Briefing)'));
          if (p.attempt !== true) return fail(tr('Сначала решите играть Agenda', 'Decide to play an Agenda first'));
          const card = catalog.cards.find((c) => c.id === patch.agenda);
          if (!card?.agenda) return fail(tr('Неизвестная Agenda', 'Unknown Agenda'));
          if (card.alliance !== p.alliance) return fail(tr('Agenda другого альянса', 'Agenda of another alliance'));
          if (card.phase !== d.phase) return fail(tr('Agenda другой фазы кампании', 'Agenda of another campaign phase'));
        }
        p.agenda = patch.agenda;
      }
      if (patch.upgrades !== undefined) {
        const list = patch.upgrades;
        if (!Array.isArray(list)) return fail(tr('Неверный список улучшений', 'Invalid upgrade list'));
        const limit = d.locationId === 'titangrave' ? catalog.dominatus.limits.upgradesTitangrave : catalog.dominatus.limits.upgradesPerBattle;
        if (list.length > limit) return fail(tr(`Не больше ${limit} улучшений в битве`, `No more than ${limit} upgrades per battle`));
        const cards = new Set<string>();
        const units = new Set<string>();
        for (const u of list) {
          if (!u || typeof u.card !== 'string' || typeof u.unit !== 'string' || !u.unit.trim()) return fail(tr('У улучшения нужны карта и отряд', 'An upgrade needs a card and a unit'));
          if (!catalog.dominatus.upgrades.includes(u.card)) return fail(tr(`Неизвестная карта улучшения: ${u.card}`, `Unknown upgrade card: ${u.card}`));
          if (cards.has(u.card)) return fail(tr('Одну карту нельзя назначить дважды', 'A card cannot be assigned twice'));
          if (units.has(u.unit.trim())) return fail(tr('У отряда может быть только одно улучшение', 'A unit can have only one upgrade'));
          cards.add(u.card);
          units.add(u.unit.trim());
        }
        p.upgrades = list.map((u) => ({ card: u.card, unit: u.unit.trim() }));
      }
      refreshPrimary();
      break;
    }
    case 'dom-achieved': {
      const d = s.dominatus;
      if (!d) return fail(tr('Это не битва Dominatus', 'This is not a Dominatus battle'));
      if (s.stage !== 'finished') return fail(tr('Agenda Achieved отмечается после битвы', 'Agenda Achieved is marked after the battle'));
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Отмечать можно только свою Agenda', 'You can only mark your own Agenda'));
      if (!agendasActive(s)) return fail(tr('В этой битве Agenda не играли', 'No Agendas were played in this battle'));
      if (![0, 1, 2].includes(ev.cards)) return fail(tr('Карт Agenda Achieved — 0, 1 или 2', 'Agenda Achieved cards: 0, 1 or 2'));
      d.players[ev.target].achieved = ev.cards;
      break;
    }
    case 'dispositions-revealed': {
      if (!inSetup) return fail(tr('Типы армий раскрываются до начала битвы', 'Force Dispositions are revealed before the battle'));
      if (ev.seat !== null) return fail(tr('Раскрытие — общее событие', 'Reveal is a shared event'));
      if (s.dispositionsRevealed) return fail(tr('Типы армий уже раскрыты', 'Force Dispositions are already revealed'));
      for (const p of Object.values(s.players)) if (!p.disposition) return fail(tr(`${p.name}: не выбран тип армии`, `${p.name}: no Force Disposition chosen`));
      s.dispositionsRevealed = true;
      break;
    }
    case 'layout-set': {
      if (!inSetup) return fail(tr('Раскладка выбирается до начала битвы', 'The layout is chosen before the battle'));
      if (!s.dispositionsRevealed) return fail(tr('Сначала раскройте типы армий', 'Reveal Force Dispositions first'));
      if (s.players.p1.role) return fail(tr('Атакующий и защитник уже определены — раскладку не поменять', 'Attacker and Defender are set — the layout cannot change'));
      const opts = layoutsFor(s, catalog);
      const l = opts.find((x) => x.id === ev.layoutId);
      if (!l) return fail(tr('Эта раскладка не подходит к паре типов армий', 'This layout does not fit the Force Disposition pair'));
      if (ev.source === 'random') {
        if (!ev.roll || !Number.isInteger(ev.roll.attempt)) return fail(tr('Для случайной раскладки нужен номер выбора', 'A random layout needs a draw number'));
        if (ev.roll.attempt !== s.layoutDraws) return fail(tr(`Ожидался случайный выбор №${s.layoutDraws + 1}`, `Expected random draw #${s.layoutDraws + 1}`));
        if (opts[layoutPick(s.seed, ev.roll.attempt, opts.length)]!.id !== l.id) return fail(tr('Случайная раскладка не совпадает с жребием', 'The random layout does not match the draw'));
        s.layoutDraws += 1;
      } else if (ev.roll) return fail(tr('Жребий указан, а выбор отмечен как ручной', 'A draw is given but the choice is marked manual'));
      s.layoutId = l.id;
      s.deploymentId = l.deployment;
      break;
    }
    case 'roles-set': {
      if (!inSetup) return fail(tr('Атакующий и защитник определяются до начала битвы', 'Attacker and Defender are set before the battle'));
      if (!s.layoutId) return fail(tr('Сначала выберите раскладку', 'Choose the layout first'));
      if (s.secondariesRevealed) return fail(tr('Вторичные уже раскрыты — атакующего и защитника не поменять', 'Secondaries are revealed — Attacker and Defender cannot change'));
      if (!SEATS.includes(ev.attacker)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (ev.source === 'random') {
        const r = applyRoll(s, 'roles', ev.roll);
        if (typeof r === 'string') return fail(r);
        // правило: победитель броска решает, кто атакующий, а кто защитник
        if (ev.seat !== null && ev.seat !== r.winner) return fail(tr('Атакующего и защитника выбирает победитель броска', 'The roll-off winner chooses Attacker and Defender'));
      } else if (ev.roll) return fail(tr('Бросок указан, а выбор отмечен как ручной', 'A roll is given but the choice is marked manual'));
      s.players[ev.attacker].role = 'attacker';
      s.players[other(ev.attacker)].role = 'defender';
      s.rolesSource = ev.source;
      break;
    }
    case 'secondaries-revealed': {
      if (!inSetup) return fail(tr('Вторичные раскрываются до начала битвы', 'Secondaries are revealed before the battle'));
      if (ev.seat !== null) return fail(tr('Раскрытие — общее событие', 'Reveal is a shared event'));
      if (s.secondariesRevealed) return fail(tr('Вторичные уже раскрыты', 'Secondaries are already revealed'));
      for (const p of Object.values(s.players)) if (!p.secondaryMode) return fail(tr(`${p.name}: не выбран режим вторичных миссий`, `${p.name}: no secondary mission mode chosen`));
      s.secondariesRevealed = true;
      break;
    }
    case 'first-turn-set': {
      if (!inSetup) return fail(tr('Первый ход определяется до начала битвы', 'The first turn is decided before the battle'));
      if (!s.secondariesRevealed) return fail(tr('Сначала раскройте вторичные миссии', 'Reveal secondary missions first'));
      if (!SEATS.includes(ev.first)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (ev.source === 'random') {
        const r = applyRoll(s, 'first-turn', ev.roll);
        if (typeof r === 'string') return fail(r);
        // правило: победитель броска ходит первым
        if (ev.first !== r.winner) return fail(tr('Первым ходит победитель броска', 'The roll-off winner goes first'));
      } else if (ev.roll) return fail(tr('Бросок указан, а выбор отмечен как ручной', 'A roll is given but the choice is marked manual'));
      s.firstTurn = ev.first;
      s.firstTurnSource = ev.source;
      break;
    }
    case 'battle-started': {
      if (!inSetup) return fail(tr('Битва уже идёт', 'The battle is already in progress'));
      if (ev.seat !== null) return fail(tr('Начало битвы — общее событие', 'Starting the battle is a shared event'));
      const miss = setupMissing(s);
      if (miss.length) return fail(tr(`Не готово: ${miss.join(', ')}`, `Not ready: ${miss.join(', ')}`));
      s.stage = 'battle';
      s.round = 1;
      s.activeSeat = s.firstTurn;
      s.step = 'start';
      initDecks(s, catalog);
      break;
    }
    case 'command-phase-started': {
      const e = turnCheck(s, ev.seat, 'start');
      if (e) return fail(e);
      s.step = 'command';
      s.drawsThisPhase = 0;
      // Core Rules 08.02 «Получение базовых CP»: в каждую фазу командования оба игрока получают 1 CP
      for (const seat of SEATS) s.players[seat].cp += 1;
      break;
    }
    case 'command-phase-ended': {
      const e = turnCheck(s, ev.seat, 'command');
      if (e) return fail(e);
      const pending = commandPhasePending(s, s.activeSeat!, catalog);
      if (pending) return fail(pending);
      s.step = 'main';
      break;
    }
    case 'turn-ended': {
      const e = turnCheck(s, ev.seat, 'main');
      if (e) return fail(e);
      const second = s.activeSeat !== s.firstTurn;
      if (!second) s.activeSeat = other(s.activeSeat!);
      else if (s.round < ROUNDS) {
        s.round = (s.round + 1) as Round;
        s.activeSeat = s.firstTurn;
      } else {
        s.stage = 'finished';
        s.endReason = 'rounds';
        s.activeSeat = null;
      }
      s.step = 'start';
      s.discardCpTaken = false;
      break;
    }
    case 'battle-ended': {
      if (s.stage !== 'battle') return fail(tr('Битва не идёт', 'The battle is not in progress'));
      if (ev.reason === 'rounds') return fail(tr('Битва по раундам заканчивается сама после пятого раунда', 'A battle by rounds ends by itself after battle round 5'));
      if (ev.reason !== 'concede' && ev.reason !== 'manual') return fail(tr('Неизвестная причина окончания', 'Unknown end reason'));
      if (ev.reason === 'concede' && (!ev.by || !SEATS.includes(ev.by))) return fail(tr('Укажите, кто сдался', 'Specify who conceded'));
      // два телефона: сдаться можно только за себя (общий телефон — за любого)
      if (ev.reason === 'concede' && ev.seat !== null && ev.seat !== ev.by) return fail(tr('Сдаться можно только за себя', 'You can only concede for yourself'));
      if (ev.reason === 'manual' && ev.by) return fail(tr('Окончание по договорённости — без сдавшегося', 'Ending by agreement has no conceding player'));
      s.concededBy = ev.reason === 'concede' ? ev.by! : null;
      s.stage = 'finished';
      s.endReason = ev.reason;
      s.activeSeat = null;
      s.step = 'start';
      break;
    }
    case 'cards-drawn': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Тянуть карты можно только себе', 'You can only draw cards for yourself'));
      const e = drawCards(s, ev.target, ev.cards, ev.source);
      if (e) return fail(e);
      break;
    }
    case 'card-redrawn': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Менять можно только свои карты', 'You can only change your own cards'));
      const e =
        ev.reason === 'swap'
          ? swapCard(s, ev.target, ev.card, ev.replacement, ev.shuffleBack, ev.source)
          : ev.reason === 'when-drawn'
            ? redrawWhenDrawn(s, ev.target, ev.card, ev.replacement, ev.shuffleBack, ev.source, catalog)
            : tr('Неизвестная причина замены', 'Unknown swap reason');
      if (e) return fail(e);
      break;
    }
    case 'card-scored': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Засчитывать можно только свои карты', 'You can only score your own cards'));
      if (s.stage !== 'battle' || s.step !== 'main') return fail(tr('Вторичные миссии засчитываются в конце хода', 'Secondary missions are scored at the end of the turn'));
      const p = s.players[ev.target];
      if (!p.active.some((a) => a.id === ev.card)) return fail(tr('Этой карты нет среди активных', 'This card is not among the active ones'));
      if (p.scored.some((x) => x.id === ev.card && x.round === s.round && x.turn === s.activeSeat)) return fail(tr('Эта карта уже засчитана в этот ход', 'This card is already scored this turn'));
      const card = catalog.cards.find((c) => c.id === ev.card);
      if (!card) return fail(tr(`Нет карты ${ev.card}`, `No card ${ev.card}`));
      const r = cardVp({ card, picks: ev.picks, round: s.round, mode: p.secondaryMode });
      if ('error' in r) return fail(r.error);
      // чей ход: карта указывает, в конце чьего хода засчитывается блок
      const ownTurn = s.activeSeat === ev.target;
      const lastTurn = s.round === ROUNDS && s.activeSeat !== s.firstTurn;
      for (const pk of ev.picks) {
        const t = card.blocks[pk.block]!.turn;
        if (!blockTurnOk(t, ownTurn, lastTurn))
          return fail(t === 'own' ? tr('Этот блок засчитывается в конце вашего хода', 'This block is scored at the end of your turn') : tr('Этот блок засчитывается в конце хода противника (или в конце 5-го раунда)', "This block is scored at the end of your opponent's turn (or at the end of battle round 5)"));
      }
      const n = p.active.find((a) => a.id === ev.card)!.n;
      p.scored.push({ id: ev.card, round: s.round, turn: s.activeSeat!, ...(n != null ? { n } : {}), vp: r.vp, picks: ev.picks.map((x) => ({ ...x })) });
      // тактическая карта выполнена и уходит из игры; фиксированная остаётся активной всю битву
      if (p.secondaryMode === 'tactical') p.active = p.active.filter((a) => a.id !== ev.card);
      break;
    }
    case 'card-discarded': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Сбрасывать можно только свои карты', 'You can only discard your own cards'));
      const p = s.players[ev.target];
      if (p.secondaryMode !== 'tactical') return fail(tr('Фиксированные вторичные миссии не сбрасываются', 'Fixed secondary missions cannot be discarded'));
      if (s.stage !== 'battle' || s.activeSeat !== ev.target || s.step !== 'main') return fail(tr('Сбросить карты можно в конце своего хода', 'Cards can be discarded at the end of your turn'));
      const gone = p.active.find((a) => a.id === ev.card);
      if (!gone) return fail(tr('Этой карты нет среди активных', 'This card is not among the active ones'));
      if (ev.forCp) {
        if (s.discardCpTaken) return fail(tr('1 CP за сброс в этот ход уже получен', '1CP for a discard this turn already gained'));
        p.cp += 1;
        s.discardCpTaken = true;
      }
      p.active = p.active.filter((a) => a.id !== ev.card);
      p.discarded.push(ev.card);
      p.discardLog.push({ id: ev.card, round: s.round, ...(gone.n != null ? { n: gone.n } : {}), why: 'discard', cp: ev.forCp ? 1 : 0 });
      break;
    }
    case 'cp-changed': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('CP можно менять только себе', 'You can only change your own CP'));
      if (ev.reason === 'discard' || ev.reason === 'swap') return fail(tr('CP за сброс и замену карты начисляются автоматически', 'CP for discards and swaps are applied automatically'));
      if (!['base', 'stratagem', 'other'].includes(ev.reason)) return fail(tr('Неизвестная причина изменения CP', 'Unknown CP change reason'));
      if (!Number.isInteger(ev.delta) || ev.delta === 0 || Math.abs(ev.delta) > 10) return fail(tr('Изменение CP — целое число от −10 до 10, не ноль', 'A CP change is a whole number from −10 to 10, not zero'));
      const p = s.players[ev.target];
      if (p.cp + ev.delta < 0) return fail(tr(`Не хватает CP: есть ${p.cp}`, `Not enough CP: you have ${p.cp}`));
      p.cp += ev.delta;
      break;
    }
    case 'card-noted': {
      if (s.stage !== 'battle') return fail(tr('Битва не идёт', 'The battle is not in progress'));
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Заметки — только к своим картам', 'Notes only on your own cards'));
      const e = noteCard(s, ev.target, ev.card, ev.note);
      if (e) return fail(e);
      break;
    }
    case 'primary-scored': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Засчитывать можно только свою основную миссию', 'You can only score your own primary mission'));
      const end = s.stage === 'finished';
      if (!end && (s.stage !== 'battle' || s.step === 'start')) return fail(tr('Основная миссия засчитывается в фазе командования, в конце хода или в конце битвы', 'The primary mission is scored in the Command phase, at the end of a turn or at the end of the battle'));
      const id = s.primary[ev.target];
      const card = id ? catalog.cards.find((c) => c.id === id) : undefined;
      if (!card) return fail(tr('Основная миссия не определена', 'The primary mission is not set'));
      const round: Round = end ? (ROUNDS as Round) : s.round;
      const r = cardVp({ card, picks: ev.picks, round, endOfBattle: end });
      if ('error' in r) return fail(r.error);
      // когда: конец вашего хода, фазы командования, любого хода, конца раунда (Agenda Dominatus), конец битвы
      const ctx = primaryContext(s, ev.target, end);
      for (const pk of ev.picks) {
        const at = card.blocks[pk.block]!.at;
        if (!primaryAtOk(at, ctx)) return fail(tr(`Этот блок засчитывается: ${AT_RU[at!]}`, `This block is scored ${AT_EN[at!]}`));
      }
      const turn = end ? null : s.activeSeat;
      const p = s.players[ev.target];
      const same = p.primaryScored.filter((x) => x.round === round && x.turn === turn && x.end === end);
      if (ev.picks.some((k) => same.some((x) => x.picks.some((y) => y.block === k.block && y.row === k.row))))
        return fail(end ? tr('Эта строка уже засчитана в конце битвы', 'This line is already scored at the end of the battle') : tr('Эта строка уже засчитана в этот ход', 'This line is already scored this turn'));
      p.primaryScored.push({ round, turn, end, vp: r.vp, picks: ev.picks.map((x) => ({ ...x })) });
      break;
    }
    case 'vp-adjusted': {
      if (!SEATS.includes(ev.target)) return fail(tr('Неизвестное место игрока', 'Unknown player seat'));
      if (!own(ev.target)) return fail(tr('Поправлять можно только свои ПО', 'You can only adjust your own VP'));
      if (s.stage === 'setup') return fail(tr('ПО поправляются во время или после битвы', 'VP are adjusted during or after the battle'));
      if (ev.kind !== 'primary' && ev.kind !== 'secondary') return fail(tr('Неизвестный вид ПО', 'Unknown VP kind'));
      if (!Number.isInteger(ev.delta) || ev.delta === 0 || Math.abs(ev.delta) > 50) return fail(tr('Поправка — целое число от −50 до 50, не ноль', 'An adjustment is a whole number from −50 to 50, not zero'));
      const note = ev.note.trim();
      if (!note || note.length > 200) return fail(tr('Укажите причину поправки (до 200 символов)', 'Give a reason for the adjustment (up to 200 characters)'));
      s.players[ev.target].adjustments.push({ round: s.stage === 'finished' ? (ROUNDS as Round) : s.round, kind: ev.kind, delta: ev.delta, note });
      break;
    }
    case 'event-reverted':
      // отмене нужна история состояний — её применяет replay (см. ниже)
      return fail(tr('Отмена применяется только при проигрывании журнала', 'Undo is applied only when replaying the log'));
    default:
      return fail(tr(`Неизвестное событие «${(ev as { type: string }).type}»`, `Unknown event “${(ev as { type: string }).type}”`));
  }
  return { ok: true, state: s };
}

/**
 * Бросок «кто выше» по seed: номер броска должен быть следующим для этого вида (отмена возвращает счётчик —
 * повторный бросок после отмены даёт те же кубики). Результат записывается в состояние.
 */
function applyRoll(s: GameState, key: RollKey, roll: RollRef | undefined): RollResult | string {
  if (!roll || !Number.isInteger(roll.attempt)) return tr('Для случайного выбора нужен бросок', 'A random choice needs a roll');
  if (roll.attempt !== s.rollCount[key]) return tr(`Ожидался бросок №${s.rollCount[key] + 1}`, `Expected roll #${s.rollCount[key] + 1}`);
  const r = rollOff(s.seed, key, roll.attempt);
  const result: RollResult = { attempt: roll.attempt, rolls: r.rolls, winner: r.winner };
  s.rolls[key] = result;
  s.rollCount[key] += 1;
  return result;
}

const AT_EN: Record<PrimaryAt, string> = {
  'own-turn': 'at the end of your turn',
  'own-command': 'at the end of your Command phase',
  'own-command-r5-turn': 'at the end of your Command phase (in battle round 5 — at the end of your turn)',
  'any-turn': 'at the end of either turn',
  'round-end': 'at the end of the battle round (after the second player’s turn)',
  'battle-end': 'at the end of the battle',
};
const AT_RU: Record<PrimaryAt, string> = {
  'own-turn': 'в конце вашего хода',
  'own-command': 'в конце вашей фазы командования',
  'own-command-r5-turn': 'в конце вашей фазы командования (в 5-м раунде — в конце вашего хода)',
  'any-turn': 'в конце любого хода',
  'round-end': 'в конце раунда (после хода второго игрока)',
  'battle-end': 'в конце битвы',
};

/** Ход идёт, шаг подходящий, событие от активного игрока (или общее). */
function turnCheck(s: GameState, seat: Seat | null, step: GameState['step']): string | null {
  if (s.stage !== 'battle') return tr('Битва не идёт', 'The battle is not in progress');
  if (seat !== null && seat !== s.activeSeat) return tr('Сейчас ход другого игрока', "It is the other player's turn");
  if (s.step !== step) {
    const now = {
      start: tr('фаза командования ещё не начата', 'the Command phase has not started yet'),
      command: tr('идёт фаза командования', 'the Command phase is in progress'),
      main: tr('фаза командования уже закончилась', 'the Command phase is already over'),
    }[s.step];
    return tr(`Не по порядку: ${now}`, `Out of order: ${now}`);
  }
  return null;
}

/**
 * Проиграть журнал целиком. Ошибка — с номером события, на котором журнал не применился.
 *
 * Отмена (event-reverted) — как стек: отменяется только последнее действующее событие (не отменённое и не
 * создание игры); повторная отмена снимает следующее. Отменить можно своё событие или общее (seat = null).
 * Журнал не переписывается: отменённое событие остаётся в нём, а состояние возвращается к снимку до него —
 * поэтому повторное взятие карты после отмены даёт те же карты (колода из того же снимка).
 */
export function replay(events: readonly GameEvent[], catalog: GameCatalog): ApplyResult & { seq?: number } {
  if (!events.length) return fail(tr('Журнал пуст', 'The log is empty'));
  const ids = new Set<string>();
  const first = createGame(events[0]!);
  if (!first.ok) return { ...first, seq: events[0]!.seq };
  ids.add(events[0]!.id);
  // стек действующих событий: снимок состояния после каждого
  const stack: { ev: GameEvent; state: GameState }[] = [{ ev: events[0]!, state: first.state }];
  let state = first.state;
  for (const ev of events.slice(1)) {
    if (ids.has(ev.id)) return { ok: false, error: tr(`Повтор события ${ev.id}`, `Duplicate event ${ev.id}`), seq: ev.seq };
    ids.add(ev.id);
    if (ev.type === 'event-reverted') {
      if (ev.seq !== state.lastSeq + 1) return { ok: false, error: tr(`Нарушен порядок журнала: ожидалось событие №${state.lastSeq + 1}, пришло №${ev.seq}`, `Log order broken: expected event #${state.lastSeq + 1}, got #${ev.seq}`), seq: ev.seq };
      const top = stack.at(-1)!;
      if (stack.length < 2) return { ok: false, error: tr('Отменять нечего', 'Nothing to undo'), seq: ev.seq };
      if (top.ev.id !== ev.target) return { ok: false, error: tr('Отменить можно только последнее действие', 'Only the last action can be undone'), seq: ev.seq };
      if (ev.seat !== null && top.ev.seat !== null && top.ev.seat !== ev.seat) return { ok: false, error: tr('Отменить можно только своё действие', 'You can only undo your own action'), seq: ev.seq };
      stack.pop();
      state = { ...structuredClone(stack.at(-1)!.state), lastSeq: ev.seq, reverted: [...state.reverted, ev.target] };
      continue;
    }
    const res = applyEvent(state, ev, catalog);
    if (!res.ok) return { ...res, seq: ev.seq };
    state = res.state;
    stack.push({ ev, state });
  }
  return { ok: true, state };
}

/** Какое событие снимет следующая отмена (null — отменять нечего). seat — кто отменяет (null — общий телефон). */
export function undoTarget(events: readonly GameEvent[], seat: Seat | null = null): GameEvent | null {
  const active: GameEvent[] = [];
  for (const ev of events) {
    if (ev.type === 'event-reverted') active.pop();
    else active.push(ev);
  }
  const top = active.length > 1 ? active.at(-1)! : null;
  if (!top) return null;
  return seat === null || top.seat === null || top.seat === seat ? top : null;
}
