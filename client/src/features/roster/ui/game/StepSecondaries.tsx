import { useState } from 'react';
import type { SecondaryMode, Seat } from '../../game';
import { haptic } from '../../telegram';
import { Button, Icon, Segmented } from '../kit';
import { cx } from '../util';
import { useMySeat, useOpenCard } from './cardViewer';
import { OnlineSecret } from './OnlineSecret';
import { DeckList, SecondaryCard } from './SecondaryCard';
import type { GameHook } from './useGame';
import { tx } from '../common/i18n';

/**
 * Шаг «Вторичные миссии» (правила: игроки тайно отмечают режим — тактические или две фиксированные, затем раскрывают).
 * На одном телефоне — по очереди с экраном «передайте телефон»; на двух — каждый у себя (secondary-chosen),
 * раскрытие — secondaries-revealed.
 */
export function StepSecondaries({ game, onNext }: { game: GameHook; onNext: () => void }) {
  const state = game.state!;
  const [phase, setPhase] = useState<'p1' | 'pass' | 'p2' | 'ready'>('p1');
  const mine = useMySeat();
  if (state.secondariesRevealed) return <Revealed game={game} onNext={onNext} />;
  if (mine)
    return (
      <OnlineSecret
        game={game}
        seat={mine}
        chosen={(s) => !!state.players[s].secondaryMode}
        what={tx('вторичные миссии', 'secondary missions')}
        reveal={{ type: 'secondaries-revealed' }}
        revealLabel={tx('Раскрыть вторичные миссии', 'Reveal secondary missions')}
        extra={
          <>
            <SecondaryCard game={game} seat="p1" hidden />
            <SecondaryCard game={game} seat="p2" hidden />
          </>
        }
        choose={(onDone) => <Choose seat={mine} game={game} onDone={onDone} />}
      />
    );

  if (phase === 'pass' || phase === 'ready') {
    const who = state.players.p2.name;
    return (
      <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-4 text-center">
        {phase === 'pass' ? (
          <>
            <p className="text-sm text-fg-2">{tx(`Выбор игрока «${state.players.p1.name}» сохранён и скрыт.`, `${state.players.p1.name}'s choice is saved and hidden.`)}</p>
            <p className="font-display mt-2 text-lg font-semibold uppercase">{tx('Передайте телефон', 'Pass the phone to')}: {who}</p>
            <Button variant="primary" className="mt-3 w-full" onClick={() => setPhase('p2')}>
              {tx(`Я — ${who}, выбрать вторичные`, `I am ${who}, choose secondaries`)}
            </Button>
          </>
        ) : (
          <>
            <p className="font-display text-lg font-semibold uppercase">{tx('Оба игрока выбрали', 'Both players have chosen')}</p>
            <p className="mt-1 text-sm text-fg-2">{tx('Положите телефон так, чтобы видели оба, и раскройте выбор.', 'Put the phone where both can see it and reveal the choices.')}</p>
            <div className="mt-3 space-y-2 text-left">
              <SecondaryCard game={game} seat="p1" hidden />
              <SecondaryCard game={game} seat="p2" hidden />
            </div>
            <Button
              variant="primary"
              className="mt-3 w-full"
              onClick={() => {
                if (game.dispatch({ type: 'secondaries-revealed' })) haptic.ok();
              }}
            >
              {tx('Раскрыть вторичные миссии', 'Reveal secondary missions')}
            </Button>
            <Button className="mt-2 w-full" onClick={() => setPhase('p1')}>
              {tx('Изменить выбор', 'Change choice')}
            </Button>
          </>
        )}
      </div>
    );
  }

  return <Choose key={phase} seat={phase} game={game} onDone={() => setPhase(phase === 'p1' ? 'pass' : 'ready')} />;
}

