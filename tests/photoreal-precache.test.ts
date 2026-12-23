import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { PHOTOREAL_CACHE, precacheList, workerPhotorealFiles } from '../src/app/sw.js/precache';
import {
  PHOTOREAL_FILE_LIST,
  photorealAddress,
  type PhotorealFileEntry,
} from '../src/game/services/photoreal-files';

// The service worker and the photoreal files (step 1 of "photoreal is the only look"): the photoreal
// code is installed with the game, the pictures are kept by the page in a cache every build shares,
// and an update fetches the files that changed.

const root = join(import.meta.dir, '..');
const worker = readFileSync(join(root, 'src/app/sw.js/worker.js'), 'utf8');
const ORIGIN = 'https://game.example';

const BROKEN = 'broken entry';
/** The first 16 hex digits of the SHA-256: the hash in an address. */
const hashOf = (body: string) => createHash('sha256').update(body).digest('hex').slice(0, 16);

type Listener = (event: unknown) => void;
type Store = Map<string, Map<string, string>>;

/** The path and query of an address. */
const keyOf = (input: string | { url: string }) => {
  const { pathname, search } = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
  return pathname + search;
};

/** Whether a stored entry answers a request, with or without its query. */
const sameEntry = (stored: string, request: string, ignoreSearch = false) =>
  ignoreSearch
    ? new URL(stored, ORIGIN).pathname === new URL(request, ORIGIN).pathname
    : stored === keyOf(request);

interface CacheOptions {
  /** The cache of the photoreal files takes nothing. */
  putFails?: boolean;
  /** Entries the cache of the photoreal files holds before a put fails (a nearly full disk). */
  capacity?: number;
  /** Whether the disk is full for every cache now. */
  full?: () => boolean;
  /** Runs while the entries of the shared cache are being listed. */
  onPhotorealKeys?: () => Promise<void>;
  /** Runs before a delete in the shared cache happens. */
  onPhotorealDelete?: () => Promise<void>;
}

/** Cache Storage in memory: caches by name, each a map from path and query to the body. */
function fakeCaches(store: Store, options: CacheOptions = {}) {
  const cacheOf = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name)!;
    return {
      addAll: async (requests: { url: string }[]) => {
        for (const request of requests) entries.set(keyOf(request), 'stored');
      },
      put: async (key: string, response: Response) => {
        if (options.full?.()) throw new Error('QuotaExceededError');
        // The disk is full for the photoreal files; the build's own small record still fits.
        if (options.putFails && name === PHOTOREAL_CACHE) throw new Error('QuotaExceededError');
        // A disk that holds this many entries in the cache of the photoreal files.
        if (
          name === PHOTOREAL_CACHE &&
          options.capacity !== undefined &&
          !entries.has(keyOf(key)) &&
          entries.size >= options.capacity
        )
          throw new Error('QuotaExceededError');
        entries.set(keyOf(key), await response.text());
      },
      keys: async (request?: string, match: { ignoreSearch?: boolean } = {}) => {
        const found = [...entries.keys()].filter(
          (key) => request === undefined || sameEntry(key, request, match.ignoreSearch),
        );
        if (name === PHOTOREAL_CACHE) await options.onPhotorealKeys?.();
        return found.map((key) => ({ url: `${ORIGIN}${key}` }));
      },
      delete: async (
        request: string | { url: string },
        match: { ignoreSearch?: boolean } = {},
      ): Promise<boolean> => {
        if (name === PHOTOREAL_CACHE) await options.onPhotorealDelete?.();
        const gone = [...entries.keys()].filter((key) =>
          sameEntry(key, keyOf(request), match.ignoreSearch),
        );
        for (const key of gone) entries.delete(key);
        return gone.length > 0;
      },
      match: async (request: string | { url: string }) => {
        const body = entries.get(keyOf(request));
        return body === undefined ? undefined : new Response(body);
      },
    };
  };
  return {
    has: async (name: string) => store.has(name),
    open: async (name: string) => cacheOf(name),
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
    match: async (
      key: string,
      match: { cacheName?: string; ignoreSearch?: boolean } = {},
    ): Promise<Response | undefined> => {
      for (const [name, entries] of store) {
        if (match.cacheName && name !== match.cacheName) continue;
        for (const [stored, body] of entries) {
          if (!sameEntry(stored, key, match.ignoreSearch)) continue;
          const response = new Response(body);
          // An entry whose body cannot be read (a damaged disk).
          if (body === BROKEN)
            response.blob = async () => {
              throw new Error('the entry is damaged');
            };
          return response;
        }
      }
      return undefined;
    },
  };
}

