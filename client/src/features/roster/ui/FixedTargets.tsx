import { useState } from 'react';
import { loadMissions, type MissionsData } from '../data';
import type { ComputedRoster } from '../engine/compute';
import { fixedTargets } from '../engine/fixedTargets';
import { useT } from './common/i18n';

export function FixedTargets({ cr }: { cr: ComputedRoster }) {
  const t = useT();
  const [deck, setDeck] = useState<MissionsData | null>(null);
  const [failed, setFailed] = useState(false);
  const cards = deck && fixedTargets(cr, deck);
  return (
    <details className="rounded-xl bg-app-elevated px-3 py-2 text-sm" onToggle={event => {
      if (!event.currentTarget.open || deck) return;
      setFailed(false);
      loadMissions().then(setDeck, () => setFailed(true));
    }}>
      <summary className="cursor-pointer font-semibold">{t('Цели противника · фиксированные миссии', 'Opponent’s targets · fixed missions')}</summary>
      {!cards?.length ? <p>{failed || deck ? t('Нет подходящей колоды', 'No compatible deck') : t('Загрузка…', 'Loading…')}</p> : (
        <>
          <p className="mt-2 text-xs text-fg-2">{t('Потенциал за уничтожение по базовым профилям с лимитом карты. Без модификаторов и лимита раунда. Строки с «?» не включены.', 'Destruction potential from base profiles with card cap. Excludes modifiers, round cap and rows marked “?”.')}</p>
          {cards.map(({ card, targets, total, raw }) => (
            <div key={card.id} className="mt-3">
              <strong>{card.name} · {raw > total && raw + ' → '}{total} VP</strong>
              {targets.map(({ c, points }) => (
                <div key={c.unit.uid} className="flex justify-between gap-2 text-fg-2">
                  <span>{c.ds?.name ?? c.unit.datasheetId} #{c.copy}</span>
                  <span className="shrink-0">{points === null ? t('? проверить', '? review') : points + ' VP'}</span>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </details>
  );
}
