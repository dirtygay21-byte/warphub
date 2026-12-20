import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Star } from 'lucide-react';
import { Rich } from '@/components/tutorial/Rich';
import { tutorialOf, type TutorialGame } from '@/components/tutorial/content';
import type { OnlineGame } from '../../online';
import { loadGlossary } from '../../data';
import type { Glossary } from '../../glossary';
import { woundTarget } from '../../wound';
import { Sheet, Button } from '../kit';
import { RosterPreview } from './RosterPreview';
import { guidePlayer, playerSeat, type Player, type LocalRoster } from './guidePlayers';
import { guideRules, searchRules, type ReferenceRule } from './guideRules';

type Props = {
  system: TutorialGame['id'];
  round: number;
  players: Record<'p1' | 'p2', Player>;
  rosters?: LocalRoster[];
  reference?: ReferenceRule[];
  room?:OnlineGame|null;
};

function WoundTable({attack=false}:{attack?:boolean}){
  const [s,setS]=useState('5');
  const [t,setT]=useState('4');
  const target=+s>0 && +t>0 ? (attack ? 4-Math.sign(Number(s)-Number(t)) : woundTarget(+s,+t)) : null;
  const rows=attack ? ['S > T','S = T','S < T'] : ['S ≥ 2 × T','T < S < 2 × T','S = T','T / 2 < S < T','S ≤ T / 2'];
  const start=attack?3:2;
  return <section className="space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
    <h3 className="font-semibold">{attack?'Бросок на попадание':'Бросок на ранение'} · до модификаторов</h3>
    <div className="flex items-end gap-3">
      {(['Сила S','Стойкость T'] as const).map((label,i)=><label className="min-w-0 flex-1 text-xs" key={label}>{label}
        <input inputMode="numeric" value={i?t:s} onChange={e=>(i?setT:setS)(e.target.value.replace(/\D/g,'').slice(0,3))}
          className="mt-1 min-h-11 w-full rounded-xl bg-black/40 px-2 text-base" /></label>)}
      <output className="min-w-12 py-1 text-center text-2xl font-bold text-accent">{target ? target+'+' : '—'}</output>
    </div>
    <table className="w-full text-left text-[13px]"><tbody>
      {rows.map((rule,i)=>
        <tr key={rule} className={target===i+start?'font-bold text-accent':'text-fg-2'}><td className="py-1">{rule}</td><td className="text-right">{i+start}+</td></tr>)}
    </tbody></table>
    {!attack && <p>AP влияет на спасбросок по броне. При Sv 3+ и AP −1 без других модификаторов нужно 4+.</p>}
  </section>;
}

