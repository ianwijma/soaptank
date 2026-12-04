// The service worker of the built game, served as /sw.js. `route.ts` puts two constants above
// this text: `VERSION`, which differs for every build, and `PRECACHE`, the paths of that build's
// pages and files.

const CACHE_PREFIX = 'soaptank-';
const CACHE = CACHE_PREFIX + VERSION;
const FILES = new Set(PRECACHE);

// A first visit stores the whole game, also the code that is only loaded later. A new build's
// worker does the same beside the old one and then waits: it takes over when every window of the
// old one is closed, or when the player asks for it from the "update ready" notice.
self.addEventListener('install', (event) => {
  const requests = PRECACHE.map((path) => new Request(path, { cache: 'no-cache' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Another window may be in a run on the old version: its files stay while it is open.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (windows.length <= 1)
        for (const name of await caches.keys())
          if (name.startsWith(CACHE_PREFIX) && name !== CACHE) await caches.delete(name);
      // The page of the first visit loads its later files through the worker too.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Next.js asks for a page's data at the page's own path, with an `RSC` header: not the page.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.headers.has('RSC')) return;
  const path = decodeURIComponent(url.pathname);
  if (FILES.has(path)) event.respondWith(answer(request, path, CACHE));
  // A file of an older build, asked for by a window that still runs it. Its name holds a hash
  // of its content, so any stored copy is the right one.
  else if (path.startsWith('/_next/static/')) event.respondWith(answer(request, path));
});

// The stored copy, or the network when the browser has cleared it.
async function answer(request, path, cacheName) {
  const stored = await caches.match(path, { cacheName, ignoreVary: true }).catch(() => undefined);
  return stored ?? fetch(request);
}