interface Setup extends CacheOptions {
  /** The build (default `test`). */
  version?: string;
  /** A newer build is being installed. */
  installing?: boolean;
  /** The browser's locks (default: a browser that has none). */
  locks?: unknown;
  store?: Store;
  precache?: string[];
  files?: { url: string; size: number }[];
  /** Whether an older worker is in charge (an update); false is a first visit. */
  update?: boolean;
  /** The network: the body of each path, else the request fails. */
  network?: (path: string) => string | number | null;
}

/** Runs the worker against stand-ins for its scope; `done` puts the real globals back. */
function startWorker(setup: Setup = {}) {
  const listeners: Record<string, Listener> = {};
  const store = setup.store ?? new Map();
  const scope = {
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    location: { origin: ORIGIN },
    registration: {
      active: setup.update === false ? null : {},
      installing: setup.installing ? {} : null,
    },
    clients: { matchAll: async () => [], claim: async () => undefined },
    crypto: globalThis.crypto,
    navigator: { locks: setup.locks },
  };
  const requested: string[] = [];
  const real = globalThis as { caches?: unknown; fetch?: unknown; Request?: unknown };
  const before = { caches: real.caches, fetch: real.fetch, Request: real.Request };
  // Paths without an address, as the worker builds them in its own scope.
  real.Request = class {
    constructor(public url: string) {}
  };
  real.caches = fakeCaches(store, setup);
  real.fetch = async (input: string | { url: string }) => {
    const path = keyOf(input);
    requested.push(path);
    const body = setup.network ? setup.network(path) : 'x';
    if (body === null) throw new TypeError('offline');
    if (typeof body === 'number') return new Response('missing', { status: body });
    return new Response(body);
  };
  new Function(
    'self',
    'VERSION',
    'BUILD',
    'PRECACHE',
    'PHOTOREAL_CACHE',
    'PHOTOREAL_FILES',
    worker,
  )(
    scope,
    setup.version ?? 'test',
    'built then',
    setup.precache ?? ['/'],
    PHOTOREAL_CACHE,
    setup.files ?? [],
  );
  return {
    store,
    requested,
    done() {
      real.caches = before.caches;
      real.fetch = before.fetch;
      real.Request = before.Request;
    },
    /** The install; the promise it waits for. */
    install(): Promise<unknown> {
      let waiting: Promise<unknown> = Promise.resolve();
      listeners.install!({ waitUntil: (promise: Promise<unknown>) => (waiting = promise) });
      return waiting;
    },
    /** A page's request; the answer's text (null: the worker leaves it to the browser). */
    async fetch(path: string, init: { mode?: string } = {}): Promise<string | null> {
      let answered: Promise<Response> | null = null;
      listeners.fetch!({
        request: {
          method: 'GET',
          url: `${ORIGIN}${path}`,
          mode: init.mode ?? 'cors',
          headers: new Headers(),
        },
        respondWith: (promise: Promise<Response>) => (answered = promise),
        waitUntil: () => undefined,
      });
      return answered ? await (answered as Promise<Response>).then((r) => r.text()) : null;
    },
    /** A page asks the worker to tidy; the promise it waits for. `answer` hears that it is done. */
    tidy(answer?: () => void): Promise<unknown> {
      let waiting: Promise<unknown> = Promise.resolve();
      listeners.message!({
        data: 'tidy',
        source: { type: 'window' },
        ports: answer ? [{ postMessage: answer }] : [],
        waitUntil: (promise: Promise<unknown>) => (waiting = promise),
      });
      return waiting;
    },
  };
}

