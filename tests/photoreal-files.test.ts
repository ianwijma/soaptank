import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  PHOTOREAL_FILE_LIST,
  PHOTOREAL_PARALLEL,
  PHOTOREAL_RETRY_LAST_MS,
  PHOTOREAL_RETRY_MS,
  PHOTOREAL_STALL_MS,
  PHOTOREAL_STORE_WAIT_MS,
  PhotorealFiles,
  isQuotaError,
  photorealAddress,
  photorealHash,
  photorealPathOf,
  photorealRetryDelay,
  type PhotorealBuildRecord,
  type PhotorealEnv,
  type PhotorealFileEntry,
} from '../src/game/services/photoreal-files';
import {
  PHOTOREAL_DIR,
  PHOTOREAL_LIST,
  photorealFileList,
  photorealFileListText,
} from '../tools/photoreal-files';

// The loader of the photoreal files and their list (step 1 of "photoreal is the only look").

const MB = 1024 * 1024;

test('the list of the files is up to date: run `bun run photoreal:files` when this fails', () => {
  const made = photorealFileList(PHOTOREAL_DIR);
  expect(JSON.parse(readFileSync(PHOTOREAL_LIST, 'utf8'))).toEqual(made);
  expect(readFileSync(PHOTOREAL_LIST, 'utf8')).toBe(photorealFileListText(made));
  // What the game bundles is that list.
  expect(PHOTOREAL_FILE_LIST).toEqual(made.files);
});

test('the list holds every file once, sorted, with a size and a hash, within 20 MB', () => {
  const paths = PHOTOREAL_FILE_LIST.map((file) => file.path);
  expect(new Set(paths).size).toBe(paths.length);
  expect(paths).toEqual([...paths].sort());
  expect(paths).toContain('guns/2001.glb');
  expect(paths).toContain('reef-pieces.json');
  for (const file of PHOTOREAL_FILE_LIST) {
    expect(file.size).toBeGreaterThan(0);
    expect(file.hash).toMatch(/^[0-9a-f]{16}$/);
  }
  expect(PHOTOREAL_FILE_LIST.reduce((sum, file) => sum + file.size, 0)).toBeLessThanOrEqual(
    20 * MB,
  );
});

test('an address holds the hash; a path is read back from an address', () => {
  const entry = { path: 'guns/2001.glb', size: 1, hash: 'abc' };
  expect(photorealAddress(entry)).toBe('/photoreal/guns/2001.glb?v=abc');
  expect(photorealPathOf('/photoreal/guns/2001.glb')).toBe('guns/2001.glb');
  expect(photorealPathOf('https://game.example/photoreal/bubbles.webp?v=1')).toBe('bubbles.webp');
  expect(() => photorealPathOf('/other/bubbles.webp')).toThrow();
});

test('the retries wait 1, 2, 4, 8, 16 s and then 30 s each time', () => {
  expect([0, 1, 2, 3, 4, 5, 6, 50].map(photorealRetryDelay)).toEqual([
    1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
  ]);
  expect(PHOTOREAL_RETRY_MS).toEqual([1000, 2000, 4000, 8000, 16000]);
  expect(PHOTOREAL_RETRY_LAST_MS).toBe(30000);
});

// ---- the loader, with stand-ins for the browser ----

const encoder = new TextEncoder();
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

/** The first 16 hex digits of the SHA-256 of a text: the hash the list holds. */
const hashOf = (body: string) => createHash('sha256').update(body).digest('hex').slice(0, 16);

const entry = (path: string, body: string): PhotorealFileEntry => ({
  path,
  size: body.length,
  hash: hashOf(body),
});
const bodies: Record<string, string> = {
  'a.webp': 'aaaaaa',
  'b.json': '{"b":1}',
  'guns/1.glb': 'gggg',
};
const list = Object.entries(bodies).map(([path, body]) => entry(path, body));

/** Timers the test fires by hand. */
function fakeTimers() {
  let next = 1;
  const pending = new Map<number, { run: () => void; ms: number }>();
  const set: number[] = [];
  return {
    pending,
    /** Every delay asked for, in order. */
    set,
    setTimeout: (run: () => void, ms: number) => {
      set.push(ms);
      pending.set(next, { run, ms });
      return next++;
    },
    clearTimeout: (handle: unknown) => void pending.delete(handle as number),
    /** Fires the oldest pending timer with this delay. */
    fire(ms: number) {
      const found = [...pending].find(([, timer]) => timer.ms === ms);
      if (!found) throw new Error(`no timer of ${ms} ms`);
      pending.delete(found[0]);
      found[1].run();
    },
  };
}

/** A Cache in memory: the body of each address. */
const quotaError = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');

