// Build the production client with VITE_BACKEND_API_URL=/api. Run with Node and Playwright.
// CHROME can point to an existing Chromium executable. All requests stay on loopback.
const { chromium } = require('node:module').createRequire(require('node:path').join(process.env.PLAYWRIGHT_DIR || __dirname, 'fixture.js'))(
    'playwright',
  ),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path'),
  zlib = require('node:zlib');
const android = !!process.env.WB_APK_WWW;
const root = process.env.WB_APK_WWW || path.resolve(__dirname, '../../client/dist');
const types = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};
const rules = path.resolve(__dirname, '../../backend/roster-data');
const index = require(rules + '/warcry/index.json'),
  factions = index.factions.map((f) => require(rules + '/warcry/f/' + f.id + '.json'));
const files = {};
for (const file of fs.readdirSync(rules, { recursive: true })) {
  const f = file.split(path.sep).join('/');
  if (!f.endsWith('.json') || (f.startsWith('warcry/') && f !== 'warcry/game.json')) continue;
  files[
    f
      .replace(/(^|\/)(f|t)\//, '$1')
      .replace('ru/', 'ru-')
      .slice(0, -5)
  ] = fs.readFileSync(path.join(rules, f), 'utf8');
}
const catalog = zlib.gzipSync(JSON.stringify(files));
let received = [],
  errors = [],
  partial = false;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/warcry-offline/')) {
    received.push(req.url);
    if (req.url.endsWith('catalog')) return res.end(partial ? 'truncated' : catalog);
    return res.end(
      JSON.stringify({ token: 'local-test', owner: 'test-user', expires: Date.now() + 2592000000, pack: { index, factions }, items: [] }),
    );
  }
  let name = path.resolve(root, '.' + req.url);
  if (!name.startsWith(root + path.sep) || !fs.existsSync(name) || !fs.statSync(name).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', types[path.extname(name)] || 'application/octet-stream');
  fs.createReadStream(name).pipe(res);
});
async function test() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + (android ? '/offline/android.html' : '/offline/index.html');
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'wb-app-'));
  const launch = () =>
    chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROME || undefined,
      args: ['--no-sandbox', '--disable-gpu'],
      viewport: { width: 375, height: 825 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
  let ctx = await launch();
  let page;
  const txt = async () => console.log((await page.locator('body').innerText()).slice(0, 640));
  const go = async (t) => page.getByText(t, { exact: true }).first().click({ timeout: 12000 });
  async function open(offline, first = false) {
    await ctx.setOffline(offline);
    page = await ctx.newPage();
    if (android) {
      await page.route('**/*', async (route) => {
        const req = route.request();
        const u = new URL(req.url());
        if (u.origin !== new URL(url).origin) return route.abort();
        if (!offline && req.method() === 'POST' && /^\/api\/warcry-offline\/(redeem|sync|catalog)$/.test(u.pathname)) return route.continue();
        const file = path.resolve(root, '.' + u.pathname);
        if (!file.startsWith(root + '/') || !fs.existsSync(file)) return route.abort();
        return route.fulfill({
          path: file, contentType: types[path.extname(file)],
          headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'" }
        });
      });
    }
    page.setDefaultTimeout(14000);
    page.on('pageerror', (e) => {
      console.log('err', e.message);
      errors.push(e.message);
    });
    page.on('console', (e) => {
      if (e.type() === 'error') console.log('console', e.text().slice(0, 125));
    });
    await page.goto(url, { timeout: 9500 });
    if (first) {
      await page.getByLabel('Код Telegram').fill('a'.repeat(32));
      if (!android) await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20000 });
    }
    await page.getByLabel('Пароль').fill('testing000');
    await go(first ? 'Загрузить WarpBuilder' : 'Открыть');
    await page.getByText('Age of Sigmar', { exact: true }).first().waitFor({ timeout: 30000 });
    await page.getByText('Сохранено на устройстве', { exact: true }).first().waitFor();
    const theme = await page.evaluate(async () => {
      const title = document.querySelector('h1');
      const loaded = await Promise.all(['Oswald Variable', 'Inter Tight Variable'].map(async name =>
        (await document.fonts.load('700 18px "' + name + '"', 'WarpРостер')).length));
      return [getComputedStyle(title.querySelector('span')).color, getComputedStyle(title).fontFamily,
        getComputedStyle(document.body).fontFamily, ...loaded];
    });
    assert.equal(theme[0], 'rgb(108, 240, 230)');
    assert.match(theme[1], /Oswald Variable/);
    assert.match(theme[2], /Inter Tight Variable/);
    assert(theme[3] >= 2 && theme[4] >= 2);
    assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 375);
  }
  try {
    await open(false, true);
    partial = true;
    await page.getByRole('button', { name: 'К настройкам устройства' }).click();
    await go('Обновить правила всех игр');
    await page
      .getByText(/Не удалось обновить справочники/)
      .first()
      .waitFor();
    console.log('Truncated catalog refused', received);
    if (android) assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    const keys = android ? fs.readdirSync(root, {recursive:true}).filter(s => fs.statSync(path.join(root,s)).isFile()).map(s => '/' + s) : await page.evaluate(async () => {
      const c = await caches.open((await caches.keys()).find((k) => k.startsWith('warpbuilder-shell')));
      return (await c.keys()).map((k) => new URL(k.url).pathname);
    });
    assert(keys.filter((k) => k.includes('/roster-maps/')).length === 84);
    assert(!keys.some((k) => k.startsWith('/api/')));
    assert(keys.some((k) => k.includes('DecemberFaq')));
    await ctx.close();
    ctx = await launch();
    const modes = [
      ['Warhammer 40,000', 'Новый ростер', 'Tyranids'],
      ['Age of Sigmar', 'Новый ростер AoS', 'Cities of Sigmar'],
      ['Kill Team', 'Новая команда', 'Angels Of Death'],
      ['Warcry', 'Новая варбанда', 'Skaven'],
    ];
    for (const [title, action, faction] of modes) {
      await open(true);
      await go(title);
      await page.waitForTimeout(310);
      await go(action);
      await page
        .locator('input:visible')
        .first()
        .fill('TestOffline' + faction);
      await page
        .getByRole('button', { name: new RegExp('^' + faction, 'i') })
        .first()
        .click();
      await go('Создать');
      await page.waitForTimeout(850);
      await page.getByText('Сохранено на устройстве', { exact: true }).first().waitFor();
      console.log('Editor', title);
      assert(!(await page.locator('body').innerText()).includes('Нет данных'));
      assert((await page.getByText('Экспорт', { exact: true }).count()) > 0 || (await page.locator('input:visible').count()) > 0);
      assert(!JSON.stringify(await page.evaluate(() => Object.entries(localStorage))).includes('TestOffline'));
      await page.close();
    }
    await ctx.close();
    ctx = await launch();
    await open(true);
    for (const [, , faction] of modes)
      await page
        .getByText('TestOffline' + faction, { exact: true })
        .first()
        .waitFor();
    console.log('Cold reopen OK');
    assert.equal(await page.getByText('Код для приложения').count(), 0);
    await go('Перенести ростеры · 4');
    await go('Скопировать все ростеры');
    await page.getByText(/Коды скопированы/).waitFor();
    const codes = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(codes.split('\n').length, 4);
    await page.getByLabel('Коды ростеров').fill(codes + '\nWRONG');
    await go('Добавить копии');
    await page.getByText(/Списки не добавлены/).waitFor();
    await page.getByLabel('Коды ростеров').fill(codes);
    await go('Добавить копии');
    await page.getByText(/Добавлено копий · 4/).waitFor();
    await page.getByLabel('Коды ростеров').fill(codes);
    await go('Добавить копии');
    await page.getByText(/Эти копии уже есть/).waitFor();
    console.log('Transfer and replay OK');
    await page.close();
    for (const [title] of modes) {
      await open(true);
      await go(title);
      await go('Игра');
      await go('Начать игру');
      await page.getByText(/Игра на двух телефонах доступна/).waitFor();
      console.log('Solo start OK', title);
      await page.close();
    }
    for (const [title, , faction] of modes) {
      await open(true);
      await go(title);
      await go('Игра');
      await go('Test Army');
      await page
        .getByText('TestOffline' + faction, { exact: true })
        .first()
        .waitFor();
      assert.match(await page.locator('body').innerText(), /TEST ARMY/i);
      console.log('Test Army OK', title);
      await page.close();
    }
    await open(true);
    await go('Warhammer 40,000');
    await go('Правила');
    await go('Как играть');
    await page.waitForTimeout(500);
    const guide = await page.locator('body').innerText();
    assert(!guide.includes('Нет данных') && guide.length > 130);
    console.log('Tutorial OK');
    await page.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(
      received,
      ['redeem', 'catalog', 'sync', 'catalog'].map((x) => '/api/warcry-offline/' + x),
    );
  } catch (e) {
    if (page && !page.isClosed()) await txt();
    throw e;
  } finally {
    await ctx.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
