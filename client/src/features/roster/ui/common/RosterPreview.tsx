import { useEffect, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { pushOverlay } from '../../telegram';
import { loadIndex, loadAosIndex, loadKtIndex, loadWarcryIndex } from '../../data';
import { Button } from '../kit';
import type { GameSystem } from '../Home';

type Props = { system: GameSystem; code: string; onClose: () => void };
const noop = () => undefined;

async function buildPreview({system,code,onClose}: Props) {
  const handlers = { viewOnly:true, onBack:onClose, onChange:noop, onDelete:noop, onDuplicate:noop, onTestArmy:noop, onStartGame:noop };
  if(system === '40k'){
    const [index,{decodeRoster},{RosterEditor}]=await Promise.all([loadIndex(),import('../../engine/roster'),import('../RosterEditor')]);
    return <RosterEditor {...handlers} onRules={noop} roster={decodeRoster(code,index.factions.map(f=>f.id))} index={index} />;
  }
  if(system === 'aos'){
    const [index,{decodeAosRoster},{AosEditor}]=await Promise.all([loadAosIndex(),import('../../aos/roster'),import('../aos/AosEditor')]);
    return <AosEditor {...handlers} roster={decodeAosRoster(code,index.factions.map(f=>f.id))} index={index} />;
  }
  if(system === 'kt'){
    const [index,{decodeKtRoster},{KtEditor}]=await Promise.all([loadKtIndex(),import('../../kt/roster'),import('../kt/KtEditor')]);
    return <KtEditor {...handlers} roster={decodeKtRoster(code,index.teams.map(t=>t.id))} index={index} />;
  }
  const [index,{decodeWarcryRoster},{WarcryEditor}]=await Promise.all([loadWarcryIndex(),import('../../warcry/roster'),import('../warcry/WarcryEditor')]);
  return <WarcryEditor {...handlers} roster={decodeWarcryRoster(code,index.factions.map(f=>f.id))} index={index} />;
}

export function RosterPreview({code,system,onClose}:Props) {
  const [scene,setScene]=useState<ReactElement>();
  useEffect(()=>{
    let live=true;
    const back=pushOverlay(onClose);
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    buildPreview({code,system,onClose}).then(screen=>{if(live)setScene(screen)},()=>{
      if(live)setScene(<div className="space-y-4 p-6"><p>Не удалось прочитать состав. Проверьте подключение и версию каталога.</p><Button onClick={onClose}>Назад</Button></div>);
    });
    return ()=>{live=false;back();document.body.style.overflow=previous};
  },[code,system,onClose]);
  return createPortal(<div role="dialog" aria-label="Просмотр состава" className="roster-root fixed inset-0 z-[70] overflow-y-auto bg-app-bg text-fg">{scene ?? <p className="p-6">Загрузка состава…</p>}</div>,document.body);
}
