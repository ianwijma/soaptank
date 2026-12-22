import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  PHOTOREAL_FILE_LIST,
  PHOTOREAL_PARALLEL,
  PHOTOREAL_RETRY_LAST_MS,
  PHOTOREAL_RETRY_MS,
  PHOTOREAL_STALL_MS,
  PhotorealFiles,
  photorealAddress,
  photorealPathOf,
  photorealRetryDelay,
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

const entry = (path: string, body: string): PhotorealFileEntry => ({
  path,
  size: body.length,
  hash: `h-${path}`,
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
function fakeCache(options: { putFails?: boolean } = {}) {
  const entries = new Map<string, Blob>();
  const cache = {
    match: async (address: string) => {
      const blob = entries.get(address);
      return blob ? new Response(blob) : undefined;
    },
    put: async (address: string, response: Response) => {
      if (options.putFails) throw new Error('QuotaExceededError');
      entries.set(address, await response.blob());
    },
    delete: async (request: string | { url: string }) => {
      const { pathname, search } = new URL(
        typeof request === 'string' ? request : request.url,
        'https://game.example',
      );
      return entries.delete(pathname + search);
    },
    keys: async () =>
      [...entries.keys()].map((address) => ({ url: `https://game.example${address}` })),
  };
  return { entries, cache: cache as unknown as Cache };
}

interface Setup {
  cache?: Cache | null | 'throws';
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
      return new Response(bodies[path]);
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

test('a new build fetches only the files whose hash changed', async () => {
  const { cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  const changed = list.map((file) => (file.path === 'b.json' ? { ...file, hash: 'new' } : file));
  const next = loaderWith({ cache }, changed);
  await next.files.start();
  expect(next.requests).toEqual(['/photoreal/b.json?v=new']);
});

test('the old files leave the cache once the new set is complete', async () => {
  const { entries, cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  const changed = list.map((file) => (file.path === 'b.json' ? { ...file, hash: 'new' } : file));
  await loaderWith({ cache }, changed).files.start();
  expect([...entries.keys()].sort()).toEqual(changed.map(photorealAddress).sort());
});

test('the old files stay while a new file could not be stored', async () => {
  const { entries, cache } = fakeCache();
  await loaderWith({ cache }).files.start();
  const changed = list.map((file) => (file.path === 'b.json' ? { ...file, hash: 'new' } : file));
  // The disk is full now: the new file is in memory only.
  const full = fakeCache({ putFails: true });
  for (const [key, blob] of entries) full.entries.set(key, blob);
  const next = loaderWith({ cache: full.cache }, changed);
  await next.files.start();
  expect(next.files.progress.done).toBe(true);
  expect(full.entries.has('/photoreal/b.json?v=h-b.json')).toBe(true);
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
  expect(seen).toEqual([2, 6, 6]);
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
  expect(loader.files.progress).toMatchObject({ loadedBytes: 0, filesDone: 0, failedAttempts: 1 });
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
  // The bytes of the dropped request are not counted any more.
  expect(loader.files.progress).toMatchObject({ loadedBytes: 0, failedAttempts: 1 });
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
