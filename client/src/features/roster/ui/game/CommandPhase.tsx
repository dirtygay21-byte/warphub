import { useState } from 'react';
import type { MissionCard } from '../../data';
import { blockInRound, commandPhasePending, nextDraw, primaryAtOk, primaryContext, type Seat } from '../../game';
import { haptic } from '../../telegram';
import { Button } from '../kit';
import { cx } from '../util';
import { CardLink } from './CardSheet';
import { ScoreRows } from './ScoreRows';
import type { GameHook } from './useGame';
import { isEn, tx } from '../common/i18n';
import { withLang } from '../../engine/lang';

/**
 * Фаза командования активного игрока (G3.3), по правилам колоды миссий:
 * 1) тактический игрок берёт 2 карты сверху колоды (обязательно; меньше, если колода кончается);
 * 2) правила «при взятии» по данным карты: вернуть в колоду и перемешать / сбросить и взять новую (обязательно или по желанию),
 *    выбор (маяк, цель, охрана) — заметкой;
 * 3) один раз за битву — замена карты за 1 CP в конце фазы командования;
 * 4) блоки основной миссии «конец вашей фазы командования».
 * Всё проверяет движок; пока что-то обязательное не сделано, фазу не закончить (commandPhasePending).
 */
export function CommandPhase({ game }: { game: GameHook }) {
  const state = game.state!;
  const { catalog, missions } = game.data!;
  const seat = state.activeSeat!;
  const p = state.players[seat];
  const card = (id: string) => missions.cards.find((c) => c.id === id);
  const top = nextDraw(state, seat);
  const pending = withLang(isEn() ? 'en' : 'ru', () => commandPhasePending(state, seat, catalog));
  const drawnNow = p.secondaryMode === 'tactical' ? [...p.active].filter((a) => a.round === state.round).sort((a, b) => (a.n ?? 0) - (b.n ?? 0)) : [];
  const noteCards = p.active.filter((a) => card(a.id)?.onDraw?.action === 'note');

  const draw = () => {
    if (game.dispatch({ type: 'cards-drawn', target: seat, cards: top, source: 'random' })) haptic.ok();
  };

  return (
    <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Фаза командования', 'Command phase')} · {p.name}</p>
      <p className="text-xs text-fg-3">{tx('Оба игрока получили 1 CP.', 'Both players gained 1CP.')}</p>

      {p.secondaryMode === 'fixed' && <p className="text-sm text-fg-2">{tx('Фиксированные вторичные — карты не берутся.', 'Fixed secondaries — no cards are drawn.')}</p>}
      {p.secondaryMode === 'tactical' &&
        (top.length ? (
          <Button variant="primary" className="h-12 w-full" onClick={draw}>
            {tx(`Взять ${top.length === 1 ? '1 карту' : `${top.length} карты`} вторичных миссий`, `Draw ${top.length === 1 ? '1 Secondary Mission card' : `${top.length} Secondary Mission cards`}`)}
          </Button>
        ) : (
          !drawnNow.length && !p.deck.length && <p className="text-sm text-fg-2">{tx('Колода пуста — брать нечего.', 'The deck is empty — nothing to draw.')}</p>
        ))}

      {drawnNow.map((a) => {
        const c = card(a.id);
        return c ? <DrawnCard key={a.id} game={game} seat={seat} card={c} n={a.n} /> : null;
      })}

      {noteCards.length > 0 && (
        <div className="space-y-2">
          {noteCards.map((a) => (
            <NoteEditor key={a.id} game={game} seat={seat} cardId={a.id} name={card(a.id)?.name ?? a.id} rule={card(a.id)?.drawn ?? ''} value={a.note ?? ''} />
          ))}
        </div>
      )}

      {p.secondaryMode === 'tactical' && !top.length && <Swap game={game} seat={seat} />}

      <PrimaryNow game={game} seat={seat} />

      {pending && <p className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-xs text-warn">{pending}</p>}
    </div>
  );
}

/** Карта, взятая в эту фазу: правило «при взятии» кнопкой, если оно меняет карту. */
function DrawnCard({ game, seat, card, n }: { game: GameHook; seat: Seat; card: MissionCard; n?: number }) {
  const state = game.state!;
  const p = state.players[seat];
  const od = card.onDraw;
  const swap = od && od.action !== 'note' ? od : null;
  const blocked = swap
    ? swap.round1 && state.round !== 1
      ? tx('только в 1-м раунде', 'only in battle round 1')
      : swap.ifActive && !p.active.some((a) => a.id === swap.ifActive)
        ? tx(`только если активна «${game.data!.missions.cards.find((c) => c.id === swap.ifActive)?.name ?? swap.ifActive}»`, `only if “${game.data!.missions.cards.find((c) => c.id === swap.ifActive)?.name ?? swap.ifActive}” is active`)
        : !p.deck.length
          ? tx('колода пуста', 'the deck is empty')
          : null
    : null;
  const act = () => {
    if (!swap) return;
    const ok = game.dispatch({
      type: 'card-redrawn',
      target: seat,
      card: card.id,
      replacement: p.deck[0]!,
      reason: 'when-drawn',
      shuffleBack: swap.action === 'reshuffle',
      source: 'random',
    });
    if (ok) haptic.ok();
  };
  return (
    <div className={cx('rounded-xl border px-3 py-2.5', swap?.required && !blocked ? 'border-warn/50 bg-warn/[0.06]' : 'border-white/10 bg-black/20')}>
      <p className="flex items-baseline text-sm font-bold">
        {n != null && <span className="mr-1.5 shrink-0 text-[12px] font-semibold text-fg-3">№{n}</span>}
        <CardLink id={card.id} seat={seat} name={card.name} />
      </p>
      {card.drawn && <p className="mt-1 text-[12px] leading-snug text-fg-2">{card.drawn}</p>}
      {swap && (
        <>
          <Button variant={swap.required && !blocked ? 'primary' : 'ghost'} className="mt-2 w-full" disabled={!!blocked} onClick={act}>
            {swap.action === 'reshuffle' ? tx('Взять новую, эту — в колоду', 'Draw a new one, shuffle this back') : swap.confirm ? tx('Условие выполнено — сбросить и взять новую', 'Condition met — discard and draw a new one') : tx('Сбросить и взять новую', 'Discard and draw a new one')}
            {swap.required ? tx(' (обязательно)', ' (mandatory)') : ''}
          </Button>
          {blocked && <p className="mt-1 text-[12px] text-fg-3">{tx('Сейчас нельзя', 'Not now')}: {blocked}.</p>}
          {swap.confirm && !blocked && <p className="mt-1 text-[12px] text-fg-3">{tx('Условие проверяете вы — по желанию.', 'You check the condition — optional.')}</p>}
        </>
      )}
    </div>
  );
}

/** Выбор по карте (маяк, заманчивая цель, охрана) — заметка к активной карте. */
function NoteEditor({ game, seat, cardId, name, rule, value }: { game: GameHook; seat: Seat; cardId: string; name: string; rule: string; value: string }) {
  const [text, setText] = useState(value);
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5">
      <p className="text-sm font-semibold">
        <CardLink id={cardId} seat={seat} name={name}>
          {name}: {tx('выбор', 'choice')}
        </CardLink>
      </p>
      <p className="mt-0.5 text-[12px] leading-snug text-fg-3">{rule}</p>
      <div className="mt-2 flex gap-2">
        <input
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          placeholder={tx('Что выбрано', 'What was chosen')}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2.5 py-2 text-sm outline-none focus:border-accent"
        />
        <Button
          disabled={text.trim() === value.trim()}
          onClick={() => {
            if (game.dispatch({ type: 'card-noted', target: seat, card: cardId, note: text })) haptic.select();
          }}
        >
          {tx('Сохранить', 'Save')}
        </Button>
      </div>
    </div>
  );
}

