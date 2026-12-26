// The live guns' cache (docs/photoreal-test-spec.md, package 9): one entry per weapon part ID, made
// only for weapons in play (a tank in view, or in the current field) or about to come, and freed
// when not wanted for a while, so a long run does not grow (iOS Safari reloads a page that uses too
// much memory). It counts the graphics memory its entries hold. It knows nothing of Pixi: what an
// entry is, and how it is made and freed, come from the caller, so a test can use plain objects.

/**
 * One model of the table (`public/photoreal/gun-models.json`): its file (default `<id>.glb` in the
 * base folder), how far its housing reaches from its pivot in units (the sprite path has no mesh to
 * measure, so it fits inside the bubble by this), a scale for the whole model, and
 * its accent: `side` takes the side's colour, `#rrggbb` is a fixed colour.
 */
export interface GunModelEntry {
  file?: string;
  body: number;
  scale?: number;
  tint?: string;
}

/** The table of the gun models: where the files are and which weapon parts have one. */
export interface GunManifest {
  base: string;
  models: Record<string, GunModelEntry>;
}

/** The table of the models, a file of `public/photoreal/` (read through the file loader). */
export const GUN_MANIFEST_FILE = 'gun-models.json';

/**
 * The models the renderer knows, from the table once it is fetched; until then no weapon has one.
 * Nothing is hard-coded per weapon.
 */
export class GunModels {
  private manifest: GunManifest = { base: '', models: {} };

  set(manifest: GunManifest) {
    this.manifest = manifest;
  }

  has(partType: number): boolean {
    return String(partType) in this.manifest.models;
  }

  body(partType: number): number {
    return this.manifest.models[String(partType)]?.body ?? 0.7;
  }

  /** The glb's address. */
  url(partType: number): string {
    return this.manifest.base + (this.manifest.models[String(partType)]?.file ?? `${partType}.glb`);
  }

  /** The scale of the whole model (1 when the table gives none). */
  scale(partType: number): number {
    return this.manifest.models[String(partType)]?.scale ?? 1;
  }

  /**
   * The accent's fixed colour as a packed 0xRRGGBB plus one (what the shader reads), or 0 for the
   * side's colour.
   */
  accent(partType: number): number {
    const tint = this.manifest.models[String(partType)]?.tint;
    return tint && /^#[0-9a-f]{6}$/i.test(tint) ? parseInt(tint.slice(1), 16) + 1 : 0;
  }
}

/** Reads a table's text, or null when it is not one. */
export function parseGunManifest(value: unknown): GunManifest | null {
  const v = value as Partial<GunManifest> | null;
  if (!v || typeof v.base !== 'string' || !v.models || typeof v.models !== 'object') return null;
  const models: Record<string, GunModelEntry> = {};
  for (const [id, entry] of Object.entries(v.models)) {
    if (!entry || typeof entry.body !== 'number') continue;
    models[id] = {
      body: entry.body,
      ...(entry.file === undefined ? {} : { file: String(entry.file) }),
      ...(typeof entry.scale === 'number' ? { scale: entry.scale } : {}),
      ...(typeof entry.tint === 'string' ? { tint: entry.tint } : {}),
    };
  }
  return { base: v.base, models };
}

/** What the cache needs of an entry. */
export interface CachedGun {
  /** The graphics memory the entry holds, in bytes. */
  readonly bytes: number;
  /** The decoded pictures it keeps in the page's memory besides, in bytes. */
  readonly cpuBytes?: number;
  /** Frees its GPU buffers and textures, and its decoded pictures. */
  destroy(): void;
}

export type GunState = 'none' | 'loading' | 'ready' | 'failed';

/** A gun not wanted for this long (ms) is freed. */
export const FREE_AFTER_MS = 20000;
/** A gun whose load failed is not tried again for this long (ms). */
export const RETRY_AFTER_MS = 30000;

interface Entry<T> {
  state: 'loading' | 'ready' | 'failed';
  value?: T;
  wanted: number;
  /** The order of the last `want`, for the budget's least recently used. */
  used: number;
  failedAt?: number;
}

export interface GunCacheOptions {
  freeAfterMs?: number;
  retryAfterMs?: number;
  /** Which part IDs have a model; others are never loaded. */
  has?: (partType: number) => boolean;
  /**
   * With a budget (the picture maker): the entries nobody holds are kept up to this many bytes,
   * least recently wanted freed first, at once when a hold ends or a load arrives.
   */
  budgetBytes?: number;
  /** Told of each entry that has loaded and is kept. */
  onLoad?: (partType: number) => void;
}

export class GunCache<T extends CachedGun> {
  private readonly entries = new Map<number, Entry<T>>();
  private readonly freeAfter: number;
  private readonly retryAfter: number;
  private readonly has: (partType: number) => boolean;
  private destroyed = false;
  private readonly budget: number;
  /** The weapons each picture needs, by its holder: never freed while held. */
  private readonly holds = new Map<number, ReadonlySet<number>>();
  private uses = 0;
  private readonly onLoad?: (partType: number) => void;

