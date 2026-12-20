import { expect, test } from 'bun:test';
import { countsForLeague } from '../src/modules/league/elo';
import { validateDetails } from '../src/modules/booking/rules';
import { overlap } from '../src/modules/booking/plans';

test('учитываются две прежние записи либо два согласия', () => {
  expect(countsForLeague()).toBe(true);
  expect(countsForLeague('league', 'league')).toBe(true);
  expect(countsForLeague('league', undefined)).toBe(false);
  expect(countsForLeague('friendly', 'league')).toBe(false);
  expect(countsForLeague('friendly', 'friendly')).toBe(false);
});

test('публичные условия не включают локальный ростер и заметку', () => {
  const details = {
    game: '40k',
    mode: 'league',
    points: 2000,
    clubArmyPoints: 1000,
    army: 'Orks',
    experienceLevel: 'player',
  } as const;
  expect(validateDetails('wh_player', { ...details, roster: { points: 1985 }, note: 'hidden' })).toEqual({
    kind: 'wh_player',
    ...details,
  });
  for (const game of ['kt', 'warcry'])
    expect(validateDetails('wh_player', { ...details, game })).toMatchObject({ points: null });
  expect(validateDetails('wh_player', details, { training: true })).not.toHaveProperty('mode');
  expect(() => validateDetails('wh_player', { ...details, mode: 'unknown' })).toThrow();
});

test('поиск учитывает формат и возвращает только общее будущее время', () => {
  const next = new Date(Date.now() + 3600000).toISOString();
  const a = {
    game: '40k' as const,
    mode: 'friendly' as const,
    limit: 2000,
    times: [new Date(0).toISOString(), next],
  };
  expect(overlap(a, a)).toEqual([next]);
  expect(overlap(a, { ...a, game: 'aos' })).toEqual([]);
  expect(overlap(a, { ...a, mode: 'league' })).toEqual([]);
  expect(overlap(a, { ...a, limit: 1000 })).toEqual([]);
});
