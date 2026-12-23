// The service worker of the built game, served as /sw.js. `route.ts` puts five constants above
// this text: `VERSION`, which differs for every build, `BUILD`, which the pages of the same build
// hold too (when it was made), `PRECACHE`, the paths of that build's
// pages and files, `PHOTOREAL_CACHE`, the name of the cache of the photoreal files (shared by all
// builds), and `PHOTOREAL_FILES`, the files of `public/photoreal/` as `{ url, size }` (the url holds
// the file's hash).

const CACHE_PREFIX = 'soaptank-';
const CACHE = CACHE_PREFIX + VERSION;
const FILES = new Set(PRECACHE);
// Files of one update are fetched this many at a time.
const PHOTOREAL_PARALLEL = 6;

// A first visit stores the whole game, also the code that is only loaded later. A new build's
// worker does the same beside the old one and then waits: it takes over when every window of the
// old one is closed, or when the player asks for it from the "update ready" notice.
self.addEventListener('install', (event) => {
  const requests = PRECACHE.map((path) => new Request(path, { cache: 'no-cache' }));
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // First, before anything else is stored: from now on no other build's tidy removes the
      // photoreal files this build lists (see `removeUnneededPhotorealFiles`).
      await writePhotorealRecord(cache);
      await cache.addAll(requests);
      await updatePhotorealFiles();
    })(),
  );
});

// On a full disk what no build needs goes first. If the list still does not fit, this build's cache
// goes too: one without a list would stop every later tidy, and look like a build of before.
async function writePhotorealRecord(cache) {
  if (await cache.match(PHOTOREAL_RECORD)) return;
  const list = JSON.stringify(PHOTOREAL_FILES.map((file) => file.url));
  const write = () => cache.put(PHOTOREAL_RECORD, new Response(list));
  try {
    await write().catch(async () => {
      await removeUnneededPhotorealFiles();
      await write();
    });
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

// Kept in a build's own cache: the addresses of the photoreal files that build lists. A build's
// files stay in the shared cache as long as its cache exists, also while it only waits.
const PHOTOREAL_RECORD = '/photoreal-urls';

const keyOf = (request) => {
  const { pathname, search } = new URL(request.url, 'https://game.invalid');
  return pathname + search;
};

// The photoreal files are kept by the page, in a cache of their own that every build shares. A new
// build fetches the files that are not in it yet, so the page finds them without the network. Only
// for an update, and only when files are stored: on a first visit the page loads them itself. A
// failed download fails the install (the old build stays, and works offline); a full disk does not.
//
// An update from a build that had no shared cache (v0.6.0 kept the files in its own, per build, and
// only the ones the player had used) must not take a working offline game away: its first install
// fetches the whole list, and takes what the old caches hold instead of downloading it again. That
// can end in two ways other than "all stored": a full disk does not fail the install, and after
// `PHOTOREAL_MIGRATION_TRIES` installs that failed on the network the update goes through without
// the files (the page then loads them), so a bad connection or a broken file never stops updating.
// That holds for the migration only. Once a build with a shared cache has been in charge, an old
// cache can still be there (a window of v0.6.0 is open): then this is an update like any other.
async function updatePhotorealFiles() {
  if (!self.registration?.active) return;
  const old = await legacyCacheNames();
  const legacy = old.length && !(await migrationDone()) ? old : [];
  const shared = await caches.has(PHOTOREAL_CACHE);
  if (!shared && !legacy.length) return;
  const cache = await caches.open(PHOTOREAL_CACHE);
  // Files that do not fit: the page loads those from the network.
  const unfit = new Set();
  const lookMissing = async () => {
    const stored = new Set((await cache.keys()).map(keyOf));
    // Without an old build of that kind, only when files are stored already: on a first visit, and
    // while the page still loads its first files, the page does that itself (no file twice).
    if (!stored.size && !legacy.length) return [];
    return PHOTOREAL_FILES.filter((file) => !stored.has(file.url) && !unfit.has(file));
  };
  let missing = await lookMissing();
  if (!missing.length) return;
  const tries = legacy.length ? await countMigrationTry() : 0;
  try {
    // Looked at again after the fetching: the worker in charge may have been about to remove a file
    // when this build wrote its list, and that file is gone now.
    for (let look = 0; missing.length && look < PHOTOREAL_LOOKS; look++) {
      let next = 0;
      const worker = async () => {
        while (next < missing.length) {
          const file = missing[next++];
          if (!(await storePhotorealFile(cache, file, legacy))) unfit.add(file);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(PHOTOREAL_PARALLEL, missing.length) }, worker),
      );
      missing = await lookMissing();
    }
  } catch (error) {
    if (!legacy.length || tries < PHOTOREAL_MIGRATION_TRIES) throw error;
  }
}
const PHOTOREAL_LOOKS = 3;

// Failed installs of a migration are counted in this build's own cache (the cache of a failed
// install stays), so the third one lets the update through.
const PHOTOREAL_MIGRATION_TRIES = 3;
const PHOTOREAL_TRIES_RECORD = '/photoreal-tries';
// One download that gets no end in this time is a failed one.
const PHOTOREAL_FETCH_MS = 120000;

async function countMigrationTry() {
  try {
    const cache = await caches.open(CACHE);
    const record = await cache.match(PHOTOREAL_TRIES_RECORD);
    const tries = (record ? Number(await record.text()) || 0 : 0) + 1;
    await cache.put(PHOTOREAL_TRIES_RECORD, new Response(String(tries)));
    return tries;
  } catch {
    // Cannot count: never lock the update, so this counts as the last try.
    return PHOTOREAL_MIGRATION_TRIES;
  }
}

// The caches of older builds that kept no list of photoreal files: builds from before the shared
// cache. They hold the files the player used, under their plain path.
async function legacyCacheNames() {
  const legacy = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(CACHE_PREFIX) || name === CACHE) continue;
    if (!(await caches.match(PHOTOREAL_RECORD, { cacheName: name }))) legacy.push(name);
  }
  return legacy;
}

