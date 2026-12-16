import type { Seat, WcEvent, WcState, WarcryGameData, Group } from './engine';
import { mustResolve, closeRound, measures, onBoard, outcome, rival, seats } from './missions';
export { timings } from './triggers';
import { attackTiming, triggers, timings } from './triggers';

export const moves = {
  move: 'Движение',
  melee: 'Ближний бой',
  missile: 'Стрельба',
  retreat: 'Выход из боя',
  wait: 'Ожидание',
  ability: 'Способность',
  end: 'Конец активации',
  fallen: 'Потеря бойца',
};
export type Move = keyof typeof moves;
type Out = 'dead' | 'escaped' | 'excluded';
type Window = { id: string; seat: Seat; actor: string; move: Move; timing?: number; target?: string };
type Pair<T> = Record<Seat, T>;
export interface BattleState {
  out: Pair<Record<string, { kind: Out; round: number }>>;
  spent: Pair<Record<string, number>>;
  arrival: Pair<Record<string, number>>;
  marked: Partial<Pair<string>>;
  isolated?: Group;
  active?: { id: string; ability?: string; done: boolean; reacted?: boolean };
  pending?: Window;
  inputs: Partial<Pair<number>>;
  history: { round: number; seat: Seat; text: string }[];
}
export type BattleEvent =
  | { type: 'arrival'; seat: Seat; fighterId: string; die?: number }
  | { type: 'status'; seat: Seat; fighterId: string; kind: 'dead' | 'escaped' | 'restore' }
  | { type: 'isolate'; seat: Seat; group: Group }
  | { type: 'mark'; seat: Seat; fighterId: string }
  | { type: 'act'; seat: Seat; fighterId: string; move: Move; target?: string; abilityId?: string; die?: number }
  | { type: 'respond'; seat: Seat; windowId: string; fighterId?: string; abilityId?: string; ally?: string; confirmed?: boolean }
  | { type: 'measure'; seat: Seat; count: number }
  | { type: 'resolve'; seat: Seat; winner: Seat | 'draw' };
const empty = () => ({ p1: {}, p2: {} });
export const newBattle = (): BattleState => ({ out: empty(), spent: empty(), arrival: empty(), marked: {}, inputs: {}, history: [] });
export function arrivals(s: WcState, data: WarcryGameData, seat: Seat) {
  const p = s.players[seat],
    b = s.battle!;
  const map = data.deployments.find((d) => d.id === s.deploymentId)!;
  return p.fighters
    .filter((id) => !b.out[seat][id])
    .map((id) => {
      const point = map.points.find((a) => a.side === p.color && a.group === p.groups[id])!;
      const round = b.arrival[seat][id] ?? point.reserve ?? 1;
      const waiting = p.reserves.includes(id);
      const due = waiting && (round === s.round || (s.round === 1 && s.twistId === 'warning-cry' && b.arrival[seat][id] == null));
      return { id, group: point.group, round, waiting, due, offboard: point.offboard };
    });
}
export function nextReserve(s: WcState, data: WarcryGameData) {
  return [s.initiative, rival(s.initiative)].find((p) => arrivals(s, data, p).some((f) => f.due));
}
export function nextMark(s: WcState) {
  if (s.victoryId === 'bloodmarked' && s.round === 1 && s.phase === 'combat')
    return [s.initiative, rival(s.initiative)].find((p) => !s.battle!.marked[p]);
}
export const remaining = (s: WcState, p: Seat, id: string) => (onBoard(s, p, id) ? 2 - (s.battle!.spent[p][id] ?? 0) : 0);
export const canEscape = (s: WcState, p: Seat) =>
  s.victoryId === 'raze' ||
  (p !== s.attacker && (s.victoryId === 'the-gauntlet' || (s.victoryId === 'the-delivery' && s.round >= 2 && s.passes === 2)));
