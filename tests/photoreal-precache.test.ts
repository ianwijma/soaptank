import { expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  CACHE_ON_FETCH_PATTERN,
  cacheOnFetch,
  isPhotorealFile,
  precacheList,
} from '../src/app/sw.js/precache';

const root = join(import.meta.dir, '..');
const worker = readFileSync(join(root, 'src/app/sw.js/worker.js'), 'utf8');

/** What the installed worker asks the network for, run on `precache` with a stand-in for its scope. */
async function installedFiles(precache: string[]): Promise<string[]> {
  const listeners: Record<string, (event: unknown) => void> = {};
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
  };
  const stored: string[] = [];
  const real = globalThis as { caches?: unknown; Request?: unknown };
  const before = { caches: real.caches, Request: real.Request };
  // Paths without an address, as the worker builds them in its own scope.
  real.Request = class {
    constructor(public url: string) {}
  };
  real.caches = {
    open: async () => ({
      addAll: async (requests: { url: string }[]) =>
        void stored.push(...requests.map((r) => new URL(r.url, 'https://game.example').pathname)),
    }),
  };
  try {
    new Function('self', 'VERSION', 'PRECACHE', 'CACHE_ON_FETCH', worker)(
      scope,
      'test',
      precache,
      new RegExp(CACHE_ON_FETCH_PATTERN),
    );
    let waiting: Promise<unknown> = Promise.resolve();
    listeners.install!({ waitUntil: (promise: Promise<unknown>) => (waiting = promise) });
    await waiting;
  } finally {
    real.caches = before.caches;
    real.Request = before.Request;
  }
  return stored;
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

test('the photoreal chunk, whatever its hash, and its worker chunks are not precached', () => {
  expect(isPhotorealFile('/_next/static/chunks/photoreal.ffffffffffffffff.js')).toBe(true);
  expect(isPhotorealFile('/_next/static/chunks/photoreal-worker.abc.js')).toBe(true);
  expect(isPhotorealFile('/_next/static/chunks/main-d314a040f2059b01.js')).toBe(false);
  expect(isPhotorealFile('/_next/static/chunks/photorealistic-other.js')).toBe(false);
});

test('the installed worker stores the game but nothing photoreal', async () => {
  const pages = ['/', '/editor'];
  const stored = await installedFiles(precacheList(pages, built));
  expect(stored.some((path) => path.includes('photoreal'))).toBe(false);
  expect(stored).toContain('/_next/static/chunks/main-d314a040f2059b01.js');
  expect(stored).toContain('/_next/static/chunks/71.8a36ddd3e7e99d36.js');
  expect(stored).toContain('/editor');
});

test('the install list is the game without the photoreal files, in order', () => {
  expect(precacheList(['/', '/editor'], built)).toEqual([
    '/',
    '/editor',
    '/_next/static/chunks/main-d314a040f2059b01.js',
    '/_next/static/chunks/71.8a36ddd3e7e99d36.js',
    '/_next/static/chunks/app/page-1234.js',
    '/_next/static/css/a.css',
    '/_next/static/BUILDID/_buildManifest.js',
  ]);
});

test('cacheOnFetch: the photoreal chunks and the files under /photoreal/, nothing else', () => {
  expect(cacheOnFetch('/_next/static/chunks/photoreal.abc.js')).toBe(true);
  expect(cacheOnFetch('/_next/static/chunks/photoreal-worker.abc.js')).toBe(true);
  expect(cacheOnFetch('/photoreal/bubbles.webp')).toBe(true);
  expect(cacheOnFetch('/photoreal/sub/depth.png')).toBe(true);
  expect(cacheOnFetch('/_next/static/chunks/main-d314a040f2059b01.js')).toBe(false);
  expect(cacheOnFetch('/_next/static/chunks/photorealistic-other.js')).toBe(false);
  expect(cacheOnFetch('/')).toBe(false);
  expect(cacheOnFetch('/editor')).toBe(false);
  expect(cacheOnFetch('/photoreal')).toBe(false);
  expect(cacheOnFetch('/photoreal/')).toBe(false);
  expect(cacheOnFetch('/photoreal-x')).toBe(false);
  expect(cacheOnFetch('/photoreal-x/bubbles.webp')).toBe(false);
  expect(cacheOnFetch('/other/photoreal/bubbles.webp')).toBe(false);
});

test('cacheOnFetch ignores a query string or fragment', () => {
  expect(cacheOnFetch('/photoreal/bubbles.webp?v=2')).toBe(true);
  expect(cacheOnFetch('/_next/static/chunks/photoreal.abc.js?x=1#y')).toBe(true);
  // The query does not make another file a photoreal one.
  expect(cacheOnFetch('/editor?next=/photoreal/bubbles.webp')).toBe(false);
});

