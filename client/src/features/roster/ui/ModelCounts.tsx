import type { ComputedUnit } from '../engine/compute';
import { compositionEditor } from '../engine/wargear';
import { useT } from './common/i18n';
import { Counter, Field } from './kit';

export function ModelCounts({ c, onChange }: { c: ComputedUnit; onChange: (counts?: Record<string, number>) => void }) {
  const t = useT();
  const editor = c.ds && compositionEditor(c.ds, c.models, c.unit.modelCounts);
  if (!editor) return c.unit.modelCounts ? (
    <button type="button" className="text-sm text-accent" onClick={() => onChange()}>
      {t('Сбросить устаревший состав', 'Reset outdated model counts')}
    </button>
  ) : null;
  const { groups, balance, confirmed } = editor;
  const current = Object.fromEntries(groups.map(g => [g.name, g.count]));
  return (
    <Field label={t('Модели в отряде', 'Models in unit')} hint={confirmed ? t('Выбрано', 'Confirmed') : t('Пример состава', 'Suggested counts')}>
      {groups.map(g => {
        const min = Math.max(g.min, g.count + balance.count - balance.max);
        const max = Math.min(g.max, g.count + balance.count - balance.min);
        const fixed = g.min === g.max || g === balance;
        return (
          <div key={g.name} className="flex items-center gap-2 rounded-xl border border-white/10 py-1.5 pl-3 pr-1.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{g.name}</p>
              <p className="text-xs text-fg-3">
                {g === balance ? t('Остаток до размера отряда', 'Remaining models') : g.min === g.max ? t('Обязательно', 'Required') : g.min + '–' + g.max}
              </p>
            </div>
            {fixed ? <b className="px-4 tabular-nums">{g.count}</b> :
              <Counter value={g.count} min={min} max={max} onChange={n => onChange({
                ...current, [g.name]: n, [balance.name]: balance.count + g.count - n,
              })} />}
          </div>
        );
      })}
      <button type="button" className="w-full rounded-lg border border-accent/30 px-2 py-2 text-sm text-accent"
        onClick={() => onChange(confirmed ? undefined : current)}>
        {confirmed ? t('Сбросить состав', 'Reset counts') : t('Подтвердить состав', 'Confirm counts')}
      </button>
    </Field>
  );
}
