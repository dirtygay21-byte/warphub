/**
 * Кубики: «В приложении» или «Вручную» (решение владельца 07.11.2026). Переключатель стоит в правом верхнем углу
 * каждого блока с броском во всех играх (40K, Dominatus, AoS, Kill Team, Warcry). Вручную — игроки бросают свои кубики
 * и записывают итог (кто выиграл, по желанию — значения); дальше игра идёт так же. Выбор один на устройство и
 * запоминается: переключили в одной игре — так открываются броски и в остальных.
 */
import type { ReactNode } from 'react';
import { haptic } from '../../telegram';
import { cx } from '../util';
import { useDiceMode } from './useDiceMode';
import { useT } from './i18n';

/** Компактный переключатель «В приложении / Вручную». */
export function DiceModeSwitch({ className }: { className?: string }) {
  const mode = useDiceMode((s) => s.mode);
  const setMode = useDiceMode((s) => s.setMode);
  const t = useT();
  return (
    <div role="radiogroup" aria-label={t('Как бросать кубики', 'How to roll dice')} className={cx('inline-flex shrink-0 rounded-lg bg-white/[0.06] p-0.5', className)}>
      {(
        [
          ['app', t('В приложении', 'In the app')],
          ['manual', t('Вручную', 'Manually')],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => {
            if (mode === value) return;
            haptic.select();
            setMode(value);
          }}
          className={cx('ds-hit rounded-md px-2.5 py-1 text-[12px] font-semibold transition', mode === value ? 'bg-accent text-accent-foreground' : 'text-fg-3')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Шапка блока с броском: подпись слева, переключатель справа; в ручном режиме — подсказка, что бросать самим.
 * hint — что записать после своего броска (например «кто выиграл roll-off»).
 */
export function DiceHead({ title, hint }: { title?: ReactNode; hint?: string }) {
  const mode = useDiceMode((s) => s.mode);
  const t = useT();
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[12px] font-semibold uppercase tracking-wider text-fg-3">{title ?? t('Бросок', 'Roll')}</p>
        <DiceModeSwitch />
      </div>
      {mode === 'manual' && <p className="text-[12px] leading-snug text-fg-3">{t(`Бросьте кубики сами${hint ? ` и отметьте ${hint}` : ''}.`, `Roll the dice yourself${hint ? ` and mark ${hint}` : ''}.`)}</p>}
    </div>
  );
}
