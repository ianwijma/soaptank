import { expect, test } from 'bun:test';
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

type Listener = (event: unknown) => void;
type Store = Map<string, Map<string, string>>;

/** The path and query of an address. */
const keyOf = (input: string | { url: string }) => {
  const { pathname, search } = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
  return pathname + search;
};

/** Cache Storage in memory: caches by name, each a map from path and query to the body. */
function fakeCaches(store: Store, options: { putFails?: boolean } = {}) {
  const cacheOf = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name)!;
    return {
      addAll: async (requests: { url: string }[]) => {
        for (const request of requests) entries.set(keyOf(request), 'stored');
      },
      put: async (key: string, response: Response) => {
        if (options.putFails) throw new Error('QuotaExceededError');
        entries.set(keyOf(key), await response.text());
      },
      keys: async () => [...entries.keys()].map((key) => ({ url: `${ORIGIN}${key}` })),
      delete: async (request: { url: string }) => entries.delete(keyOf(request)),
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
      const wanted = new URL(key, ORIGIN);
      for (const [name, entries] of store) {
        if (match.cacheName && name !== match.cacheName) continue;
        for (const [stored, body] of entries) {
          const same = match.ignoreSearch
            ? new URL(stored, ORIGIN).pathname === wanted.pathname
            : stored === wanted.pathname + wanted.search;
          if (same) return new Response(body);
        }
      }
      return undefined;
    },
  };
}

interface Setup {
  store?: Store;
  precache?: string[];
  files?: { url: string; size: number }[];
  /** Whether an older worker is in charge (an update); false is a first visit. */
  update?: boolean;
  putFails?: boolean;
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
    registration: { active: setup.update === false ? null : {} },
    clients: { matchAll: async () => [], claim: async () => undefined },
  };
  const requested: string[] = [];
  const real = globalThis as { caches?: unknown; fetch?: unknown; Request?: unknown };
  const before = { caches: real.caches, fetch: real.fetch, Request: real.Request };
  // Paths without an address, as the worker builds them in its own scope.
  real.Request = class {
    constructor(public url: string) {}
  };
  real.caches = fakeCaches(store, { putFails: setup.putFails });
  real.fetch = async (input: string | { url: string }) => {
    const path = keyOf(input);
    requested.push(path);
    const body = setup.network ? setup.network(path) : 'x';
    if (body === null) throw new TypeError('offline');
    if (typeof body === 'number') return new Response('missing', { status: body });
    return new Response(body);
  };
  new Function('self', 'VERSION', 'PRECACHE', 'PHOTOREAL_CACHE', 'PHOTOREAL_FILES', worker)(
    scope,
    'test',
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
    /** A page asks the worker to tidy; the promise it waits for. */
    tidy(): Promise<unknown> {
      let waiting: Promise<unknown> = Promise.resolve();
      listeners.message!({
        data: 'tidy',
        source: { type: 'window' },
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

// Files as the worker is given them: an address with the hash, and the size.
const files = [
  { url: '/photoreal/a.webp?v=aaaa', size: 3 },
  { url: '/photoreal/b.json?v=bbbb', size: 3 },
  { url: '/photoreal/guns/1.glb?v=cccc', size: 3 },
];
/** The shared cache with `keys` stored. */
const stored = (...keys: string[]): Store =>
  new Map([[PHOTOREAL_CACHE, new Map(keys.map((key) => [key, 'old']))]]);

test('an update fetches only the photoreal files the shared cache lacks, and stores them', async () => {
  const w = startWorker({
    store: stored(
      '/photoreal/a.webp?v=aaaa',
      '/photoreal/b.json?v=old',
      '/photoreal/guns/1.glb?v=old',
    ),
    files,
    network: () => 'new',
  });
  try {
    await w.install();
    expect(w.requested.sort()).toEqual([
      '/photoreal/b.json?v=bbbb',
      '/photoreal/guns/1.glb?v=cccc',
    ]);
    const cache = w.store.get(PHOTOREAL_CACHE)!;
    expect(cache.get('/photoreal/b.json?v=bbbb')).toBe('new');
    expect(cache.get('/photoreal/a.webp?v=aaaa')).toBe('old');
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
    store: stored('/photoreal/a.webp?v=aaaa'),
    network: () => 'from the network',
  });
  try {
    expect(await w.fetch('/photoreal/a.webp?v=aaaa')).toBe('old');
    expect(w.requested).toEqual([]);
    // Not stored: the network answers, nothing is written.
    expect(await w.fetch('/photoreal/b.json?v=bbbb')).toBe('from the network');
    expect(w.store.get(PHOTOREAL_CACHE)!.has('/photoreal/b.json?v=bbbb')).toBe(false);
    // Another hash is another file: not answered with the stored copy.
    expect(await w.fetch('/photoreal/a.webp?v=zzzz')).toBe('from the network');
    // A window of an older build asks without a hash: any stored copy is better than none.
    expect(await w.fetch('/photoreal/a.webp')).toBe('old');
  } finally {
    w.done();
  }
});

test('a photoreal request offline with nothing stored fails; the stored one still answers', async () => {
  const w = startWorker({ store: stored('/photoreal/a.webp?v=aaaa'), network: () => null });
  try {
    expect(await w.fetch('/photoreal/a.webp?v=aaaa')).toBe('old');
    await expect(w.fetch('/photoreal/b.json?v=bbbb')).rejects.toThrow('offline');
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

test('the tidy removes the stored photoreal files of older builds once this build is stored', async () => {
  const all = files.map((file) => file.url);
  // Not all of this build's files are stored yet: nothing goes.
  let w = startWorker({ store: stored(all[0]!, '/photoreal/b.json?v=old'), files });
  try {
    await w.tidy();
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()]).toEqual([all[0]!, '/photoreal/b.json?v=old']);
  } finally {
    w.done();
  }
  w = startWorker({
    store: stored(...all, '/photoreal/b.json?v=old', '/photoreal/gone.webp?v=1'),
    files,
  });
  try {
    await w.tidy();
    expect([...w.store.get(PHOTOREAL_CACHE)!.keys()].sort()).toEqual([...all].sort());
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
