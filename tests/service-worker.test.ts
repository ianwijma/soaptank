import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { PHOTOREAL_CACHE } from '../src/app/sw.js/precache';

const source = readFileSync(`${import.meta.dir}/../src/app/sw.js/worker.js`, 'utf8');

/** The worker with a stand-in for its global scope; counts the requests to take over. */
function loadWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  let takeovers = 0;
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
    skipWaiting: () => takeovers++,
  };
  new Function('self', 'VERSION', 'PRECACHE', 'PHOTOREAL_CACHE', 'PHOTOREAL_FILES', source)(
    scope,
    'test',
    [],
    PHOTOREAL_CACHE,
    [],
  );
  return {
    send: (from: object | null) => listeners.message!({ data: 'skip-waiting', source: from }),
    takeovers: () => takeovers,
  };
}

/** A page request to the worker with `precache`: which stored path answers it (null: none does). */
async function answeredFrom(precache: string[], path: string, mode: string) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
    location: { origin: 'https://game.example' },
  };
  const lookups: string[] = [];
  const realCaches = (globalThis as { caches?: unknown }).caches;
  (globalThis as { caches?: unknown }).caches = {
    match: async (key: string) => {
      lookups.push(key);
      return `stored ${key}`;
    },
  };
  try {
    new Function('self', 'VERSION', 'PRECACHE', 'PHOTOREAL_CACHE', 'PHOTOREAL_FILES', source)(
      scope,
      'test',
      precache,
      PHOTOREAL_CACHE,
      [],
    );
    let answered: Promise<unknown> | null = null;
    listeners.fetch!({
      request: {
        method: 'GET',
        url: `https://game.example${path}`,
        mode,
        headers: new Headers(),
      },
      respondWith: (promise: Promise<unknown>) => (answered = promise),
    });
    return answered ? ((await answered) as string) : null;
  } finally {
    (globalThis as { caches?: unknown }).caches = realCaches;
  }
}

test('a place inside the workshop is answered by the stored workshop page, only when it is a page', async () => {
  const stored = ['/', '/workshop'];
  expect(await answeredFrom(stored, '/workshop', 'navigate')).toBe('stored /workshop');
  expect(await answeredFrom(stored, '/workshop/tank/abc', 'navigate')).toBe('stored /workshop');
  expect(await answeredFrom(stored, '/workshop/user/u1', 'navigate')).toBe('stored /workshop');
  // A file or a call that is no page load is not given the page.
  expect(await answeredFrom(stored, '/workshop/tank/abc', 'cors')).toBeNull();
  // A path that is not the workshop's is not touched.
  expect(await answeredFrom(stored, '/workshopper/x', 'navigate')).toBeNull();
  expect(await answeredFrom(stored, '/library', 'navigate')).toBeNull();
});

test('only a window can ask a waiting worker to take over', () => {
  const worker = loadWorker();
  // Another worker, a dedicated or shared worker, and a message without a sender.
  worker.send({});
  worker.send({ type: 'worker' });
  worker.send({ type: 'sharedworker' });
  worker.send(null);
  expect(worker.takeovers()).toBe(0);
  worker.send({ type: 'window' });
  expect(worker.takeovers()).toBe(1);
});
