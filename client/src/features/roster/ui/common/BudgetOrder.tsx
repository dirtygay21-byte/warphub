import { useT } from './i18n';
import { cx } from '../util';
import type { useBudgetOrder } from './useBudgetOrder';

type Budget = ReturnType<typeof useBudgetOrder>;

export function BudgetToggle({ budget }: { budget: Budget }) {
  const t = useT();
  const { remaining, active, toggle } = budget;
  if (remaining === null) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold">
      <button
        type="button"
        aria-pressed={active}
        onClick={toggle}
        className={cx('rounded-lg px-3 py-2 transition', active ? 'bg-accent text-accent-foreground' : 'bg-white/[0.06] text-fg-2')}
      >
        {t('Сначала в лимит', 'Best fit first')}
      </button>
      <span className={cx('tabular-nums', remaining < 0 ? 'text-amber-300' : 'text-fg-2')}>
        {remaining < 0 ? t('Сверх лимита +', 'Over by +') : t('Осталось ', 'Left ')}
        {Math.abs(remaining)}
        {t(' очк.', ' pts')}
      </span>
    </div>
  );
}

export function BudgetHint({ budget, price, blocked }: { budget: Budget; price: number | null; blocked?: boolean }) {
  const t = useT();
  if (!budget.active || budget.remaining === null) return null;
  const delta = price === null || !Number.isFinite(price) ? null : budget.remaining - price;
  return (
    <span
      className={cx(
        'mt-1 block text-xs font-medium tabular-nums',
        delta === null || blocked ? 'text-fg-3' : delta < 0 ? 'text-amber-300' : 'text-accent',
      )}
    >
      {delta === null
        ? t('Нет цены', 'No cost data')
        : blocked
          ? t('Ограничение состава', 'Roster restriction')
          : delta < 0
            ? t('Сверх лимита +', 'Over by +') + -delta
            : delta === 0
              ? t('Ровно в лимит', 'Exact fit')
              : t('Останется ', 'Would leave ') + delta}
    </span>
  );
}
