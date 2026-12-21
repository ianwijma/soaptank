import { expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isPhotorealFile, precacheList } from '../src/app/sw.js/precache';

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
    new Function('self', 'VERSION', 'PRECACHE', worker)(scope, 'test', precache);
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
  // The photoreal module sets this flag; the files shared with the normal game (Pixi) do not.
  const holdsPhotoreal = (path: string) =>
    readFileSync(
      join(process.env.PRECACHE_BUILD_DIR!, path.replace('/_next/', '')),
      'utf8',
    ).includes('__soaptankPhotoreal');
  const photoreal = files.filter((path) => path.endsWith('.js') && holdsPhotoreal(path));
  expect(photoreal.length).toBeGreaterThan(0);
  const stored = await installedFiles(precacheList(['/'], files));
  expect(photoreal.filter((path) => stored.includes(path))).toEqual([]);
});
