// The service worker of the built game, served as /sw.js. `route.ts` puts two constants above
// this text: `VERSION`, which differs for every build, and `PRECACHE`, the paths of that build's
// pages and files.

const CACHE_PREFIX = 'soaptank-';
const CACHE = CACHE_PREFIX + VERSION;
const FILES = new Set(PRECACHE);

// A first visit stores the whole game, also the code that is only loaded later. A new build's
// worker does the same beside the old one and then waits: it takes over only when every window
// of the old one is closed, so nothing changes under a running game.
self.addEventListener('install', (event) => {
  const requests = PRECACHE.map((path) => new Request(path, { cache: 'no-cache' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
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
  if (FILES.has(path)) event.respondWith(answer(path, request));
});

// The stored copy, or the network when the browser has cleared it.
async function answer(path, request) {
  const stored = await caches
    .match(path, { cacheName: CACHE, ignoreVary: true })
    .catch(() => undefined);
  return stored ?? fetch(request);
}
