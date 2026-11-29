import { useEffect, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../game';
import { haptic, pushOverlay } from '../../telegram';
import { Button, IconButton, Segmented } from '../kit';
import { cx } from '../util';
import type { GameHook } from './useGame';
import { tx } from '../common/i18n';

interface CpLine {
  round: number;
  delta: number;
  text: string;
}

/**
 * История CP игрока из журнала (G3.5): +1 в каждой фазе командования, +1 за сброс, −1 за замену, стратагемы и прочее.
 * Отменённые события снимаются как стек (как в движке); раунд считается по концам ходов.
 */
function cpHistory(events: GameEvent[], seat: Seat): CpLine[] {
  const live: GameEvent[] = [];
  for (const ev of events) {
    if (ev.type === 'event-reverted') live.pop();
    else live.push(ev);
  }
  let first: Seat | null = null;
  let active: Seat | null = null;
  let round = 1;
  const out: CpLine[] = [];
  for (const ev of live) {
    if (ev.type === 'first-turn-set') first = ev.first;
    else if (ev.type === 'battle-started') active = first;
    else if (ev.type === 'turn-ended') {
      if (active !== first) round++;
      active = active === 'p1' ? 'p2' : 'p1';
    } else if (ev.type === 'command-phase-started') out.push({ round, delta: 1, text: tx('фаза командования', 'Command phase') });
    else if (ev.type === 'card-discarded' && ev.target === seat && ev.forCp) out.push({ round, delta: 1, text: tx('сброс карты', 'card discarded') });
    else if (ev.type === 'card-redrawn' && ev.target === seat && ev.reason === 'swap') out.push({ round, delta: -1, text: tx('замена карты', 'card swapped') });
    else if (ev.type === 'cp-changed' && ev.target === seat)
      out.push({ round, delta: ev.delta, text: `${ev.reason === 'stratagem' ? tx('стратагема', 'Stratagem') : ev.reason === 'base' ? tx('базовые', 'starting') : tx('другое', 'other')}${ev.note ? ` — ${ev.note}` : ''}` });
  }
  return out;
}

/** Панель игрока: CP (стратагемы, прочее), поправка ПО с причиной, история CP и поправок. «Назад» Telegram закрывает. */
export function AdjustSheet({ game, seat, onClose }: { game: GameHook; seat: Seat; onClose: () => void }) {
  const state = game.state!;
  const p = state.players[seat];
  const finished = state.stage === 'finished';
  // «Назад» Telegram закрывает панель; ref — чтобы новая функция onClose при каждой отрисовке не перерегистрировала оверлей
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => pushOverlay(() => close.current()), []);

  const [note, setNote] = useState('');
  const [kind, setKind] = useState<'primary' | 'secondary'>('primary');
  const [delta, setDelta] = useState(1);
  const [reason, setReason] = useState('');
  const cp = (d: number, why: 'stratagem' | 'other') => {
    if (game.dispatch({ type: 'cp-changed', target: seat, delta: d, reason: why, ...(note.trim() ? { note: note.trim() } : {}) })) {
      haptic.select();
      setNote('');
    }
  };
  const vp = () => {
    if (game.dispatch({ type: 'vp-adjusted', target: seat, kind, delta, note: reason })) {
      haptic.ok();
      setReason('');
      setDelta(1);
    }
  };
  const history = cpHistory(game.events, seat);

  return (
    <div className="fade-enter fixed inset-0 z-50 flex flex-col bg-black/70" onClick={onClose}>
      <div
        className="sheet-enter mt-auto max-h-[88dvh] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-app-elevated px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto max-w-lg">
          <div className="flex items-center gap-2">
            <p className="font-display min-w-0 flex-1 truncate text-xl font-semibold uppercase">{p.name}</p>
            <IconButton icon="close" label={tx('Закрыть', 'Close')} onClick={onClose} className="size-9" />
          </div>

          <section className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-baseline justify-between">
              <p className="text-sm font-semibold">{tx('Командные очки', 'Command points')}</p>
              <p className="font-display text-2xl font-semibold leading-none">{p.cp} CP</p>
            </div>
            {!finished ? (
              <>
                <input
                  value={note}
                  maxLength={200}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={tx('Пояснение (необязательно): название стратагемы…', 'Note (optional): Stratagem name…')}
                  className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-2 text-sm outline-none focus:border-accent"
                />
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <Button variant="primary" disabled={p.cp < 1} onClick={() => cp(-1, 'stratagem')}>
                    {tx('−1 стратагема', '−1 Stratagem')}
                  </Button>
                  <Button disabled={p.cp < 1} onClick={() => cp(-1, 'other')}>
                    {tx('−1 другое', '−1 other')}
                  </Button>
                  <Button onClick={() => cp(1, 'other')}>{tx('+1 другое', '+1 other')}</Button>
                </div>
                <p className="mt-1.5 text-[12px] text-fg-3">{tx('+1 в фазе командования, за сброс и −1 за замену начисляются сами.', '+1 in the Command phase, for a discard and −1 for a swap are applied automatically.')}</p>
              </>
            ) : (
              <p className="mt-1 text-xs text-fg-3">{tx('Битва окончена — CP не меняются.', 'The battle is over — CP no longer change.')}</p>
            )}
          </section>

          <section className="mt-2.5 rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-sm font-semibold">{tx('Поправка ПО', 'VP adjustment')}</p>
            <p className="text-[12px] text-fg-3">
              {tx('Если очки нужно исправить вручную. Идёт в', 'To correct VP by hand. Goes to')} {finished ? tx('последний раунд', 'the last round') : `${tx('раунд', 'round')} ${state.round}`}; {tx('лимиты действуют как обычно.', 'caps apply as usual.')}
            </p>
            <Segmented<'primary' | 'secondary'>
              className="mt-2"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'primary', label: tx('Основная', 'Primary') },
                { value: 'secondary', label: tx('Вторичные', 'Secondary') },
              ]}
            />
            <div className="mt-2 flex items-center justify-center gap-3">
              <button type="button" onClick={() => setDelta((d) => (d - 1 === 0 ? -1 : Math.max(-50, d - 1)))} className="ds-hit size-10 rounded-lg border border-white/15 text-lg active:bg-white/10" aria-label={tx('Меньше', 'Less')}>
                −
              </button>
              <span className={cx('font-display w-16 text-center text-2xl font-semibold tabular-nums', delta < 0 ? 'text-danger' : 'text-accent')}>
                {delta > 0 ? `+${delta}` : delta}
              </span>
              <button type="button" onClick={() => setDelta((d) => (d + 1 === 0 ? 1 : Math.min(50, d + 1)))} className="ds-hit size-10 rounded-lg border border-white/15 text-lg active:bg-white/10" aria-label={tx('Больше', 'More')}>
                +
              </button>
            </div>
            <input
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tx('Причина (обязательно)', 'Reason (required)')}
              className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-2 text-sm outline-none focus:border-accent"
            />
            <Button variant="primary" className="mt-2 w-full" disabled={!reason.trim()} onClick={vp}>
              {tx('Записать поправку', 'Record adjustment')}
            </Button>
          </section>

          <section className="mt-2.5 rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-sm font-semibold">{tx('История', 'History')}</p>
            {p.adjustments.length > 0 && (
              <ul className="mt-1.5 space-y-1">
                {p.adjustments.map((a, i) => (
                  <li key={i} className="text-xs text-fg-2">
                    {tx('р.', 'R')} {a.round} · {a.kind === 'primary' ? tx('основная', 'primary') : tx('вторичные', 'secondary')} {a.delta > 0 ? `+${a.delta}` : a.delta} {tx('ПО', 'VP')} — {a.note}
                  </li>
                ))}
              </ul>
            )}
            <ul className="mt-1.5 space-y-0.5">
              {history.map((h, i) => (
                <li key={i} className="flex gap-2 text-xs">
                  <span className="w-8 shrink-0 text-fg-3">{tx('р.', 'R')} {h.round}</span>
                  <span className={cx('w-8 shrink-0 font-semibold tabular-nums', h.delta < 0 ? 'text-danger' : 'text-accent')}>
                    {h.delta > 0 ? `+${h.delta}` : h.delta}
                  </span>
                  <span className="min-w-0 flex-1 text-fg-2">{h.text}</span>
                </li>
              ))}
            </ul>
            {!history.length && !p.adjustments.length && <p className="mt-1 text-xs text-fg-3">{tx('Пока пусто.', 'Nothing yet.')}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
