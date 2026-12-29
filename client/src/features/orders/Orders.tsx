import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrders, post, labels, date, money, input, btn, primary, panel, eta, type Campaign, type Item, type Order } from "./api";

type Receipt = {id:string; total:number; state:string; duplicate:boolean; order?:Order};

export function OrderEvents(){
  const {data,isError,refetch} = useOrders();
  const [now]=useState(Date.now);
  const [selected,setSelected]=useState("");
  const [saved,setSaved]=useState<Receipt|null>(null);
  const [history,setHistory]=useState(false);
  const [campaign,setCampaign]=useState("");
  const current=saved && (data?.orders.find(o=>o.id===saved.id) ?? saved.order);
  return <div className="mb-4 space-y-3">
    {now<Date.parse("2027-01-11T00:00:00+05:00") && <div className={panel}>
      <strong>Новогоднее расписание</strong>
      <p className="text-sm">1–5 января клуб закрыт. 6–10 января работаем каждый день с 12:00. С 11 января — обычное расписание.</p>
      <a className="text-accent" href="https://t.me/KorenevEgor">Согласовать визит с Егором ↗</a>
    </div>}
    {isError && <button className={btn} onClick={()=>void refetch()}>Заказы не обновились. Повторить</button>}
    {saved && <section className={panel} role="status" tabIndex={-1}
      ref={el=>{if(el && document.activeElement!==el && !el.dataset.shown){
        el.dataset.shown="true"; el.focus({preventScroll:true}); el.scrollIntoView?.({block:"center"});
      }}}>
      <h3 className="text-xl font-semibold text-accent">{saved.duplicate?"Такой заказ уже есть":"Заказ оформлен ✓"}</h3>
      <p>№{saved.id.slice(0,8)} · {labels[data?.orders.find(o=>o.id===saved.id)?.state ?? saved.state]} · {money(saved.total)}</p>
      <p className="text-sm">{saved.duplicate?"Повторный заказ не создан. Если нужно изменить количество, напиши организатору.":"Деньги не списаны. Наличие подтвердит организатор. Статус — в «Моих заказах»."}</p>
      <a className="text-accent" href="https://t.me/KorenevEgor" target="_blank" rel="noreferrer">Написать организатору ↗</a>
    </section>}
    {current && <History key={current.id} orders={[current]}/>}
    {data?.events.map(e=><section className={panel} key={e.id}>
      <p className="text-xs font-bold uppercase tracking-widest text-accent">Ивент · Заказ · −{e.discount}%</p>
      <h3 className="text-xl font-semibold">{e.title}</h3>
      <p className="text-sm text-fg-2">Приём до {date(e.deadline)} по Екатеринбургу. Готовность примерно через {e.days} дн. после окончания сбора.</p>
      {selected===e.id ? <Cart event={e} done={result=>{setSelected("");setSaved(result);setHistory(false)}} close={()=>setSelected("")}/> :
      <>{data.orders.some(o=>o.campaign===e.id && o.state!=="cancelled") ?
        <div className="space-y-2">
          <button className={primary} onClick={()=>{setCampaign(e.id);setHistory(true);setSaved(null);setSelected("");requestAnimationFrame(()=>document.getElementById("wh-my-orders")?.scrollIntoView?.({block:"start"}))}}>Посмотреть мои заказы</button>
          <button className={btn+" w-full"} onClick={()=>{setSelected(e.id);setSaved(null)}}>Оформить другой заказ</button>
        </div> :
        <button className={primary} onClick={()=>{setSelected(e.id);setSaved(null)}}>Открыть заказ</button>}</>}
    </section>)}
    {!!data?.orders.length && <><button id="wh-my-orders" className={btn+" w-full scroll-mt-28"} aria-expanded={history} onClick={()=>{setCampaign("");setSaved(null);setHistory(!!campaign||!history)}}>{campaign?"Все мои заказы":"Мои заказы"} · {data.orders.length}</button>
      {history && <History key={campaign} orders={campaign?data.orders.filter(o=>o.campaign===campaign):data.orders}/>}</>}
  </div>;
}

