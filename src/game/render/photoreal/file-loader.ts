import list from './files.json';

/*
 * The loader of the photoreal files (`public/photoreal/`, 119 files, 14.5 MB): the one place that
 * asks for them. It lives in `render/photoreal/` because the renderer may not import the browser
 * services; the rest of the game reaches it as `services/photoreal-files.ts`, which re-exports it.
 * Every user (`assets.ts`, `reef.ts`, `film-atlas.ts`, `gun-live.ts`) gets its file as a `Blob`.
 *
 * - Order per file: memory, then Cache Storage, then the network. The address is
 *   `/photoreal/<file>?v=<hash>`, the hash from the bundled list (`files.json`, made by
 *   `tools/photoreal-files.ts`), so a changed file is a new entry and an unchanged one is kept
 *   across builds. The cache is shared by all builds and is not the worker's own (it must not start
 *   with the worker's `soaptank-`, which the worker deletes).
 * - The files are kept in memory as blobs for the session: a gun, a retry or a repair never depends
 *   on the network or on storage again.
 * - A downloaded file counts only when its size and its content hash are the listed ones, and only
 *   then it is stored: a cut-off file, or an old file of the same size under the new address, is
 *   thrown away. The hash needs `crypto.subtle`, which browsers give secure contexts only (https,
 *   localhost); where it is missing the size alone decides, as before. The check is one SHA-256 over
 *   the file's bytes, done natively: about 14.5 MB in all, a few milliseconds a file, even on a phone.
 * - Loading has no end: a failed download is tried again after 1, 2, 4, 8, 16 s and then every 30 s,
 *   at once when the browser reports `online`, and a download that gets no bytes for 20 s is dropped
 *   and tried again. Slow is not broken. The wait gives the download slot back, so files that wait
 *   (and a file asked for now) are not held up by files that fail.
 * - The progress never goes back: a failed download that is tried again from the start does not
 *   take the bytes it had brought back from the bar.
 * - A cache entry that cannot be read is removed and the file comes from the network.
 * - Old files leave the shared cache only when no build needs them. Every build's worker writes the
 *   addresses of its files into its own cache (`soaptank-<version>`, see `worker.js`); a build that
 *   waits, installs or still has windows open keeps its files. A build whose list is not written yet
 *   makes everything stay. When a new file does not fit, what no build lists goes first, then (only
 *   as much as the file needs) files that only older builds list.
 * - No Cache Storage, a private window or a full disk: the files stay in memory and the next start
 *   downloads them again. Nothing is said.
 */

/** Where the files are served, and the one cache all builds share (never starts with `soaptank-`). */
export const PHOTOREAL_BASE = '/photoreal/';
export const PHOTOREAL_CACHE = 'photoreal-files-1';
/** Downloads at once. */
export const PHOTOREAL_PARALLEL = 6;
/** A download that gets no bytes for this long (ms) is dropped and tried again. */
export const PHOTOREAL_STALL_MS = 20000;
/**
 * Once every file is in memory, `start()` waits at most this long (ms) for the files to be stored
 * and tidied: a Cache Storage that never answers does not hold Play back.
 */
export const PHOTOREAL_STORE_WAIT_MS = 10000;
/** The waits (ms) before the first tries again; after these, `PHOTOREAL_RETRY_LAST_MS` each time. */
export const PHOTOREAL_RETRY_MS = [1000, 2000, 4000, 8000, 16000];
export const PHOTOREAL_RETRY_LAST_MS = 30000;

export interface PhotorealFileEntry {
  path: string;
  size: number;
  hash: string;
}

/** The list of the files this build was made with. */
export const PHOTOREAL_FILE_LIST: readonly PhotorealFileEntry[] = list.files;

/** The address of a file: its path under `/photoreal/` and its hash. */
export const photorealAddress = (entry: PhotorealFileEntry) =>
  `${PHOTOREAL_BASE}${entry.path}?v=${entry.hash}`;

/** The path under `/photoreal/` of an address that points there (a query or the origin is dropped). */
export function photorealPathOf(url: string): string {
  const pathname = new URL(url, 'http://photoreal.invalid').pathname;
  if (!pathname.startsWith(PHOTOREAL_BASE))
    throw new Error(`photoreal: ${url} is not a photoreal file`);
  return decodeURIComponent(pathname.slice(PHOTOREAL_BASE.length));
}