  constructor(
    private readonly load: (partType: number) => Promise<T>,
    options: GunCacheOptions = {},
  ) {
    this.onLoad = options.onLoad;
    this.freeAfter = options.freeAfterMs ?? FREE_AFTER_MS;
    this.retryAfter = options.retryAfterMs ?? RETRY_AFTER_MS;
    this.has = options.has ?? (() => true);
    this.budget = options.budgetBytes ?? Infinity;
  }

  /** `holder` needs these weapons (and no others) from now on. */
  hold(holder: number, partTypes: Iterable<number>) {
    this.holds.set(holder, new Set(partTypes));
    this.trim();
  }

  /** `holder` needs nothing any more. */
  release(holder: number) {
    if (this.holds.delete(holder)) this.trim();
  }

  private held(partType: number): boolean {
    for (const types of this.holds.values()) if (types.has(partType)) return true;
    return false;
  }

  /** Frees the loaded entries nobody holds that are past the budget, least recently wanted first. */
  private trim() {
    if (this.budget === Infinity) return;
    const spare = [...this.entries]
      .filter(([id, entry]) => entry.value && !this.held(id))
      .sort((a, b) => b[1].used - a[1].used);
    let total = 0;
    for (const [id, entry] of spare) {
      total += entry.value!.bytes + (entry.value!.cpuBytes ?? 0);
      if (total <= this.budget) continue;
      this.entries.delete(id);
      entry.value!.destroy();
    }
  }

  /**
   * Marks the weapon as wanted at `now` (ms) and returns its entry when it is loaded; starts the
   * load when it is not there yet. Null while loading, when the load failed, and for a weapon
   * without a model: the caller then draws no gun.
   */
  want(partType: number, now: number): T | null {
    if (this.destroyed || !this.has(partType)) return null;
    let entry = this.entries.get(partType);
    if (entry?.state === 'failed' && now - (entry.failedAt ?? 0) >= this.retryAfter) {
      this.entries.delete(partType);
      entry = undefined;
    }
    if (!entry) {
      entry = { state: 'loading', wanted: now, used: 0 };
      this.entries.set(partType, entry);
      const made = entry;
      let promise: Promise<T>;
      try {
        promise = this.load(partType);
      } catch (error) {
        promise = Promise.reject(error);
      }
      promise.then(
        (value) => {
          if (this.destroyed || this.entries.get(partType) !== made) {
            // Freed (or the cache was) while it loaded.
            value.destroy();
            return;
          }
          made.state = 'ready';
          made.value = value;
          this.trim();
          // (Unless the budget let it go at once.)
          if (this.entries.get(partType) === made) this.onLoad?.(partType);
        },
        (error: unknown) => {
          if (this.entries.get(partType) !== made) return;
          made.state = 'failed';
          made.failedAt = now;
          console.warn(`photoreal: gun ${partType} not loaded, its bubble shows alone`, error);
        },
      );
    }
    entry.wanted = now;
    entry.used = ++this.uses;
    return entry.state === 'ready' ? (entry.value ?? null) : null;
  }

  /**
   * Forgets a failed load so the next `want` tries again at once, not after `RETRY_AFTER_MS`.
   * True when there was one.
   */
  retry(partType: number): boolean {
    if (this.entries.get(partType)?.state !== 'failed') return false;
    this.entries.delete(partType);
    return true;
  }

  /** The loaded entry, without marking it wanted (null while loading, failed or not there). */
  peek(partType: number): T | null {
    const entry = this.entries.get(partType);
    return entry?.state === 'ready' ? (entry.value ?? null) : null;
  }

  state(partType: number): GunState {
    return this.entries.get(partType)?.state ?? 'none';
  }

  /** Frees the entries not wanted for `FREE_AFTER_MS` before `now`; returns how many. */
  sweep(now: number): number {
    let freed = 0;
    for (const [id, entry] of this.entries) {
      if (now - entry.wanted < this.freeAfter || this.held(id)) continue;
      this.entries.delete(id);
      // A load still running frees its result when it arrives (see `want`).
      entry.value?.destroy();
      if (entry.value) freed++;
    }
    return freed;
  }

  /** True while a load is running. */
  get loading(): boolean {
    for (const entry of this.entries.values()) if (entry.state === 'loading') return true;
    return false;
  }

  /** The graphics memory of the loaded entries, in bytes. */
  get bytes(): number {
    let total = 0;
    for (const entry of this.entries.values()) total += entry.value?.bytes ?? 0;
    return total;
  }

  /** Calls `visit` for each loaded entry. */
  each(visit: (value: T, partType: number) => void) {
    for (const [id, entry] of this.entries) if (entry.value) visit(entry.value, id);
  }

  /** The loaded entries. */
  get loaded(): number {
    let n = 0;
    for (const entry of this.entries.values()) if (entry.value) n++;
    return n;
  }

  destroy() {
    this.destroyed = true;
    for (const entry of this.entries.values()) entry.value?.destroy();
    this.entries.clear();
  }
}