// Round the cumulative cost so the displayed line totals always add up to the receipt.
function lineTotal(o:Order,index:number){
  const before=o.items.slice(0,index).reduce((n,i)=>n+i.price*i.qty,0);
  const item=o.items[index];
  const discounted=(v:number)=>Math.round(v*(100-o.discount)/100);
  return discounted(before+item.price*item.qty)-discounted(before);
}

function History({orders}:{orders:Order[]}){
  return <div className="space-y-3">{orders.map((o,index)=><details open={index===0} key={o.id} className={panel}>
    <summary className="cursor-pointer break-words">
      <b>{o.title} · №{o.id.slice(0,8)}</b>
      <span className="block text-sm">{date(o.created_at)} · {labels[o.state]} · {money(o.total)}</span>
      {o.deadline && (o.state==="new" || o.state==="accepted") &&
        <span className="block text-sm text-accent">Ориентир готовности — {eta(o.deadline,o.days)}</span>}
      <span className="block text-xs text-fg-2">Состав заказа · {Array.isArray(o.items)?o.items.length:0} поз.</span>
    </summary>
    {!Array.isArray(o.items) || !o.items.length ? <p>Состав недоступен. Напиши @KorenevEgor.</p> : o.items.map((i,idx)=>
      <a className="flex items-center gap-3 break-words border-t border-white/10 pt-2 text-sm" key={i.url} href={i.url} target="_blank" rel="noreferrer">
        {i.image && <img loading="lazy" className="size-14 shrink-0 rounded-lg bg-white object-contain" src={i.image} referrerPolicy="no-referrer" alt="" onError={ev=>{ev.currentTarget.hidden=true}}/>}
        <span className="min-w-0">{i.title} ↗
          <span className="block text-fg-2">{i.sku} · {i.qty} шт. × {money(i.price)}</span>
          <b className="block">До скидки {money(i.price*i.qty)} · со скидкой {money(lineTotal(o,idx))}</b>
        </span>
      </a>)}
    <p className="text-sm">По каталогу {money(o.subtotal)} · скидка {o.discount}% (−{money(o.subtotal-o.total)})</p>
    <b className="block">Итого {money(o.total)}</b>
    {o.note && <p className="break-words text-sm">{o.note}</p>}
    {o.deadline && <p className="text-xs text-fg-2">Сбор до {date(o.deadline)} по Екатеринбургу · срок около {o.days} дн. после сбора</p>}
    <a className="block text-sm text-accent" href="https://t.me/KorenevEgor" target="_blank" rel="noreferrer">Уточнить у организатора ↗</a>
  </details>)}</div>;
}

export function ProfileOrders(){
  const {data,isLoading,isError,refetch}=useOrders();
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold">Мои заказы{data?" · "+data.orders.length:""}</summary>
    {isLoading && <p>Загружаем историю…</p>}
    {isError && <button className={btn} onClick={()=>void refetch()}>Не удалось обновить. Повторить</button>}
    {data && (data.orders.length ? <History orders={data.orders}/> : <p>Здесь появятся заказы из клубных сборов.</p>)}
  </details>;
}