function fakeCache(
  options: { putFails?: boolean; capacity?: number; error?: () => Error; slow?: boolean } = {},
) {
  // A real cache answers later than it reads its entries: stores that ask together see the same state.
  const later = () =>
    options.slow ? new Promise<void>((resolve) => setTimeout(resolve, 0)) : undefined;
  const entries = new Map<string, Blob>();
  /** Entries whose body fails to read. */
  const broken = new Set<string>();
  const keyOf = (request: string | { url: string }) => {
    const { pathname, search } = new URL(
      typeof request === 'string' ? request : request.url,
      'https://game.example',
    );
    return pathname + search;
  };
  const cache = {
    match: async (request: string | { url: string }) => {
      const key = keyOf(request);
      const blob = entries.get(key);
      await later();
      if (!blob) return undefined;
      const response = new Response(blob);
      // An entry whose body cannot be read (a damaged disk).
      if (broken.has(key))
        response.blob = async () => {
          throw new Error('the entry is damaged');
        };
      return response;
    },
    put: async (address: string, response: Response) => {
      if (options.putFails) throw options.error?.() ?? quotaError();
      const blob = await response.blob();
      // A disk with room for `capacity` bytes in all.
      if (options.capacity !== undefined) {
        const others = [...entries].filter(([key]) => key !== address);
        const used = others.reduce((sum, [, other]) => sum + other.size, 0);
        if (used + blob.size > options.capacity) throw options.error?.() ?? quotaError();
      }
      entries.set(address, blob);
    },
    delete: async (request: string | { url: string }) => {
      await later();
      const { pathname, search } = new URL(
        typeof request === 'string' ? request : request.url,
        'https://game.example',
      );
      broken.delete(pathname + search);
      return entries.delete(pathname + search);
    },
    keys: async () => {
      const found = [...entries.keys()].map((address) => ({
        url: `https://game.example${address}`,
      }));
      await later();
      return found;
    },
  };
  return { entries, broken, cache: cache as unknown as Cache };
}

interface Setup {
  cache?: Cache | null | 'throws';
  /** The builds the workers wrote records for, oldest first (default: none). */
  records?: PhotorealBuildRecord[];
  /** `crypto.subtle` is missing: no hash can be made. */
  noHash?: boolean;
  /** Runs before a removal gets its turn (a new build writes its list); null: there are no locks. */
  beforeRemoval?: (() => void) | null;
  /** Bodies the network serves instead of `bodies`. */
  served?: Record<string, string>;
  /** The network: the response to a request; the default answers with the listed body. */
  respond?: (address: string, signal: AbortSignal, count: number) => Response | Promise<Response>;
  online?: boolean;
}

function loaderWith(setup: Setup = {}, files = list) {
  const timers = fakeTimers();
  const requests: string[] = [];
  const onlineListeners = new Set<() => void>();
  const env: PhotorealEnv = {
    fetch: async (address, init) => {
      requests.push(address);
      if (setup.respond) return setup.respond(address, init.signal, requests.length);
      const path = address.slice('/photoreal/'.length).split('?')[0]!;
      return new Response(setup.served?.[path] ?? bodies[path]);
    },
    hash: async (blob) => (setup.noHash ? null : photorealHash(blob)),
    buildRecords: async () => [...(setup.records ?? [])],
    whileNoListChanges: async (remove) => {
      if (setup.beforeRemoval === null) return;
      setup.beforeRemoval?.();
      await remove();
    },
    openCache: async () => {
      if (setup.cache === 'throws') throw new Error('SecurityError');
      return setup.cache ?? null;
    },
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    isOnline: () => setup.online ?? true,
    onOnline: (listener) => {
      onlineListeners.add(listener);
      return () => void onlineListeners.delete(listener);
    },
  };
  return {
    files: new PhotorealFiles(files, env),
    timers,
    requests,
    comeOnline: () => onlineListeners.forEach((listener) => listener()),
  };
}

const text = async (blob: Promise<Blob>) => (await blob).text();

test('the order of the sources: memory, then Cache Storage, then the network', async () => {
  const { entries, cache } = fakeCache();
  // In the cache already: no request for it.
  entries.set(photorealAddress(list[0]!), new Blob([bodies['a.webp']!]));
  const loader = loaderWith({ cache });
  expect(await text(loader.files.get('a.webp'))).toBe('aaaaaa');
  expect(loader.requests).toEqual([]);
  // Not in the cache: the network, at the address with the hash; then kept in the cache.
  expect(await text(loader.files.get('b.json'))).toBe('{"b":1}');
  expect(loader.requests).toEqual([photorealAddress(list[1]!)]);
  expect(await entries.get(photorealAddress(list[1]!))!.text()).toBe('{"b":1}');
  // Memory: no second request, and no second look at the cache.
  entries.delete(photorealAddress(list[1]!));
  expect(await text(loader.files.get('b.json'))).toBe('{"b":1}');
  expect(loader.requests).toHaveLength(1);
  expect(loader.files.has('b.json')).toBe(true);
  expect(loader.files.has('guns/1.glb')).toBe(false);
});

test('a second start makes no request: everything comes from the cache', async () => {
  const { cache } = fakeCache();
  const first = loaderWith({ cache });
  await first.files.start();
  expect(first.requests).toHaveLength(list.length);
  const second = loaderWith({ cache });
  await second.files.start();
  expect(second.requests).toEqual([]);
  expect(second.files.progress.done).toBe(true);
  expect(second.files.progress.loadedBytes).toBe(second.files.progress.totalBytes);
});

/** The list of a newer build: b.json changed (its new body is served by `NEWER_BODIES`). */
const NEWER_BODIES = { 'b.json': '{"b":22}' };
const changed = list.map((file) =>
  file.path === 'b.json' ? entry('b.json', NEWER_BODIES['b.json']) : file,
);