const built = [
  '/_next/static/chunks/main-d314a040f2059b01.js',
  '/_next/static/chunks/71.8a36ddd3e7e99d36.js',
  '/_next/static/chunks/photoreal.a29f5c1837f46fff.js',
  '/_next/static/chunks/photoreal-worker.0123456789abcdef.js',
  '/_next/static/chunks/app/page-1234.js',
  '/_next/static/css/a.css',
  '/_next/static/BUILDID/_buildManifest.js',
];

test('the install list is the whole game, the photoreal code with it, in order', () => {
  expect(precacheList(['/', '/editor'], built)).toEqual(['/', '/editor', ...built]);
});

test('the installed worker stores the game and the photoreal code', async () => {
  const w = startWorker({ precache: precacheList(['/', '/editor'], built), update: false });
  try {
    await w.install();
    const stored = [...w.store.get('soaptank-test')!.keys()];
    expect(stored).toContain('/_next/static/chunks/photoreal.a29f5c1837f46fff.js');
    expect(stored).toContain('/_next/static/chunks/photoreal-worker.0123456789abcdef.js');
    expect(stored).toContain('/_next/static/chunks/main-d314a040f2059b01.js');
    expect(stored).toContain('/editor');
    // No picture is downloaded for a first visit: the page loads those.
    expect(w.requested).toEqual([]);
  } finally {
    w.done();
  }
});

// Files as the worker is given them: an address with the hash, and the size. The network answers
// `new` (3 bytes) for every file, so the hash in each address is that of `new`.
const A = `/photoreal/a.webp?v=${hashOf('new')}`;
const B = `/photoreal/b.json?v=${hashOf('new')}`;
const C = `/photoreal/guns/1.glb?v=${hashOf('new')}`;
const files = [
  { url: A, size: 3 },
  { url: B, size: 3 },
  { url: C, size: 3 },
];
/** The shared cache with `keys` stored. */
const stored = (...keys: string[]): Store =>
  new Map([[PHOTOREAL_CACHE, new Map(keys.map((key) => [key, 'old']))]]);

test('an update fetches only the photoreal files the shared cache lacks, and stores them', async () => {
  const w = startWorker({
    store: stored(A, '/photoreal/b.json?v=old', '/photoreal/guns/1.glb?v=old'),
    files,
    network: () => 'new',
  });
  try {
    await w.install();
    expect(w.requested.sort()).toEqual([B, C]);
    const cache = w.store.get(PHOTOREAL_CACHE)!;
    expect(cache.get(B)).toBe('new');
    expect(cache.get(A)).toBe('old');
    // The old entries stay for the windows of the old build: they go with the new build's takeover.
    expect(cache.has('/photoreal/b.json?v=old')).toBe(true);
  } finally {
    w.done();
  }
});

test('an update with nothing stored, and a first visit, fetch no picture', async () => {
  for (const setup of [
    { store: stored(), update: true },
    { store: new Map() as Store, update: true },
    { store: stored('/photoreal/a.webp?v=old'), update: false },
  ]) {
    const w = startWorker({ ...setup, files });
    try {
      await w.install();
      expect(w.requested).toEqual([]);
    } finally {
      w.done();
    }
  }
});

// v0.6.0 had no shared cache: its own per-build cache held the files the player had used, under
// their plain path, and wrote no list of addresses (`/photoreal-urls`).
const v060 = (files: Record<string, string>): Store =>
  new Map([['soaptank-v060', new Map(Object.entries(files))]]);

