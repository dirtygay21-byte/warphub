import { useState, type ReactNode } from 'react';
import type { EventBody, Seat } from '../../game';
import { haptic } from '../../telegram';
import { Button } from '../kit';
import type { GameHook } from './useGame';
import { tx } from '../common/i18n';

/**
 * Тайный выбор на двух телефонах (T4): каждый выбирает у себя; выбор соперника не показывается до раскрытия —
 * видно только, сделан ли он. Когда выбрали оба, раскрыть может любой телефон (общее событие).
 */
export function OnlineSecret({
  game,
  seat,
  chosen,
  what,
  reveal,
  revealLabel,
  extra,
  choose,
}: {
  game: GameHook;
  seat: Seat;
  chosen: (s: Seat) => boolean;
  what: string;
  reveal: EventBody;
  revealLabel: string;
  extra?: ReactNode;
  choose: (onDone: () => void) => ReactNode;
}) {
  const state = game.state!;
  const opp: Seat = seat === 'p1' ? 'p2' : 'p1';
  const [editing, setEditing] = useState(!chosen(seat));
  if (editing) return <>{choose(() => setEditing(false))}</>;
  const both = chosen(seat) && chosen(opp);
  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-4 text-center">
      <p className="text-sm text-fg-2">{tx(`Ваш выбор (${what}) сохранён и скрыт от соперника.`, `Your choice (${what}) is saved and hidden from the opponent.`)}</p>
      <p className="font-display mt-2 text-lg font-semibold uppercase">
        {both ? tx('Оба игрока выбрали', 'Both players have chosen') : `${tx('Ждём', 'Waiting for')}: ${state.players[opp].name}`}
      </p>
      {!both && <p className="mt-1 text-[12px] text-fg-3">{tx('Соперник выбирает на своём телефоне — экран обновится сам.', 'Your opponent is choosing on their phone — this screen updates by itself.')}</p>}
      {extra && <div className="mt-3 space-y-2 text-left">{extra}</div>}
      {both && (
        <Button
          variant="primary"
          className="mt-3 w-full"
          onClick={() => {
            if (game.dispatch(reveal)) haptic.ok();
          }}
        >
          {revealLabel}
        </Button>
      )}
      <Button className="mt-2 w-full" onClick={() => setEditing(true)}>
        {tx('Изменить свой выбор', 'Change my choice')}
      </Button>
    </div>
  );
}