test('a new build fetches only the files whose hash changed', async () => {
  const { cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  const next = loaderWith({ cache, served: NEWER_BODIES }, changed);
  await next.files.start();
  expect(next.requests).toEqual([photorealAddress(changed[1]!)]);
});

test('the old files leave the cache once the new set is complete', async () => {
  const { entries, cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  await loaderWith({ cache, served: NEWER_BODIES }, changed).files.start();
  expect([...entries.keys()].sort()).toEqual(changed.map(photorealAddress).sort());
});

test('the old files stay while a new file could not be stored and nothing makes room', async () => {
  const { entries, cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  // The disk is full now and stays full: the new file is in memory only.
  const full = fakeCache({ putFails: true });
  for (const [key, blob] of entries) full.entries.set(key, blob);
  const records = [recordOf('soaptank-old', list)];
  const next = loaderWith({ cache: full.cache, records, served: NEWER_BODIES }, changed);
  await next.files.start();
  expect(next.files.progress.done).toBe(true);
  // An old build lists the old file: it is not touched for a file that cannot be stored anyway.
  expect(full.entries.has(photorealAddress(list[1]!))).toBe(true);
});

// ---- the six fixes of the review of the loader ----

/** The record a build's worker writes: the addresses of its files. */
const recordOf = (name: string, files: PhotorealFileEntry[]): PhotorealBuildRecord => ({
  name,
  urls: files.map(photorealAddress),
});

test('a tidy keeps the files that a waiting or installing newer build lists, and drops them when it is gone', async () => {
  const { entries, cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  const stray = '/photoreal/stray.webp?v=1';
  entries.set(stray, new Blob(['s']));
  // An older tab runs the old list. A newer build (b.json changed) waits: its file is in the cache.
  const newerFile = photorealAddress(changed[1]!);
  entries.set(newerFile, new Blob([NEWER_BODIES['b.json']]));
  const records = [recordOf('soaptank-old', list), recordOf('soaptank-newer', changed)];
  await loaderWith({ cache, records }, list).files.start();
  expect(entries.has(newerFile)).toBe(true);
  expect(entries.has(stray)).toBe(false);
  // The newer build installs: its list is not written yet, so nothing goes.
  entries.set(stray, new Blob(['s']));
  await loaderWith(
    { cache, records: [recordOf('soaptank-old', list), { name: 'x', urls: null }] },
    list,
  ).files.start();
  expect(entries.has(stray)).toBe(true);
  expect(entries.has(newerFile)).toBe(true);
  // The newer build is gone: its file goes in the end.
  await loaderWith({ cache, records: [recordOf('soaptank-old', list)] }, list).files.start();
  expect(entries.has(newerFile)).toBe(false);
  expect(entries.has(stray)).toBe(false);
});

test('files are removed only under the lock, by the lists as they are then', async () => {
  const newerFile = photorealAddress(changed[1]!);
  const removes = async (full: boolean, beforeRemoval: ((records: any[]) => void) | null) => {
    const { entries, cache } = fakeCache(full ? { capacity: 18 } : {});
    const records = [recordOf('soaptank-old', list)];
    // Everything but guns/1.glb is stored (17 of 18 bytes), and a file that no build lists yet.
    entries.set(photorealAddress(list[0]!), new Blob([bodies['a.webp']!]));
    entries.set(newerFile, new Blob([NEWER_BODIES['b.json']]));
    const wait = beforeRemoval && (() => beforeRemoval(records));
    await loaderWith({ cache, records, beforeRemoval: wait }).files.start();
    return !entries.has(newerFile);
  };
  for (const full of [false, true]) {
    expect(await removes(full, () => {})).toBe(true);
    // A new build wrote its list while this removal waited for its turn.
    expect(await removes(full, (records) => records.push(recordOf('newer', changed)))).toBe(false);
    // A browser without locks: nothing is removed.
    expect(await removes(full, null)).toBe(false);
  }
});

test('a failing download gives its slot back during the wait: six failing files do not block the others', async () => {
  const many = Array.from({ length: 8 }, (_, i) => entry(`f${i}.webp`, `x${i}`));
  const failing = new Set(many.slice(0, PHOTOREAL_PARALLEL).map((file) => file.path));
  const loader = loaderWith(
    {
      respond: (address) => {
        const path = address.slice('/photoreal/'.length).split('?')[0]!;
        if (failing.has(path)) throw new TypeError('offline');
        return new Response(`x${path.slice(1, 2)}`);
      },
    },
    many,
  );
  const started = loader.files.start();
  await flush();
  // The six that fail wait for their retry; the two others were loaded in the meantime.
  expect(loader.files.has('f6.webp')).toBe(true);
  expect(loader.files.has('f7.webp')).toBe(true);
  // A file asked for now is not held up either (here: one that is waiting for its retry is asked).
  const urgent = loader.files.get('f0.webp');
  failing.clear();
  for (let i = 0; i < PHOTOREAL_PARALLEL; i++) loader.timers.fire(1000);
  await started;
  expect((await urgent).size).toBe(2);
});

test('a cache entry that cannot be read is removed and the file comes from the network', async () => {
  const { entries, broken, cache } = fakeCache();
  const address = photorealAddress(list[0]!);
  entries.set(address, new Blob([bodies['a.webp']!]));
  broken.add(address);
  let asked = 0;
  const loader = loaderWith(
    {
      cache,
      // The first request fails: the broken entry must be gone by then, not wait for a later store.
      respond: () => {
        if (++asked === 1) throw new TypeError('offline');
        return new Response(bodies['a.webp']);
      },
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  expect(loader.requests).toEqual([address]);
  expect(entries.has(address)).toBe(false);
  loader.timers.fire(1000);
  expect(await text(got)).toBe('aaaaaa');
  // Not the broken entry any more: the network's copy was stored in its place.
  expect(broken.has(address)).toBe(false);
  expect(await entries.get(address)!.text()).toBe('aaaaaa');
});

test('a download of the right size but another content is thrown away and fetched again', async () => {
  let asked = 0;
  const { entries, cache } = fakeCache();
  const loader = loaderWith(
    {
      cache,
      // `bbbbbb` is as long as `aaaaaa`: only the hash tells them apart.
      respond: () => new Response(++asked === 1 ? 'bbbbbb' : 'aaaaaa'),
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  expect(loader.files.progress.failedAttempts).toBe(1);
  // The wrong file was not stored.
  expect(entries.size).toBe(0);
  loader.timers.fire(1000);
  expect(await text(got)).toBe('aaaaaa');
  expect(await entries.get(photorealAddress(list[0]!))!.text()).toBe('aaaaaa');
});

test('where no hash can be made (no secure context) the size alone decides', async () => {
  const loader = loaderWith({ noHash: true, respond: () => new Response('bbbbbb') }, [list[0]!]);
  expect(await text(loader.files.get('a.webp'))).toBe('bbbbbb');
});

test('the real hash is the first 16 hex digits of the SHA-256', async () => {
  expect(await photorealHash(new Blob(['aaaaaa']))).toBe(hashOf('aaaaaa'));
});

test('a new file that does not fit makes room: what no build lists goes first, then only as much of an older build as needed', async () => {
  const first = fakeCache();
  await loaderWith({ cache: first.cache }).files.start();
  // The disk holds the three old files and 5 bytes more; the new b.json (8 bytes) does not fit.
  const total = [...first.entries.values()].reduce((sum, blob) => sum + blob.size, 0);
  const small = fakeCache({ capacity: total + 5 });
  for (const [key, blob] of first.entries) small.entries.set(key, blob);
  const stray = '/photoreal/stray.webp?v=1';
  small.entries.set(stray, new Blob(['s']));
  const oldB = photorealAddress(list[1]!);
  const records = [recordOf('soaptank-old', list), recordOf('soaptank-new', changed)];
  const next = loaderWith({ cache: small.cache, records, served: NEWER_BODIES }, changed);
  await next.files.start();
  expect(next.files.progress.done).toBe(true);
  // Stored, so the next start needs no download for it.
  expect(small.entries.has(photorealAddress(changed[1]!))).toBe(true);
  // The stray file went first; the old b.json (older build only) went because it was needed.
  expect(small.entries.has(stray)).toBe(false);
  expect(small.entries.has(oldB)).toBe(false);
  // The files the old build shares with the new one are untouched.
  expect(small.entries.has(photorealAddress(list[0]!))).toBe(true);
  expect(small.entries.has(photorealAddress(list[2]!))).toBe(true);
});

test('making room never touches the files of this build or of a newer one', async () => {
  const first = fakeCache();
  await loaderWith({ cache: first.cache }).files.start();
  const total = [...first.entries.values()].reduce((sum, blob) => sum + blob.size, 0);
  const small = fakeCache({ capacity: total });
  for (const [key, blob] of first.entries) small.entries.set(key, blob);
  // The disk is exactly full. The old b.json is listed by this (old) build, which is the newest.
  const records = [recordOf('soaptank-old', list)];
  // Another file (a.webp, changed) cannot be stored: nothing of this build is removed for it.
  const bigger = list.map((file) => (file.path === 'a.webp' ? entry('a.webp', 'aaaaaaaa') : file));
  const next = loaderWith(
    { cache: small.cache, records, served: { 'a.webp': 'aaaaaaaa' } },
    bigger,
  );
  await next.files.start();
  expect(next.files.progress.done).toBe(true);
  expect(small.entries.has(photorealAddress(list[1]!))).toBe(true);
  expect(small.entries.has(photorealAddress(list[2]!))).toBe(true);
});

test('making room never touches the files of a newer build that waits', async () => {
  const first = fakeCache();
  await loaderWith({ cache: first.cache }).files.start();
  const total = [...first.entries.values()].reduce((sum, blob) => sum + blob.size, 0);
  // The disk is full. This (middle) build needs a bigger a.webp. Its old b.json is listed by an
  // older build only; the newer build that waits lists b.json as it is now and a bigger a.webp.
  const small = fakeCache({ capacity: total + 8 });
  for (const [key, blob] of first.entries) small.entries.set(key, blob);
  const middle = list.map((file) => (file.path === 'a.webp' ? entry('a.webp', 'mmmmmm') : file));
  const newer = list.map((file) => (file.path === 'a.webp' ? entry('a.webp', 'nnnnnnnn') : file));
  // The newer build's files are in the cache already (so the disk holds more than `total`).
  const newerA = photorealAddress(newer[0]!);
  small.entries.set(newerA, new Blob(['nnnnnnnn']));
  const oldA = photorealAddress(list[0]!);
  const records = [
    recordOf('soaptank-old', list),
    recordOf('soaptank-middle', middle),
    recordOf('soaptank-newer', newer),
  ];
  const loader = loaderWith(
    { cache: small.cache, records, served: { 'a.webp': 'mmmmmm' } },
    middle,
  );
  await loader.files.start();
  expect(loader.files.progress.done).toBe(true);
  // The older build's a.webp went for room; the newer build's file stayed, and so did the shared ones.
  expect(small.entries.has(oldA)).toBe(false);
  expect(small.entries.has(newerA)).toBe(true);
  expect(small.entries.has(photorealAddress(list[1]!))).toBe(true);
  expect(small.entries.has(photorealAddress(list[2]!))).toBe(true);
});

/** Six files that a new build changes: same sizes, so each store needs one old file gone. */
const sixOld = Array.from({ length: 6 }, (_, i) => entry(`f${i}.webp`, `old${i}`));
const sixNew = Array.from({ length: 6 }, (_, i) => entry(`f${i}.webp`, `new${i}`));
const sixServed = Object.fromEntries(sixNew.map((_, i) => [`f${i}.webp`, `new${i}`]));

async function fullDiskWith(options: { error?: () => Error } = {}) {
  const first = fakeCache();
  await loaderWith(
    {
      cache: first.cache,
      served: Object.fromEntries(sixOld.map((_, i) => [`f${i}.webp`, `old${i}`])),
    },
    sixOld,
  ).files.start();
  const total = [...first.entries.values()].reduce((sum, blob) => sum + blob.size, 0);
  const disk = fakeCache({ capacity: total, slow: true, ...options });
  for (const [key, blob] of first.entries) disk.entries.set(key, blob);
  return disk;
}

test('a full disk and six changed files: every one is stored, each makes its own room', async () => {
  const disk = await fullDiskWith();
  const records = [recordOf('soaptank-old', sixOld), recordOf('soaptank-new', sixNew)];
  // All six downloads end at the same moment, so their stores meet.
  const waiting: (() => void)[] = [];
  const loader = loaderWith(
    {
      cache: disk.cache,
      records,
      respond: (address) =>
        new Promise<Response>((resolve) => {
          const path = address.slice('/photoreal/'.length).split('?')[0]!;
          waiting.push(() => resolve(new Response(sixServed[path])));
          if (waiting.length === sixNew.length) waiting.forEach((release) => release());
        }),
    },
    sixNew,
  );
  await loader.files.start();
  expect(loader.files.progress.done).toBe(true);
  // All six are stored, so the next start needs no download; the old ones are gone.
  expect([...disk.entries.keys()].sort()).toEqual(sixNew.map(photorealAddress).sort());
  const next = loaderWith({ cache: disk.cache, records, served: sixServed }, sixNew);
  await next.files.start();
  expect(next.requests).toEqual([]);
});

test('a store that fails for another reason than a full disk removes nothing', async () => {
  const disk = await fullDiskWith({ error: () => new TypeError('Internal error') });
  const records = [recordOf('soaptank-old', sixOld), recordOf('soaptank-new', sixNew)];
  const loader = loaderWith({ cache: disk.cache, records, served: sixServed }, sixNew);
  await loader.files.start();
  // The files are in memory and the old ones still stored: nothing was deleted for nothing.
  expect(loader.files.progress.done).toBe(true);
  expect([...disk.entries.keys()].sort()).toEqual(sixOld.map(photorealAddress).sort());
});

test('the quota errors of the browsers are told from other faults', () => {
  const named = (name: string, message = '') => Object.assign(new Error(message), { name });
  expect(isQuotaError(new DOMException('full', 'QuotaExceededError'))).toBe(true);
  expect(isQuotaError(Object.assign(new Error('full'), { code: 22 }))).toBe(true);
  expect(isQuotaError(named('NS_ERROR_DOM_QUOTA_REACHED'))).toBe(true);
  expect(isQuotaError(named('NS_ERROR_FILE_NO_DEVICE_SPACE'))).toBe(true);
  // WebKit: a write that fails on a full disk.
  expect(isQuotaError(new TypeError('Failed to write: disk full'))).toBe(true);
  expect(isQuotaError(new TypeError('Internal error'))).toBe(false);
  expect(isQuotaError(new DOMException('closed', 'InvalidStateError'))).toBe(false);
  expect(isQuotaError('QuotaExceededError')).toBe(false);
  expect(isQuotaError(null)).toBe(false);
});

test('when making room did not help, no more files of older builds go for the next ones', async () => {
  const first = fakeCache();
  await loaderWith({ cache: first.cache }).files.start();
  // The disk refuses everything (full of other data). Two files changed; each of the old ones is
  // at least as big as a new one, so one old file is enough room for either.
  const full = fakeCache({ putFails: true });
  for (const [key, blob] of first.entries) full.entries.set(key, blob);
  const twice = list.map((file) =>
    file.path === 'a.webp'
      ? entry('a.webp', 'cccccc')
      : file.path === 'b.json'
        ? entry('b.json', 'ddddd')
        : file,
  );
  const records = [recordOf('soaptank-old', list), recordOf('soaptank-new', twice)];
  const loader = loaderWith(
    { cache: full.cache, records, served: { 'a.webp': 'cccccc', 'b.json': 'ddddd' } },
    twice,
  );
  await loader.files.start();
  expect(loader.files.progress.done).toBe(true);
  // One old file went (the first store); the second store did not delete another for nothing.
  const left = [list[0]!, list[1]!].filter((file) => full.entries.has(photorealAddress(file)));
  expect(left).toHaveLength(1);
});

test('the progress never shows less than before, also when a download fails and starts again', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: (_address, signal) => {
        if (++asked > 1) return new Response('aaaaaa');
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode('aaaa'));
              signal.addEventListener('abort', () =>
                controller.error(new DOMException('aborted', 'AbortError')),
              );
            },
          }),
        );
      },
    },
    [list[0]!],
  );
  const seen: number[] = [];
  loader.files.subscribe((progress) => seen.push(progress.loadedBytes));
  const got = loader.files.get('a.webp');
  await flush();
  expect(loader.files.progress.loadedBytes).toBe(4);
  loader.timers.fire(PHOTOREAL_STALL_MS);
  await flush();
  // The failed download's bytes are gone, the bar is not.
  expect(loader.files.progress).toMatchObject({ loadedBytes: 4, failedAttempts: 1 });
  loader.timers.fire(1000);
  await text(got);
  expect(loader.files.progress.loadedBytes).toBe(6);
  expect(seen.every((bytes, i) => i === 0 || bytes >= seen[i - 1]!)).toBe(true);
});

