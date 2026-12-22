// The service worker of the built game, served as /sw.js. `route.ts` puts two constants above
// this text: `VERSION`, which differs for every build, `PRECACHE`, the paths of that build's
// pages and files, and `CACHE_ON_FETCH`, the pattern of the files that are stored when the page
// first asks for them (the photoreal look's, see `precache.ts`).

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
  // Only a page of the game may ask.
  if (event.source?.type !== 'window') return;
  if (event.data === 'skip-waiting') self.skipWaiting();
  if (event.data === 'tidy') event.waitUntil(removeOldFiles());
  // The page asks which build it is offered; it dismisses its update dialog by that.
  if (event.data === 'version') event.source.postMessage({ version: VERSION });
});

// Kept in a build's own cache when its worker takes over: the windows that were open then. They
// still run an older build, also after the player has started a run in one.
const OLD_WINDOWS = '/old-windows';
const openWindows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

// Remove the stored files of older builds once none of those windows is open. A cache made after
// this one belongs to a newer worker that still waits, and stays.
async function removeOldFiles() {
  const names = await caches.keys();
  const older = names
    .slice(0, Math.max(0, names.indexOf(CACHE)))
    .filter((name) => name.startsWith(CACHE_PREFIX));
  if (!older.length) return;
  const record = await caches.match(OLD_WINDOWS, { cacheName: CACHE });
  // Not written yet: this worker is still taking over.
  if (!record) return;
  const old = new Set(await record.json());
  if ((await openWindows()).some((window) => old.has(window.id))) return;
  await Promise.all(older.map((name) => caches.delete(name)));
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const ids = (await openWindows()).map((window) => window.id);
      const cache = await caches.open(CACHE);
      await cache.put(OLD_WINDOWS, new Response(JSON.stringify(ids)));
      await removeOldFiles();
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
  // A place inside the workshop (a tank, a publisher) is the workshop's one page: the page reads
  // its place from the address, so the stored `/workshop` answers for all of them.
  const stored = request.mode === 'navigate' && path.startsWith('/workshop/') ? '/workshop' : path;
  if (FILES.has(stored)) event.respondWith(answer(request, stored, CACHE));
  // The photoreal look's files are not stored at install (a Classic player never asks for them):
  // the first time the page asks, they are kept for later, also offline.
  else if (CACHE_ON_FETCH.test(path)) event.respondWith(answerAndKeep(event, request, path));
  // A file of an older build, asked for by a window that still runs it. Its name holds a hash
  // of its content, so any stored copy is the right one.
  else if (path.startsWith('/_next/static/')) event.respondWith(answer(request, path));
});

// The stored copy, else the network; a whole, successful answer from this origin is stored (not a
// part of a file, as a range request gets). A hashed chunk is looked for in every build's cache
// (a window of an older build may still ask for its own), a file under /photoreal/ only in this one.
async function answerAndKeep(event, request, path) {
  const cacheName = path.startsWith('/_next/static/') ? undefined : CACHE;
  const stored = await caches.match(path, { cacheName, ignoreVary: true }).catch(() => undefined);
  if (stored) return stored;
  const response = await fetch(request);
  if (response.status === 200 && response.type === 'basic' && !request.headers.has('range')) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(CACHE)
        .then((cache) => cache.put(path, copy))
        .catch(() => undefined),
    );
  }
  return response;
}

// The stored copy, or the network when the browser has cleared it.
async function answer(request, path, cacheName) {
  const stored = await caches.match(path, { cacheName, ignoreVary: true }).catch(() => undefined);
  return stored ?? fetch(request);
}
