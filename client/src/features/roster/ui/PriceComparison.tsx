import { useMemo } from 'react';
import { comparePrices } from '../engine/priceComparison';
import type { ComputedRoster } from '../engine/compute';
import type { FactionData } from '../engine/types';
import { sizeLabelRu } from './unitTextRu';
import { useT } from './common/i18n';

const signed = (n: number) => n > 0 ? '+' + n : String(n);
const tone = (n: number) => n > 0 ? 'text-danger' : n < 0 ? 'text-accent' : 'text-fg-2';

export function PriceComparison({ cr, history, limit }: {
  cr: ComputedRoster;
  history: NonNullable<FactionData['priceHistory']>;
  limit: number;
}) {
  const t = useT();
  const { changed, unknown, delta } = useMemo(() => comparePrices(cr, history), [cr, history]);
  const balance = (left: number) => left < 0
    ? t(`превышение на ${-left}`, `${-left} over`)
    : t(`осталось ${left}`, `${left} left`);
  const pts = t('очк.', 'pts');
  return (
    <details className="rounded-xl bg-app-elevated px-3 py-2 text-sm tabular-nums">
      <summary className="cursor-pointer">
        <strong>MFM {history.from} → {history.to}</strong>
        <span className="ml-2">
          {delta === null ? t('Неполное сравнение', 'Partial comparison') : !changed.length
            ? t('Цены без изменений', 'Prices unchanged')
            : <>{cr.points - delta} → {cr.points} <b className={tone(delta)}>({signed(delta)} {pts})</b></>}
        </span>
      </summary>
      <p className="mt-2 text-xs text-fg-2">
        {t('Один и тот же состав по старым и новым ценам.', 'Same selections at old and new prices.')}
        {delta !== null && ' ' + t('Лимит', 'Limit') + ' ' + limit + ' · ' + balance(limit - cr.points + delta) + ' → ' + balance(limit - cr.points)}
      </p>
      {[...changed, ...unknown].map(({ c, change: d }) => (
        <div key={c.unit.uid} className="mt-3">
          <div className="flex flex-wrap justify-between gap-x-2">
            <span>{c.ds?.name ?? c.unit.datasheetId} #{c.copy} · {t(sizeLabelRu(c.unit.size), c.unit.size)}</span>
            {d && <span>{d.before} → {c.total} <b className={tone(d.delta)}>({signed(d.delta)})</b></span>}
          </div>
          <div className="text-xs text-fg-2">
            {d ? [
              d.base && t('Отряд', 'Unit') + ' ' + signed(d.base),
              d.extras && t('Снаряжение и опции', 'Gear and options') + ' ' + signed(d.extras),
              d.upgrade && c.enhancement?.name + ' ' + signed(d.upgrade),
            ].filter(Boolean).join(' · ') : t('Проверьте размер, снаряжение и улучшение. Сравнение недоступно.', 'Check size, gear and enhancement. Cannot compare.')}
          </div>
        </div>
      ))}
    </details>
  );
}
