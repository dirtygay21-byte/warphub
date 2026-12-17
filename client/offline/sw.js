// Public UI, maps and their digests only. No account state or authenticated API responses.
const files = __PRECACHE__;
const current = 'warpbuilder-shell-' + __VERSION__;
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(current);
      const queue = Object.keys(files);
      const previous = (await caches.keys()).filter((name) => name.startsWith('warpbuilder-shell-') && name !== current);
      async function download() {
        while (queue.length) {
          const file = queue.shift();
          const digest = files[file];
          let response;
          for (const name of previous) {
            response = await caches.match(file, { cacheName: name });
            if (response && response.headers.get('x-wb-sha256') === digest) break;
            response = undefined;
          }
          if (!response) {
            const source = await fetch(file, { cache: 'reload', redirect: 'error' });
            if (!source.ok) throw new Error('Incomplete WarpBuilder build');
            const body = await source.arrayBuffer();
            const hash = await crypto.subtle.digest('SHA-256', body);
            const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
            if (hex !== digest) throw new Error('WarpBuilder version mismatch');
            const headers = new Headers(source.headers);
            headers.delete('content-encoding');
            headers.delete('content-length');
            headers.set('x-wb-sha256', digest);
            response = new Response(body, { headers });
          }
          await cache.put(file, response);
        }
      }
      try {
        await Promise.all(Array.from({ length: 5 }, download));
      } catch (error) {
        queue.length = 0;
        await caches.delete(current);
        throw error;
      }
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
  if (!Object.hasOwn(files, path)) return;
  event.respondWith(caches.open(current).then(async (cache) => (await cache.match(path)) || fetch(event.request)));
});