test('an update from v0.6.0 fetches the whole list at its first install, reusing what v0.6.0 stored', async () => {
  const w = startWorker({
    // a.webp is the very file; b.json has the right size but another content; guns/1.glb is missing.
    store: v060({ '/photoreal/a.webp': 'new', '/photoreal/b.json': 'old' }),
    files,
    network: () => 'new',
  });
  try {
    await w.install();
    // Nothing is downloaded twice: the file v0.6.0 has is taken from its cache.
    expect(w.requested.sort()).toEqual([B, C]);
    const cache = w.store.get(PHOTOREAL_CACHE)!;
    expect([...cache.keys()].sort()).toEqual([A, B, C]);
    expect(cache.get(A)).toBe('new');
    // Offline after the takeover, the page's loader finds every file in the shared cache.
    w.done();
    const next = startWorker({ store: w.store, files, network: () => null });
    try {
      expect(await next.fetch(B)).toBe('new');
      expect(await next.fetch(A)).toBe('new');
    } finally {
      next.done();
    }
  } finally {
    w.done();
  }
});

test('an update from v0.6.0 with nothing usable stored downloads every file once', async () => {
  const w = startWorker({ store: v060({}), files, network: () => 'new' });
  try {
    await w.install();
    expect(w.requested.sort()).toEqual([A, B, C]);
    expect(w.store.get(PHOTOREAL_CACHE)!.size).toBe(3);
  } finally {
    w.done();
  }
});

test('a file already in the shared cache is not downloaded again by the migration', async () => {
  const store = v060({});
  store.set(PHOTOREAL_CACHE, new Map([[C, 'new']]));
  const w = startWorker({ store, files, network: () => 'new' });
  try {
    await w.install();
    expect(w.requested.sort()).toEqual([A, B]);
  } finally {
    w.done();
  }
});

test('an update from v0.6.0 that keeps failing on the network goes through on the third try, never blocks for ever', async () => {
  const store = v060({ '/photoreal/a.webp': 'new' });
  for (const attempt of [1, 2, 3]) {
    const w = startWorker({ store, files, network: () => null });
    try {
      if (attempt < 3) await expect(w.install()).rejects.toThrow();
      else await w.install();
    } finally {
      w.done();
    }
  }
  // The old build stayed usable offline for the failed tries; the files that came were kept.
  expect(store.get(PHOTOREAL_CACHE)?.get(A)).toBe('new');
});

test('an update from v0.6.0 on a full disk does not fail the install', async () => {
  const w = startWorker({ store: v060({}), files, putFails: true, network: () => 'new' });
  try {
    await w.install();
  } finally {
    w.done();
  }
});

test('an update from a build that has the shared cache is not a migration: failures fail it every time', async () => {
  const store: Store = new Map([
    ['soaptank-v070', new Map([['/photoreal-urls', '[]']])],
    [PHOTOREAL_CACHE, new Map([['/photoreal/a.webp?v=old', 'old']])],
  ]);
  for (let attempt = 0; attempt < 4; attempt++) {
    const w = startWorker({ store, files, network: () => null });
    try {
      await expect(w.install()).rejects.toThrow();
    } finally {
      w.done();
    }
  }
});

test('once a build with the shared cache was in charge, an old cache of v0.6.0 makes no update a migration', async () => {
  // A window of v0.6.0 is still open, so its cache is kept. The build in charge has every file.
  const inCharge = new Map([
    ['/photoreal-urls', '[]'],
    ['/old-windows', '["v060-window"]'],
  ]);
  const store: Store = new Map([
    ...v060({ '/photoreal/a.webp': 'new' }),
    ['soaptank-v070', inCharge],
    [PHOTOREAL_CACHE, new Map([['/photoreal/a.webp?v=old', 'old']])],
  ]);
  for (let attempt = 0; attempt < 4; attempt++) {
    const w = startWorker({ store, files, network: () => null });
    try {
      await expect(w.install()).rejects.toThrow();
    } finally {
      w.done();
    }
  }
});