test('progress counts bytes as they arrive, against the sizes in the list', async () => {
  let push!: (text: string) => void, end!: () => void;
  const loader = loaderWith(
    {
      respond: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              push = (chunk) => controller.enqueue(encoder.encode(chunk));
              end = () => controller.close();
            },
          }),
        ),
    },
    [list[0]!],
  );
  const seen: number[] = [];
  loader.files.subscribe((progress) => seen.push(progress.loadedBytes));
  expect(loader.files.progress).toMatchObject({
    loadedBytes: 0,
    totalBytes: 6,
    filesDone: 0,
    fileCount: 1,
    done: false,
  });
  const done = loader.files.get('a.webp');
  await flush();
  push('aa');
  await flush();
  expect(loader.files.progress.loadedBytes).toBe(2);
  push('aaaa');
  await flush();
  expect(loader.files.progress.loadedBytes).toBe(6);
  end();
  expect(await text(done)).toBe('aaaaaa');
  expect(loader.files.progress).toMatchObject({ loadedBytes: 6, filesDone: 1, done: true });
  // The first 0 is the look at the storage ending (nothing stored); then the bytes, then the file.
  expect(seen).toEqual([0, 2, 6, 6]);
});

test('a cut-off file is thrown away and fetched again', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: () => new Response(++asked === 1 ? 'aaa' : 'aaaaaa'),
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  // The 3 bytes that came stay on the bar (it never shows less), but the file is not in.
  expect(loader.files.progress).toMatchObject({ loadedBytes: 3, filesDone: 0, failedAttempts: 1 });
  loader.timers.fire(1000);
  expect(await text(got)).toBe('aaaaaa');
  expect(asked).toBe(2);
  expect(loader.files.progress.failedAttempts).toBe(0);
});