function SaveTable(){
  const [save,setSave]=useState('4');
  const [rend,setRend]=useState('1');
  const target=Number(save)+Number(rend);
  return <section className="space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
    <h3 className="font-semibold">Спасбросок с учётом Rend</h3>
    <div className="flex items-end gap-3">
      {(['Save','Rend'] as const).map((label,i)=><label className="min-w-0 flex-1 text-xs" key={label}>{label}
        <select aria-label={label} value={i?rend:save} onChange={e=>(i?setRend:setSave)(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-app-elevated px-2 text-base">
          {(i?[0,1,2,3,4,5,6]:[2,3,4,5,6]).map(n=><option key={n} value={n}>{n}{i?'':'+'}</option>)}
        </select></label>)}
      <output className="min-w-12 py-1 text-center text-2xl font-bold text-accent">{target>6?'—':target+'+'}</output>
    </div>
    <p>{target>6?'Без других модификаторов спастись на D6 нельзя.':'Вычтите Rend из броска и сравните результат с Save. Другие модификаторы здесь не учтены.'}</p>
  </section>;
}

function BlockTable(){
  return <section className="space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
    <h3 className="font-semibold">Чем заблокировать попадание</h3>
    <table className="w-full text-left"><tbody>
      <tr><th className="py-2 pr-3">Обычное</th><td>Один обычный или критический успех защиты</td></tr>
      <tr><th className="py-2 pr-3">Критическое</th><td>Один критический или два обычных успеха защиты</td></tr>
    </tbody></table>
    <p>Каждый кубик защиты используется один раз.</p>
  </section>;
}

export function TableGuide({system,round,players,rosters=[],room,reference}:Props){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const [pins,setPins]=useState<string[]>([]);
  const [glossary,setGlossary]=useState<Glossary>();
  const [loadFailed,setLoadFailed]=useState(false);
  const [attempt,retry]=useState(0);
  const [preview,setPreview]=useState('');
  const closePreview=useCallback(()=>setPreview(''),[]);
  const close=useCallback(()=>{setOpen(false);setQuery('')},[]);
  const activeTab=useRef<HTMLButtonElement>(null);
  const game=tutorialOf(system)!;
  useEffect(()=>{
    if(!open || system!=='40k' || glossary)return;
    let live=true;
    loadGlossary().then(g=>{if(live)setGlossary(g)},()=>{if(live)setLoadFailed(true)});
    return ()=>{live=false};
  },[open,system,glossary,attempt]);
  const cards=useMemo(()=>guideRules(game,glossary,reference),[game,glossary,reference]);
  const visible=useMemo(()=>searchRules(cards,query,pins),[cards,query,pins]);
  const tip=visible.find(t=>t.id===selected)??visible[0];
  const pinned=tip && pins.includes(tip.id);
  useEffect(()=>{if(open)activeTab.current?.scrollIntoView({block:'nearest',inline:'nearest'})},[open,tip?.id,pinned,query]);
  const own=playerSeat(room);
  const seats=own==='p2' ? ['p2','p1'] as const : ['p1','p2'] as const;
  const drag=useRef<{x:number;left:number;moved:boolean}|null>(null);
  return <>
    <Button className="mb-3 min-h-11 w-full" variant="ghost" onClick={()=>setOpen(true)}>Памятка</Button>
    <Sheet title={'Памятка · Раунд '+round} open={open && !preview} onClose={close} tall hideHandles>
      <div className="space-y-3 pb-3">
        <div className="grid grid-cols-2 gap-2">
          {seats.map(seat=>{
            const p=players[seat];
            const force=p.roster;
            const {ready,name,player,status,preview:show}=guidePlayer(system,seat,p,rosters,room);
            return <button key={seat} type="button" disabled={!ready} className="min-w-0 rounded-2xl border border-white/10 bg-app-elevated p-3 text-left"
              onClick={()=>setPreview(show())}>
              <span className="block truncate text-xs font-semibold text-accent">{player}</span>
              <span className="mt-1 block truncate text-sm font-bold">{name || status}</span>
              <span className="block text-xs text-fg-2">{force?.points!=null ? force.points+' очк. · ' : p.startingOperatives ? p.startingOperatives+' бойцов · ' : ''}{ready?'Открыть ›':name?status:''}</span>
            </button>;
          })}
        </div>
        <input aria-label="Найти в памятке" placeholder="Найти в памятке" type="search" value={query} onChange={e=>{setQuery(e.target.value);setSelected('')}}
          className="min-h-11 w-full rounded-[14px] bg-white/5 px-3 text-fg" />
        {query.trim() && system==='40k' && !glossary && <div role="status" className="text-sm text-fg-2">
          {loadFailed ? <>Не удалось загрузить глоссарий. <button className="min-h-11 text-accent" onClick={()=>{setLoadFailed(false);retry(n=>n+1)}}>Повторить</button></> : 'Загружаем глоссарий…'}
        </div>}
        <div className="no-scrollbar flex cursor-grab select-none gap-2 overflow-x-auto overscroll-x-contain active:cursor-grabbing" role="group" aria-label="Темы памятки"
          onPointerDown={e=>{
            drag.current=e.pointerType==='mouse' && e.button===0 ? {x:e.clientX,left:e.currentTarget.scrollLeft,moved:false} : null;
          }}
          onPointerMove={e=>{
            const start=drag.current;
            if(!start || !(e.buttons&1))return;
            const delta=start.x-e.clientX;
            if(!start.moved && Math.abs(delta)<6)return;
            if(!start.moved)e.currentTarget.setPointerCapture(e.pointerId);
            start.moved=true;
            e.currentTarget.scrollLeft=start.left+delta;
          }}
          onPointerCancel={()=>{drag.current=null}}
          onClickCapture={e=>{if(e.detail && drag.current?.moved)e.stopPropagation();drag.current=null}}>
          {visible.map(card=><button type="button" key={card.id} ref={card===tip?activeTab:undefined} aria-pressed={card===tip}
            onClick={()=>setSelected(card.id)} className={'min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold '+(card===tip?'bg-accent text-black':'bg-white/5 text-fg-2')}>
            {pins.includes(card.id)?'★ ':''}{card.title}</button>)}
        </div>
        {tip ? <article className="space-y-3 break-words text-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 break-words text-base font-bold">{tip.title}</h3>
            <button type="button" aria-pressed={!!pinned} className="flex min-h-11 shrink-0 items-center gap-1 font-semibold text-accent"
              onClick={()=>setPins(old=>pinned?old.filter(id=>id!==tip.id):[tip.id,...old])}>
              <Star className="size-4" fill={pinned?'currentColor':'none'}/>{pinned?'Открепить':'Закрепить'}
            </button>
          </div>
          {tip.points.map((line,i)=><p key={i} className="text-fg-2"><Rich text={line}/></p>)}
          {(tip.aid==='wound'||tip.aid==='attack') && <WoundTable key={tip.aid} attack={tip.aid==='attack'}/>}
          {tip.aid==='save' && <SaveTable/>}
          {tip.aid==='block' && <BlockTable/>}
          {tip.note && <p className="text-warn"><Rich text={tip.note}/></p>}
        </article> : system==='40k' && !glossary ? null : <p className="text-sm text-fg-2">Совпадений нет</p>}
        <p className="text-xs text-fg-3">{tip?.extra ? (system==='40k'? 'Глоссарий WarpBuilder · wh-rules.ru' : 'Справочник WarpBuilder · '+game.title) : game.source}</p>
      </div>
    </Sheet>
    {preview && <RosterPreview key={preview} system={system} code={preview} onClose={closePreview}/>}
  </>;
}