export function responses(s: WcState, w = s.battle?.pending) {
  if (!w) return [];
  const seat = w.seat,
    p = s.players[seat];
  return p.fighters.flatMap((id) => {
    if (!onBoard(s, seat, id)) return [];
    const fighter = p.fighterData[id]!,
      marks = fighter.marks ?? [];
    return fighter.abilities
      .filter((a) => {
        const code = a.id;
        if (a.cost !== 'reaction' || (!remaining(s, seat, id) && code !== '43a7aafc')) return false;
        if (code === '7095764c' && marks.includes('mount')) return false;
        if (['b353efb0', '9b9f771f'].includes(code) && marks.includes('beast')) return false;
        if (
          ['2857d558', '872ecca8', '8cb2d5ee', '90f154cc'].includes(code) &&
          (marks.includes('beast') || (marks.includes('scout') && marks.includes('fly')))
        )
          return false;
        if (code === 'c56b33cb' && !marks.some((m) => m === 'hero' || m === 'agile')) return false;
        if (code === '836d0e6d' && !p.fighters.some((x) => x !== id && onBoard(s, seat, x) && p.fighterData[x]?.factionId === 'skaven'))
          return false;
        if (w.move === 'melee' || w.move === 'missile') {
          if (attackTiming(code) !== (w.timing ?? 0)) return false;
          if (code === 'bec6b159') return !!w.target && !!p.fighterData[w.target]?.marks?.includes('hero');
          if (code === '16486f1f') return w.move === 'missile';
          if (id !== w.target) return false;
          if (triggers.both!.includes(code)) return true;
        }
        return triggers[w.move]?.includes(code);
      })
      .map((a) => ({ id, code: a.id }));
  });
}
function offer(s: WcState, w: Window) {
  const attack = w.move === 'melee' || w.move === 'missile';
  for (let timing = w.timing ?? 0; timing < (attack ? timings.length : 1); timing++) {
    const candidate = attack ? { ...w, timing, id: timing ? w.id + '-' + timing : w.id } : w;
    if (responses(s, candidate).length) {
      s.battle!.pending = candidate;
      break;
    }
  }
}
function endActivation(s: WcState, wait = false) {
  const b = s.battle!,
    seat = s.turn!,
    id = b.active!.id;
  if (!wait) b.spent[seat][id] = 2;
  s.lastActivation = seat;
  s.turn = rival(seat);
  s.passes = 0;
  s.activationSerial++;
  delete b.active;
}
function spend(s: WcState, seat: Seat, id: string) {
  const b = s.battle!;
  const used = (b.spent[seat][id] = (b.spent[seat][id] ?? 0) + 1);
  if (used === 2 && !s.players[seat].activations.includes(id)) s.players[seat].activations.push(id);
}
// undefined delegates setup, dice and common round reset to the original engine.
export function battleStep(s: WcState, e: WcEvent, data: WarcryGameData): string | null | undefined {
  const b = s.battle!;
  const log = (seat: Seat, text: string) => b.history.push({ seat, round: s.round, text });
  const name = (p: Seat, id: string) => s.players[p].fighters.indexOf(id) + 1 + '. ' + s.players[p].fighterData[id]!.name;
  if (s.stage === 'setup' && (e.type === 'setup' || (e.type === 'warband-ready' && e.seat === 'p1'))) {
    const plan = e.type === 'setup' ? e : e.plan;
    if (!plan.matchedPlay && !data.twists.some((t) => t.id === plan.twistId)) return 'Выберите поворот сюжета';
  }
  if (s.stage === 'setup') {
    if (e.type !== 'setup' && e.type !== 'warband-ready') return 'Сначала подтвердите обе варбанды';
    for (const r of e.type === 'setup' ? [e.rosters.p1, e.rosters.p2] : [e.roster]) {
      if (
        r.fighters.some(
          (id) =>
            !r.fighterData?.[id] || !Number.isInteger(r.fighterData[id]!.points) || !['dagger', 'shield', 'hammer'].includes(r.groups[id]!),
        )
      )
        return 'Нужны группы и стоимость каждого бойца';
    }
    return;
  }
  if (e.type === 'isolate' && s.victoryId === 'isolated' && !b.isolated && e.seat === s.attacker) {
    const def = rival(s.attacker),
      p = s.players[def];
    if (!p.fighters.some((id) => p.groups[id] === e.group && onBoard(s, def, id))) return 'Выберите группу защиты на поле';
    b.isolated = e.group;
    for (const id of p.fighters) if (p.groups[id] !== e.group) b.out[def][id] = { kind: 'excluded', round: s.round };
    log(e.seat, 'В бою остаётся группа ' + e.group);
    return null;
  }
  if (s.victoryId === 'isolated' && !b.isolated) return 'Атакующий выбирает группу защиты';
  if (e.type === 'initiative-roll' || e.type === 'wild-set') return;
  if (e.type === 'arrival') {
    const seat = e.seat,
      id = e.fighterId,
      p = s.players[seat];
    if (s.phase !== 'reserve' || nextReserve(s, data) !== seat) return 'Дождитесь очереди подкреплений';
    const f = arrivals(s, data, seat).find((a) => a.id === id && a.due);
    if (!f) return 'Боец не ожидается в этом раунде';
    const warning = s.twistId === 'warning-cry' && s.round === 1,
      late = s.twistId === 'late-arrivals';
    if ((warning || late) && (!Number.isInteger(e.die) || e.die! < 1 || e.die! > 6)) return 'Укажите бросок D6';
    const arrives = warning ? e.die === 6 : !late || e.die !== 1;
    b.arrival[seat][id] = arrives ? s.round : warning ? f.round : s.round + 1;
    if (arrives) p.reserves = p.reserves.filter((x) => x !== id);
    log(seat, name(seat, id) + (arrives ? ' · вышел на поле' : ' · остаётся в резерве') + (warning || late ? ' · D6 ' + e.die : ''));
    return null;
  }
  if (e.type === 'phase-advanced') {
    if (!e.first || !seats.includes(e.first) || nextReserve(s, data)) return 'Завершите выход подкреплений и выберите первого игрока';
    return;
  }
  if (s.phase !== 'combat' || !s.turn) return 'Сейчас нет боевой фазы';
  const turn = s.turn,
    enemy = rival(turn);
  if (nextMark(s)) {
    if (e.type !== 'mark' || e.seat !== nextMark(s) || !onBoard(s, e.seat, e.fighterId)) return 'Выберите отмеченного бойца по очереди';
    b.marked[e.seat] = e.fighterId;
    log(e.seat, 'Отмечен · ' + name(e.seat, e.fighterId));
    return null;
  }
  if (e.type === 'status') {
    const seat = e.seat,
      id = e.fighterId,
      prev = b.out[seat][id];
    if (!s.players[seat].fighters.includes(id)) return 'Нет такого бойца';
    if (e.kind === 'restore') {
      if (!prev || prev.kind === 'excluded' || prev.round !== s.round) return 'Исправление доступно до завершения раунда';
      delete b.out[seat][id];
      if (b.pending?.move === 'fallen' && b.pending.target === id && b.pending.seat === seat) delete b.pending;
    } else {
      if (!onBoard(s, seat, id) || !['escaped', 'dead'].includes(e.kind) || (e.kind === 'escaped' && !canEscape(s, seat)))
        return 'Боец недоступен';
      b.out[seat][id] = { kind: e.kind, round: s.round };
      if (b.active?.id === id && seat === turn) {
        delete b.pending;
        endActivation(s, true);
      } else if (b.pending && !responses(s).length) delete b.pending;
      if (e.kind === 'dead' && seat === enemy && b.active && !b.active.reacted && !b.pending)
        offer(s, { id: e.id, seat, actor: b.active.id, move: 'fallen', target: id });
    }
    b.inputs = {};
    if (e.kind === 'restore' && b.spent[seat][id] !== 2) s.passes = 0;
    log(seat, name(seat, id) + ' · ' + { dead: 'погиб', escaped: 'вышел по миссии', restore: 'исправление — возвращён на поле' }[e.kind]);
    return null;
  }
  if (e.type === 'resolve') {
    const result = outcome(s);
    if (!result?.choices.includes(e.winner)) return 'Итог не соответствует миссии';
    log(e.seat, 'Итог подтверждён · ' + result.reason);
    s.winner = e.winner;
    s.stage = 'finished';
    delete b.pending;
    return null;
  }
  if (mustResolve(s)) return 'Подтвердите победу или исправьте потерю';
  if (e.type === 'respond') {
    const w = b.pending;
    if (!w || w.id !== e.windowId || e.seat !== w.seat) return 'Это окно реакции закрыто';
    delete b.pending;
    if (e.abilityId || e.fighterId) {
      const id = e.fighterId,
        code = e.abilityId;
      if (!id || !code || e.confirmed !== true || !responses(s, w).some((r) => r.id === id && r.code === code))
        return 'Проверьте условия реакции';
      if (
        code === '836d0e6d' &&
        (!e.ally || id === e.ally || !onBoard(s, e.seat, e.ally) || s.players[e.seat].fighterData[e.ally]?.factionId !== 'skaven')
      )
        return 'Выберите другого союзного скавена';
      if (b.active) b.active.reacted = true;
      if (code !== '43a7aafc') spend(s, e.seat, id);
      log(e.seat, name(e.seat, id) + ' · реакция ' + code + (code === '836d0e6d' ? ' · ' + name(e.seat, e.ally!) : ''));
    } else {
      log(e.seat, 'Без реакции' + (w.timing != null ? ' · ' + timings[w.timing] : ''));
      if (w.timing != null) offer(s, { ...w, timing: w.timing + 1 });
    }
    return null;
  }
  if (b.pending) return 'Дождитесь ответа на действие';
  if (e.type === 'measure') {
    const m = measures(s, e.seat);
    if (s.passes !== 2 || !m || !Number.isInteger(e.count) || e.count < m.min || e.count > m.max) return 'Проверьте показатель миссии';
    b.inputs[e.seat] = e.count;
    return null;
  }
  if (e.type === 'end-round') {
    const error = closeRound(s);
    if (error || s.stage === 'finished') return error;
    b.spent = empty();
    return;
  }
  if (s.passes >= 2) return 'Ходы уже завершены';
  if (e.type === 'pass') {
    if (e.seat !== turn || b.active || s.players[turn].fighters.some((id) => remaining(s, turn, id) > 0))
      return 'Сначала активируйте доступных бойцов';
    s.turn = enemy;
    s.passes++;
    return null;
  }
  if (e.type !== 'act' || e.seat !== turn) return 'Сейчас очередь другого игрока';
  const id = e.fighterId,
    move = e.move,
    p = s.players[turn],
    left = remaining(s, turn, id);
  if (!onBoard(s, turn, id) || (b.active ? b.active.id !== id : !left)) return 'Недоступный боец';
  const w: Window = { id: e.id, seat: enemy, actor: id, move, target: move === 'melee' || move === 'missile' ? e.target : undefined };
  if (move === 'end') {
    if (!b.active?.done || left) return 'Сначала завершите действия';
    endActivation(s);
    offer(s, w);
    return null;
  }
  b.active ??= { id, done: false };
  b.active.reacted = false;
  if (move === 'ability') {
    const a = p.fighterData[id]?.abilities.find((a) => a.id === e.abilityId);
    if (!a || b.active.ability || !['double', 'triple', 'quad'].includes(a.cost)) return 'Способность недоступна';
    if (!s.abilityDiceManual) {
      const die = p.dice[e.die!];
      if (!Number.isInteger(e.die) || !die || die.used || die.rank < (a.cost === 'double' ? 2 : a.cost === 'triple' ? 3 : 4))
        return 'Выберите доступный кубик';
      die.used = true;
      p.abilityRank = p.dice.filter((d) => !d.used).sort((a, b) => b.rank - a.rank)[0]?.rank ?? null;
    }
    b.active.ability = a.id;
  } else {
    if (!left || !['move', 'melee', 'missile', 'retreat', 'wait'].includes(move)) return 'Нет доступного действия';
    if ((move === 'melee' || move === 'missile') && (!e.target || !onBoard(s, enemy, e.target))) return 'Выберите цель на поле';
    spend(s, turn, id);
    b.active.done = true;
    s.passes = 0;
  }
  log(
    turn,
    name(turn, id) +
      ' · ' +
      moves[move] +
      (move === 'ability' ? ' ' + e.abilityId : '') +
      (move === 'melee' || move === 'missile' ? ' → ' + name(enemy, e.target!) : ''),
  );
  if (move === 'wait' && left === 2) {
    endActivation(s, true);
    offer(s, { ...w, move: 'end' });
  } else offer(s, w);
  return null;
}