function Cart({event,done,close}:{event:Campaign;done:(result:Receipt)=>void;close:()=>void}){
  const cache=useQueryClient();
  const sending=useRef(false);
  const attempt=useRef<{key:string;id:string}|null>(null);
  const [url,setUrl]=useState("");
  const [items,setItems]=useState<Item[]>([]);
  const [added,setAdded]=useState("");
  const [note,setNote]=useState("");
  const subtotal=items.reduce((s,i)=>s+i.price*i.qty,0);
  const total=Math.round(subtotal*(100-event.discount)/100);
  const change=(key:string,by:number)=>setItems(list=>list.map(i=>i.url===key?{...i,qty:Math.min(99,i.qty+by)}:i).filter(i=>i.qty>0));
  const add=useMutation({mutationFn:()=>post<Item>("/orders/item",{url:url.trim()}),onSuccess:i=>{
    if(items.some(p=>p.url===i.url)) change(i.url,1);
    else setItems([...items,{...i,qty:1}]);
    setAdded(i.title);
    setUrl("");
  }});
  const save=useMutation({retry:false,mutationFn:async()=>{
    const payload={campaign:event.id,discount:event.discount,note,
    lines:items.map(i=>({url:i.url,price:i.price,qty:i.qty}))};
    const key=JSON.stringify(payload);
    if(attempt.current?.key!==key) attempt.current={key,id:crypto.randomUUID()};
    const result=await post<Receipt>("/orders",{...payload,id:attempt.current.id});
    if(!result?.id) throw new Error("Подтверждение не получено.");
    return result;
  },onSuccess:r=>{
      void cache.invalidateQueries({queryKey:["order-events"]});done(r);
    },onError:()=>{
      void cache.invalidateQueries({queryKey:["order-events"]});
    },onSettled:()=>{
      sending.current=false;
    }});
  return <fieldset disabled={save.isPending || add.isPending} className="min-w-0 space-y-3">
    <a className="text-sm text-accent" href="https://wako-lab.ru/collection/all" target="_blank" rel="noreferrer">Каталог Wako-Lab ↗</a>
    <input className={input} aria-label="Ссылка на товар Wako-Lab" type="url" maxLength={500} placeholder="https://wako-lab.ru/product/…" value={url} onChange={e=>{setAdded("");setUrl(e.target.value)}}/>
    <button className={btn+" w-full"} disabled={!url.trim()||items.length>=20} onClick={()=>add.mutate()}>{add.isPending?"Проверяем цену…":"+ Добавить товар"}</button>
    {added && <p role="status" className="text-sm text-accent">В корзине · {added}. Чтобы оформить заказ, нажми «Отправить заказ».</p>}
    {add.error && <p role="alert" className="text-warn">{add.error.message}</p>}
    {items.map(i=><div key={i.url} className="flex items-start gap-3 border-t border-white/10 pt-3">
      {i.image && <img className="size-16 rounded-lg bg-white object-contain" src={i.image} referrerPolicy="no-referrer" alt="" onError={e=>{e.currentTarget.hidden=true}}/>}
      <div className="min-w-0 flex-1"><a href={i.url} target="_blank" rel="noreferrer" className="break-words font-semibold">{i.title} ↗</a>
        <p className="text-xs text-fg-2">{i.sku} {money(i.price)} за шт.</p>
        <div className="mt-1 flex flex-wrap items-center gap-2"><button className={btn} aria-label="Уменьшить" onClick={()=>{setAdded("");change(i.url,-1)}}>−</button>{i.qty}
          <button className={btn} disabled={i.qty>=99} aria-label="Увеличить" onClick={()=>change(i.url,1)}>+</button><b className="ml-auto">{money(i.price*i.qty)}</b></div>
      </div>
    </div>)}
    {!!items.length && <>
      <input className={input} placeholder="Комментарий к заказу" maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/>
      <div className="flex justify-between"><span>По ценам сайта</span>{money(subtotal)}</div>
      <div className="flex justify-between text-accent"><span>Скидка {event.discount}%</span>−{money(subtotal-total)}</div>
      <div className="flex justify-between text-xl font-bold"><span>Итого</span>{money(total)}</div>
      <p className="text-xs text-fg-2">Отправка без списания денег. Наличие подтвердит организатор.</p>
      <button className={primary} disabled={!!url.trim()} onClick={()=>{if(!sending.current){sending.current=true;save.mutate()}}}>{save.isPending?"Отправляем…":"Отправить заказ"}</button>
      {save.error && <p role="alert" className="text-warn">{save.error.message} Перед повтором проверьте «Мои заказы».</p>}
    </>}
    <button className={btn+" w-full"} onClick={close}>Закрыть без сохранения</button>
  </fieldset>;
}