/** The wait before the try after the `attempt`th failure (0 is the first), in ms. */
export const photorealRetryDelay = (attempt: number) =>
  PHOTOREAL_RETRY_MS[attempt] ?? PHOTOREAL_RETRY_LAST_MS;

export interface PhotorealProgress {
  /** Bytes in, counted as they arrive; against `totalBytes`, the sizes in the list. */
  loadedBytes: number;
  totalBytes: number;
  filesDone: number;
  fileCount: number;
  /** Failed downloads since the last file that came in (a stall counts). 0 when all goes well. */
  failedAttempts: number;
  /**
   * Rounds that failed: the most failed tries in a row of any one file that is not in yet. A blip
   * that fails six parallel downloads once is one round, not six (`failedAttempts` counts those).
   * It drops back when those files come in.
   */
  failedRounds: number;
  /**
   * Every file that is not in memory has been looked for in the storage and is not there (a file
   * that was found is about to be in memory). Until then "no connection" is not known: the files may
   * all be stored. False before `start()` (nothing has been looked at).
   */
  looked: boolean;
  /** What the browser says: false means "no connection". */
  online: boolean;
  /** Every file is in memory. */
  done: boolean;
}

/** What the loader needs of the browser; a test brings its own. */
export interface PhotorealEnv {
  fetch(url: string, init: { signal: AbortSignal }): Promise<Response>;
  /** The shared cache, or null where there is no Cache Storage. May throw (a private window). */
  openCache(): Promise<Cache | null>;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  isOnline(): boolean;
  /** Calls `listener` when the browser reports `online`; returns the way to stop. */
  onOnline(listener: () => void): () => void;
  /** The first 16 hex digits of the SHA-256 of the bytes, or null where it cannot be made. */
  hash(blob: Blob): Promise<string | null>;
  /** The builds that store files (their worker caches), oldest first; null without Cache Storage. */
  buildRecords(): Promise<PhotorealBuildRecord[] | null>;
  /**
   * Runs `remove`, which reads the builds' lists and removes stored files by them, while no worker
   * writes its list and nobody else removes: a new build would count on a file that is about to go.
   * Where a browser has no locks it is not run: then nothing is removed.
   */
  whileNoListChanges(remove: () => Promise<void>): Promise<void>;
}

/** What a build's worker wrote about its files; `urls` is null while it is not written yet. */
export interface PhotorealBuildRecord {
  name: string;
  urls: string[] | null;
}

/** The prefix of the worker's own caches, and the entry in each that lists the build's files. */
export const WORKER_CACHE_PREFIX = 'soaptank-';
export const WORKER_FILES_RECORD = '/photoreal-urls';

/**
 * True when a failed `cache.put` says the storage is full. Chromium and WebKit throw a
 * `QuotaExceededError` (code 22); Firefox's own names are `NS_ERROR_DOM_QUOTA_REACHED` and
 * `NS_ERROR_FILE_NO_DEVICE_SPACE`. WebKit's Cache API is believed to report a write that fails on
 * a full disk as a TypeError with a message about it (not checked on a device), so a message about
 * the quota, the disk or the space counts too. Anything else (a closed cache, a bad response) is no reason to remove stored files.
 */
export function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code, message } = error as { name?: unknown; code?: unknown; message?: unknown };
  if (name === 'QuotaExceededError' || code === 22) return true;
  if (typeof name === 'string' && /^NS_ERROR_(DOM_QUOTA_REACHED|FILE_NO_DEVICE_SPACE)$/.test(name))
    return true;
  return (
    typeof message === 'string' && /quota|no space|disk (is )?full|out of space/i.test(message)
  );
}

