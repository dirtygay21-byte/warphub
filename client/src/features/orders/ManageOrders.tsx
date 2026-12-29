import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/apiUtils/general";
import { useAuthStore } from "@/stores/useAuthStore";
import { post, labels, money, date, panel, input, btn, primary, type Campaign, type Order } from "./api";

type Dashboard = {
  events:Campaign[];
  orders:(Order & {first_name:string;username:string|null;telegram:string;delivered:boolean;due:number})[];
  access:{day:string;telegram:string;first_name:string}[];
  notices:{affected:number;delivered:number};
};

export function ManageOrders(){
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
    {Date.now()<Date.parse("2027-01-06T00:00:00+05:00") && <details className={panel}>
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
      <p className="text-xs text-fg-2">Срок считается с окончания сбора. Скидка применяется к текущим ценам Wako-Lab. Бот отправит заявки вам ({user?.username ? "@"+user.username : user?.firstName}).</p>
      <button className={primary}>Опубликовать на главной</button>
    </form>}
    {data.events.map(e=>{
      const list=data.orders.filter(o=>o.campaign===e.id);
      const valid=list.filter(o=>o.state!=="cancelled");
      const active=e.active && Date.parse(e.deadline)>Date.now();
      return <section className={panel} key={e.id}>
        <p className="text-xs font-bold uppercase text-accent">{active?"Идёт сбор":"Сбор закрыт"} · −{e.discount}%</p>
        <h3 className="text-lg font-semibold">{e.title}</h3>
        <p className="text-sm">До {date(e.deadline)} · срок {e.days} дн.</p>
        <p className="font-bold">{valid.length} заказов · {money(valid.reduce((s,o)=>s+o.due,0))}</p>
        {list.map(o=><details key={o.id} className="rounded-xl border border-white/10 p-3">
          <summary className="cursor-pointer">{o.first_name} · {money(o.due)} · {labels[o.state]}</summary>
          <div className="mt-3 space-y-2 text-sm">
            <p>№{o.id.slice(0,8)} · {o.username?"@"+o.username:o.telegram} · {o.delivered?"Бот отправил":"Проверьте доставку"}</p>
            {o.items.map(i=><a target="_blank" rel="noreferrer" className="block text-accent" href={i.url} key={i.url}>{i.title} × {i.qty} · {money(i.price*i.qty)} ↗</a>)}
            <p>{o.note}</p>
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
