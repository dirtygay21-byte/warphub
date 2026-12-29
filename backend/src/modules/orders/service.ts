import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { escapeHtml, sendTelegramMessageDetailed } from '../notifications/service';
import { amounts, fetchProduct, OrderError, productUrl, type Product } from './catalog';
import { closed } from '../booking/holiday';
import { adminAreasOf, isAdminUser } from '../../config/admin';

type Campaign = { id:string; title:string; discount:number; days:number; deadline:string; active:boolean };
type Line = {url:string; qty:number; price:number};
const rub = (v:number) => (v/100).toLocaleString('ru-RU',{minimumFractionDigits:v%100?2:0,maximumFractionDigits:2})+' ₽';

// Bun SQL used to bind the pre-serialized array as a JSON string inside JSONB.
function readOrder<T extends Record<string, unknown>>(row:T) {
  let items = row.items;
  if (typeof items === 'string') {
    try { items = JSON.parse(items); } catch { items = []; }
  }
  return {...row, items: Array.isArray(items) ? items.filter(i=>i && typeof i.url==='string' && Number.isInteger(i.qty)) : []};
}

function cartKey(lines: Pick<Line, 'url'|'qty'>[]) {
  return JSON.stringify(lines.map(i=>[productUrl(i.url),i.qty] as const).sort(([a],[b])=>a<b?-1:a>b?1:0));
}

// Limit even failed requests before fetching the store. Successful insert limits live in PostgreSQL.
const attempts = new Map<string,number[]>();
function throttle(key:string, limit:number) {
  const now=Date.now();
  const recent=(attempts.get(key) || []).filter(t=>t>now-60000);
  if(recent.length>=limit) throw new OrderError('Слишком много запросов. Подождите минуту и повторите.');
  if(attempts.size>=10000 && !attempts.has(key)) {
    for(const [id,times] of attempts) if(times[times.length-1]!<=now-60000) attempts.delete(id);
    if(attempts.size>=10000) throw new OrderError('Сервис занят. Повторите через минуту.');
  }
  attempts.set(key,[...recent,now]);
}

export async function activeOrders(player:string) {
  const events = await db.execute(sql`select id,title,discount,days,deadline from wh_order_events
    where active and deadline>now() order by deadline`);
  const orders = await db.execute(sql`select o.id,o.campaign,o.items,o.subtotal::float8,o.total::float8,o.discount,o.days,o.state,o.created_at,e.title,e.deadline
    from wh_orders o join wh_order_events e on e.id=o.campaign where player=${player} order by o.created_at desc`);
  const access = await db.execute(sql`select day from wh_january_access where player=${player}`);
  return {events,orders:orders.map(readOrder),access:access.map(r=>r.day)};
}

