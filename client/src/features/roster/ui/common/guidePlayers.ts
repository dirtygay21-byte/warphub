import type { OnlineGame } from '../../online';

export type Player = { name?:string; roster?:{ name?:string; code?:string; rosterId?:string; points?:number }; rosterId?:string; startingOperatives?:number };
export type LocalRoster = { id:string; name:string; encode:()=>string };
export const playerSeat = (room?:OnlineGame|null) => room?.playerSeat ?? (room?.master?.me ? null : room?.seat);

export function guidePlayer(system:string,seat:'p1'|'p2',p:Player,rosters:LocalRoster[],room?:OnlineGame|null){
  // The match snapshot wins, even if the original was edited or deleted. Never
  // substitute a roster on this device for another participant's matching ID.
  const ref = p.roster;
  const linked = room?.lineups?.[seat];
  const shared = linked?.system===system ? linked : undefined;
  const snapshot = room?.bookingSystem && shared ? shared : typeof ref?.code==='string' && ref.code ? ref : shared;
  const id = ref?.rosterId ?? p.rosterId;
  const local = !snapshot && id && (!room || playerSeat(room)===seat) ? rosters.find(r=>r.id===id) : undefined;
  const code = typeof snapshot?.code==='string' ? snapshot.code : '';
  return {
    player:playerSeat(room)===seat ? 'Мой ростер' : room?.players[seat]?.name || p.name || 'Игрок '+seat.slice(-1),
    name:typeof snapshot?.name==='string' ? snapshot.name : typeof ref?.name==='string' ? ref.name : local?.name,
    ready:!!(code || local),
    preview:()=>code || local?.encode() || '',
    status:!room?.players[seat] && room ? 'Ждём игрока' : id || ref ? 'Нет копии в партии' : 'Ростер не выбран',
  };
}
