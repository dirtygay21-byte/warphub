import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Star } from 'lucide-react';
import { Rich } from '@/components/tutorial/Rich';
import { tutorialOf, type TutorialGame } from '@/components/tutorial/content';
import { type OnlineGame, call } from '../../online';
import { loadGlossary } from '../../data';
import type { Glossary } from '../../glossary';
import { woundTarget } from '../../wound';
import { Sheet, Button } from '../kit';
import { RosterPreview } from './RosterPreview';
import { guideRules, searchRules } from './guideRules';

type Player = { name?:string; roster?:{ name?:string; code?:string; rosterId?:string; points?:number }; rosterId?:string; startingOperatives?:number };
type LocalRoster={id:string;name:string;encode:()=>string};
type Props = {
  system: TutorialGame['id'];
  round: number;
  players: Record<'p1' | 'p2', Player>;
  rosters?: LocalRoster[];
  room?:OnlineGame|null;
};

function WoundTable(){
  const [s,setS]=useState('5');
  const [t,setT]=useState('4');
  const target=+s>0 && +t>0 ? woundTarget(+s,+t):null;
  return <section className="space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
    <h3 className="font-semibold">Бросок на ранение · до модификаторов</h3>
    <div className="flex items-end gap-3">
      {(['Сила S','Стойкость T'] as const).map((label,i)=><label className="min-w-0 flex-1 text-xs" key={label}>{label}
        <input inputMode="numeric" value={i?t:s} onChange={e=>(i?setT:setS)(e.target.value.replace(/\D/g,'').slice(0,3))}
          className="mt-1 min-h-11 w-full rounded-xl bg-black/40 px-2 text-base" /></label>)}
      <output className="min-w-12 py-1 text-center text-2xl font-bold text-accent">{target ? target+'+' : '—'}</output>
    </div>
    <table className="w-full text-left text-[13px]"><tbody>
      {['S ≥ 2 × T','T < S < 2 × T','S = T','T / 2 < S < T','S ≤ T / 2'].map((rule,i)=>
        <tr key={rule} className={target===i+2?'font-bold text-accent':'text-fg-2'}><td className="py-1">{rule}</td><td className="text-right">{i+2}+</td></tr>)}
    </tbody></table>
    <p>AP влияет на спасбросок по броне. При Sv 3+ и AP −1 без других модификаторов нужно 4+.</p>
  </section>;
}

