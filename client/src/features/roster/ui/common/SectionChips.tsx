import { useEffect, useRef } from 'react';
import { cx } from '../util';
import { useSections } from './sections';

export function SectionChips({ items, active, onGo }: { items: { key: string; label: string; count?: number }[]; active: string | null; onGo: (key: string) => void }) {
  if (items.length < 2) return null;
  return (
    <div className="no-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4">
      {items.map((g) => (
        <button
          key={g.key}
          type="button"
          onClick={() => onGo(g.key)}
          aria-current={active === g.key}
          className={cx(
            'flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition',
            active === g.key ? 'border-accent/40 bg-accent/15 text-accent' : 'border-white/10 bg-white/[0.03] text-fg-2 active:bg-white/10',
          )}
        >
          {g.label}
          {g.count != null && <span className={cx('tabular-nums', active === g.key ? 'text-accent/70' : 'text-fg-3')}>{g.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Чипы разделов внутри закреплённой шапки, когда у редактора нет ссылки на шапку (Warcry, общий EditorHeader). */
export function SectionNav({ items }: { items: { key: string; label: string; count?: number }[] }) {
  const self = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement | null>(null);
  useEffect(() => {
    header.current = self.current?.closest<HTMLElement>('.sticky') ?? null;
  });
  const { active, go } = useSections(
    items.map((x) => x.key),
    header,
  );
  return (
    <div ref={self}>
      <SectionChips items={items} active={active} onGo={go} />
    </div>
  );
}