function Choose({ seat, game, onDone }: { seat: Seat; game: GameHook; onDone: () => void }) {
  const state = game.state!;
  const p = state.players[seat];
  const fixedCards = game.data!.missions.cards.filter((c) => c.type === 'secondary' && c.modes?.includes('fixed'));
  const cap = game.data!.missions.caps.fixedSecondaryCard;
  const [mode, setMode] = useState<SecondaryMode>(p.secondaryMode ?? 'tactical');
  const [picked, setPicked] = useState<string[]>(p.fixed ? [...p.fixed] : []);
  const openCard = useOpenCard();
  const [deck, setDeck] = useState(false);
  const ready = mode === 'tactical' || picked.length === 2;

  const toggle = (id: string) => {
    haptic.select();
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < 2 ? [...list, id] : [list[1]!, id]));
  };
  const done = () => {
    const fixed = mode === 'fixed' ? ([picked[0]!, picked[1]!] as [string, string]) : null;
    const same = p.secondaryMode === mode && (mode === 'tactical' || (p.fixed && fixed && p.fixed.join('|') === fixed.join('|')));
    if (same || game.dispatch({ type: 'secondary-chosen', target: seat, mode, fixed })) {
      haptic.ok();
      onDone();
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
      <p className="text-sm">
        {tx('Выбирает', 'Choosing:')} <span className="font-semibold text-accent">{p.name}</span>
        <span className="text-fg-3">{tx(' — втайне от соперника', ' — in secret from the opponent')}</span>
      </p>
      <p className="mt-0.5 text-[12px] text-fg-3">{p.role === 'attacker' ? tx('Колода атакующего — те же 18 карт, что у соперника.', "Attacker's deck — the same 18 cards as the opponent's.") : tx('Колода защитника — те же 18 карт, что у соперника.', "Defender's deck — the same 18 cards as the opponent's.")}</p>
      <Segmented<SecondaryMode>
        className="mt-2"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'tactical', label: tx('Тактические', 'Tactical'), hint: tx('по 2 карты в каждой фазе командования', '2 cards in each Command phase') },
          { value: 'fixed', label: tx('Фиксированные', 'Fixed'), hint: tx('две карты на всю битву', 'two cards for the whole battle') },
        ]}
      />
      {mode === 'tactical' ? (
        <>
          <p className="mt-2 text-xs leading-snug text-fg-3">
            {tx(
              'Колода перемешивается; в начале каждой своей фазы командования вы тянете две карты. Карта активна до выполнения или сброса. Выполненные засчитываются в конце хода, указанного на карте; ненужные можно сбросить в конце своего хода (1 CP за ход), одну карту за битву — заменить за 1 CP.',
              'The deck is shuffled; at the start of each of your Command phases you draw two cards. A card stays active until achieved or discarded. Achieved cards are scored at the end of the turn shown on the card; unwanted ones can be discarded at the end of your turn (1CP per turn), and once per battle a card can be swapped for 1CP.',
            )}
          </p>
          <button
            type="button"
            onClick={() => setDeck((v) => !v)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-[13px] font-semibold active:bg-white/10"
          >
            {tx('Все карты колоды', 'All cards in the deck')} ({game.data!.missions.cards.filter((c) => c.type === 'secondary').length})
            <Icon name="down" className={cx('size-4 text-fg-3 transition', deck && 'rotate-180')} />
          </button>
          {deck && <DeckList cards={game.data!.missions.cards.filter((c) => c.type === 'secondary')} />}
        </>
      ) : (
        <>
          <p className="mt-2 text-xs leading-snug text-fg-3">
            {tx(
              `Выберите две — они активны всю битву, их нельзя сбросить${cap ? `; с одной карты — не больше ${cap} ПО` : ''}. Фиксированными можно взять только эти карты:`,
              `Choose two — they are active all battle and cannot be discarded${cap ? `; max ${cap}VP from one card` : ''}. Only these cards can be taken as Fixed:`,
            )}
          </p>
          <ul className="mt-2 space-y-1.5">
            {fixedCards.map((c) => {
              const on = picked.includes(c.id);
              return (
                <li key={c.id}>
                  <div className={cx('flex items-center gap-2 rounded-lg border px-2.5 py-2', on ? 'border-accent bg-accent/10' : 'border-white/10 bg-white/[0.03]')}>
                    <button type="button" onClick={() => toggle(c.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                      <span className={cx('flex size-5 shrink-0 items-center justify-center rounded border', on ? 'border-accent bg-accent text-black' : 'border-white/30')}>
                        {on && <Icon name="check" className="size-3.5" strokeWidth={3} />}
                      </span>
                      <span className="truncate text-sm font-semibold">{c.name}</span>
                    </button>
                    <button type="button" onClick={() => openCard?.(c.id)} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-accent/90">
                      {tx('Карта', 'Card')}
                      <Icon name="info" className="size-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-1.5 text-[12px] text-fg-3">{tx('Выбрано', 'Chosen')}: {picked.length} {tx('из', 'of')} 2</p>
        </>
      )}
      <Button variant="primary" className="mt-3 w-full" disabled={!ready} onClick={done}>
        {tx('Готово — скрыть выбор', 'Done — hide choice')}
      </Button>
    </div>
  );
}

/** После раскрытия: карточки вторичных миссий обоих игроков (SecondaryCard). */
function Revealed({ game, onNext }: { game: GameHook; onNext: () => void }) {
  return (
    <div className="mt-3 space-y-2">
      {(['p1', 'p2'] as const).map((s) => (
        <SecondaryCard key={s} game={game} seat={s} />
      ))}
      <Button variant="primary" className="w-full" onClick={onNext}>
        {tx('Далее: первый ход', 'Next: first turn')}
      </Button>
    </div>
  );
}