/** The first 16 hex digits of the SHA-256 of `blob`, or null where `crypto.subtle` is missing. */
export async function photorealHash(blob: Blob): Promise<string | null> {
  const subtle = typeof crypto === 'undefined' ? undefined : crypto.subtle;
  if (!subtle) return null;
  try {
    const digest = new Uint8Array(await subtle.digest('SHA-256', await blob.arrayBuffer()));
    return Array.from(digest.subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

const browserEnv: PhotorealEnv = {
  fetch: (url, init) => fetch(url, init),
  openCache: async () => (typeof caches === 'undefined' ? null : caches.open(PHOTOREAL_CACHE)),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  onOnline: (listener) => {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('online', listener);
    return () => window.removeEventListener('online', listener);
  },
  hash: photorealHash,
  buildRecords: async () => {
    if (typeof caches === 'undefined') return null;
    const names = (await caches.keys()).filter((name) => name.startsWith(WORKER_CACHE_PREFIX));
    return Promise.all(
      names.map(async (name): Promise<PhotorealBuildRecord> => {
        try {
          const record = await caches.match(WORKER_FILES_RECORD, { cacheName: name });
          return { name, urls: record ? ((await record.json()) as string[]) : null };
        } catch {
          return { name, urls: null };
        }
      }),
    );
  },
  // The worker (`src/app/sw.js/worker.js`) takes the same lock, by the name of the shared cache.
  whileNoListChanges: async (remove) => {
    if (typeof navigator !== 'undefined' && navigator.locks)
      await navigator.locks.request(PHOTOREAL_CACHE, remove);
  },
};

interface Job {
  promise: Promise<Blob>;
  resolve(blob: Blob): void;
  /** Waiting in the queue for a slot. */
  queued: boolean;
  /** Asked for by the game: goes before the others whenever it waits for a slot. */
  urgent: boolean;
  /** Failed downloads so far; the wait before the next try comes from it. */
  failures: number;
  /** Failed tries that count for "files keep failing": reset when a try that began later worked. */
  rounds: number;
  /** The number of tries started when it last failed. */
  failedAt: number;
  /** The shared cache was looked at and had no good copy (it is looked at once, not for every try). */
  looked: boolean;
}

/** What may leave the shared cache for room: the entries no build lists, then those of older builds. */
interface Room {
  free: Request[];
  older: Request[];
}

export class PhotorealFiles {
  private readonly entries = new Map<string, PhotorealFileEntry>();
  private readonly memory = new Map<string, Blob>();
  private readonly jobs = new Map<string, Job>();
  private readonly queue: string[] = [];
  private active = 0;
  /** Bytes of the files being downloaded now, by path. */
  private readonly partial = new Map<string, number>();
  private doneBytes = 0;
  /** The most bytes ever shown: the progress never shows less. */
  private peak = 0;
  private failed = 0;
  private readonly wakers = new Set<() => void>();
  private readonly listeners = new Set<(progress: PhotorealProgress) => void>();
  private cache: Promise<Cache | null> | null = null;
  /** The files that are in the shared cache (after a hit or a store). */
  private readonly stored = new Set<string>();
  private starting: Promise<void> | null = null;
  private totalBytes = 0;
  /** The last store in the line (stores go one at a time), and the ones not finished. */
  private storing: Promise<void> = Promise.resolve();
  private readonly stores = new Set<Promise<void>>();
  /** Tries started so far; a failure notes the number it came at. */
  private tries = 0;
  /** Making room did not help once: no more files of older builds go for the rest of the session. */
  private roomUseless = false;

  constructor(
    files: readonly PhotorealFileEntry[] = PHOTOREAL_FILE_LIST,
    private readonly env: PhotorealEnv = browserEnv,
  ) {
    for (const entry of files) {
      this.entries.set(entry.path, entry);
      this.totalBytes += entry.size;
    }
    // A connection that is back ends every wait at once.
    env.onOnline(() => this.wake());
  }

  /** The state of the loading now. */
  get progress(): PhotorealProgress {
    let loaded = this.doneBytes;
    for (const [path, bytes] of this.partial)
      loaded += Math.min(bytes, this.entries.get(path)!.size);
    // A failed download starts again from 0 bytes; the bar stays where it was until it is passed.
    loaded = this.peak = Math.min(Math.max(this.peak, loaded), this.totalBytes);
    let rounds = 0;
    for (const job of this.jobs.values()) rounds = Math.max(rounds, job.rounds);
    let looked = true;
    for (const path of this.entries.keys())
      if (!this.memory.has(path) && !this.jobs.get(path)?.looked) looked = false;
    return {
      loadedBytes: loaded,
      totalBytes: this.totalBytes,
      filesDone: this.memory.size,
      fileCount: this.entries.size,
      failedAttempts: this.failed,
      failedRounds: rounds,
      looked,
      online: this.env.isOnline(),
      done: this.memory.size === this.entries.size,
    };
  }

  /** The paths of up to `limit` files that failed to load and are not in yet (for a report). */
  failingFiles(limit = 5): string[] {
    const paths: string[] = [];
    for (const [path, job] of this.jobs) {
      if (job.failures > 0 && !this.memory.has(path)) paths.push(path);
      if (paths.length >= limit) break;
    }
    return paths;
  }

  /** Where the files are kept: the shared cache once one is in it, else only in memory. */
  get storage(): 'cache' | 'memory' {
    return this.stored.size > 0 ? 'cache' : 'memory';
  }

  /** Calls `listener` whenever the progress changes; returns the way to stop. */
  subscribe(listener: (progress: PhotorealProgress) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** True when the file is in memory now (it can be had without waiting). */
  has(path: string): boolean {
    return this.memory.has(path);
  }

  /**
   * The file, loading it first when it is not in yet (before the files that wait their turn). It
   * only fails for a path that is not in the list; a file that cannot be loaded is tried again and
   * again, and the answer waits for it.
   */
  get(path: string): Promise<Blob> {
    const have = this.memory.get(path);
    if (have) return Promise.resolve(have);
    return this.want(path, true);
  }

  /**
   * Loads every file, six at a time, and answers when all are in memory. The same answer to every
   * call. Old files in the shared cache go once the new set is stored.
   */
  start(): Promise<void> {
    return (this.starting ??= (async () => {
      await Promise.all([...this.entries.keys()].map((path) => this.want(path, false)));
      // Every file is in memory now: Play must not wait for the storage for ever. A Cache Storage
      // that hangs (a write that never answers) is left behind after `PHOTOREAL_STORE_WAIT_MS`; the
      // stores go on in the background, the tidy-up is for the next start.
      await this.within(PHOTOREAL_STORE_WAIT_MS, async () => {
        await Promise.all([...this.stores]);
        await this.tidy();
      });
    })());
  }

  /** Runs `work` and answers when it is done, or after `ms`, whichever is first. Never throws. */
  private within(ms: number, work: () => Promise<void>): Promise<void> {
    return new Promise((resolve) => {
      const timer = this.env.setTimeout(resolve, ms);
      work().then(
        () => {
          this.env.clearTimeout(timer);
          resolve();
        },
        () => {
          this.env.clearTimeout(timer);
          resolve();
        },
      );
    });
  }

  private want(path: string, urgent: boolean): Promise<Blob> {
    const entry = this.entries.get(path);
    if (!entry) return Promise.reject(new Error(`photoreal: ${path} is not in the file list`));
    let job = this.jobs.get(path);
    if (!job) {
      let resolve!: (blob: Blob) => void;
      const promise = new Promise<Blob>((done) => (resolve = done));
      job = {
        promise,
        resolve,
        queued: true,
        urgent,
        failures: 0,
        rounds: 0,
        failedAt: 0,
        looked: false,
      };
      this.jobs.set(path, job);
      if (urgent) this.queue.unshift(path);
      else this.queue.push(path);
    } else if (urgent) {
      job.urgent = true;
      if (job.queued) {
        // Asked for now: ahead of the files that only wait their turn.
        this.queue.splice(this.queue.indexOf(path), 1);
        this.queue.unshift(path);
      }
    }
    this.pump();
    return job.promise;
  }

  private pump() {
    while (this.active < PHOTOREAL_PARALLEL && this.queue.length) {
      const path = this.queue.shift()!;
      this.jobs.get(path)!.queued = false;
      this.active++;
      void this.run(this.entries.get(path)!).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  /** One try at a file, in a slot. A failed try frees the slot and queues the next one after its wait. */
  private async run(entry: PhotorealFileEntry) {
    const job = this.jobs.get(entry.path)!;
    const blob = await this.load(entry, job);
    if (!blob) {
      void this.wait(photorealRetryDelay(job.failures - 1)).then(() => {
        job.queued = true;
        if (job.urgent) this.queue.unshift(entry.path);
        else this.queue.push(entry.path);
        this.pump();
      });
      return;
    }
    this.partial.delete(entry.path);
    this.memory.set(entry.path, blob);
    this.doneBytes += entry.size;
    this.failed = 0;
    this.jobs.delete(entry.path);
    job.resolve(blob);
    this.changed();
  }

  /** The file, or null when this try failed. */
  private async load(entry: PhotorealFileEntry, job: Job): Promise<Blob | null> {
    if (!job.looked) {
      const stored = await this.fromCache(entry);
      // A hit is about to be in memory: only a miss is known to need the network.
      if (stored) return stored;
      job.looked = true;
      // The screen waits for every file's look at the storage before it says "no connection".
      this.changed();
    }
    const tryNo = ++this.tries;
    try {
      const blob = await this.download(entry);
      // The network works: the failures of files that failed before this try began are old news.
      for (const other of this.jobs.values()) if (other.failedAt < tryNo) other.rounds = 0;
      this.store(entry, blob);
      return blob;
    } catch {
      this.partial.delete(entry.path);
      this.failed++;
      job.failures++;
      job.rounds++;
      job.failedAt = this.tries;
      this.changed();
      return null;
    }
  }

  /** One download. Throws when it fails, stalls, or does not come to the listed size. */
  private async download(entry: PhotorealFileEntry): Promise<Blob> {
    const controller = new AbortController();
    let timer: unknown;
    const arm = () => {
      this.env.clearTimeout(timer);
      timer = this.env.setTimeout(() => controller.abort(), PHOTOREAL_STALL_MS);
    };
    arm();
    try {
      const response = await this.env.fetch(photorealAddress(entry), { signal: controller.signal });
      if (!response.ok) throw new Error(`photoreal: ${entry.path} answered ${response.status}`);
      const type = response.headers.get('content-type') ?? '';
      let blob: Blob;
      const reader = response.body?.getReader();
      if (reader) {
        const chunks: BlobPart[] = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value as BlobPart);
          got += value.length;
          arm();
          this.partial.set(entry.path, got);
          this.changed();
        }
        blob = new Blob(chunks, { type });
      } else {
        blob = await response.blob();
      }
      // A cut-off file, or another file than the listed one, is thrown away.
      if (blob.size !== entry.size)
        throw new Error(`photoreal: ${entry.path} is ${blob.size} bytes, not ${entry.size}`);
      // Also an old file of the same size: the content must be the listed one (see the top).
      const hash = await this.env.hash(blob);
      if (hash !== null && hash !== entry.hash)
        throw new Error(`photoreal: ${entry.path} has hash ${hash}, not ${entry.hash}`);
      return blob;
    } finally {
      this.env.clearTimeout(timer);
    }
  }

  private openCache(): Promise<Cache | null> {
    return (this.cache ??= (async () => {
      try {
        return await this.env.openCache();
      } catch {
        // A private window, blocked storage: the files stay in memory.
        return null;
      }
    })());
  }

  private async fromCache(entry: PhotorealFileEntry): Promise<Blob | null> {
    const cache = await this.openCache();
    if (!cache) return null;
    const address = photorealAddress(entry);
    try {
      const response = await cache.match(address);
      if (!response) return null;
      const blob = await response.blob();
      if (blob.size === entry.size) {
        this.stored.add(entry.path);
        return blob;
      }
      await cache.delete(address);
    } catch {
      // Unreadable: the entry goes, so no try meets it again, and the file comes from the network.
      await cache.delete(address).catch(() => false);
    }
    return null;
  }

  /**
   * Which entries of the shared cache may go, by the lists the builds' workers wrote: `free` are
   * listed by no build, `older` only by builds older than this one. Null when that is not known (a
   * build's list is not written yet, no Cache Storage): then nothing may go. This build's own list
   * and every newer build's (one that installs or waits) are never in either.
   */
  private async removable(cache: Cache): Promise<Room | null> {
    let records: PhotorealBuildRecord[] | null;
    try {
      records = (await this.env.buildRecords()) ?? [];
    } catch {
      return null;
    }
    if (records.some((record) => !record.urls)) return null;
    const own = new Set([...this.entries.values()].map(photorealAddress));
    // This build's own record: the first whose list is this build's list. Builds before it are older.
    const ownAt = records.findIndex(
      (record) => record.urls!.length === own.size && record.urls!.every((url) => own.has(url)),
    );
    const needed = new Set(own);
    const older = new Set<string>();
    records.forEach((record, index) => {
      for (const url of record.urls!) (ownAt >= 0 && index < ownAt ? older : needed).add(url);
    });
    const room: Room = { free: [], older: [] };
    for (const request of await cache.keys()) {
      const { pathname, search } = new URL(request.url, 'http://photoreal.invalid');
      const key = pathname + search;
      if (needed.has(key)) continue;
      (older.has(key) ? room.older : room.free).push(request);
    }
    return room;
  }

  /**
   * Stores a file for the next start. A full disk or no storage is not a failure. When the file does
   * not fit, room is made: first what no build lists, then, only as much as this file needs, what
   * only older builds list (their open windows keep what they have in memory).
   */
  private async keep(entry: PhotorealFileEntry, blob: Blob) {
    const cache = await this.openCache();
    if (!cache) return;
    try {
      if (await this.put(cache, entry, blob)) return;
      await this.env.whileNoListChanges(() => this.makeRoomFor(cache, entry, blob));
    } catch {
      // It stays in memory. A fault other than a full disk is no reason to remove what is stored.
    }
  }

  /** Writes a file into the shared cache; false when the disk is full, throws for any other fault. */
  private async put(cache: Cache, entry: PhotorealFileEntry, blob: Blob): Promise<boolean> {
    try {
      await cache.put(
        photorealAddress(entry),
        new Response(blob, { headers: { 'Content-Type': blob.type } }),
      );
    } catch (error) {
      if (isQuotaError(error)) return false;
      throw error;
    }
    this.stored.add(entry.path);
    return true;
  }

  private async makeRoomFor(cache: Cache, entry: PhotorealFileEntry, blob: Blob) {
    const room = (await this.removable(cache)) ?? { free: [], older: [] };
    let freed = 0;
    do {
      const garbage = room.free.shift();
      if (garbage) {
        await cache.delete(garbage);
        continue;
      }
      if (this.roomUseless) return;
      // Enough was freed and it still does not fit: the disk is full of something else. No more of
      // the older builds' files go, for this file or for the ones after it.
      if (freed >= blob.size) {
        this.roomUseless = true;
        return;
      }
      const old = room.older.shift();
      if (!old) return;
      freed += (await (await cache.match(old))?.blob())?.size ?? 0;
      await cache.delete(old);
    } while (!(await this.put(cache, entry, blob)));
  }

  /**
   * Stores a downloaded file, one at a time: two stores that make room together would count the same
   * freed bytes. The download's slot is not held, and `start()` waits for every store.
   */
  private store(entry: PhotorealFileEntry, blob: Blob) {
    const turn = this.storing.then(() => this.keep(entry, blob));
    this.storing = turn;
    this.stores.add(turn);
    void turn.finally(() => this.stores.delete(turn));
  }

  /** Removes the entries that no build lists, once the whole set is stored. */
  private async tidy() {
    if (this.stored.size !== this.entries.size) return;
    const cache = await this.openCache();
    if (!cache) return;
    try {
      await this.env.whileNoListChanges(async () => {
        const room = await this.removable(cache);
        if (room) for (const request of room.free) await cache.delete(request);
      });
    } catch {
      // Old entries stay; the next start tries again.
    }
  }

  /** Waits `ms`, or less when the connection is back. */
  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        this.env.clearTimeout(timer);
        this.wakers.delete(done);
        resolve();
      };
      const timer = this.env.setTimeout(done, ms);
      this.wakers.add(done);
    });
  }

  private wake() {
    for (const wake of [...this.wakers]) wake();
  }

  private last = '';
  private changed() {
    const progress = this.progress;
    // New bytes, a file in, or a failure: told once each.
    const key = `${progress.loadedBytes}/${progress.filesDone}/${progress.failedAttempts}/${progress.failedRounds}/${progress.looked}`;
    if (key === this.last) return;
    this.last = key;
    for (const listener of [...this.listeners]) listener(progress);
  }
}

/** The loader of this page. */
export const photorealFiles = new PhotorealFiles();

/** A file of `public/photoreal/` as a blob (waits for it, see `PhotorealFiles.get`). */
export const photorealBlob = (path: string) => photorealFiles.get(path);

export async function photorealBytes(path: string): Promise<ArrayBuffer> {
  return (await photorealBlob(path)).arrayBuffer();
}

export async function photorealJson<T>(path: string): Promise<T> {
  return JSON.parse(await (await photorealBlob(path)).text()) as T;
}
