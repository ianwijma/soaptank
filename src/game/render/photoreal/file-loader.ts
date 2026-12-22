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
 * - A file counts only when its size is the listed one. A cut-off file is thrown away.
 * - Loading has no end: a failed download is tried again after 1, 2, 4, 8, 16 s and then every 30 s,
 *   at once when the browser reports `online`, and a download that gets no bytes for 20 s is dropped
 *   and tried again. Slow is not broken.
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
};

interface Job {
  promise: Promise<Blob>;
  resolve(blob: Blob): void;
  queued: boolean;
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
  private failed = 0;
  private readonly wakers = new Set<() => void>();
  private readonly listeners = new Set<(progress: PhotorealProgress) => void>();
  private cache: Promise<Cache | null> | null = null;
  /** The files that are in the shared cache (after a hit or a store). */
  private readonly stored = new Set<string>();
  private starting: Promise<void> | null = null;
  private totalBytes = 0;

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
    return {
      loadedBytes: loaded,
      totalBytes: this.totalBytes,
      filesDone: this.memory.size,
      fileCount: this.entries.size,
      failedAttempts: this.failed,
      online: this.env.isOnline(),
      done: this.memory.size === this.entries.size,
    };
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
      await this.tidy();
    })());
  }

  private want(path: string, urgent: boolean): Promise<Blob> {
    const entry = this.entries.get(path);
    if (!entry) return Promise.reject(new Error(`photoreal: ${path} is not in the file list`));
    let job = this.jobs.get(path);
    if (!job) {
      let resolve!: (blob: Blob) => void;
      const promise = new Promise<Blob>((done) => (resolve = done));
      job = { promise, resolve, queued: true };
      this.jobs.set(path, job);
      if (urgent) this.queue.unshift(path);
      else this.queue.push(path);
    } else if (urgent && job.queued) {
      // Asked for now: ahead of the files that only wait their turn.
      this.queue.splice(this.queue.indexOf(path), 1);
      this.queue.unshift(path);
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

  private async run(entry: PhotorealFileEntry) {
    const blob = await this.load(entry);
    this.partial.delete(entry.path);
    this.memory.set(entry.path, blob);
    this.doneBytes += entry.size;
    this.failed = 0;
    const job = this.jobs.get(entry.path)!;
    this.jobs.delete(entry.path);
    job.resolve(blob);
    this.changed();
  }

  private async load(entry: PhotorealFileEntry): Promise<Blob> {
    const stored = await this.fromCache(entry);
    if (stored) return stored;
    for (let attempt = 0; ; attempt++) {
      try {
        const blob = await this.download(entry);
        await this.keep(entry, blob);
        return blob;
      } catch {
        this.partial.delete(entry.path);
        this.failed++;
        this.changed();
        await this.wait(photorealRetryDelay(attempt));
      }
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
      // Unreadable: loaded again.
    }
    return null;
  }

  /** Stores a file for the next start. A full disk or no storage is not a failure. */
  private async keep(entry: PhotorealFileEntry, blob: Blob) {
    const cache = await this.openCache();
    if (!cache) return;
    try {
      await cache.put(
        photorealAddress(entry),
        new Response(blob, { headers: { 'Content-Type': blob.type } }),
      );
      this.stored.add(entry.path);
    } catch {
      // Over the quota: it stays in memory.
    }
  }

  /** Removes the entries of files that are no longer in the list, once the whole set is stored. */
  private async tidy() {
    if (this.stored.size !== this.entries.size) return;
    const cache = await this.openCache();
    if (!cache) return;
    try {
      const current = new Set([...this.entries.values()].map(photorealAddress));
      for (const request of await cache.keys()) {
        const { pathname, search } = new URL(request.url, 'http://photoreal.invalid');
        if (!current.has(pathname + search)) await cache.delete(request);
      }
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
    const key = `${progress.loadedBytes}/${progress.filesDone}/${progress.failedAttempts}`;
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
