import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/apiUtils/general";
import { useAuthStore } from "@/stores/useAuthStore";

export type Campaign = { id:string; title:string; days:number; deadline:string; discount:number; active:boolean };
export type Item = {url:string; title:string; image:string|null; price:number; qty:number; sku:string; availability:string};
export type Order = {created_at:string; deadline:string; id:string; title:string; campaign:string; state:string; subtotal:number; total:number; items:Item[]; note:string; days:number; discount:number};
export const labels:Record<string,string> = {new:"Получен",accepted:"Принят",ready:"Готов",given:"Выдан",cancelled:"Отменён"};
export const money = (cents:number) => (Number(cents)/100).toLocaleString("ru-RU",{minimumFractionDigits:Number(cents)%100?2:0, maximumFractionDigits:2})+" ₽";
export const eta = (deadline:string,days:number) => new Date(Date.parse(deadline)+days*86400000)
  .toLocaleDateString("ru-RU",{timeZone:"Asia/Yekaterinburg",day:"numeric",month:"long",year:"numeric"});
export const date = (value:string) => new Date(value).toLocaleString("ru-RU",{timeZone:"Asia/Yekaterinburg",day:"numeric",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit"});
export const post = <T>(path:string,body:unknown) => apiRequest<T>(path,{method:"POST",body:JSON.stringify(body)});
export function useOrders(){
  const user = useAuthStore(s=>s.user);
  return useQuery({queryKey:["order-events",user?.id],enabled:!!user,refetchInterval:60000,
    queryFn:()=>apiRequest<{events:Campaign[]; orders:Order[]; access:string[]}>("/orders")});
}
export const panel="rounded-2xl bg-app-elevated border border-white/10 p-4 space-y-3";
export const input="block w-full min-w-0 min-h-11 rounded-xl bg-field border border-white/10 px-3 text-base";
export const btn="min-h-11 rounded-xl border border-white/15 px-3 text-sm font-semibold disabled:opacity-40";
export const primary="min-h-11 w-full rounded-xl bg-accent px-3 font-semibold text-accent-foreground disabled:opacity-40";
