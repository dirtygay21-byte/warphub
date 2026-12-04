import { useEffect, useRef, type ReactNode } from 'react';
import { haptic } from '../../telegram';
import { Icon, Sheet } from '../kit';
import { cx, fmtPts } from '../util';
import { useT } from './i18n';

export type PanelTab<T extends string> = { key: T; label: string; dot?: 'error' | 'warn' };

/**
 * Панель юнита (05.12.2026, макет «RosterSheet»): шторка на 92 % высоты вместо раскрытия карточки в списке.
 * Сверху — состав и очки, «‹ N из M ›» для перехода по ростеру и вкладки; ниже — содержимое вкладки.
 * Только оболочка: данные и содержимое вкладок даёт редактор своей системы (40K, AoS — отдельно).
 */
export function UnitPanel<T extends string>({
  open,
  onClose,
  title,
  sub,
  points,
  index,
  count,
  onGo,
  tabs,
  tab,
  onTab,
  contentKey,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  sub?: ReactNode;
  /** очки юнита; у команд без очков (Kill Team) — не задаются */
  points?: number;
  /** позиция юнита в ростере (с 0) и сколько всего */
  index: number;
  count: number;
  onGo: (index: number) => void;
  tabs: PanelTab<T>[];
  tab: T;
  onTab: (tab: T) => void;
  /** меняется при переходе к другому юниту — содержимое прокручивается в начало */
  contentKey: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.parentElement?.scrollTo({ top: 0 });
  }, [contentKey, tab]);
  const go = (i: number) => {
    if (i < 0 || i >= count) return;
    haptic.select();
    onGo(i);
  };
  const nav = 'ds-hit flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-fg transition active:bg-white/10 disabled:opacity-30';
  return (
    <Sheet open={open} onClose={onClose} title={title} tall footer={footer}>
      <div className="sticky top-0 z-10 -mx-4 border-b border-white/[0.06] bg-app-elevated px-4 pb-3">
        {sub && <div className="-mt-1 mb-2 line-clamp-2 text-[12.5px] leading-snug text-fg-3">{sub}</div>}
        <div className="flex items-center gap-2">
          <button type="button" className={nav} onClick={() => go(index - 1)} disabled={index <= 0} aria-label={t('Предыдущий юнит', 'Previous unit')}>
            <Icon name="back" className="size-4" />
          </button>
          <span className="min-w-[4.5rem] text-center text-[12.5px] font-semibold tabular-nums text-fg-2">{t(`${index + 1} из ${count}`, `${index + 1} of ${count}`)}</span>
          <button type="button" className={nav} onClick={() => go(index + 1)} disabled={index >= count - 1} aria-label={t('Следующий юнит', 'Next unit')}>
            <Icon name="chevron" className="size-4" />
          </button>
          {points != null && (
            <span className="ml-auto font-display text-[22px] font-semibold leading-none tabular-nums">
              {fmtPts(points)}
              <span className="ml-1 font-sans text-[12px] font-medium uppercase tracking-wide text-fg-3">{t('очк.', 'pts')}</span>
            </span>
          )}
        </div>
        <div role="tablist" className="mt-3 grid rounded-xl bg-white/[0.05] p-1" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={x.key === tab}
              onClick={() => {
                if (x.key === tab) return;
                haptic.select();
                onTab(x.key);
              }}
              className={cx(
                'relative min-h-9 truncate rounded-lg px-1 text-[12.5px] font-semibold transition',
                x.key === tab ? 'bg-accent text-accent-foreground' : 'text-fg-2 active:bg-white/10',
              )}
            >
              {x.label}
              {x.dot && <span aria-hidden className={cx('absolute right-1.5 top-1.5 size-1.5 rounded-full', x.dot === 'error' ? 'bg-danger' : 'bg-warn')} />}
            </button>
          ))}
        </div>
      </div>
      <div ref={body} key={`${contentKey}:${tab}`} role="tabpanel" className="ds-tab space-y-5 pt-4">
        {children}
      </div>
    </Sheet>
  );
}