/** A page request for `path` to the worker; which cache entries it writes and what it answers. */
async function fetched(
  path: string,
  options: { cached?: boolean; status?: number; type?: string; range?: boolean } = {},
) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
    location: { origin: 'https://game.example' },
  };
  const puts: string[] = [];
  const network: string[] = [];
  const real = globalThis as { caches?: unknown; fetch?: unknown };
  const before = { caches: real.caches, fetch: real.fetch };
  real.caches = {
    match: async (key: string) => (options.cached ? new Response(`cached ${key}`) : undefined),
    open: async () => ({ put: async (key: string) => void puts.push(key) }),
  };
  real.fetch = async (request: { url: string }) => {
    network.push(new URL(request.url).pathname);
    const response = new Response('network', { status: options.status ?? 200 });
    Object.defineProperty(response, 'type', { value: options.type ?? 'basic' });
    return response;
  };
  try {
    new Function('self', 'VERSION', 'PRECACHE', 'CACHE_ON_FETCH', worker)(
      scope,
      'test',
      ['/'],
      new RegExp(CACHE_ON_FETCH_PATTERN),
    );
    let answered: Promise<Response> | null = null;
    const waiting: Promise<unknown>[] = [];
    listeners.fetch!({
      request: {
        method: 'GET',
        url: `https://game.example${path}`,
        mode: 'cors',
        headers: new Headers(options.range ? { Range: 'bytes=0-9' } : {}),
      },
      respondWith: (promise: Promise<Response>) => (answered = promise),
      waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
    });
    const body = answered ? await (answered as Promise<Response>).then((r) => r.text()) : null;
    await Promise.all(waiting);
    return { body, puts, network };
  } finally {
    real.caches = before.caches;
    real.fetch = before.fetch;
  }
}

test('the worker keeps a photoreal file the first time the page asks, and answers from it after', async () => {
  const first = await fetched('/photoreal/bubbles.webp');
  expect(first).toEqual({
    body: 'network',
    puts: ['/photoreal/bubbles.webp'],
    network: ['/photoreal/bubbles.webp'],
  });
  const chunk = await fetched('/_next/static/chunks/photoreal.abc.js');
  expect(chunk.puts).toEqual(['/_next/static/chunks/photoreal.abc.js']);
  // Stored: no network, nothing written again.
  const again = await fetched('/photoreal/bubbles.webp', { cached: true });
  expect(again).toEqual({ body: 'cached /photoreal/bubbles.webp', puts: [], network: [] });
});

test('a photoreal chunk of an older build is answered from its cache, also offline', async () => {
  const listeners: Record<string, (event: unknown) => void> = {};
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
    location: { origin: 'https://game.example' },
  };
  // Two cache versions; the chunk is only in the old one.
  const versions: Record<string, Record<string, string>> = {
    'soaptank-old': { '/_next/static/chunks/photoreal.abc.js': 'old chunk' },
    'soaptank-test': {},
  };
  const asked: (string | undefined)[] = [];
  const real = globalThis as { caches?: unknown; fetch?: unknown };
  const before = { caches: real.caches, fetch: real.fetch };
  real.caches = {
    match: async (key: string, options: { cacheName?: string } = {}) => {
      asked.push(options.cacheName);
      const names = options.cacheName ? [options.cacheName] : Object.keys(versions);
      for (const name of names) {
        const body = versions[name]?.[key];
        if (body) return new Response(body);
      }
      return undefined;
    },
    open: async () => ({ put: async () => undefined }),
  };
  // Offline.
  real.fetch = async () => {
    throw new TypeError('offline');
  };
  const ask = async (path: string) => {
    let answered: Promise<Response> | null = null;
    listeners.fetch!({
      request: {
        method: 'GET',
        url: `https://game.example${path}`,
        mode: 'cors',
        headers: new Headers(),
      },
      respondWith: (promise: Promise<Response>) => (answered = promise),
      waitUntil: () => undefined,
    });
    return (answered as Promise<Response> | null)!.then((r) => r.text());
  };
  try {
    new Function('self', 'VERSION', 'PRECACHE', 'CACHE_ON_FETCH', worker)(
      scope,
      'test',
      ['/'],
      new RegExp(CACHE_ON_FETCH_PATTERN),
    );
    expect(await ask('/_next/static/chunks/photoreal.abc.js')).toBe('old chunk');
    expect(asked).toEqual([undefined]);
    // A file under /photoreal/ is only looked for in this build's cache.
    versions['soaptank-old']!['/photoreal/bubbles.webp'] = 'old atlas';
    await expect(ask('/photoreal/bubbles.webp')).rejects.toThrow('offline');
    expect(asked.at(-1)).toBe('soaptank-test');
  } finally {
    real.caches = before.caches;
    real.fetch = before.fetch;
  }
});

test('the worker keeps only whole, successful answers from this origin', async () => {
  expect((await fetched('/photoreal/a.webp', { status: 404 })).puts).toEqual([]);
  expect((await fetched('/photoreal/a.webp', { status: 206 })).puts).toEqual([]);
  expect((await fetched('/photoreal/a.webp', { type: 'opaque' })).puts).toEqual([]);
  expect((await fetched('/photoreal/a.webp', { range: true })).puts).toEqual([]);
});

test('the worker keeps nothing else the page asks for', async () => {
  const other = await fetched('/_next/static/chunks/main-d314a040f2059b01.js');
  expect(other.puts).toEqual([]);
  expect((await fetched('/photoreal-x')).puts).toEqual([]);
  expect((await fetched('/api/thing')).puts).toEqual([]);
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

test('in a real build no file that holds the photoreal code is in the install', async () => {
  const files = realBuild();
  if (!files) return;
  // A message that only the photoreal module has (a string stays through the minifier). The flag
  // `__soaptankPhotoreal` is not used: the Pixi renderer in the normal game names it too.
  const holdsPhotoreal = (path: string) =>
    readFileSync(
      join(process.env.PRECACHE_BUILD_DIR!, path.replace('/_next/', '')),
      'utf8',
    ).includes('photoreal: film shader failed, using sprites');
  const photoreal = files.filter((path) => path.endsWith('.js') && holdsPhotoreal(path));
  expect(photoreal.length).toBeGreaterThan(0);
  const stored = await installedFiles(precacheList(['/'], files));
  expect(photoreal.filter((path) => stored.includes(path))).toEqual([]);
});
