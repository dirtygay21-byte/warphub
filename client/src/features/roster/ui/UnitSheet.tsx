import { useState } from 'react';
import type { ComputedRoster, ComputedUnit, DataLookup, Issue } from '../engine/compute';
import type { Roster } from '../engine/types';
import { duplicateUnit, removeUnit, touch, updateUnit } from '../engine/roster';
import { haptic } from '../telegram';
import { UnitPanel, type PanelTab } from './common/UnitPanel';
import { useEn, useT } from './common/i18n';
import { Icon } from './kit';
import { UnitActions, UnitDetails, type UnitTab } from './UnitCard';
import { unitMeta } from './unitMeta';

/**
 * Панель юнита 40K (05.12.2026): открывается по строке юнита в редакторе, листается «‹ ›» по ростеру
 * в порядке списка. Вкладки: профиль, способности, снаряжение и настройка, сведения.
 */
export function UnitSheet({
  order,
  uid,
  onOpen,
  cr,
  roster,
  L,
  issuesByUid,
  onChange,
  readOnly,
}: {
  /** юниты в порядке списка (присоединённые персонажи — перед своим отрядом) */
  order: ComputedUnit[];
  uid: string | null;
  onOpen: (uid: string | null) => void;
  cr: ComputedRoster;
  roster: Roster;
  L: DataLookup;
  issuesByUid: Map<string, Issue[]>;
  onChange: (r: Roster) => void;
  readOnly: boolean;
}) {
  const t = useT();
  const en = useEn();
  const [tab, setTab] = useState<UnitTab>('profile');
  const index = uid ? order.findIndex((x) => x.unit.uid === uid) : -1;
  const c = index >= 0 ? order[index] : null;
  if (!c?.ds) return null;
  const ds = c.ds;
  const issues = issuesByUid.get(c.unit.uid) ?? [];
  const isWarlord = roster.warlordUid === c.unit.uid;
  const attachedTo = c.unit.attachedTo ? cr.byUid.get(c.unit.attachedTo) : undefined;
  const role = attachedTo ? `${ds.support ? 'Support' : 'Leader'} → ${attachedTo.ds?.name ?? ''}` : c.attached.length ? t('Телохранители', 'Bodyguard') : null;
  const meta = unitMeta(c, en);
  const dot: PanelTab<UnitTab>['dot'] = issues.some((i) => i.level === 'error') ? 'error' : issues.length ? 'warn' : undefined;
  const tabs: PanelTab<UnitTab>[] = [
    { key: 'profile', label: t('Профиль', 'Profile'), dot },
    { key: 'abilities', label: t('Способности', 'Abilities') },
    { key: 'wargear', label: t('Снаряжение', 'Wargear'), dot },
    { key: 'info', label: t('Инфо', 'Info') },
  ];
  const patch = (p: Parameters<typeof updateUnit>[2]) => onChange(updateUnit(roster, c.unit.uid, p));
  const remove = () => {
    const next = order[index + 1] ?? order[index - 1];
    onChange(removeUnit(roster, c.unit.uid));
    haptic.tap();
    onOpen(next && next.unit.uid !== c.unit.uid ? next.unit.uid : null);
  };
  return (
    <UnitPanel
      open
      onClose={() => onOpen(null)}
      title={
        <>
          {isWarlord && <Icon name="crown" className="-mt-1 mr-1 inline size-4 text-accent" />}
          {ds.name}
          {c.copy > 1 && <span className="ml-1.5 font-sans text-sm text-fg-3">#{c.copy}</span>}
        </>
      }
      sub={[role, ...meta].filter(Boolean).join(' · ') || null}
      points={c.total}
      index={index}
      count={order.length}
      onGo={(i) => onOpen(order[i].unit.uid)}
      tabs={tabs}
      tab={tab}
      onTab={setTab}
      contentKey={c.unit.uid}
      footer={!readOnly || ds.link ? <UnitActions c={c} readOnly={readOnly} onDuplicate={() => onChange(duplicateUnit(roster, c.unit.uid))} onRemove={remove} className="pt-0" /> : undefined}
    >
      <UnitDetails c={c} cr={cr} roster={roster} L={L} issues={issues} onPatch={patch} onWarlord={() => onChange(touch({ ...roster, warlordUid: c.unit.uid }))} readOnly={readOnly} tab={tab} />
    </UnitPanel>
  );
}
