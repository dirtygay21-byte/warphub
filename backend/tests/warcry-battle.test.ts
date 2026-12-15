import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkBattle, checkWarcryAppend } from '../src/modules/online-games/warcry';
import {
  applyWarcryEvent,
  replayWarcry,
  arrivals,
  missions,
  nextReserve,
  remaining,
  responses,
  tally,
  seats,
  WARCRY_BATTLE_SCHEMA,
  type Seat,
  type WcEvent,
  type WcEventBody,
  type WcRosterSetup,
  type WcState,
  type WarcryGameData,
} from '../src/warcry/engine';
import { triggers } from '../src/warcry/triggers';

const root = join(import.meta.dir, '../roster-data/warcry');
const json = (name: string) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const data: WarcryGameData = json('game.json');
function roster(seat: Seat): WcRosterSetup {
  const fighters = ['a', 'b', 'c'];
  return {
    id: seat,
    color: seat === 'p1' ? 'red' : 'blue',
    fighters,
    groups: { a: 'dagger', b: 'shield', c: 'hammer' },
    fighterData: Object.fromEntries(
      fighters.map((id, i) => [
        id,
        {
          name: id,
          points: (i + 1) * 50,
          marks: [],
          factionId: 'skaven',
          fighterId: id,
          abilities: ['68a583a2', '7095764c', '836d0e6d', 'fddbbcf5'].map((id) => ({ id, cost: 'reaction' as const })),
        },
      ]),
    ),
  };
}
function game(victoryId = 'reaper', deploymentId = 'clash-of-blades', twistId = data.twists[0]!.id, coop = true) {
  const log: WcEvent[] = [];
  let s: WcState;
  function step(body: WcEventBody, ok = true) {
    const seq = log.length + 1,
      ev = { ...body, seq, id: String(seq), at: '2026-12-14' } as WcEvent;
    const result = applyWarcryEvent(s ?? null, ev, data);
    if (!ok) {
      expect(result.ok).toBe(false);
      return;
    }
    if (!result.ok) throw Error(ev.type + ' ' + result.error);
    log.push(ev);
    s = result.state;
  }
  const plan = { attacker: 'p1' as const, matchedPlay: false, twistId, deploymentId, victoryId };
  step({ type: 'game-created', seed: 'test', names: { p1: 'A', p2: 'B' }, schema: WARCRY_BATTLE_SCHEMA, cooperative: coop, game: 'warcry' });
  if (coop) {
    step({ type: 'warband-ready', seat: 'p1', roster: roster('p1'), plan });
    step({ type: 'warband-ready', seat: 'p2', roster: roster('p2') });
  } else step({ type: 'setup', ...plan, rosters: { p1: roster('p1'), p2: roster('p2') } });
  const roll = () => step({ type: 'initiative-roll', manual: { winner: 'p1' } });
  const start = () => step({ type: 'phase-advanced', first: 'p1' });
  const status = (seat: Seat, fighterId: string, kind: 'dead' | 'restore' | 'escaped' = 'dead', ok = true) =>
    step({ type: 'status', seat, fighterId, kind }, ok);
  const act = (seat: Seat, fighterId: string, move: 'wait' | 'melee' | 'missile' | 'move' | 'end' | 'retreat', target?: string, ok = true) =>
    step({ type: 'act', seat, fighterId, move, target }, ok);
  const pass = () => step({ type: 'pass', seat: s.turn! });
  const wrap = () => {
    for (let safety = 0; s.passes < 2 && safety < 32; safety++) {
      const p = s.turn!,
        id = s.players[p].fighters.find((f) => remaining(s, p, f) > 0);
      if (!id) {
        pass();
        continue;
      }
      const left = remaining(s, p, id);
      act(p, id, 'wait');
      if (left === 1) act(p, id, 'end');
    }
    expect(s.passes).toBe(2);
  };
  return {
    get s() {
      return s;
    },
    step,
    log,
    act,
    roll,
    start,
    status,
    pass,
    wrap,
  };
}
test('all deployments: both colours, initial roster, round 2/3 arrivals and replay', () => {
  expect(data.deployments.length).toBe(24);
  for (const map of data.deployments) {
    const g = game('reaper', map.id, 'late-arrivals');
    for (let round = 1; round <= 3; round++) {
      g.roll();
      for (const seat of seats) {
        for (const a of arrivals(g.s, data, seat)) {
          const point = map.points.find((f) => f.group === a.group && f.side === g.s.players[seat].color)!;
          expect(a.round).toBe(point.reserve ?? 1);
          if (a.waiting) expect(remaining(g.s, seat, a.id)).toBe(0);
          if (!a.due) continue;
          expect(nextReserve(g.s, data)).toBe(seat);
          const arrival = { type: 'arrival' as const, seat, fighterId: a.id, die: 4 };
          g.step({ type: 'phase-advanced', first: 'p1' }, false);
          g.step(arrival);
          g.step(arrival, false);
        }
      }
      g.start();
      g.wrap();
      g.step({ type: 'end-round' });
    }
    expect(replayWarcry(g.log, data)).toEqual({ ok: true, state: g.s });
  }
});
test('Warning Cry can deploy early and Late Arrivals delays individual models', () => {
  const g = game('reaper', 'first-blood', 'warning-cry');
  g.roll();
  g.step({ type: 'arrival', seat: 'p2', fighterId: 'b', die: 6 }, false);
  for (const seat of seats) for (const fighterId of ['b', 'c']) g.step({ type: 'arrival', seat, fighterId, die: fighterId === 'b' ? 6 : 2 });
  g.start();
  expect(g.s.players.p1.reserves).toEqual(['c']);
  const h = game('reaper', 'first-blood', 'late-arrivals');
  h.roll();
  h.start();
  h.wrap();
  h.step({ type: 'end-round' });
  h.roll();
  h.step({ type: 'arrival', seat: 'p1', fighterId: 'b', die: 1 });
  expect(arrivals(h.s, data, 'p1').find((f) => f.id === 'b')?.round).toBe(3);
});
test('action window, one answer, waiting, target, Mount and reaction budget', () => {
  const g = game();
  g.roll();
  g.start();
  g.act('p1', 'a', 'melee', 'b');
  const reply = {
    type: 'respond' as const,
    windowId: g.s.battle!.pending!.id,
    seat: 'p2' as const,
    fighterId: 'b',
    abilityId: '68a583a2',
    confirmed: true,
  };
  expect(responses(g.s)).toEqual([{ id: 'b', code: '68a583a2' }]);
  g.act('p1', 'a', 'move', undefined, false);
  g.step({ ...reply, seat: 'p1' }, false);
  g.step({ ...reply, confirmed: false }, false);
  g.step(reply);
  g.step(reply, false);
  expect(remaining(g.s, 'p2', 'b')).toBe(1);
  g.act('p1', 'a', 'melee', 'b');
  g.step(reply, false);
  g.step({ ...reply, windowId: g.s.battle!.pending!.id });
  g.act('p1', 'a', 'end');
  expect(remaining(g.s, 'p2', 'b')).toBe(0);
  g.act('p2', 'b', 'move', undefined, false);
  g.act('p2', 'a', 'wait');
  g.act('p1', 'b', 'retreat');
  g.step({ ...reply, windowId: g.s.battle!.pending!.id, fighterId: 'a', abilityId: 'fddbbcf5' });
  expect(remaining(g.s, 'p2', 'a')).toBe(0);
  g.s.players.p2.fighterData.c!.marks = ['mount'];
  g.act('p1', 'b', 'missile', 'c');
  expect(g.s.battle!.pending).toBeUndefined();
});
test('Musk of Fear requires another living ally. Declining costs nothing', () => {
  const g = game();
  g.roll();
  g.start();
  g.act('p1', 'a', 'move');
  const reply = { type: 'respond' as const, windowId: g.s.battle!.pending!.id, seat: 'p2' as const };
  g.step(reply);
  expect(remaining(g.s, 'p2', 'a')).toBe(2);
  g.act('p1', 'a', 'move');
  const react = { ...reply, windowId: g.s.battle!.pending!.id, abilityId: '836d0e6d', confirmed: true, fighterId: 'a' };
  g.step({ ...react, ally: 'a' }, false);
  g.status('p2', 'b');
  g.step({ ...react, ally: 'b' }, false);
  g.step({ ...react, ally: 'c' });
  expect(remaining(g.s, 'p2', 'a')).toBe(1);
});
test('full Reaper in both modes, loss correction, exact score once and replay', () => {
  for (const online of [true, false]) {
    const g = game('reaper', 'first-blood', 'late-arrivals', online);
    for (let round = 1; round <= 4; round++) {
      g.roll();
      if (round === 2) for (const seat of seats) for (const fighterId of ['b', 'c']) g.step({ type: 'arrival', seat, fighterId, die: 2 });
      g.start();
      if (round === 1) {
        g.status('p2', 'c', 'dead', false);
        g.status('p2', 'a');
        g.status('p2', 'a', 'dead', false);
        expect(tally(g.s, 'p1')).toBe(50);
        g.status('p2', 'a', 'restore');
        expect(tally(g.s, 'p1')).toBe(0);
      }
      if (round === 2) {
        g.status('p1', 'b');
        g.status('p2', 'c');
      }
      if (round === 3) {
        g.status('p2', 'c', 'restore', false);
        g.status('p1', 'a');
        g.status('p2', 'a');
      }
      g.wrap();
      g.step({ type: 'end-round' });
      g.step({ type: 'end-round' }, false);
    }
    expect(g.s.stage).toBe('finished');
    expect(g.s.winner).toBe('p1');
    expect(g.s.players.p1.score).toBe(1);
    expect(g.s.players.p2.score).toBe(0);
    expect(replayWarcry(g.log, data)).toEqual({ ok: true, state: g.s });
  }
});
test('Treasure Hunters counts bearers only once, without VP. A leader loss ends Cut off the Head immediately', () => {
  const g = game('treasure-hunters');
  for (let i = 1; i <= 4; i++) {
    g.roll();
    g.start();
    g.step({ type: 'score', seat: 'p1', points: 3 }, false);
    g.wrap();
    if (i === 4) {
      g.step({ type: 'end-round' }, false);
      g.step({ type: 'measure', seat: 'p1', count: 1 });
      g.step({ type: 'measure', seat: 'p2', count: 2 });
    }
    g.step({ type: 'end-round' });
  }
  expect(g.s.winner).toBe('p2');
  expect(g.s.players.p2.score).toBe(0);
  const h = game('cut-off-the-head');
  h.roll();
  h.start();
  h.status('p1', 'a');
  h.step({ type: 'resolve', seat: 'p1', winner: 'p1' }, false);
  h.step({ type: 'resolve', seat: 'p1', winner: 'p2' });
  expect(h.s.winner).toBe('p2');
});
test('server uses the same engine, rejects wrong seat, stale window, duplicate id, arbitrary VP and premature transition', () => {
  const g = game();
  g.roll();
  const event = (body: WcEventBody) => ({ ...body, seq: g.log.length + 1, id: 'unique', at: 'now' }) as WcEvent;
  const advance = event({ type: 'phase-advanced', first: 'p1' });
  expect(checkBattle(g.log, 'p2', advance, data)?.code).toBe('SEAT');
  expect(checkBattle(g.log, 'p1', advance, data)).toBeNull();
  g.start();
  g.act('p1', 'a', 'melee', 'a');
  const reply = event({ type: 'respond', seat: 'p2', windowId: g.s.battle!.pending!.id });
  expect(checkWarcryAppend({ game: 'warcry', schema: 4, cooperative: true }, 'p1', reply)?.code).toBe('SEAT');
  expect(checkBattle(g.log, 'p2', reply, data)).toBeNull();
  expect(checkBattle(g.log, 'p2', { ...reply, id: g.log[0]!.id }, data)?.code).toBe('BAD_EVENT');
  expect(checkBattle(g.log, 'p1', event({ type: 'score', seat: 'p1', points: 1 }), data)?.code).toBe('BAD_EVENT');
});
test('every mission and every current reaction has an explicit entry', () => {
  expect(Object.keys(missions).sort()).toEqual([...data.victories.tableA, ...data.victories.tableB].map((v) => v.id).sort());
  const list = [
    ...json('index.json').universal,
    ...readdirSync(join(root, 'f'))
      .filter((x) => x.endsWith('.json'))
      .flatMap((f) => json('f/' + f).abilities),
  ];
  expect(Object.values(triggers).flat().sort()).toEqual([...new Set(list.filter((a) => a.cost === 'reaction').map((a) => a.id))].sort());
});
test('declining before rolls opens only the next eligible timing and using a reaction closes all subsequent windows', () => {
  const g = game();
  g.roll();
  g.start();
  g.s.players.p2.fighterData.a!.abilities.push({ id: 'dbb2c7b4', cost: 'reaction' }, { id: '133bc02c', cost: 'reaction' });
  g.act('p1', 'a', 'melee', 'a');
  expect(responses(g.s).map((r) => r.code)).toEqual(['68a583a2']);
  const decline = { type: 'respond' as const, windowId: g.s.battle!.pending!.id, seat: 'p2' as const };
  g.step(decline);
  g.step(decline, false);
  expect(responses(g.s).map((r) => r.code)).toEqual(['dbb2c7b4']);
  g.step({ ...decline, windowId: g.s.battle!.pending!.id, abilityId: 'dbb2c7b4', fighterId: 'a', confirmed: true });
  expect(g.s.battle!.pending).toBeUndefined();
  expect(remaining(g.s, 'p2', 'a')).toBe(1);
});
test('all 24 missions can finish with the proper phase, no extra round or change on reload', () => {
  for (const v of [...data.victories.tableA, ...data.victories.tableB]) {
    const g = game(v.id, 'clash-of-blades', 'late-arrivals');
    if (v.id === 'isolated') g.step({ type: 'isolate', seat: 'p1', group: 'dagger' });
    for (let round = 1; round <= 4; round++) {
      g.roll();
      g.start();
      if (v.id === 'bloodmarked') for (const seat of seats) g.step({ type: 'mark', seat, fighterId: 'a' });
      if (['bloodmarked', 'cut-off-the-head', 'the-gauntlet'].includes(v.id)) {
        g.status('p2', 'a');
        if (v.id === 'the-gauntlet') g.status('p2', 'b');
      }
      if (!v.endRound) {
        g.step({ type: 'resolve', seat: 'p1', winner: 'p1' });
        break;
      }
      g.wrap();
      if (['higher-ground', 'drive-them-back', 'ley-lines'].includes(v.id) || (v.id === 'treasure-hunters' && round === 4))
        for (const seat of seats) g.step({ type: 'measure', seat, count: 1 });
      if (v.id === 'the-ritual') g.step({ type: 'measure', seat: 'p2', count: 4 });
      const auto = ['higher-ground', 'drive-them-back', 'ley-lines', 'the-ritual', 'reaper', 'treasure-hunters'];
      if (round === 4 && !auto.includes(v.id)) {
        const winner = ['assassinate', 'isolated', 'no-mercy'].includes(v.id) ? 'p2' : 'p1';
        g.step({ type: 'resolve', seat: 'p1', winner });
      } else g.step({ type: 'end-round' });
    }
    expect(g.s.stage).toBe('finished');
    expect(g.s.round).toBeLessThanOrEqual(4);
    expect(replayWarcry(g.log, data)).toEqual({ ok: true, state: g.s });
    if (v.id === 'the-ritual') expect(g.s.winner).toBe('p2');
    if (v.id === 'drive-them-back') expect(g.s.players.p1.score).toBe(8);
  }
});
test('manual roll-off decides the first declaration and the final tied initiative on both clients', () => {
  for (const winner of seats) {
    const g = game();
    const dice = { p1: [1, 1, 2, 2, 3, 4], p2: [2, 2, 3, 3, 4, 5] };
    g.step({ type: 'initiative-roll', manual: { dice } }, false);
    g.step({ type: 'initiative-roll', manual: { dice, winner } });
    expect(g.s.initiative).toBe(winner);
    for (const seat of [winner, winner === 'p1' ? 'p2' : 'p1'] as Seat[]) {
      g.step({ type: 'wild-set', seat, singles: 0, save: 1, improve: [] });
    }
    expect(g.s.initiative).toBe(winner);
    expect(replayWarcry(g.log, data)).toEqual({ ok: true, state: g.s });
  }
});