test('a cut-off file in the cache is removed and loaded again', async () => {
  const { entries, cache } = fakeCache();
  entries.set(photorealAddress(list[0]!), new Blob(['aaa']));
  const loader = loaderWith({ cache }, [list[0]!]);
  expect(await text(loader.files.get('a.webp'))).toBe('aaaaaa');
  expect(loader.requests).toHaveLength(1);
  expect(await entries.get(photorealAddress(list[0]!))!.text()).toBe('aaaaaa');
});

test('a failed download is tried again after 1, 2, 4, 8, 16 s and then every 30 s, without end', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: () => {
        if (++asked <= 8) throw new TypeError('offline');
        return new Response('aaaaaa');
      },
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  for (const wait of [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]) {
    await flush();
    loader.timers.fire(wait);
  }
  expect(await text(got)).toBe('aaaaaa');
  expect(asked).toBe(9);
  expect(loader.timers.set.filter((ms) => ms !== PHOTOREAL_STALL_MS)).toEqual([
    1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
  ]);
});

test('an answer that is not 200 is a failure that is tried again', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: () => (++asked === 1 ? new Response('no', { status: 503 }) : new Response('aaaaaa')),
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  loader.timers.fire(1000);
  expect(await text(got)).toBe('aaaaaa');
});

test('the connection coming back ends the wait at once', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: () => {
        if (++asked === 1) throw new TypeError('offline');
        return new Response('aaaaaa');
      },
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  expect(asked).toBe(1);
  // No timer fired: the browser says `online`.
  loader.comeOnline();
  expect(await text(got)).toBe('aaaaaa');
  expect(asked).toBe(2);
  expect(loader.timers.pending.size).toBe(0);
});

