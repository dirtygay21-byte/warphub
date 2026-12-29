import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrders, post, labels, date, money, input, btn, primary, panel, type Campaign, type Item } from "./api";

export function OrderEvents(){
  const {data} = useOrders();
  const [now]=useState(Date.now);
  const [selected,setSelected]=useState("");
  const [saved,setSaved]=useState("");
  const [history,setHistory]=useState(false);
  return <div className="mb-4 space-y-3">
    {now<Date.parse("2027-01-11T00:00:00+05:00") && <div className={panel}>
      <strong>Новогоднее расписание</strong>
      <p className="text-sm">1–5 января клуб закрыт. 6–10 января работаем каждый день с 12:00. С 11 января — обычное расписание.</p>
      <a className="text-accent" href="https://t.me/KorenevEgor">Согласовать визит с Егором ↗</a>
    </div>}
    {saved && <p role="status" className="text-accent">Заказ №{saved.slice(0,8)} получен. Следи за статусом в «Моих заказах».</p>}
    {data?.events.map(e=><section className={panel} key={e.id}>
      <p className="text-xs font-bold uppercase tracking-widest text-accent">Ивент · Заказ · −{e.discount}%</p>
      <h3 className="text-xl font-semibold">{e.title}</h3>
      <p className="text-sm text-fg-2">Приём до {date(e.deadline)} по Екатеринбургу. Готовность примерно через {e.days} дн. после окончания сбора.</p>
      {selected===e.id ? <Cart event={e} done={id=>{setSelected("");setSaved(id);setHistory(true)}} close={()=>setSelected("")}/> :
      <button className={primary} onClick={()=>{setSelected(e.id);setSaved("")}}>Открыть заказ</button>}
    </section>)}
    {!!data?.orders.length && <><button className={btn+" w-full"} onClick={()=>setHistory(!history)}>Мои заказы · {data.orders.length}</button>
      {history && data.orders.map(o=><div key={o.id} className={panel}>
        <b>{o.title} · №{o.id.slice(0,8)}</b><p className="text-accent">{labels[o.state]} · {money(o.total)}</p>
        {o.items.map(i=><a className="block text-sm" key={i.url} href={i.url} target="_blank" rel="noreferrer">{i.title} × {i.qty} ↗</a>)}
      </div>)}</>}
  </div>;
}

function Cart({event,done,close}:{event:Campaign;done:(id:string)=>void;close:()=>void}){
  const cache=useQueryClient();
  const [id]=useState(()=>crypto.randomUUID());
  const [url,setUrl]=useState("");
  const [items,setItems]=useState<Item[]>([]);
  const [note,setNote]=useState("");
  const subtotal=items.reduce((s,i)=>s+i.price*i.qty,0);
  const total=Math.round(subtotal*(100-event.discount)/100);
  const change=(key:string,by:number)=>setItems(list=>list.map(i=>i.url===key?{...i,qty:Math.min(99,i.qty+by)}:i).filter(i=>i.qty>0));
  const add=useMutation({mutationFn:()=>post<Item>("/orders/item",{url:url.trim()}),onSuccess:i=>{
    if(items.some(p=>p.url===i.url)) change(i.url,1);
    else setItems([...items,{...i,qty:1}]);
    setUrl("");
  }});
  const save=useMutation({retry:false,mutationFn:()=>post<{id:string}>("/orders",{id,campaign:event.id,discount:event.discount,note,
    lines:items.map(i=>({url:i.url,price:i.price,qty:i.qty}))}),onSuccess:r=>{
      void cache.invalidateQueries({queryKey:["order-events"]});done(r.id);
    }});
  return <fieldset disabled={save.isPending || add.isPending} className="min-w-0 space-y-3">
    <a className="text-sm text-accent" href="https://wako-lab.ru/collection/all" target="_blank" rel="noreferrer">Каталог Wako-Lab ↗</a>
    <input className={input} aria-label="Ссылка на товар Wako-Lab" type="url" maxLength={500} placeholder="https://wako-lab.ru/product/…" value={url} onChange={e=>setUrl(e.target.value)}/>
    <button className={btn+" w-full"} disabled={!url.trim()||items.length>=20} onClick={()=>add.mutate()}>{add.isPending?"Проверяем цену…":"+ Добавить товар"}</button>
    {add.error && <p role="alert" className="text-warn">{add.error.message}</p>}
    {items.map(i=><div key={i.url} className="flex items-start gap-3 border-t border-white/10 pt-3">
      {i.image && <img className="size-16 rounded-lg bg-white object-contain" src={i.image} referrerPolicy="no-referrer" alt="" onError={e=>{e.currentTarget.hidden=true}}/>}
      <div className="min-w-0 flex-1"><a href={i.url} target="_blank" rel="noreferrer" className="break-words font-semibold">{i.title} ↗</a>
        <p className="text-xs text-fg-2">{i.sku} {money(i.price)} за шт.</p>
        <div className="mt-1 flex flex-wrap items-center gap-2"><button className={btn} aria-label="Уменьшить" onClick={()=>change(i.url,-1)}>−</button>{i.qty}
          <button className={btn} disabled={i.qty>=99} aria-label="Увеличить" onClick={()=>change(i.url,1)}>+</button><b className="ml-auto">{money(i.price*i.qty)}</b></div>
      </div>
    </div>)}
    {!!items.length && <>
      <input className={input} placeholder="Комментарий к заказу" maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/>
      <div className="flex justify-between"><span>По ценам сайта</span>{money(subtotal)}</div>
      <div className="flex justify-between text-accent"><span>Скидка {event.discount}%</span>−{money(subtotal-total)}</div>
      <div className="flex justify-between text-xl font-bold"><span>Итого</span>{money(total)}</div>
      <p className="text-xs text-fg-2">Отправка без списания денег. Наличие подтвердит организатор.</p>
      <button className={primary} disabled={!!url.trim()} onClick={()=>save.mutate()}>{save.isPending?"Отправляем…":"Отправить заказ"}</button>
      {save.error && <p role="alert" className="text-warn">{save.error.message} Перед повтором проверьте «Мои заказы».</p>}
    </>}
    <button className={btn+" w-full"} onClick={close}>Закрыть без сохранения</button>
  </fieldset>;
}
