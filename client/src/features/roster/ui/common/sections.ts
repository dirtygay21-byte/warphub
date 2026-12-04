import { useEffect, useState, type RefObject } from 'react';
import { haptic } from '../../telegram';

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