// Whether a build that keeps its files in the shared cache has been in charge: its own cache then
// holds its list and the record of its takeover. A failed install leaves only the list.
async function migrationDone() {
  for (const name of await caches.keys()) {
    if (!name.startsWith(CACHE_PREFIX) || name === CACHE) continue;
    if (
      (await caches.match(PHOTOREAL_RECORD, { cacheName: name })) &&
      (await caches.match(OLD_WINDOWS, { cacheName: name }))
    )
      return true;
  }
  return false;
}

// A file of the list that an older build stored, when it is the very file (size and hash).
async function legacyPhotorealFile(file, legacy) {
  const path = new URL(file.url, 'https://game.invalid').pathname;
  for (const cacheName of legacy) {
    try {
      const old = await caches.match(path, { cacheName, ignoreVary: true });
      if (!old || !old.ok) continue;
      const blob = await old.blob();
      await checkPhotorealFile(blob, file);
      return blob;
    } catch {
      // Another version of the file, or damaged: the network has it.
    }
  }
  return null;
}

// Throws unless the blob is the file the address names.
async function checkPhotorealFile(blob, file) {
  // A cut-off file is no file.
  if (blob.size !== file.size)
    throw new Error(`${file.url} is ${blob.size} bytes, not ${file.size}`);
  // Nor is an old file of the same size: the address holds the first 16 hex digits of its SHA-256.
  // A service worker only runs in a secure context, where `crypto.subtle` exists; without it only
  // the size is checked.
  const wanted = new URL(file.url, 'https://game.invalid').searchParams.get('v');
  if (wanted && self.crypto?.subtle) {
    const digest = new Uint8Array(
      await self.crypto.subtle.digest('SHA-256', await blob.arrayBuffer()),
    );
    const hash = Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
    if (hash !== wanted) throw new Error(`${file.url} has hash ${hash}`);
  }
}

// False when it does not fit on the disk; throws when it cannot be had.
async function storePhotorealFile(cache, file, legacy) {
  // Stored meanwhile (by the page's loader, or an earlier try): not again.
  if (await caches.match(file.url, { cacheName: PHOTOREAL_CACHE, ignoreVary: true })) return true;
  let blob = legacy.length ? await legacyPhotorealFile(file, legacy) : null;
  if (!blob) {
    const response = await fetch(file.url, {
      cache: 'no-cache',
      signal: AbortSignal.timeout(PHOTOREAL_FETCH_MS),
    });
    if (!response.ok) throw new Error(`${file.url} answered ${response.status}`);
    blob = await response.blob();
    await checkPhotorealFile(blob, file);
  }
  const put = () =>
    cache.put(file.url, new Response(blob, { headers: { 'Content-Type': blob.type } }));
  try {
    await put();
    return true;
  } catch {
    // Does not fit: what no build lists goes, then one more try.
  }
  try {
    await removeUnneededPhotorealFiles();
    await put();
    return true;
  } catch {
    return false;
  }
}

self.addEventListener('message', (event) => {
  // Only a page of the game may ask.
  if (event.source?.type !== 'window') return;
  if (event.data === 'skip-waiting') self.skipWaiting();
  // A page whose files did not fit waits for the answer, then stores them again.
  if (event.data === 'tidy')
    event.waitUntil(
      removeOldFiles()
        .catch(() => {})
        .then(() => event.ports?.[0]?.postMessage('tidied')),
    );
  // The page asks which build it is offered (it dismisses its update dialog by that), and whether
  // the worker in charge is of its own build.
  if (event.data === 'version') event.source.postMessage({ version: VERSION, build: BUILD });
});

// Kept in a build's own cache when its worker takes over: the windows that were open then. They
// still run an older build, also after the player has started a run in one.
const OLD_WINDOWS = '/old-windows';
const openWindows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