/** Замена за 1 CP — один раз за битву, в конце своей фазы командования; сброшенная карта в колоду не возвращается. */
function Swap({ game, seat }: { game: GameHook; seat: Seat }) {
  const state = game.state!;
  const p = state.players[seat];
  const [pick, setPick] = useState<string | null>(null);
  if (p.swapUsed) return <p className="text-[12px] text-fg-3">{tx('Замена за 1 CP в этой битве уже использована.', 'The 1CP swap has already been used this battle.')}</p>;
  if (!p.active.length || !p.deck.length) return null;
  const name = (id: string) => game.data!.missions.cards.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5">
      <p className="text-sm font-semibold">{tx('Заменить карту за 1 CP', 'Swap a card for 1CP')}</p>
      <p className="text-[12px] text-fg-3">{tx('Один раз за битву: сбросить активную карту и взять новую сверху колоды.', 'Once per battle: discard an active card and draw a new one from the top of the deck.')} CP: {p.cp}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {p.active.map((a) => (
          <span key={a.id} className={cx('inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1', pick === a.id ? 'border-accent bg-accent/15 text-accent' : 'border-white/15 text-fg-2')}>
            <button type="button" onClick={() => setPick(pick === a.id ? null : a.id)} className="py-1 text-xs font-semibold">
              {name(a.id)}
            </button>
            <CardLink id={a.id} seat={seat} name={name(a.id)} className="py-1 pr-1">
              {''}
            </CardLink>
          </span>
        ))}
      </div>
      <Button
        className="mt-2 w-full"
        disabled={!pick || p.cp < 1}
        onClick={() => {
          const ok = game.dispatch({ type: 'card-redrawn', target: seat, card: pick!, replacement: p.deck[0]!, reason: 'swap', shuffleBack: false, source: 'random' });
          if (ok) {
            haptic.ok();
            setPick(null);
          }
        }}
      >
        {p.cp < 1 ? tx('Нужен 1 CP', 'Needs 1CP') : tx('Заменить за 1 CP', 'Swap for 1CP')}
      </Button>
    </div>
  );
}

