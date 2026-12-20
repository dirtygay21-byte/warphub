import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getApiAuthToken } from '@/apiUtils/authToken';
import { WARPHUB_BOT_URL } from '@/utils/telegramApp';
import { call } from '../online';
import { RosterPreview } from './common/RosterPreview';
import type { GameSystem } from './Home';

export default function SharedRosterPage(){
  const {id=''}=useParams();
  const [text,setText]=useState('');
  const [problem,setProblem]=useState('');
  const [snapshot,setSnapshot]=useState<{system:GameSystem;code:string}>();
  const [reading,setReading]=useState(true);
  const close=useCallback(()=>setReading(false),[]);
  useEffect(()=>{
    const controller=new AbortController();
    document.documentElement.dataset.product='warpbuilder';
    const load=async()=>{
      if(!/^[a-f0-9-]{36}$/i.test(id)) throw Error('Некорректная ссылка');
      const path='/shared-rosters/'+id;
      const response=await fetch(import.meta.env.VITE_BACKEND_API_URL+path,{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw Error(response.status===404?'Срок ссылки истёк или доступ закрыт.':'Не удалось получить состав.');
      const content=await response.text();
      if(getApiAuthToken() || import.meta.env.MODE==='demo'){
        const res=await call<{system:GameSystem;code:string|null}>('/roster/shares/'+id,{signal:controller.signal,cache:'no-store'});
        if(res.ok && res.data.code && !controller.signal.aborted)setSnapshot({system:res.data.system,code:res.data.code});
        if(!res.ok && res.status===404)throw Error('Срок ссылки истёк или доступ закрыт.');
      }
      if(!controller.signal.aborted)setText(content);
    };
    void load().catch(e=>{if(!controller.signal.aborted)setProblem(e instanceof TypeError?'Нет связи с сервером':e.message)});
    return ()=>{controller.abort();delete document.documentElement.dataset.product};
  },[id]);
  return <main className="roster-root mx-auto min-h-dvh max-w-lg space-y-4 bg-app-bg p-5 text-fg">
    <h1 className="font-display text-2xl uppercase">WarpBuilder · Состав</h1>
    {problem ? <p role="alert">{problem}</p> : !text ? <p>Открываем состав…</p> : <>
      {snapshot ? <button className="min-h-11 font-semibold text-accent" onClick={()=>setReading(true)}>Открыть карточки отрядов</button> :
        <a className="inline-block py-3 font-semibold text-accent" href={WARPHUB_BOT_URL+'?startapp=roster_'+id}>Открыть в Telegram</a>}
      <pre className="whitespace-pre-wrap break-words rounded-2xl bg-app-elevated p-4 text-sm">{text}</pre>
      {snapshot && reading && <RosterPreview {...snapshot} onClose={close}/>}
    </>}
  </main>;
}
