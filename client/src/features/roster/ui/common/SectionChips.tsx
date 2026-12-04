import { useEffect, useState, type RefObject } from 'react';
import { haptic } from '../../telegram';
import { cx } from '../util';

/** id раздела ростера в разметке: чипы в шапке прокручивают к `<section id={sectionId(key)}>`. */
export const sectionId = (key: string) => 'grp-' + key;

/**
 * Разделы ростера чипами под шапкой (05.12.2026): какой раздел сейчас у верхнего края и прокрутка к разделу
 * с учётом высоты закреплённой шапки.
 */
export function useSections(keys: string[], header: RefObject<HTMLElement | null>) {
  const [active, setActive] = useState<string | null>(null);
  const joined = keys.join('\n');
  useEffect(() => {
    const list = joined.split('\n').filter(Boolean);
    if (list.length < 2) return;
    const onScroll = () => {
      const line = (header.current?.getBoundingClientRect().bottom ?? 0) + 24;
      let cur: string | null = null;
      for (const k of list) {
        const el = document.getElementById(sectionId(k));
        if (el && el.getBoundingClientRect().top <= line) cur = k;
      }
      setActive(cur);
    };
    const first = requestAnimationFrame(onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener('scroll', onScroll);
    };
  }, [joined, header]);
  const go = (key: string) => {
    const el = document.getElementById(sectionId(key));
    if (!el) return;
    haptic.select();
    const top = el.getBoundingClientRect().top + window.scrollY - (header.current?.offsetHeight ?? 0) - 12;
    window.scrollTo({ top, behavior: 'smooth' });
  };
  return { active, go };
}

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
