import { useState } from 'react';
import { unitTotal, type AosComputed, type AosLookup } from '../../aos/engine';
import type { AosRegiment, AosRoster, AosUnit } from '../../aos/types';
import { seasonLabel } from '../../aos/rules';
import { aos } from '../../aos/aosTerms';
import { UnitPanel, type PanelTab } from '../common/UnitPanel';
import { Icon } from '../kit';
import { AosActionRow, AosUnitBody, type AosUnitTab, type UnitActions } from './AosUnitCard';

export type AosPanelEntry = { unit: AosUnit; regiment: AosRegiment | null; leader: boolean };

/**
 * Панель юнита AoS (05.12.2026): открывается по строке юнита, «‹ ›» листают ростер в порядке списка
 * (полки — лидер и юниты, затем юниты вне полков). Вкладки: варскролл, способности, настройка, сведения.
 */
export function AosUnitSheet({
  order,
  uid,
  onOpen,
  roster,
  L,
  cr,
  actionsFor,
  readOnly,
}: {
  order: AosPanelEntry[];
  uid: string | null;
  onOpen: (uid: string | null) => void;
  roster: AosRoster;
  L: AosLookup;
  cr: AosComputed;
  actionsFor: (u: AosUnit, reg: AosRegiment | null, leader: boolean) => UnitActions;
  readOnly: boolean;
}) {
  const [tab, setTab] = useState<AosUnitTab>('profile');
  const index = uid ? order.findIndex((x) => x.unit.uid === uid) : -1;
  const entry = index >= 0 ? order[index] : null;
  const ws = entry ? L.ws.get(entry.unit.warscrollId) : undefined;
  if (!entry || !ws) return null;
  const { unit, regiment, leader } = entry;
  const actions = actionsFor(unit, regiment, leader);
  const issues = cr.byUid.get(unit.uid) ?? [];
  const isGeneral = leader && roster.generalUid === unit.uid;
  const models = ws.unitSize * (unit.reinforced ? 2 : 1);
  const dot: PanelTab<AosUnitTab>['dot'] = issues.some((i) => i.level === 'error') ? 'error' : issues.length ? 'warn' : undefined;
  const tabs: PanelTab<AosUnitTab>[] = [
    { key: 'profile', label: 'Варскролл', dot },
    { key: 'abilities', label: 'Способности' },
    { key: 'setup', label: 'Настройка', dot },
    { key: 'info', label: 'Инфо' },
  ];
  const sub = [leader ? aos('Regiment leader') : ws.hero ? aos('Hero') : null, models > 1 ? `${models} мод.` : null, unit.reinforced ? aos('reinforced') : null, seasonLabel(ws.season), ws.legends ? 'Legends' : null].filter(Boolean).join(' · ');
  return (
    <UnitPanel
      open
      onClose={() => onOpen(null)}
      title={
        <>
          {isGeneral && <Icon name="crown" className="-mt-1 mr-1 inline size-4 text-accent" />}
          {ws.name}
        </>
      }
      sub={sub || null}
      points={unitTotal(unit, L)}
      index={index}
      count={order.length}
      onGo={(i) => onOpen(order[i].unit.uid)}
      tabs={tabs}
      tab={tab}
      onTab={setTab}
      contentKey={unit.uid}
      footer={readOnly ? undefined : <AosActionRow leader={leader} actions={actions} />}
    >
      <AosUnitBody unit={unit} ws={ws} roster={roster} L={L} cr={cr} regiment={regiment} leader={leader} actions={actions} readOnly={readOnly} tab={tab} />
    </UnitPanel>
  );
}
