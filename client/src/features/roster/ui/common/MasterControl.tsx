import {useState} from 'react';
import {call, type OnlineGame} from '../../online';
import {Button,Sheet} from '../kit';

export function MasterControl({room,leave}: {room:OnlineGame;leave:()=>void}){
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState('');
  const [dismissed,setDismissed]=useState('');
  const role=room.master;
  const needsReply=role && !role.active && role.applicant && !role.approved;
  const show=!!needsReply && dismissed!==role?.code;
  const close=()=>{setDismissed(needsReply ? role.code : '');setOpen(false)};
  async function act(action:string){
    if(busy)return;
    setBusy(true);setProblem('');
    const response=await call<OnlineGame|null>('/roster/games/'+room.id+'/master',{method:'POST',body:JSON.stringify({action,code:role?.code})});
    setBusy(false);
    if(!response.ok){setProblem(response.error);return}
    if(!response.data){close();leave();return}
    if(action==='approve'||action==='revoke'||action==='p1'||action==='p2') close();
    window.dispatchEvent(new Event('warphub:room'));
  }
  if(!room.players.p2)return null;
  return <>
    <button type="button" className="min-h-11 rounded-full border border-white/15 px-2.5 font-semibold text-accent" onClick={()=>setOpen(true)}>
      {role?.me?'Мастер · '+(room.seat==='p1'?'1':'2'):needsReply?'Запрос':'Мастер'}
    </button>
    <Sheet title="Мастер партии" open={open||show} onClose={close}>
      <div className="space-y-3 pb-3 text-sm">
        <p>Мастер увидит оба состава, журнал и скрытые игровые решения. Он сможет действовать за обе стороны. Каждый игрок может отозвать доступ.</p>
        {!role ? <>
          <Button className="w-full" variant="primary" disabled={busy} onClick={()=>void act('request')}>Стать мастером</Button>
          <Button className="w-full" disabled={busy} onClick={()=>void act('invite')}>Создать код для третьего игрока</Button>
        </> : <>
          {!role.applicant ? <><p className="text-center font-mono text-2xl tracking-widest text-accent">{role.code}</p>
            <p>Код действует 10 минут. Мастер вводит его в поле «Код игры». Оба игрока подтверждают вход, затем мастер нажимает «Войти» повторно.</p></> :
            <p role="status" className="font-semibold">{role.applicant}{role.active?' · мастер':role.approved?' · ждём согласия второго игрока':' просит права мастера'}</p>}
          {needsReply && <Button className="w-full" disabled={busy} variant="primary" onClick={()=>void act('approve')}>Разрешить управление</Button>}
          {role.active && role.me && <div className="grid grid-cols-2 gap-2">
            {(['p1','p2'] as const).map((side,i)=><Button key={side} variant={room.seat===side?'primary':'ghost'}
              disabled={busy || room.seat===side} onClick={()=>void act(side)}>Игрок {i+1}</Button>)}
          </div>}
          <Button className="w-full" disabled={busy} onClick={()=>void act('revoke')}>{role.active?'Отключить мастера':needsReply?'Отклонить':'Отменить запрос'}</Button>
        </>}
        {problem && <p role="alert" className="text-warn">{problem}</p>}
      </div>
    </Sheet>
  </>;
}
