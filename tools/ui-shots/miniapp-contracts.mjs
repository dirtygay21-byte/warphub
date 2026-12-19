// Browser checks of every API path missing during the December audit.
// Use a local demo, as for miniapp.mjs. Never route a request to a remote host.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const base = new URL(process.env.DEMO_URL || 'http://127.0.0.1:5050').origin;
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const { chromium } = createRequire(path.resolve(process.env.PLAYWRIGHT_DIR || '.', 'require.cjs'))('playwright');
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
const screens = {
  '/admin/analytics': ['admin/analytics'],
  '/admin': ['admin/attention'],
  '/admin/notifications': ['admin/broadcasts','admin/notifications/catalog'],
  '/admin/dominatus': ['admin/dominatus/campaign'],
  '/admin/rewards': ['admin/minigames/stats'],
  '/admin/pricing': ['admin/pricing/services'],
  '/admin/supporters': ['admin/supporters'],
  '/admin/warhammer': ['admin/table-holds'],
  '/': ['events/upcoming'],
  '/profile': ['me/progress'],
  '/games': ['minigames','minigames/points/my','minigames/rewards/my'],
  '/games/cards': ['minigames/cards'],
};
try {
  for (const [screen, urls] of Object.entries(screens)) {
    for (const mode of ['demo','empty','unavailable']) {
      const page = await browser.newPage({ viewport: { width: 360, height: 780 }, locale: 'ru-RU' });
      const seen = new Set(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(id=>sessionStorage.setItem('demoUser',String(id)),screen.startsWith('/admin') ? 1001 : 2002);
      await page.context().route('**/*',async r=>{
        const url = new URL(r.request().url());
        if (url.origin !== base) return r.abort();
        const key = url.pathname.slice(5);
        if (!url.pathname.startsWith('/api/') || !urls.includes(key)) return r.continue();
        seen.add(key);
        if (mode === 'unavailable') return r.fulfill({ status:503, json:{error:'Временная ошибка'} });
        const response = await r.fetch();
        assert.equal(response.status(),200,key);
        const data = await response.json();
        if (mode === 'empty') {
          if (Array.isArray(data)) data.length = 0;
          else for (const field of Object.keys(data)) if (Array.isArray(data[field])) data[field] = [];
        }
        await r.fulfill({ response, json:data });
      });
      await page.goto(base+screen,{waitUntil:'domcontentloaded'});
      for(let i=0;i<50 && seen.size<urls.length;i++) await page.waitForTimeout(100);
      await page.waitForTimeout(700);
      assert.deepEqual([...seen].sort(),[...urls].sort(),screen+' '+mode);
      assert.deepEqual(errors,[]);
      const body=await page.locator('#root').innerText();
      assert(body.length>10 && !body.includes('Что-то пошло не так'),screen+' '+mode);
      console.log(mode,screen,urls.length);
      await page.context().close();
    }
  }
} finally { await browser.close(); }