export async function publish(input:Omit<Campaign,'id'|'active'>) {
  if (!input.title.trim() || !(Date.parse(input.deadline)>Date.now())) throw new OrderError('Укажите название и будущую дату окончания');
  // Resolve only a verified full administrator. Pin this ID for the entire collection.
  const users=await db.execute(sql`select id,telegram_id from users where lower(username)='korenevegor'`);
  const admins=users.filter(u=>{
    const account={telegramId:Number(u.telegram_id)};
    return isAdminUser(account) && adminAreasOf(account)===null;
  });
  if(admins.length!==1) throw new OrderError('Попросите @KorenevEgor войти в WarpHub и проверьте полный доступ администратора');
  const owner=admins[0]!.id;
  await db.execute(sql`insert into wh_order_events(owner_id,title,discount,days,deadline)
    values(${owner},${input.title.trim()},${input.discount},${input.days},${input.deadline})`);
  return {ok:true};
}
export async function place(player:string, input:{id:string;campaign:string;lines:Line[];note:string;discount:number}, getProduct=fetchProduct) {
  throttle('request:'+player,20);
  const key=cartKey(input.lines);
  input={...input,id:input.id.toLowerCase(),campaign:input.campaign.toLowerCase()};
  const receipt=(row:Record<string,unknown>)=>({id:String(row.id),total:Number(row.total),state:String(row.state),duplicate:true,order:readOrder(row)});
  const previous=sql`select o.id,o.campaign,o.items,o.total::float8,o.subtotal::float8,o.state,o.note,o.created_at,o.days,o.discount,e.title,e.deadline
    from wh_orders o join wh_order_events e on e.id=o.campaign
    where o.player=${player} and (o.id=${input.id} or (o.campaign=${input.campaign} and o.state in ('new','accepted','ready')))
    order by (o.id=${input.id}) desc, o.created_at desc`;
  function match(rows:Record<string,unknown>[]) {
    for(const row of rows) {
      const sameId=row.id===input.id.toLowerCase();
      if(row.campaign===input.campaign.toLowerCase() && cartKey(readOrder(row).items)===key) return receipt(row);
      if(sameId) throw new OrderError('Этот номер уже использован. Проверьте «Мои заказы» и откройте новую корзину.');
    }
  }
  const existing=match(await db.execute(previous));
  if(existing) return existing;
  throttle('place:'+player,6);
  const [active] = await db.execute(sql`select id from wh_order_events where id=${input.campaign} and active and deadline>now()`);
  if(!active) throw new OrderError('Приём заказов завершён');
  const items:Array<Product & {qty:number}> = [];
  for(const line of input.lines){
    const p = await getProduct(line.url);
    if(p.price!==line.price) throw new OrderError('Цена изменилась. Удалите товар и добавьте заново.');
    if(items.some(i=>i.url===p.url)) throw new OrderError('Укажите количество одинаковых товаров в одной строке');
    items.push({...p,qty:line.qty});
  }
  return db.transaction(async tx=>{
    // Serialize submissions per player across devices and processes. Recheck after the lock.
    const [u]=await tx.execute(sql`select first_name,username,telegram_id from users where id=${player} for no key update`);
    if(!u) throw new OrderError('Пользователь не найден');
    const duplicate=match(await tx.execute(previous));
    if(duplicate) return duplicate;
    const [limits]=await tx.execute(sql`select count(*)::int as n, max(created_at)>now()-interval '30 seconds' as recent
      from wh_orders where player=${player} and created_at>now()-interval '10 minutes'`);
    if(Number(limits?.n)>=3) throw new OrderError('Уже оформлено три заказа за 10 минут. Проверьте «Мои заказы» и подождите.');
    if(limits?.recent) throw new OrderError('Между заказами нужно подождать 30 секунд. Проверьте «Мои заказы».');
    const [e] = await tx.execute(sql`select e.*, u.telegram_id as recipient from wh_order_events e
      join users u on e.owner_id=u.id where e.id=${input.campaign} and active and deadline>now() for update of e`);
    if(!e || e.discount!==input.discount) throw new OrderError('Условия заказа изменились. Обновите страницу.');
    const {subtotal,total}=amounts(items,Number(e.discount));
    const [row]=await tx.execute(sql`insert into wh_orders(id,campaign,player,items,subtotal,total,discount,days,note)
      values(${input.id},${input.campaign},${player},${JSON.stringify(items)}::text::jsonb,${subtotal},${total},${e.discount},${e.days},${input.note})
      on conflict do nothing returning id,created_at`);
    if(!row) throw new OrderError('Обновите форму заказа');
    const caption='Заказ №'+input.id.slice(0,8)+' · '+escapeHtml(String(e.title))+'\n'+
      escapeHtml(String(u!.first_name))+' '+(u!.username?'@'+escapeHtml(String(u!.username)):'ID '+u!.telegram_id)+
      '\n'+rub(subtotal)+' − '+e.discount+'% = <b>'+rub(total)+'</b> · около '+e.days+' дн.\n'+escapeHtml(input.note);
    const recipient={telegramId:Number(e.recipient)};
    if (!isAdminUser(recipient) || adminAreasOf(recipient)!==null) throw new OrderError('Организатор недоступен. Обратитесь в клуб.');
    const chunks=[caption];
    for(const i of items){
      const line='<a href="'+escapeHtml(i.url)+'">'+escapeHtml(i.title)+'</a> × '+i.qty+' · '+rub(i.qty*i.price);
      if(chunks[chunks.length-1]!.length+line.length>3600) chunks.push('Заказ №'+input.id.slice(0,8));
      chunks[chunks.length-1]+='\n'+line;
    }
    for(const [index,body] of chunks.entries()) await tx.execute(sql`insert into wh_delivery(key,recipient,body)
      values(${'order:'+input.id+':'+index},${e.recipient},${body})`);
    const eta=new Date(new Date(String(e.deadline)).getTime()+Number(e.days)*86400000)
      .toLocaleDateString('ru-RU',{timeZone:'Asia/Yekaterinburg',year:'numeric',month:'long',day:'numeric'});
    const confirmation='✅ Заказ №'+input.id.slice(0,8)+' оформлен\n'+escapeHtml(String(e.title))+
      '\n'+items.map(i=>escapeHtml(i.title.slice(0,70))+' × '+i.qty+' · '+rub(i.price*i.qty)).join('\n')+
      '\nТоваров: '+items.reduce((n,i)=>n+i.qty,0)+' · скидка '+e.discount+'% · итого <b>'+rub(total)+'</b>'+
      '\nДеньги не списаны. Наличие подтвердит организатор. Срок — около '+e.days+
      ' дн. после завершения сбора (ориентир — '+eta+'). Статус — в профиле WarpHub → «Мои заказы».';
    await tx.execute(sql`insert into wh_delivery(key,recipient,body)
      values(${'receipt:'+input.id},${u.telegram_id},${confirmation})`);
    return {id:input.id,total,state:'new',duplicate:false,order:{
      id:input.id,total,subtotal,items,state:'new',campaign:input.campaign,created_at:row.created_at,
      title:e.title,deadline:e.deadline,discount:e.discount,days:e.days,note:input.note,
    }};
  });
}