test('a download that gets no bytes for 20 s is dropped and tried again', async () => {
  let asked = 0;
  const loader = loaderWith(
    {
      respond: (_address, signal) => {
        if (++asked > 1) return new Response('aaaaaa');
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode('aa'));
              signal.addEventListener('abort', () =>
                controller.error(new DOMException('aborted', 'AbortError')),
              );
            },
          }),
        );
      },
    },
    [list[0]!],
  );
  const got = loader.files.get('a.webp');
  await flush();
  expect(loader.files.progress.loadedBytes).toBe(2);
  loader.timers.fire(PHOTOREAL_STALL_MS);
  await flush();
  // The dropped request's bytes are not counted any more, but the bar does not go back.
  expect(loader.files.progress).toMatchObject({ loadedBytes: 2, failedAttempts: 1 });
  loader.timers.fire(1000);
  expect(await text(got)).toBe('aaaaaa');
});

test('six downloads at a time, and a file asked for now goes before those that wait', async () => {
  const many = Array.from({ length: 10 }, (_, i) => entry(`f${i}.webp`, 'x'));
  let inFlight = 0,
    most = 0;
  const releases: (() => void)[] = [];
  const order: string[] = [];
  const loader = loaderWith(
    {
      respond: (address) =>
        new Promise<Response>((resolve) => {
          order.push(address.slice('/photoreal/'.length).split('?')[0]!);
          most = Math.max(most, ++inFlight);
          releases.push(() => {
            inFlight--;
            resolve(new Response('x'));
          });
        }),
    },
    many,
  );
  const started = loader.files.start();
  await flush();
  expect(most).toBe(PHOTOREAL_PARALLEL);
  expect(order).toHaveLength(PHOTOREAL_PARALLEL);
  // f9 is wanted by the game: it is next, before f6 to f8.
  void loader.files.get('f9.webp');
  releases.shift()!();
  await flush();
  expect(order[PHOTOREAL_PARALLEL]).toBe('f9.webp');
  while (releases.length) {
    releases.shift()!();
    await flush();
  }
  await started;
  expect(most).toBe(PHOTOREAL_PARALLEL);
  expect(loader.files.progress.done).toBe(true);
});

