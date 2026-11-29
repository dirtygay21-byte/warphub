import { useState } from 'react';
import { rollOff, type Seat } from '../../game';
import { haptic } from '../../telegram';
import { Button } from '../kit';
import { cx } from '../util';
import { useMySeat } from './cardViewer';
import { Dice } from './Dice';
import type { GameHook } from './useGame';
import { DiceHead } from '../common/DiceMode';
import { useDiceMode } from '../common/useDiceMode';
import { tx } from '../common/i18n';

/**
 * Шаг «Атакующий и защитник» (правила: бросок «кто выше», победитель решает, кто атакующий, а кто защитник).
 * Кубики считает движок по seed и номеру броска — на экране те же, что он проверит. Переброс — только по
 * договорённости и только после записанного результата (следующий номер броска); отмена даёт те же кубики.
 */
export function StepRoles({ game, onNext }: { game: GameHook; onNext: () => void }) {
  const state = game.state!;
  const names = { p1: state.players.p1.name, p2: state.players.p2.name };
  const attacker: Seat | null = state.players.p1.role === 'attacker' ? 'p1' : state.players.p2.role === 'attacker' ? 'p2' : null;
  const locked = state.secondariesRevealed;
  const [mode, setMode] = useState<'idle' | 'roll' | 'manual'>('idle');
  const mine = useMySeat();
  const dice = useDiceMode((s) => s.mode);
  const attempt = state.rollCount.roles;
  const roll = rollOff(state.seed, 'roles', attempt);

  const set = (atk: Seat, random: boolean) => {
    const ok = game.dispatch(random ? { type: 'roles-set', attacker: atk, source: 'random', roll: { attempt } } : { type: 'roles-set', attacker: atk, source: 'manual' });
    if (ok) {
      haptic.ok();
      setMode('idle');
    }
  };
  const other = (s: Seat): Seat => (s === 'p1' ? 'p2' : 'p1');

  return (
    <div className="mt-3 space-y-2.5">
      {!locked && <DiceHead title={tx('Бросок «кто выше»', 'Roll-off')} hint={tx('кто атакующий (решает победитель броска)', 'who is the Attacker (the roll-off winner decides)')} />}
      {mode === 'roll' && (
        <>
          <Dice rolls={roll.rolls} winner={roll.winner} names={names} />
          <p className="text-sm text-fg-2">{names[roll.winner]} {tx('решает', 'decides')}:</p>
          {mine && mine !== roll.winner ? (
            <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-fg-2">
              {tx(`Атакующего и защитника выбирает ${names[roll.winner]} на своём телефоне — экран обновится сам.`, `${names[roll.winner]} chooses Attacker and Defender on their phone — this screen updates by itself.`)}
            </p>
          ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" onClick={() => set(roll.winner, true)}>
              {tx('Я атакующий', "I'm the Attacker")}
            </Button>
            <Button variant="primary" onClick={() => set(other(roll.winner), true)}>
              {tx('Я защитник', "I'm the Defender")}
            </Button>
          </div>
          )}
        </>
      )}

      {mode === 'manual' && (
        <>
          <p className="text-sm text-fg-2">{tx('Кто атакующий?', 'Who is the Attacker?')}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['p1', 'p2'] as const).map((s) => (
              <Button key={s} onClick={() => set(s, false)}>
                {names[s]}
              </Button>
            ))}
          </div>
          <Button className="w-full" onClick={() => setMode('idle')}>
            {tx('Назад', 'Back')}
          </Button>
        </>
      )}

      {mode === 'idle' && attacker && (
        <div className="rounded-xl border border-white/10 bg-black/20 p-3">
          {state.rolesSource === 'random' && state.rolls.roles && <Dice rolls={state.rolls.roles.rolls} winner={state.rolls.roles.winner} names={names} />}
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <p className="rounded-lg border border-[#f87171]/40 bg-[#f87171]/10 px-2.5 py-2">
              <span className="block text-[12px] text-fg-3">{tx('Атакующий', 'Attacker')}</span>
              <span className="font-semibold">{names[attacker]}</span>
            </p>
            <p className="rounded-lg border border-[#60a5fa]/40 bg-[#60a5fa]/10 px-2.5 py-2">
              <span className="block text-[12px] text-fg-3">{tx('Защитник', 'Defender')}</span>
              <span className="font-semibold">{names[other(attacker)]}</span>
            </p>
          </div>
          <p className="mt-1.5 text-[12px] text-fg-3">{state.rolesSource === 'random' ? tx('По броску', 'By roll-off') : tx('По договорённости', 'By agreement')}. {tx('Зоны и края — как на карте раскладки.', 'Zones and edges — as on the layout map.')}</p>
          {!locked && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {dice === 'app' && <Button onClick={() => setMode('roll')}>{tx('Перебросить', 'Re-roll')}</Button>}
              <Button className={cx(dice === 'manual' && 'col-span-2')} onClick={() => setMode('manual')}>
                {tx('Изменить вручную', 'Change manually')}
              </Button>
            </div>
          )}
          {locked && <p className="mt-1.5 text-[12px] text-fg-3">{tx('Вторичные миссии уже раскрыты — роли закреплены.', 'Secondary missions are revealed — roles are locked.')}</p>}
        </div>
      )}

      {mode === 'idle' && !attacker && dice === 'app' && (
        <Button variant="primary" className="w-full" onClick={() => setMode('roll')}>
          {tx('Бросить кубики', 'Roll dice')}
        </Button>
      )}
      {mode === 'idle' && !attacker && dice === 'manual' && (
        <>
          <p className="text-sm text-fg-2">{tx('Кто атакующий?', 'Who is the Attacker?')}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['p1', 'p2'] as const).map((s) => (
              <Button key={s} variant="primary" onClick={() => set(s, false)}>
                {names[s]}
              </Button>
            ))}
          </div>
        </>
      )}

      <Button variant="primary" className="w-full" disabled={!attacker || mode !== 'idle'} onClick={onNext}>
        {tx('Далее: вторичные миссии', 'Next: secondary missions')}
      </Button>
    </div>
  );
}
