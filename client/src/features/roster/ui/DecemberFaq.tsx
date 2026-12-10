import { useState } from 'react';
import { openExternal } from '../telegram';
import { useT } from './common/i18n';
import { cx } from './util';
import faq from './decemberFaq.json';

const source = 'https://40k-rules.warhammer-community.com/en/update-log';

export default function DecemberFaq() {
  const t = useT();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<keyof typeof faq>('core');
  const groups = [
    { id: 'core', label: 'Core Rules' },
    { id: 'factions', label: t('Фракции', 'Factions') },
    { id: 'missions', label: t('Миссии', 'Missions') },
  ] as const;
  const needle = query.trim().toLowerCase();
  const rows = faq[group].filter(({ cards, title, text }) =>
    `${cards.join(' ')} ${title} ${text}`.toLowerCase().includes(needle),
  );

  return (
    <section className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="text-fg-3">{t('9 декабря 2026 · v1.7 · краткие ответы на русском', '9 December 2026 · v1.7 · Russian summaries')}</p>
        <button type="button" className="font-semibold text-accent" onClick={() => openExternal(source)}>
          {t('Журнал GW', 'GW update log')}
        </button>
      </div>
      <input
        type="search"
        aria-label={t('Поиск по FAQ', 'Search FAQ')}
        placeholder={t('Поиск по названию, тексту или номеру', 'Search title, text or card number')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-fg outline-none placeholder:text-fg-3 focus:border-accent"
      />
      <div className="flex flex-wrap gap-1.5">
        {groups.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={group === id}
            onClick={() => setGroup(id)}
            className={cx('rounded-lg px-3 py-1.5 text-xs font-semibold', group === id ? 'bg-accent text-accent-foreground' : 'bg-white/[0.06] text-fg-2')}
          >
            {label}
          </button>
        ))}
      </div>
      {rows.length ? rows.map(({ cards, title, text }) => (
        <details key={cards[0]} className="rounded-xl border border-white/10 bg-white/[0.03]">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5">
            <span className="min-w-0 flex-1 text-sm font-semibold">{title}</span>
            <span className="shrink-0 text-[11px] text-fg-3">{cards.map((card) => `№${card}`).join(', ')}</span>
          </summary>
          <p className="border-t border-white/[0.06] px-3 py-2.5 text-[13px] leading-relaxed text-fg-2">{text}</p>
        </details>
      )) : (
        <p className="py-6 text-center text-sm text-fg-3">{t('Ничего не найдено', 'Nothing found')}</p>
      )}
    </section>
  );
}