test('an install that failed before does not end the migration: the next build still goes through', async () => {
  // v0.6.0 is in charge; an install of v0.7.0 failed and left its cache with only its list.
  const store: Store = new Map([
    ...v060({}),
    ['soaptank-v070', new Map([['/photoreal-urls', '[]']])],
  ]);
  for (const attempt of [1, 2, 3]) {
    const w = startWorker({ store, files, network: () => null });
    try {
      if (attempt < 3) await expect(w.install()).rejects.toThrow();
      else await w.install();
    } finally {
      w.done();
    }
  }
});

test('an update whose download fails or is cut off fails the install, so the old build stays', async () => {
  for (const network of [() => null, () => 500, () => 'ab']) {
    const w = startWorker({ store: stored('/photoreal/a.webp?v=old'), files, network });
    try {
      await expect(w.install()).rejects.toThrow();
    } finally {
      w.done();
    }
  }
});

test('an update on a full disk does not fail the install', async () => {
  const w = startWorker({
    store: stored('/photoreal/a.webp?v=old'),
    files,
    putFails: true,
    network: () => 'new',
  });
  try {
    await w.install();
    expect(w.requested).toHaveLength(3);
  } finally {
    w.done();
  }
});

test('a photoreal request is answered from the shared cache, never stored by the worker', async () => {
  const w = startWorker({
    store: stored(A),
    network: () => 'from the network',
  });
  try {
    expect(await w.fetch(A)).toBe('old');
    expect(w.requested).toEqual([]);
    // Not stored: the network answers, nothing is written.
    expect(await w.fetch(B)).toBe('from the network');
    expect(w.store.get(PHOTOREAL_CACHE)!.has(B)).toBe(false);
    // Another hash is another file: not answered with the stored copy.
    expect(await w.fetch('/photoreal/a.webp?v=zzzz')).toBe('from the network');
    // A window of an older build asks without a hash: any stored copy is better than none.
    expect(await w.fetch('/photoreal/a.webp')).toBe('old');
  } finally {
    w.done();
  }
});

test('a photoreal request offline with nothing stored fails; the stored one still answers', async () => {
  const w = startWorker({ store: stored(A), network: () => null });
  try {
    expect(await w.fetch(A)).toBe('old');
    await expect(w.fetch(B)).rejects.toThrow('offline');
  } finally {
    w.done();
  }
});

test('a photoreal chunk of an older build is answered from its cache, also offline', async () => {
  const w = startWorker({
    store: new Map([
      ['soaptank-old', new Map([['/_next/static/chunks/photoreal.abc.js', 'old chunk']])],
      ['soaptank-test', new Map()],
    ]),
    network: () => null,
  });
  try {
    expect(await w.fetch('/_next/static/chunks/photoreal.abc.js')).toBe('old chunk');
  } finally {
    w.done();
  }
});

test('the worker leaves everything else to the browser', async () => {
  const w = startWorker({ network: () => 'network' });
  try {
    expect(await w.fetch('/photoreal-x/bubbles.webp')).toBeNull();
    expect(await w.fetch('/api/thing')).toBeNull();
    expect(w.requested).toEqual([]);
    expect([...w.store.keys()]).toEqual([]);
  } finally {
    w.done();
  }
});

test('the tidy removes the photoreal files that no build lists, also while this build misses some', async () => {
  const all = files.map((file) => file.url);
  // (On a full disk the missing ones only fit once the old ones are gone.)
  for (const own of [all, all.slice(0, 1)]) {
    let answered = 0;
    const w = startWorker({
      store: stored(...own, '/photoreal/b.json?v=old', '/photoreal/gone.webp?v=1'),
      files,
    });
    try {
      await w.tidy(() => answered++);
      expect([...w.store.get(PHOTOREAL_CACHE)!.keys()].sort()).toEqual([...own].sort());
      expect(answered).toBe(1);
    } finally {
      w.done();
    }
  }
});