export function TableGuide({system,round,players,rosters=[],room}:Props){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const [pins,setPins]=useState<string[]>([]);
  const [glossary,setGlossary]=useState<Glossary>();
  const [sharing,setSharing]=useState(false);
  const [message,setMessage]=useState('');
  const [preview,setPreview]=useState('');
  const closePreview=useCallback(()=>setPreview(''),[]);
  const close=useCallback(()=>{setOpen(false);setQuery('')},[]);
  const activeTab=useRef<HTMLButtonElement>(null);
  const game=tutorialOf(system)!;
  useEffect(()=>{
    if(!open || system!=='40k' || glossary)return;
    let live=true;
    loadGlossary().then(g=>{if(live)setGlossary(g)},()=>undefined);
    return ()=>{live=false};
  },[open,system,glossary]);
  const cards=useMemo(()=>guideRules(game,glossary),[game,glossary]);
  const visible=useMemo(()=>searchRules(cards,query,pins),[cards,query,pins]);
  const tip=visible.find(t=>t.id===selected)??visible[0];
  const pinned=tip && pins.includes(tip.id);
  useEffect(()=>{if(open)activeTab.current?.scrollIntoView({block:'nearest',inline:'nearest'})},[open,tip?.id,pinned,query]);
  const own=room?.playerSeat ?? (room?.master?.me ? null : room?.seat);
  const seats=own==='p2' ? ['p2','p1'] as const : ['p1','p2'] as const;
  const share=async(item?:LocalRoster)=>{
    if(!room || !own || sharing)return;
    setSharing(true);
    try {
      const lineup=item?{system,name:item.name,code:item.encode()}:null;
      const res=await call('/roster/games/'+room.id+'/lineup',{method:'POST',body:JSON.stringify({lineup})});
      setMessage(res.ok?(item?'Состав передан участникам партии':'Копия убрана из памятки'):res.error);
      if(res.ok)window.dispatchEvent(new Event('warphub:room'));
    }catch{setMessage('Не удалось передать состав')}
    finally{setSharing(false)}
  };
  return <>
    <Button className="mb-3 min-h-11 w-full" variant="ghost" onClick={()=>setOpen(true)}>Памятка</Button>
    <Sheet title={'Памятка · Раунд '+round} open={open && !preview} onClose={close} tall>
      <div className="space-y-3 pb-3">
        <div className="grid grid-cols-2 gap-2">
          {seats.map(seat=>{
            const p=players[seat];
            const force=p.roster;
            const linked=room?.lineups?.[seat];
            const shared=linked?.system===system ? linked : undefined;
            const local=rosters.find(r=>r.id===(force?.rosterId??p.rosterId));
            const name=shared?.name ?? force?.name ?? local?.name;
            const ready=!!(shared || force?.code || local);
            return <button key={seat} type="button" disabled={!ready} className="min-w-0 rounded-2xl border border-white/10 bg-app-elevated p-3 text-left"
              onClick={()=>setPreview(shared?.code || force?.code || local?.encode() || '')}>
              <span className="block truncate text-xs font-semibold text-accent">{own===seat?'Мой ростер':p.name||room?.players[seat]?.name||('Игрок '+seat.slice(-1))}</span>
              <span className="mt-1 block truncate text-sm font-bold">{name || 'Нет состава'}</span>
              <span className="block text-xs text-fg-2">{!shared && force?.points!=null ? force.points+' очк. · ' : !shared && p.startingOperatives ? p.startingOperatives+' бойцов · ' : ''}{ready?'Открыть ›':'Не передан'}</span>
            </button>;
          })}
        </div>
        {own && <details className="text-sm"><summary className="cursor-pointer py-2 font-semibold">Передать мой ростер</summary>
          <p className="mb-2 text-fg-2">Копию увидят оба игрока и мастер. Она не меняет счёт и ход партии.</p>
          <select aria-label="Состав для партии" className="min-h-11 w-full rounded-xl bg-app-elevated px-2" value="" disabled={sharing}
            onChange={e=>{const choice=rosters.find(r=>r.id===e.target.value);if(choice)void share(choice)}}>
            <option value="">{rosters.length?'Выберите состав':'Нет сохранённых ростеров'}</option>
            {rosters.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {room?.lineups?.[own] && <Button onClick={()=>void share()}>Убрать переданную копию</Button>}
          {message && <p role="status">{message}</p>}
        </details>}
        <input aria-label="Найти в памятке" placeholder="Найти в памятке" type="search" value={query} onChange={e=>{setQuery(e.target.value);setSelected('')}}
          className="min-h-11 w-full rounded-[14px] bg-white/5 px-3 text-fg" />
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Темы памятки">
          {visible.map(card=><button type="button" key={card.id} ref={card===tip?activeTab:undefined} aria-pressed={card===tip}
            onClick={()=>setSelected(card.id)} className={'min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold '+(card===tip?'bg-accent text-black':'bg-white/5 text-fg-2')}>
            {pins.includes(card.id)?'★ ':''}{card.title}</button>)}
        </div>
        {tip ? <article className="space-y-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold">{tip.title}</h3>
            <button type="button" aria-pressed={!!pinned} className="flex min-h-11 shrink-0 items-center gap-1 font-semibold text-accent"
              onClick={()=>setPins(old=>pinned?old.filter(id=>id!==tip.id):[tip.id,...old])}>
              <Star className="size-4" fill={pinned?'currentColor':'none'}/>{pinned?'Открепить':'Закрепить'}
            </button>
          </div>
          {tip.points.map((line,i)=><p key={i} className="text-fg-2"><Rich text={line}/></p>)}
          {tip.wound && <WoundTable/>}
          {tip.note && <p className="text-warn"><Rich text={tip.note}/></p>}
        </article> : <p className="text-sm text-fg-2">Совпадений нет</p>}
        <p className="text-xs text-fg-3">{game.source}</p>
      </div>
    </Sheet>
    {preview && <RosterPreview key={preview} system={system} code={preview} onClose={closePreview}/>}
  </>;
}
