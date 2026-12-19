// Run on a fresh instance of tools/roster-demo/server.mjs only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const base = new URL(process.env.DEMO_URL || 'http://127.0.0.1:5050').origin;
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const output = path.resolve(process.argv[2] || 'ui-audit');
fs.mkdirSync(output, { recursive: true });
const { chromium } = createRequire(path.resolve(process.env.PLAYWRIGHT_DIR || '.', 'require.cjs'))('playwright');
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
const checks = [];
async function scenario(id, user, run) {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true,
    locale: 'ru-RU', timezoneId: 'Asia/Yekaterinburg' });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.context().route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
  await page.addInitScript(id => sessionStorage.setItem('demoUser',String(id)),user);
  const wait = (ms = 430) => page.waitForTimeout(ms);
  const visit = async route => {
    await page.goto(base + route, { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content:'#demo-back,#demo-user{display:none!important}' });
    await wait(850);
  };
  const visible = text => page.getByText(text,{exact:true}).filter({visible:true}).first();
  const click = async text => { await visible(text).click(); await wait(); };
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready);
    await wait(280);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({path:path.join(output,name+'.png')});
  };
  const unavailable = {status:503,json:{error:'Временная ошибка'}};
  try {
    await run({page,visit,click,visible,shot,wait,unavailable});
    assert.deepEqual(errors,[]);
    console.log('OK',id);
    checks.push(id);
  } finally { await page.context().close(); }
}
try {
  await scenario('login',2002,async ({page,visit,visible,shot,click,unavailable})=>{
    let attempts=0, denied=0;
    page.on('response', r=> { if(r.url()===base+'/api/me' && r.status()===401) denied++; });
    await page.route(base+'/api/auth/telegram',r=>++attempts===1?r.fulfill(unavailable):r.continue());
    await visit('/profile');
    await visible('Повторить').waitFor();
    await shot('login');
    await click('Повторить');
    await visible('Обзор').waitFor();
    assert.equal(attempts,2); assert.equal(denied,0);
  });
  await scenario('admin',1001,async ({page,visit,visible,click,shot,unavailable})=>{
    let attempts=0,lists=0;
    await page.route(base+'/api/admin/me',r=>++attempts===1?r.fulfill(unavailable):r.continue());
    page.on('request', r=> { if(r.url().startsWith(base+'/api/admin/reservations?'))lists++; });
    await visit('/admin');
    await visible('Не удалось проверить права администратора').waitFor();
    await shot('admin');
    await click('Повторить');
    await page.waitForURL(base+'/admin');
    assert.equal(attempts,2);
    assert(lists<=1);
  });
  await scenario('storage',2002,async ({page,visit,shot,visible})=>{
    await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get:()=>{throw new DOMException('Unavailable','SecurityError')}}));
    await visit('/profile');
    await visible('Обзор').waitFor();
    await shot('storage');
  });
  await scenario('records',2002,async ({page,visit,visible,shot,click,unavailable})=>{
    await page.route(base+'/api/dnd/my',r=>r.fulfill(unavailable));
    await visit('/reservations');
    await visible('Повторить').waitFor();
    assert.equal(await visible('Активные · 2').count(),0);
    await shot('partial');
    await page.unroute(base+'/api/dnd/my');
    await click('Повторить');
    await visible('Активные · 4').waitFor();
    await shot('restored');
  });
  await scenario('event',2002,async ({page,visit,visible,shot})=>{
    await visit('/reservations');
    const status=await page.evaluate(async ()=>(await fetch('/api/events/3/register',{method:'POST',
      headers:{authorization:'Bearer '+localStorage.getItem('authToken'),'content-type':'application/json'},body:'{"partySize":1}'})).status);
    assert.equal(status,200);
    await visit('/reservations');
    const row=visible('Вечер покраски с мастером');
    await row.scrollIntoViewIfNeeded();
    await shot('event');
    await page.evaluate(()=>fetch('/api/events/3/register',{method:'DELETE',headers:{authorization:'Bearer '+localStorage.getItem('authToken')}}).then(r=>r.status));
  });
  await scenario('queue-options',2002,async ({page,visit,click,shot,wait})=>{
    let hits=0;
    await page.route(base+'/api/services/*/availability?*',async route=>{
      const response=await route.fetch();
      const json=await response.json();
      hits++;
      await route.fulfill({response,json:{...json,slots:[],dateAllowed:true}});
    });
    await visit('/');
    await click('Перенести запись');
    const options=page.locator('details').filter({hasText:'Лист ожидания'});
    await options.locator('summary').click();
    await options.locator('select').nth(0).selectOption('2');
    await options.locator('select').nth(1).selectOption('18');
    await wait();
    await shot('queue-options');
    assert(hits>0);
    const post=page.waitForRequest(r=>r.url()===base+'/api/waitlist'&&r.method()==='POST');
    await page.getByText('Всё занято? Напишем, если освободится').click();
    const data=(await post).postDataJSON();
    assert.equal(data.partySize,2);assert.equal(data.earliestHour,18);
    await page.getByText('Ждём место — напишем в боте').click();
    await page.getByText('Всё занято? Напишем, если освободится').waitFor();
  });
  await scenario('transfer',2002,async ({page,visit,click,shot,wait,visible})=>{
    await visit('/');
    await visible('Перенести запись').waitFor();
    await shot('home');
    await click('Перенести запись');
    await wait(400);
    await shot('slot');
    await click('Продолжить');
    await visible('Подтвердить перенос').waitFor();
    await shot('transfer');
    const post=page.waitForRequest(r=>r.url()===base+'/api/reservations'&&r.method()==='POST');
    await click('Подтвердить перенос');
    const data=(await post).postDataJSON();
    assert(data.replaceId && data.operationId);
    await visible('Подтверждение записи').waitFor();
    await shot('confirmation');
  });
  await scenario('tournament',2002,async ({page,visit,visible,click,shot})=>{
    await visit('/tournament/2');
    const inputs=page.locator('input[placeholder="0–999"]');
    await inputs.nth(0).fill('72');
    await inputs.nth(1).fill('65');
    await shot('score');
    await click('Отправить сопернику');
    await visible('Ждём подтверждения соперника').waitFor();
    await shot('score-pending');
  });
  await scenario('opponent',1001,async ({visit,visible,click,shot})=>{
    await visit('/tournament/2');
    await visible('Оспорить').waitFor();
    await shot('opponent');
    await click('Оспорить');
    await visible('Спор передан судье').waitFor();
    await shot('dispute');
  });
  await scenario('judge',1001,async ({page,visit,shot})=>{
    await visit('/admin/tournament/2');
    const history=page.locator('summary').filter({hasText:'История счёта'}).first();
    await history.click();
    await history.evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.evaluate(()=>window.scrollBy(0,-62));
    await shot('judge');
  });
  await scenario('history',2002,async ({page,visit,click,shot,wait})=>{
    await page.route(base+'/api/reservations/my',async r=>{
      const response=await r.fetch(),data=await response.json();
      const sample=data.reservations[0];
      data.reservations.push(...Array.from({length:53},(_,i)=>({...sample,id:'past-'+i,
        startsAt:new Date(Date.now()-(i+3)*86400000).toISOString(),
        endsAt:new Date(Date.now()-(i+3)*86400000+7200000).toISOString()})));
      await r.fulfill({response,json:data});
    });
    await visit('/reservations');
    await page.getByText(/^Прошедшие/).first().click();await wait();
    const more=page.getByText(/^Показать ещё ·/);
    await more.scrollIntoViewIfNeeded();
    await shot('history');
    await more.click();await wait();
    await more.click();await wait();
    assert.equal(await more.count(),0);
  });
  await scenario('queue',2002,async ({page,visit,shot,visible,click})=>{
    const start=new Date(Date.now()+86400000);
    await page.route(base+'/api/waitlist/my',r=>r.fulfill({json:[{date:start.toISOString().slice(0,10),serviceId:1,serviceTitle:'Посещение клуба',
      offerStart:start.toISOString(),offerUntil:new Date(Date.now()+900000).toISOString()}]}));
    await visit('/');
    await visible('Выбрать время').waitFor();
    await shot('offer'); await click('Выбрать время');
    await visible('Продолжить').waitFor();
  });
  for (const [id,route,endpoints] of [
    ['rewards','/games',['minigames/rewards/my']],
    ['tournament-error','/tournament/2',['events/2/tournament']],
    ['mail','/admin/notifications',['admin/broadcasts','admin/notifications/catalog']],
  ]) await scenario(id,route.startsWith('/admin')?1001:2002,async ({page,visit,visible,shot,unavailable})=>{
    const seen=new Set();
    for(const url of endpoints)await page.route(base+'/api/'+url,r=>{seen.add(url);return r.fulfill(unavailable)});
    await visit(route); await visible('Повторить').waitFor();
    assert.equal(seen.size,endpoints.length); await shot(id);
  });
  fs.writeFileSync(path.join(output,'verified.json'),JSON.stringify(checks));
} finally { await browser.close(); }