/** Блоки основной миссии, которые засчитываются сейчас (в фазе командования — «конец вашей фазы командования»). */
function PrimaryNow({ game, seat }: { game: GameHook; seat: Seat }) {
  const state = game.state!;
  const { missions } = game.data!;
  const id = state.primary[seat];
  const card = missions.cards.find((c) => c.id === id);
  if (!card) return null;
  const ctx = { ...primaryContext(state, state.activeSeat ?? 'p1'), ownTurn: true };
  const done = state.players[seat].primaryScored.filter((x) => !x.end && x.round === state.round && x.turn === seat).flatMap((x) => x.picks.map((k) => k.block));
  const blocks = card.blocks
    .map((b, i) => [b, i] as const)
    .filter(([b, i]) => blockInRound(b.rounds, state.round) && primaryAtOk(b.at, ctx) && !done.includes(i))
    .map(([, i]) => i);
  if (!blocks.length) return null;
  return (
    <div className="rounded-xl border border-accent/30 bg-accent/[0.05] px-3 py-2.5">
      <p className="text-sm font-semibold">
        <CardLink id={card.id} seat={seat} name={card.name}>
          {tx('Основная миссия', 'Primary Mission')}: {card.name}
        </CardLink>
      </p>
      <div className="mt-2">
        <ScoreRows
          card={card}
          blocks={blocks}
          round={state.round}
          label={tx('Засчитать основную', 'Score primary')}
          onScore={(picks) => {
            const ok = game.dispatch({ type: 'primary-scored', target: seat, picks });
            if (ok) haptic.ok();
            return ok;
          }}
        />
      </div>
    </div>
  );
}