// Those windows. When they could not be written at the takeover (a full disk), every window that is
// open now may be one.
async function oldWindows() {
  const record = await caches.match(OLD_WINDOWS, { cacheName: CACHE });
  if (record) return new Set(await record.json());
  const ids = (await openWindows()).map((window) => window.id);
  const cache = await caches.open(CACHE);
  await cache.put(OLD_WINDOWS, new Response(JSON.stringify(ids)));
  return new Set(ids);
}

// Remove the stored files of older builds once none of those windows is open. A cache made after
// this one belongs to a newer worker that still waits, and stays. Then the photoreal files that no
// build lists any more.
async function removeOldFiles() {
  const names = await caches.keys();
  const older = names
    .slice(0, Math.max(0, names.indexOf(CACHE)))
    .filter((name) => name.startsWith(CACHE_PREFIX));
  try {
    if (older.length) {
      const old = await oldWindows();
      if (!(await openWindows()).some((window) => old.has(window.id)))
        await Promise.all(older.map((name) => caches.delete(name)));
    }
  } finally {
    // Not beside an install: its list may be written at any moment.
    await removeUnneededPhotorealFiles(() => !self.registration?.installing);
  }
}

// The addresses of the photoreal files that any build still needs: this build's, and those of every
// other build that has a cache (an older one whose windows are open, a newer one that installs or
// waits, which could not be applied offline without them). Null when a build's list is not written
// yet or cannot be read: then nothing may go.
async function neededPhotorealUrls() {
  const needed = new Set(PHOTOREAL_FILES.map((file) => file.url));
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith(CACHE_PREFIX) || name === CACHE) continue;
      const record = await caches.match(PHOTOREAL_RECORD, { cacheName: name });
      if (!record) return null;
      for (const url of await record.json()) needed.add(url);
    }
  } catch {
    return null;
  }
  return needed;
}

// The only place where photoreal files are removed for good reason; only workers do it. There is no
// lock, so nothing ever waits for a frozen tab. Instead the lists are read again before every single
// delete: a build that writes its list meanwhile loses at most the one file that is just going, and
// its install looks again and fetches that (`updatePhotorealFiles`).
async function removeUnneededPhotorealFiles(allowed = () => true) {
  if (!PHOTOREAL_FILES.length || !(await caches.has(PHOTOREAL_CACHE))) return;
  const cache = await caches.open(PHOTOREAL_CACHE);
  const first = await neededPhotorealUrls();
  if (!first) return;
  const extra = (await cache.keys()).filter((request) => !first.has(keyOf(request)));
  for (const request of extra) {
    const needed = await neededPhotorealUrls();
    if (!needed || !allowed()) return;
    if (!needed.has(keyOf(request))) await cache.delete(request);
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // (The pages ask for the tidy: the takeover, which every request waits for, does not.)
      await oldWindows().catch(() => {});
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
  // The photoreal files are kept by the page (and by an update's install), never by this handler.
  else if (path.startsWith('/photoreal/')) event.respondWith(answerPhotoreal(request, url));
  // A file of an older build, asked for by a window that still runs it. Its name holds a hash
  // of its content, so any stored copy is the right one.
  else if (path.startsWith('/_next/static/')) event.respondWith(answer(request, path));
});

// The stored copy of the file with this hash, else the network (not kept: the page does that). A
// window of an older build asks without a hash: any stored copy is better than none.
// A stored copy that cannot be read is removed (only that one: other hashes of the path are other
// files) and the next copy or the network answers: otherwise every try would meet the same broken
// entry.
async function answerPhotoreal(request, url) {
  for (const address of await storedPhotorealAddresses(request, url).catch(() => [])) {
    const stored = await caches
      .match(address, { cacheName: PHOTOREAL_CACHE, ignoreVary: true })
      .catch(() => undefined);
    if (!stored) continue;
    try {
      return new Response(await stored.blob(), {
        status: stored.status,
        statusText: stored.statusText,
        headers: stored.headers,
      });
    } catch {
      const cache = await caches.open(PHOTOREAL_CACHE);
      await cache.delete(address, { ignoreVary: true }).catch(() => false);
    }
  }
  return fetch(request);
}

// The full addresses that can answer a request, best first: its own, and for one without a hash
// every stored copy of that path.
async function storedPhotorealAddresses(request, url) {
  if (url.searchParams.has('v') || !(await caches.has(PHOTOREAL_CACHE))) return [request.url];
  const cache = await caches.open(PHOTOREAL_CACHE);
  const copies = await cache.keys(request.url, { ignoreSearch: true, ignoreVary: true });
  return [request.url, ...copies.map((copy) => copy.url).filter((copy) => copy !== request.url)];
}

// The stored copy, or the network when the browser has cleared it.
async function answer(request, path, cacheName) {
  const stored = await caches.match(path, { cacheName, ignoreVary: true }).catch(() => undefined);
  return stored ?? fetch(request);
}
