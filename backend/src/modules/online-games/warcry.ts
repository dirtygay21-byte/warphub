import { applyWarcryEvent, replayWarcry, WARCRY_BATTLE_SCHEMA, type WcEvent, type WarcryGameData } from '../../warcry/engine';
import type { AppendError, Seat } from './rules';

type Entry = Record<string, unknown>;
export type WarcryHeader = { schema?: number; game?: string; cooperative?: boolean; color?: string };

const record = (v: unknown): v is Entry => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const bad = (message: string): AppendError => ({ code: 'BAD_EVENT', message });
const wrongSeat: AppendError = { code: 'SEAT', message: 'Подтверждать можно только свою варбанду и только в свою очередь' };

function validRoster(roster: Entry) {
  const { fighters, groups, fighterData } = roster;
  if (!text(roster.id) || (roster.color !== 'red' && roster.color !== 'blue')) return false;
  if (!Array.isArray(fighters) || !fighters.length || new Set(fighters).size !== fighters.length) return false;
  if (!record(groups) || !record(fighterData) || Object.keys(fighterData).length !== fighters.length) return false;
  return fighters.every((id) => {
    if (!text(id) || !Object.prototype.hasOwnProperty.call(groups, id) || !Object.prototype.hasOwnProperty.call(fighterData, id)) return false;
    const info = fighterData[id];
    return (
      typeof groups[id] === 'string' &&
      ['dagger', 'shield', 'hammer'].includes(groups[id] as string) &&
      record(info) &&
      text(info.name) &&
      text(info.factionId) &&
      text(info.fighterId) &&
      Array.isArray(info.abilities) &&
      info.abilities.every((a) => record(a) && text(a.id) && text(a.cost))
    );
  });
}

// checkAppend already checked seq, author and payload size. Never trust a later
// event to decide which game's protocol the room uses.
export function checkWarcryAppend(header: WarcryHeader | undefined, author: Seat, event: Entry): AppendError | null {
  if (event.seq === 1) {
    if (event.game !== 'warcry') return null;
    if (author !== 'p1') return wrongSeat;
    if (event.cooperative !== true) return bad('Для новой игры Warcry обновите приложение');
    return (event.schema === 3 || event.schema === WARCRY_BATTLE_SCHEMA) &&
      text(event.seed) &&
      record(event.names) &&
      text(event.names.p1) &&
      text(event.names.p2)
      ? null
      : bad('Неверные данные новой партии');
  }
  if (header?.game !== 'warcry' || header.cooperative !== true) return null;
  if (event.seq === 2 || event.seq === 3) {
    const host = event.seq === 2;
    if (event.type !== 'warband-ready' || 'rosters' in event) return bad('Оба игрока должны подтвердить состав по очереди');
    if (author !== (host ? 'p1' : 'p2') || event.seat !== author) return wrongSeat;
    if (!record(event.roster) || !validRoster(event.roster)) return bad('Проверьте бойцов и группы варбанды');
    if (!host) {
      if ('plan' in event || !header.color || header.color === event.roster.color) return bad('Карта и стороны уже выбраны');
      return null;
    }
    const p = event.plan;
    if (
      !record(p) ||
      !text(p.deploymentId) ||
      !text(p.victoryId) ||
      typeof p.matchedPlay !== 'boolean' ||
      (p.attacker !== 'p1' && p.attacker !== 'p2') ||
      (!p.matchedPlay && !text(p.twistId))
    )
      return bad('Не заполнены условия битвы');
    return null;
  }
  if (header.schema === WARCRY_BATTLE_SCHEMA) {
    return ['initiative-roll', 'phase-advanced', 'end-round'].includes(String(event.type)) || event.seat === author ? null : wrongSeat;
  }
  const personal = ['wild-set', 'activate', 'ability', 'reaction', 'pass', 'reserve', 'score'];
  if (personal.includes(String(event.type)) && event.seat !== author) return wrongSeat;
  if (event.seq === 4 && event.type !== 'initiative-roll') return bad('Сначала определите инициативу');
  if (event.type === 'score' && (typeof event.points !== 'number' || !Number.isInteger(event.points) || event.points < 0 || event.points > 100))
    return bad('Некорректный счёт');
  if (personal.includes(String(event.type))) return null;
  switch (event.type) {
    case 'initiative-roll':
    case 'phase-advanced':
    case 'end-round':
    case 'finish':
      return null;
    default:
      return bad('Составы уже подтверждены или действие недоступно');
  }
}

// Look back only to the last turn boundary. Points and reactions never transfer the turn.
export function checkWarcryTurn(previous: Entry, author: Seat, event: Entry): AppendError | null {
  const combat = ['activate', 'pass', 'phase-advanced'].includes(String(previous.type));
  if (previous.type === 'finish') return bad('Битва уже завершена');
  if (event.type === 'finish') return null;
  if (event.type === 'initiative-roll') return previous.type === 'end-round' ? null : bad('Раунд уже начат');
  if (previous.type === 'end-round') return bad('Сначала определите инициативу');
  if (event.type === 'phase-advanced') {
    if (combat || (event.first !== 'p1' && event.first !== 'p2')) return bad('Проверьте первого игрока');
    const manual = previous.manual;
    if (record(manual) && !manual.dice && manual.winner !== author) return wrongSeat;
    return null;
  }
  if (event.type === 'wild-set' || event.type === 'reserve') return combat ? bad('Боевая фаза уже началась') : null;
  if (!combat) return bad('Боевая фаза ещё не началась');
  if (event.type === 'activate' || event.type === 'pass' || event.type === 'reaction') {
    const turn = previous.type === 'phase-advanced' ? previous.first : previous.seat === 'p1' ? 'p2' : 'p1';
    if (turn !== author) return { code: 'SEAT', message: 'Сейчас очередь соперника' };
  }
  return null;
}

export function checkBattle(log: WcEvent[], author: Seat, event: WcEvent, data: WarcryGameData): AppendError | null {
  try {
    if (!text(event.id) || log.some((e) => e.id === event.id)) return bad('Повтор действия');
    if (event.type === 'event-reverted' || event.type === 'game-created') return bad('Недоступная команда');
    if (
      event.type === 'warband-ready' &&
      event.roster.fighters.some((id) => {
        const f = event.roster.fighterData?.[id];
        return (
          !f ||
          !(Number.isInteger(f.points) && f.points! >= 0) ||
          !Array.isArray(f.marks) ||
          !f.marks.every(text) ||
          Object.prototype.hasOwnProperty.call(Object.prototype, id) ||
          (id.includes(':') && /^(red|blue):/.test(id))
        );
      })
    )
      return bad('Некорректные данные бойца');
    if (event.type === 'wild-set' && (!Array.isArray(event.improve) || !event.improve.every((i) => [1, 2, 3].includes(i.from))))
      return bad('Проверьте дикие кубики');
    const result = replayWarcry(log, data);
    if (!result.ok || !result.state) return bad('Невозможно восстановить партию');
    if (event.type === 'phase-advanced' && result.state.initiative !== author) return wrongSeat;
    const applied = applyWarcryEvent(result.state, event, data);
    return applied.ok ? null : bad(applied.error);
  } catch {
    return bad('Проверьте данные действия');
  }
}