test('nothing is tidied away beside an install', async () => {
  const garbage = '/photoreal/gone.webp?v=1';
  const w = startWorker({ store: stored(garbage), files, installing: true });
  try {
    await w.tidy();
    expect(w.store.get(PHOTOREAL_CACHE)!.has(garbage)).toBe(true);
  } finally {
    w.done();
  }
});

/** A build's cache with the record of the photoreal files it lists, as the worker writes it. */
const build = (...urls: string[]) =>
  new Map([
    ['/photoreal-urls', JSON.stringify(urls)],
    ['/', 'page'],
  ]);
const NEWER = '/photoreal/b.json?v=newer';

test("the install writes the build's photoreal list into its own cache, before the rest", async () => {
  const w = startWorker({ precache: ['/'], files, update: false });
  try {
    await w.install();
    const own = w.store.get('soaptank-test')!;
    expect(JSON.parse(own.get('/photoreal-urls')!)).toEqual(files.map((file) => file.url));
    // First in the cache, so no other build's tidy can come between.
    expect([...own.keys()][0]).toBe('/photoreal-urls');
  } finally {
    w.done();
  }
});

test('the tidy of an older build keeps the files of a newer build that installs or waits', async () => {
  const all = files.map((file) => file.url);
  const make = (newer?: Map<string, string>) =>
    new Map([
      [PHOTOREAL_CACHE, new Map([...all, NEWER, '/photoreal/gone.webp?v=1'].map((k) => [k, 'x']))],
      ['soaptank-test', build(...all)],
      ...(newer ? [['soaptank-newer', newer] as const] : []),
    ]);
  // The newer build's list is written: its file stays, what no build lists goes.
  let w = startWorker({ store: make(build(A, NEWER, C)), files });
  try {
    await w.tidy();
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()].sort()).toEqual([...all, NEWER].sort());
  } finally {
    w.done();
  }
  // Its list is not written yet (it only started to install): nothing goes.
  w = startWorker({ store: make(new Map()), files });
  try {
    await w.tidy();
    expect(w.store.get(PHOTOREAL_CACHE)!.has('/photoreal/gone.webp?v=1')).toBe(true);
    expect(w.store.get(PHOTOREAL_CACHE)!.has(NEWER)).toBe(true);
  } finally {
    w.done();
  }
  // The newer build is gone (its cache was deleted): its files go in the end.
  w = startWorker({ store: make(), files });
  try {
    await w.tidy();
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()].sort()).toEqual([...all].sort());
  } finally {
    w.done();
  }
});

