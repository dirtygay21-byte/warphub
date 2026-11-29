import { layoutPick, layoutsFor } from '../../game';
import { haptic } from '../../telegram';
import { MapCredit, MapPanel } from '../Battlefield';
import { Button } from '../kit';
import { cx } from '../util';
import type { GameHook } from './useGame';
import { txName, tx } from '../common/i18n';

const LETTERS = ['A', 'B', 'C'];

/**
 * Шаг «Раскладка»: одна из трёх раскладок пары типов армий (у каждой своя карта деплоя) — жребием или вручную.
 * Жребий считает движок по seed и номеру выбора, поэтому результат проверяемый и повторяемый.
 * После определения атакующего и защитника раскладка не меняется. Карта — общий MapPanel, как на «Поле боя».
 */
export function StepLayout({ game, onNext }: { game: GameHook; onNext: () => void }) {
  const state = game.state!;
  const { battlefield, catalog } = game.data!;
  const opts = layoutsFor(state, catalog);
  const locked = !!state.players.p1.role;
  const chosen = battlefield.layouts.find((l) => l.id === state.layoutId);
  const dep = chosen && battlefield.deployments.find((d) => d.id === chosen.deployment);
  const depName = (id: string) => txName(battlefield.deployments.find((d) => d.id === id)) ?? id;

  const setLayout = (layoutId: string, random: boolean) => {
    const ok = game.dispatch(
      random ? { type: 'layout-set', layoutId, source: 'random', roll: { attempt: state.layoutDraws } } : { type: 'layout-set', layoutId, source: 'manual' },
    );
    if (ok) haptic.select();
  };
  const draw = () => setLayout(opts[layoutPick(state.seed, state.layoutDraws, opts.length)]!.id, true);

  return (
    <div className="mt-3 space-y-2.5">
      <div className="grid grid-cols-3 gap-1.5">
        {opts.map((l, i) => (
          <button
            key={l.id}
            type="button"
            disabled={locked}
            onClick={() => setLayout(l.id, false)}
            className={cx(
              'min-w-0 rounded-xl border px-2.5 py-2 text-left transition disabled:opacity-60',
              state.layoutId === l.id ? 'border-accent bg-accent/15' : 'border-white/10 bg-white/[0.03] active:bg-white/10',
            )}
          >
            <span className="block text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Раскладка', 'Layout')}</span>
            <span className="font-display block text-2xl font-semibold leading-none">{LETTERS[i]}</span>
            <span className="mt-1 block break-words text-[12px] leading-tight text-fg-3">{depName(l.deployment)}</span>
          </button>
        ))}
      </div>
      {!locked && (
        <Button className="w-full" onClick={draw}>
          {state.layoutId ? tx('Тянуть раскладку заново', 'Draw layout again') : tx('Случайная раскладка', 'Random layout')}
        </Button>
      )}
      {locked && <p className="text-xs text-fg-3">{tx('Атакующий и защитник уже определены — раскладка закреплена.', 'Attacker and Defender are already set — the layout is locked.')}</p>}

      {chosen && dep && <MapPanel key={chosen.id} layout={chosen} dep={dep} letter={LETTERS[opts.findIndex((l) => l.id === chosen.id)] ?? ''} />}

      <Button variant="primary" className="w-full" disabled={!state.layoutId} onClick={onNext}>
        {tx('Далее: атакующий и защитник', 'Next: Attacker and Defender')}
      </Button>
      <MapCredit data={battlefield} />
    </div>
  );
}