test('a file that is not in the list is an error, not a wait', async () => {
  const loader = loaderWith();
  await expect(loader.files.get('nothing.webp')).rejects.toThrow('not in the file list');
});

test('with a full disk, no Cache Storage or a private window, the files stay in memory', async () => {
  for (const cache of [fakeCache({ putFails: true }).cache, null, 'throws'] as const) {
    const loader = loaderWith({ cache });
    await loader.files.start();
    expect(loader.files.progress).toMatchObject({ done: true, failedAttempts: 0 });
    expect(await text(loader.files.get('guns/1.glb'))).toBe('gggg');
    expect(loader.timers.pending.size).toBe(0);
  }
});

test('the bytes of a file in memory do not depend on the network again', async () => {
  const loader = loaderWith();
  await loader.files.start();
  const requests = loader.requests.length;
  for (let i = 0; i < 3; i++) await loader.files.get('b.json');
  expect(loader.requests).toHaveLength(requests);
});

test('the progress says when the browser reports no connection', () => {
  expect(loaderWith({ online: false }).files.progress.online).toBe(false);
  expect(loaderWith().files.progress.online).toBe(true);
});

test('failed rounds: one blip that fails six parallel downloads is one round, not six', async () => {
  const many = Array.from({ length: 6 }, (_, i) => entry(`f${i}.webp`, `x${i}`));
  let blip = true;
  const loader = loaderWith(
    {
      respond: (address) => {
        if (blip) throw new TypeError('offline');
        return new Response(`x${address.slice('/photoreal/f'.length, '/photoreal/f'.length + 1)}`);
      },
    },
    many,
  );
  const started = loader.files.start();
  await flush();
  expect(loader.files.progress).toMatchObject({ failedAttempts: 6, failedRounds: 1 });
  blip = false;
  for (let i = 0; i < many.length; i++) loader.timers.fire(1000);
  await started;
  // Everything came in: nothing is failing any more.
  expect(loader.files.progress).toMatchObject({ failedAttempts: 0, failedRounds: 0, done: true });
});

test('the failing files are named for the report: up to the limit, and not once they are in', async () => {
  const many = Array.from({ length: 6 }, (_, i) => entry(`f${i}.webp`, `x${i}`));
  let blip = true;
  const loader = loaderWith(
    {
      respond: (address) => {
        if (blip) throw new TypeError('offline');
        return new Response(`x${address.slice('/photoreal/f'.length, '/photoreal/f'.length + 1)}`);
      },
    },
    many,
  );
  expect(loader.files.failingFiles()).toEqual([]);
  const started = loader.files.start();
  await flush();
  const failing = loader.files.failingFiles();
  expect(failing).toHaveLength(5);
  expect(failing.every((path) => many.some((file) => file.path === path))).toBe(true);
  expect(loader.files.failingFiles(2)).toHaveLength(2);
  blip = false;
  for (let i = 0; i < many.length; i++) loader.timers.fire(1000);
  await started;
  expect(loader.files.failingFiles()).toEqual([]);
});