test('a new build that installs while an older one tidies keeps every file it lists', async () => {
  const all = files.map((file) => file.url);
  // No build lists NEWER yet: the tidy means to remove it. While it is at it the new build installs.
  const left = `/photoreal/b.json?v=${hashOf('left')}`;
  const store: Store = new Map([
    ['soaptank-test', build(...all)],
    [PHOTOREAL_CACHE, new Map([...all, left].map((key) => [key, 'left']))],
  ]);
  let newer: ReturnType<typeof startWorker> | undefined;
  let installed: Promise<unknown> | undefined;
  const older = startWorker({
    store,
    files,
    // The lists of the builds are read by then.
    onPhotorealKeys: async () => {
      if (newer) return;
      newer = startWorker({
        version: 'newer',
        store,
        files: [{ url: left, size: 4 }],
        network: () => 'left',
      });
      installed = newer.install();
      // Time to get as far as it can.
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
  });
  try {
    await older.tidy();
    await installed;
    expect(store.get('soaptank-newer')!.has('/photoreal-urls')).toBe(true);
    expect(store.get(PHOTOREAL_CACHE)!.has(left)).toBe(true);
  } finally {
    newer?.done();
    older.done();
  }
});

test('a file that was just going when a build wrote its list is fetched again by its install', async () => {
  const left = `/photoreal/b.json?v=${hashOf('left')}`,
    fresh = `/photoreal/c.webp?v=${hashOf('left')}`;
  const store: Store = new Map([
    ['soaptank-test', build(A)],
    [PHOTOREAL_CACHE, new Map([A, left].map((key) => [key, 'left']))],
  ]);
  let newer: ReturnType<typeof startWorker> | undefined;
  let installed: Promise<unknown> | undefined;
  const asked: string[] = [];
  const older = startWorker({
    store,
    files: [{ url: A, size: 3 }],
    onPhotorealDelete: () =>
      new Promise<void>((goes) => {
        newer = startWorker({
          version: 'newer',
          store,
          files: [left, fresh].map((url) => ({ url, size: 4 })),
          // Its first look still found `left`; the delete happens while it fetches the other file.
          network: (path) => {
            asked.push(path);
            goes();
            return 'left';
          },
        });
        installed = newer.install();
      }),
  });
  try {
    await older.tidy();
    await installed;
    expect(asked).toEqual([fresh, left]);
    expect(store.get(PHOTOREAL_CACHE)!.has(left)).toBe(true);
  } finally {
    newer?.done();
    older.done();
  }
});

test('a lock that is never let go (a frozen tab) holds up neither an install nor a tidy', async () => {
  const garbage = '/photoreal/gone.webp?v=1';
  const w = startWorker({
    store: stored(A, garbage),
    files,
    locks: { request: () => new Promise(() => {}) },
    network: () => 'new',
  });
  const inTime = (work: Promise<unknown>) =>
    Promise.race([
      work.then(() => 'done'),
      new Promise((resolve) => setTimeout(() => resolve('waits'), 200)),
    ]);
  try {
    expect(await inTime(w.install())).toBe('done');
    expect(await inTime(w.tidy())).toBe('done');
  } finally {
    w.done();
  }
});

test('a browser without locks is tidied too', async () => {
  const all = files.map((file) => file.url);
  const w = startWorker({ store: stored(...all, '/photoreal/gone.webp?v=1'), files });
  try {
    await w.install();
    await w.tidy();
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()].sort()).toEqual([...all].sort());
  } finally {
    w.done();
  }
});

test('on a full disk the list of a build is written once the files no build lists are gone', async () => {
  const garbage = '/photoreal/gone.webp?v=1';
  const store = stored(...files.map((file) => file.url), garbage);
  const w = startWorker({
    store,
    files,
    full: () => store.get(PHOTOREAL_CACHE)!.has(garbage),
  });
  try {
    await w.install();
    expect(store.get('soaptank-test')!.has('/photoreal-urls')).toBe(true);
    expect(store.get(PHOTOREAL_CACHE)!.has(garbage)).toBe(false);
  } finally {
    w.done();
  }
});

test('an install that cannot write its list leaves no cache without one', async () => {
  const store = stored(...files.map((file) => file.url));
  const w = startWorker({ store, files, full: () => true });
  try {
    await expect(w.install()).rejects.toThrow('Quota');
    // Such a cache would stop every later tidy.
    expect(store.has('soaptank-test')).toBe(false);
  } finally {
    w.done();
  }
});

test('a damaged copy found for an address without a hash goes alone; a healthy one answers', async () => {
  const healthy = '/photoreal/a.webp?v=2';
  const other = '/photoreal/a.webp?v=3';
  const w = startWorker({
    store: new Map([
      [
        PHOTOREAL_CACHE,
        new Map([
          ['/photoreal/a.webp?v=1', BROKEN],
          [healthy, 'healthy'],
          [other, 'other'],
        ]),
      ],
    ]),
    network: () => null,
  });
  try {
    expect(await w.fetch('/photoreal/a.webp')).toBe('healthy');
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()]).toEqual([healthy, other]);
  } finally {
    w.done();
  }
});