export async function dashboard() {
  const events=await db.execute(sql`select id,title,discount,days,deadline,active from wh_order_events order by created_at desc`);
  const orders=await db.execute(sql`select o.*,o.total::float8 as due,
    (select case when d.sent_at is not null then 'sent' when d.tries>=8 then 'failed' else 'queued' end
      from wh_delivery d where d.key='receipt:'||o.id::text) as receipt,
    u.first_name,u.username,u.telegram_id::text as telegram,
    not exists(select 1 from wh_delivery d where d.key like 'order:'||o.id::text||':%' and sent_at is null) as delivered
    from wh_orders o join users u on u.id=o.player order by o.created_at desc`);
  const access=await db.execute(sql`select a.day,u.first_name,u.telegram_id::text as telegram from wh_january_access a join users u on u.id=a.player order by day`);
  const notices=await db.execute(sql`select count(*)::int as affected,count(sent_at)::int as delivered from wh_delivery where key like 'jan27:%'`);
  return {events,orders:orders.map(readOrder),access,notices:notices[0]};
}
export async function manage(input:{id:string;action:string}) {
  if(input.action==='close') await db.execute(sql`update wh_order_events set active=false where id=${input.id}`);
  else await db.execute(sql`update wh_orders set state=${input.action} where id=${input.id}`);
  return {ok:true};
}
export async function exception(input:{telegram:string;day:string;allow:boolean}) {
  if(!closed(input.day) || !/^[1-9]\d{3,15}$/.test(input.telegram)) throw new OrderError('Проверьте Telegram ID и дату');
  const [user]=await db.execute(sql`select id from users where telegram_id=${input.telegram}::bigint`);
  if(!user) throw new OrderError('Игрок должен сначала открыть WarpHub через Telegram');
  if(input.allow) await db.execute(sql`insert into wh_january_access(player,day) values(${user.id},${input.day}) on conflict do nothing`);
  else await db.execute(sql`delete from wh_january_access where player=${user.id} and day=${input.day}`);
  return {ok:true};
}

export async function queueClosures() {
  if(Date.now()>=Date.parse('2027-01-06T00:00:00+05:00')) return;
  await db.execute(sql`with visits as (
    select user_id,starts_at from reservations where status in ('pending','confirmed')
    union all select b.user_id,g.starts_at from dnd_game_bookings b join dnd_games g on g.id=b.game_id
      where b.status='active' and g.status not in ('draft','cancelled')
    union all select a.user_id,e.starts_at from users_events a join events e on e.id=a.event_id
  ), affected as (
    select distinct v.user_id,to_char(v.starts_at at time zone 'Asia/Yekaterinburg','YYYY-MM-DD') as day from visits v
    where v.starts_at >= '2027-01-01 00:00:00+05' and v.starts_at < '2027-01-06 00:00:00+05' and v.starts_at>now()
  ) insert into wh_delivery(key,recipient,body)
    select 'jan27:'||u.id::text,u.telegram_id,
      'Привет! С 1 по 5 января включительно клуб Warp Boys and Girls закрыт. Ваша запись на '||
      string_agg(right(v.day,2)||'.01',', ' order by v.day)||
      ' попадает на эти даты. Пожалуйста, не приезжайте без подтверждения. Чтобы перенести запись или договориться об исключении, напишите Егору @KorenevEgor. С 6 по 10 января работаем каждый день!'
    from affected v join users u on u.id=v.user_id
    where not exists(select 1 from wh_january_access a where a.player=v.user_id and a.day=v.day)
    group by u.id,u.telegram_id on conflict do nothing`);
}
export async function deliver() {
  for(let n=0;n<10;n++){
    const [row]=await db.execute(sql`update wh_delivery set next_try=now()+interval '3 minutes',tries=tries+1
      where key=(select key from wh_delivery where sent_at is null and tries<8 and next_try<=now()
        and (key not like 'jan27:%' or now()<'2027-01-06 00:00:00+05')
        order by next_try,key limit 1 for update skip locked) returning key,recipient,body`);
    if(!row) break;
    const result=await sendTelegramMessageDetailed(String(row.recipient),String(row.body),'message',{textOnly:true});
    if(result.ok) await db.execute(sql`update wh_delivery set sent_at=now() where key=${row.key}`);
  }
}
export async function lookup(raw:string,player:string) {
  throttle('item:'+player,30);
  const url=productUrl(raw);
  return fetchProduct(url);
}