test('the files are kept in memory until one is stored in the cache', async () => {
  const none = loaderWith();
  await none.files.start();
  expect(none.files.storage).toBe('memory');
  const { cache } = fakeCache();
  const stored = loaderWith({ cache });
  await stored.files.start();
  expect(stored.files.storage).toBe('cache');
});

test('failed rounds count the tries of the file that fails most, also while others come in', async () => {
  let broken = true;
  const loader = loaderWith(
    {
      respond: (address) => {
        if (broken && address.includes('b.json')) throw new TypeError('offline');
        const path = address.slice('/photoreal/'.length).split('?')[0]!;
        return new Response(bodies[path]);
      },
    },
    list,
  );
  void loader.files.start();
  await flush();
  // The other two files are in; b.json failed once.
  expect(loader.files.progress).toMatchObject({ filesDone: 2, failedRounds: 1 });
  for (const [round, wait] of [
    [2, 1000],
    [3, 2000],
  ] as const) {
    loader.timers.fire(wait);
    await flush();
    expect(loader.files.progress.failedRounds).toBe(round);
  }
  broken = false;
  loader.timers.fire(4000);
  await flush();
  expect(loader.files.progress).toMatchObject({ failedRounds: 0, done: true });
});

test('failed rounds go when files load again, also for the files that have not been tried since', async () => {
  const many = Array.from({ length: 8 }, (_, i) => entry(`f${i}.webp`, `x${i}`));
  let offline = true;
  const loader = loaderWith(
    {
      respond: (address) => {
        if (offline) throw new TypeError('offline');
        return new Response(`x${address.slice('/photoreal/f'.length, '/photoreal/f'.length + 1)}`);
      },
    },
    many,
  );
  void loader.files.start();
  await flush();
  // Three rounds of every file failing.
  for (const wait of [1000, 2000]) {
    for (let i = 0; i < many.length; i++) loader.timers.fire(wait);
    await flush();
  }
  expect(loader.files.progress.failedRounds).toBe(3);
  // Back online: one file comes in, and the 7 others (still at 3 rounds, not tried since) are no
  // reason for the warning any more.
  offline = false;
  loader.timers.fire(4000);
  await flush();
  expect(loader.files.progress).toMatchObject({ filesDone: 1, failedRounds: 0 });
  // A file that truly keeps failing shows it again after real rounds.
  offline = true;
  for (const wait of [4000, 4000, 8000]) {
    loader.timers.fire(wait);
    await flush();
  }
  expect(loader.files.progress.failedRounds).toBeGreaterThanOrEqual(2);
});

test('looked: false until every file that is not in was looked for in the storage', async () => {
  const { entries, cache } = fakeCache();
  for (const file of list) entries.set(photorealAddress(file), new Blob([bodies[file.path]!]));
  const loader = loaderWith({ cache, online: false });
  // Nothing has been looked at before the start.
  expect(loader.files.progress.looked).toBe(false);
  const events: { looked: boolean; done: boolean }[] = [];
  loader.files.subscribe((progress) => events.push(progress));
  await loader.files.start();
  // Everything was stored: it is in without a request, offline or not. A file that is found is not
  // "looked at and missing", so "no connection" is never known on the way.
  expect(loader.requests).toEqual([]);
  expect(events.filter((event) => event.looked && !event.done)).toEqual([]);
  expect(loader.files.progress).toMatchObject({ looked: true, done: true });
});

test('looked: files that are not stored are known after one look, so "no connection" can show', async () => {
  const loader = loaderWith({
    online: false,
    respond: () => {
      throw new TypeError('offline');
    },
  });
  void loader.files.start();
  await flush();
  expect(loader.files.progress).toMatchObject({ looked: true, done: false, online: false });
});

test('a Cache Storage that never answers a write does not hold Play back for ever', async () => {
  const { cache } = fakeCache();
  // Every write hangs: the file is in memory, but its store never ends.
  (cache as unknown as { put: () => Promise<void> }).put = () => new Promise<void>(() => {});
  const loader = loaderWith({ cache });
  let started = false;
  void loader.files.start().then(() => (started = true));
  await flush();
  // Every file is in memory, and the start waits for the storage, but only so long.
  expect(loader.files.progress.done).toBe(true);
  expect(started).toBe(false);
  loader.timers.fire(PHOTOREAL_STORE_WAIT_MS);
  await flush();
  expect(started).toBe(true);
  expect(loader.files.has('a.webp')).toBe(true);
});

test('a storage that answers in time is waited for, and the wait is not left running', async () => {
  const { cache, entries } = fakeCache({ slow: true });
  const loader = loaderWith({ cache });
  await loader.files.start();
  // Every file is stored when the start answers, with no timer fired by hand.
  expect(entries.size).toBe(list.length);
  expect(
    [...loader.timers.pending.values()].filter((timer) => timer.ms === PHOTOREAL_STORE_WAIT_MS),
  ).toEqual([]);
});