test('a stored copy that cannot be read is removed and the network answers', async () => {
  const w = startWorker({
    store: new Map([[PHOTOREAL_CACHE, new Map([[A, BROKEN]])]]),
    network: () => 'new',
  });
  try {
    expect(await w.fetch(A)).toBe('new');
    expect(w.requested).toEqual([A]);
    expect(w.store.get(PHOTOREAL_CACHE)!.has(A)).toBe(false);
  } finally {
    w.done();
  }
});

test('a download of the right size but another content is not stored and fails the install', async () => {
  // `old` is as long as `new`, but its hash is not the one in the address.
  const w = startWorker({ store: stored('/photoreal/a.webp?v=old'), files, network: () => 'old' });
  try {
    await expect(w.install()).rejects.toThrow('hash');
    expect(w.store.get(PHOTOREAL_CACHE)!.has(A)).toBe(false);
  } finally {
    w.done();
  }
});

test('an update that does not fit removes what no build lists, never what a build lists', async () => {
  const garbage = '/photoreal/garbage.webp?v=1';
  const room = (extra: Map<string, Map<string, string>>) =>
    new Map([[PHOTOREAL_CACHE, new Map([A, B, garbage].map((k) => [k, 'old']))], ...extra]);
  // Three entries is all the disk holds; the install needs a fourth (C).
  let w = startWorker({ store: room(new Map()), files, capacity: 3, network: () => 'new' });
  try {
    await w.install();
    const cache = w.store.get(PHOTOREAL_CACHE)!;
    expect(cache.has(garbage)).toBe(false);
    expect(cache.get(C)).toBe('new');
  } finally {
    w.done();
  }
  // Another build lists the garbage file: it stays, the file is not stored, the install is fine.
  w = startWorker({
    store: room(new Map([['soaptank-older', build(garbage)]])),
    files,
    capacity: 3,
    network: () => 'new',
  });
  try {
    await w.install();
    const cache = w.store.get(PHOTOREAL_CACHE)!;
    expect(cache.has(garbage)).toBe(true);
    expect(cache.has(C)).toBe(false);
  } finally {
    w.done();
  }
});

test('the worker is given every file of the list, with its address and size', () => {
  const given = workerPhotorealFiles();
  expect(given).toHaveLength(PHOTOREAL_FILE_LIST.length);
  const entry: PhotorealFileEntry = PHOTOREAL_FILE_LIST[0]!;
  expect(given[0]).toEqual({ url: photorealAddress(entry), size: entry.size });
  expect(given[0]!.url).toBe(`/photoreal/${entry.path}?v=${entry.hash}`);
});

test('the cache of the photoreal files is not one the worker deletes', () => {
  expect(PHOTOREAL_CACHE.startsWith('soaptank-')).toBe(false);
});

/**
 * The files of a real build, when `PRECACHE_BUILD_DIR` names its `.next` (a `.next` left over from
 * an older build would not carry the chunk names, so it is not guessed).
 */
function realBuild() {
  const dir = process.env.PRECACHE_BUILD_DIR && join(process.env.PRECACHE_BUILD_DIR, 'static');
  if (!dir || !existsSync(dir)) return null;
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .map((path) => `/_next/static/${path.split(sep).join('/')}`);
}

test('in a real build every file that holds the photoreal code is in the install', async () => {
  const built = realBuild();
  if (!built) return;
  // A message that only the photoreal module has (a string stays through the minifier). The flag
  // `__soaptankPhotoreal` is not used: the Pixi renderer in the normal game names it too.
  const holdsPhotoreal = (path: string) =>
    readFileSync(
      join(process.env.PRECACHE_BUILD_DIR!, path.replace('/_next/', '')),
      'utf8',
    ).includes('photoreal: film shader failed, using sprites');
  const photoreal = built.filter((path) => path.endsWith('.js') && holdsPhotoreal(path));
  expect(photoreal.length).toBeGreaterThan(0);
  const list = precacheList(['/'], built);
  expect(photoreal.filter((path) => !list.includes(path))).toEqual([]);
});
