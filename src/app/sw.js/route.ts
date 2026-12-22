import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { CACHE_ON_FETCH_PATTERN, precacheList } from './precache';

// Written once, when the game is built: by then the build's files are in `.next/static`.
export const dynamic = 'force-static';

/** The pages of the frame, the terms and privacy pages, and what the manifest and the page head name. */
const PAGES_AND_ICONS = [
  '/',
  '/editor',
  '/library',
  '/arena',
  '/workshop',
  '/terms',
  '/privacy',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/apple-icon.png',
  '/icons/soaptank-192.png',
  '/icons/soaptank-512.png',
  '/icons/soaptank-maskable-512.png',
];

// `next dev` has no build to store. A worker left over from a built game on the same address
// would keep showing that game, so this one removes it.
const REMOVE_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('soaptank-')) await caches.delete(name);
      await self.registration.unregister();
    })(),
  );
});
`;

async function builtFiles() {
  const root = join(process.cwd(), '.next/static');
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .map((path) => `/_next/static/${path.split(sep).join('/')}`)
    .sort();
}

async function script() {
  if (process.env.NODE_ENV !== 'production') return REMOVE_WORKER;
  const precache = precacheList(PAGES_AND_ICONS, await builtFiles());
  const worker = await readFile(join(process.cwd(), 'src/app/sw.js/worker.js'), 'utf8');
  // The files carry the build's own ID in their paths, so every build gets its own version.
  const version = createHash('sha256')
    .update(JSON.stringify(precache) + worker)
    .digest('hex')
    .slice(0, 16);
  return [
    `const VERSION = '${version}';`,
    `const PRECACHE = ${JSON.stringify(precache)};`,
    `const CACHE_ON_FETCH = new RegExp(${JSON.stringify(CACHE_ON_FETCH_PATTERN)});`,
    worker,
  ].join('\n');
}

export async function GET() {
  return new Response(await script(), {
    headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
  });
}
