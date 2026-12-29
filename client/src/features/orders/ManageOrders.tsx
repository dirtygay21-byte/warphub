import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/apiUtils/general";
import { useAuthStore } from "@/stores/useAuthStore";
import { post, labels, money, date, panel, input, btn, primary, eta, type Item, type Campaign, type Order } from "./api";

type Dashboard = {
  events:Campaign[];
  orders:(Order & {first_name:string;username:string|null;telegram:string;delivered:boolean;receipt:string|null;due:number})[];
  access:{day:string;telegram:string;first_name:string}[];
  notices:{affected:number;delivered:number};
};

type Entry = Dashboard["orders"][number];

function exportOrders(event:Campaign,orders:Entry[]){
  const rows = [["Сбор","Заказ","Дата (ЕКБ)","Игрок","Telegram","Telegram ID","Статус","Артикул","Товар","Ссылка","Количество","Цена, ₽","Сумма до скидки, ₽","Скидка, %","Итого за заказ, ₽ (один раз)","Ориентир","Комментарий"]];
  const amount=(n:number)=>(n/100).toFixed(2).replace(".",",");
  for(const o of orders){
    if(!Array.isArray(o.items)) continue;
    o.items.forEach((i,index)=>rows.push([event.title,o.id,date(o.created_at),o.first_name,o.username||"",o.telegram,
      labels[o.state],i.sku,i.title,i.url,String(i.qty),amount(i.price),amount(i.price*i.qty),String(o.discount),
      index===0?amount(o.due):"",eta(event.deadline,o.days),o.note]));
  }
  const quote=(v:string)=>'"'+String(v??"").replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  const csv=rows.map(row=>row.map(quote).join(";")).join("\r\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
  link.download="WarpHub-"+event.id.slice(0,8)+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

function Summary({event,orders}:{event:Campaign;orders:Entry[]}){
  const [message,setMessage]=useState("");
  const products=new Map<string,Item>();
  const players=new Map<string,{name:string;qty:number;sum:number}>();
  for(const o of orders){
    const player=players.get(o.telegram)??{name:o.first_name+" · "+(o.username?"@"+o.username:o.telegram),qty:0,sum:0};
    player.sum+=Number(o.due);
    if(Array.isArray(o.items)) for(const i of o.items){
      player.qty+=i.qty;
      products.set(i.url,{...i,qty:(products.get(i.url)?.qty??0)+i.qty});
    }
    players.set(o.telegram,player);
  }
  const items=[...products.values()];
  const total=orders.reduce((n,o)=>n+Number(o.due),0);
  const original=orders.reduce((n,o)=>n+Number(o.subtotal),0);
  const missing=orders.some(o=>!Array.isArray(o.items)||!o.items.length);
  const list=items.map(i=>i.qty+" шт. · "+i.sku+" "+i.title+" · "+i.url).join("\n");
  return <div className="space-y-2 text-sm">
    <p>Игроков {players.size} · заказов {orders.length} · позиций {items.length} · штук {items.reduce((n,i)=>n+i.qty,0)}</p>
    <p>По каталогу {money(original)} · скидка {money(original-total)}</p>
    <b className="block text-lg">Итого {money(total)}</b>
    <p className="text-xs text-fg-2">Без отменённых заказов · ориентир {eta(event.deadline,event.days)}</p>
    {missing && <p role="alert">Не у всех заказов доступен состав. Проверьте перед закупкой.</p>}
    {!!orders.length && <>
      <details><summary className="cursor-pointer font-semibold">По игрокам</summary>
        {[...players].map(([id,p])=><p key={id} className="break-words py-1">{p.name} · {p.qty} шт. · {money(p.sum)}</p>)}
      </details>
      <details><summary className="cursor-pointer font-semibold">Список для закупки</summary>
        {items.map(i=><a className="block break-words py-1" key={i.url} href={i.url} target="_blank" rel="noreferrer">{i.qty} шт. · {i.sku} {i.title} ↗</a>)}
        <button className={btn} disabled={missing} onClick={async()=>{
          try {await navigator.clipboard.writeText(event.title+"\n"+list);setMessage("Список скопирован")}
          catch {setMessage("Не удалось скопировать. Выделите список или скачайте CSV.")}
        }}>Скопировать список</button>
        <p role="status">{message}</p>
      </details>
      <button className={btn} disabled={missing} onClick={()=>exportOrders(event,orders)}>Скачать CSV по игрокам</button>
    </>}
  </div>;
}

export function ManageOrders(){
  const [now]=useState(Date.now);
  const user=useAuthStore(s=>s.user);
  const cache=useQueryClient();
  const [day,setDay]=useState("2027-01-01");
  const [telegram,setTelegram]=useState("");
  const [title,setTitle]=useState("Общий заказ Wako-Lab");
  const [days,setDays]=useState("20");
  const [discount,setDiscount]=useState("25");
  const [deadline,setDeadline]=useState("");
  const [creating,setCreating]=useState(false);
  const query=useQuery({queryKey:["admin-orders",user?.id],queryFn:()=>apiRequest<Dashboard>("/admin/orders"),refetchInterval:30000});
  const save=useMutation({
    mutationFn:({path,body}:{path:string;body:unknown})=>post("/admin/orders"+path,body),
    onSuccess:async(_,v)=>{
      if(!v.path){setCreating(false);setDeadline("")}
      if(v.path==="/access") setTelegram("");
      await Promise.all(["admin-orders","order-events","service-availability"].map(key=>cache.invalidateQueries({queryKey:[key]})));
    },
  });
  const state=(id:string,action:string)=>save.mutate({path:"/state",body:{id,action}});
  const access=(telegram:string,day:string,allow:boolean)=>save.mutate({path:"/access",body:{telegram,day,allow}});
  const data=query.data;
  if(query.isError) return <p role="alert">Не удалось загрузить заказы. Требуется полный доступ. {query.error.message}</p>;
  if(!data) return <p>Загружаем заказы…</p>;
  return <fieldset disabled={save.isPending} className="mx-auto max-w-2xl min-w-0 space-y-4">
    {save.error && <p role="alert" className="text-warn">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="text-accent">Изменения сохранены</p>}
    {now<Date.parse("2027-01-06T00:00:00+05:00") && <details className={panel}>
      <summary className="cursor-pointer font-semibold">1–5 января · Доступ по согласованию</summary>
      <p className="text-sm">Уведомления о закрытии доставлены ботом {data.notices.delivered} из {data.notices.affected}. Брони сохранены.</p>
      <p className="text-xs text-fg-2">Разрешить игроку самостоятельно записаться на выбранный день. Занятость и лимиты сохраняются.</p>
      <input className={input} inputMode="numeric" placeholder="Telegram ID игрока" value={telegram} onChange={e=>setTelegram(e.target.value.trim())}/>
      <select className={input} value={day} onChange={e=>setDay(e.target.value)}>
        {[1,2,3,4,5].map(d=><option key={d} value={"2027-01-0"+d}>{d} января</option>)}
      </select>
      <button className={primary} disabled={!telegram} onClick={()=>access(telegram,day,true)}>Разрешить запись</button>
      {data.access.map(x=><div key={x.day+x.telegram} className="flex items-center justify-between gap-2">
        <p>{x.first_name} · {x.day}<br/>{x.telegram}</p>
        <button className={btn} onClick={()=>access(x.telegram,x.day,false)}>Отозвать</button>
      </div>)}
    </details>}
    <button className={primary} onClick={()=>setCreating(!creating)}>{creating?"Свернуть форму":"+ Создать ивент «Заказ»"}</button>
    {creating && <form className={panel} onSubmit={e=>{
      e.preventDefault();
      save.mutate({path:"",body:{title,discount:Number(discount),days:Number(days),deadline:new Date(deadline+":00+05:00").toISOString()}});
    }}>
      <label className="block">Название<input className={input} required maxLength={85} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="grid grid-cols-2 gap-3">
        <label>Скидка, %<input className={input} type="number" min="0" max="100" required value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
        <label>Срок, дней<input className={input} type="number" min="1" max="365" required value={days} onChange={e=>setDays(e.target.value)}/></label>
      </div>
      <label className="block">Приём до · Екатеринбург<input className={input} type="datetime-local" value={deadline} required onChange={e=>setDeadline(e.target.value)}/></label>
      <p className="text-xs text-fg-2">Срок считается с окончания сбора. Скидка применяется к текущим ценам Wako-Lab. Бот отправит заявки @KorenevEgor.</p>
      <button className={primary}>Опубликовать на главной</button>
    </form>}
    {data.events.map(e=>{
      const list=data.orders.filter(o=>o.campaign===e.id);
      const valid=list.filter(o=>o.state!=="cancelled");
      const active=e.active && Date.parse(e.deadline)>now;
      return <section className={panel} key={e.id}>
        <p className="text-xs font-bold uppercase text-accent">{active?"Идёт сбор":"Сбор закрыт"} · −{e.discount}%</p>
        <h3 className="text-lg font-semibold">{e.title}</h3>
        <p className="text-sm">До {date(e.deadline)} · срок {e.days} дн.</p>
        <Summary event={e} orders={valid}/>
        {list.map(o=><details key={o.id} className="rounded-xl border border-white/10 p-3">
          <summary className="cursor-pointer">{o.first_name} · {money(o.due)} · {labels[o.state]}</summary>
          <div className="mt-3 space-y-2 text-sm">
            <p>№{o.id.slice(0,8)} · {date(o.created_at)} · {o.username?"@"+o.username:o.telegram} · {o.delivered?"Бот отправил":"Проверьте доставку"}</p>
            {!Array.isArray(o.items) || !o.items.length ? <p>Состав недоступен</p> : o.items.map(i=><a target="_blank" rel="noreferrer" className="block text-accent" href={i.url} key={i.url}>{i.sku} {i.title} · {money(i.price)} × {i.qty} · {money(i.price*i.qty)} ↗</a>)}
            <p className="text-xs">Игроку · {o.receipt==="sent"?"отправлено":o.receipt==="queued"?"в очереди":o.receipt==="failed"?"ошибка доставки":"нет данных"}</p>
            <p className="break-words">{o.note}</p>
            <p>До скидки {money(o.subtotal)} · скидка {money(Number(o.subtotal)-o.due)}</p>
            <select className={input} aria-label="Статус заказа" value={o.state} onChange={v=>state(o.id,v.target.value)}>
              {Object.entries(labels).map(([v,l])=><option value={v} key={v}>{l}</option>)}
            </select>
          </div>
        </details>)}
        {active && <button className={btn} onClick={()=>{if(window.confirm("Завершить приём заказов? Уже отправленные заявки сохранятся.")) state(e.id,"close")}}>Завершить сбор</button>}
      </section>;
    })}
  </fieldset>;
}
