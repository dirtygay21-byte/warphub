// The build only includes assets referenced by the standalone document.
const files = __PRECACHE__;
const current = 'warpbuilder-shell-' + __VERSION__;
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(current);
      await Promise.all(
        files.map(async (file) => {
          const response = await fetch(file, { cache: 'reload', redirect: 'error' });
          if (!response.ok || (file !== '/offline/index.html' && response.headers.get('content-type')?.includes('text/html')))
            throw new Error('Incomplete WarpBuilder build');
          await cache.put(file, response);
        }),
      );
    })(),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('warpbuilder-shell-') && name !== current) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  const path = url.pathname === '/offline/' ? '/offline/index.html' : url.pathname;
  if (!files.includes(path)) return;
  event.respondWith(caches.open(current).then(async (cache) => (await cache.match(path)) || fetch(event.request)));
});
