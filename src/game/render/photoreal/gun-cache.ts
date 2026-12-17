// The live guns' cache (docs/photoreal-test-spec.md, package 9): one entry per weapon part ID, made
// only for weapons in play (a tank in view, or in the current field) or about to come, and freed
// when not wanted for a while, so a long run does not grow (iOS Safari reloads a page that uses too
// much memory). It counts the graphics memory its entries hold. It knows nothing of Pixi: what an
// entry is, and how it is made and freed, come from the caller, so a test can use plain objects.

/** The weapon parts that have a gun model so far (the proof: 2001, 2011, 2024). */
export const GUN_PROOF_IDS: readonly number[] = [2001, 2011, 2024];

/** Where the proof's files are served (`public/photoreal/gun-proof/`, only with the switch). */
export const GUN_PROOF_BASE = '/photoreal/gun-proof/';

/**
 * How far each model's housing reaches from its pivot, in units (`bodyRadiusOf` of its glb). The
 * sprite path has no mesh to measure, so it scales up inside the bubble by this, the same as live.
 */
export const GUN_PROOF_BODY: Readonly<Record<number, number>> = {
  2001: 0.601,
  2011: 0.827,
  2024: 0.661,
};

export function hasGunModel(partType: number): boolean {
  return GUN_PROOF_IDS.includes(partType);
}

/** One model of the table: its file (default `<id>.glb` in the base folder) and its housing reach. */
export interface GunModelEntry {
  file?: string;
  body: number;
}

/** The table of the gun models: where the files are and which weapon parts have one. */
export interface GunManifest {
  base: string;
  models: Record<string, GunModelEntry>;
}

/** Where the table of the full export is served, when it is there (`public/photoreal/`). */
export const GUN_MANIFEST_URL = '/photoreal/gun-models.json';

/**
 * The models the renderer knows: the three of the proof until the export's table
 * (`gun-models.json`) is fetched, then that table. Nothing is hard-coded per weapon outside it.
 */
export class GunModels {
  private manifest: GunManifest = {
    base: GUN_PROOF_BASE,
    models: Object.fromEntries(
      GUN_PROOF_IDS.map((id) => [String(id), { body: GUN_PROOF_BODY[id] ?? 0.7 }]),
    ),
  };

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

  /** The sprite pictures' base address (the proof's baked pictures), by the same base folder. */
  spriteBase(): string {
    return this.manifest.base;
  }
}

/** Reads a table's text, or null when it is not one. */
export function parseGunManifest(value: unknown): GunManifest | null {
  const v = value as Partial<GunManifest> | null;
  if (!v || typeof v.base !== 'string' || !v.models || typeof v.models !== 'object') return null;
  const models: Record<string, GunModelEntry> = {};
  for (const [id, entry] of Object.entries(v.models)) {
    if (!entry || typeof entry.body !== 'number') continue;
    models[id] =
      entry.file === undefined
        ? { body: entry.body }
        : { body: entry.body, file: String(entry.file) };
  }
  return { base: v.base, models };
}

/** What the cache needs of an entry. */
export interface CachedGun {
  /** The graphics memory the entry holds, in bytes. */
  readonly bytes: number;
  /** Frees its GPU buffers and textures. */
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
  failedAt?: number;
}

export interface GunCacheOptions {
  freeAfterMs?: number;
  retryAfterMs?: number;
  /** Which part IDs have a model; others are never loaded (they keep the gold ring). */
  has?: (partType: number) => boolean;
}

export class GunCache<T extends CachedGun> {
  private readonly entries = new Map<number, Entry<T>>();
  private readonly freeAfter: number;
  private readonly retryAfter: number;
  private readonly has: (partType: number) => boolean;
  private destroyed = false;

  constructor(
    private readonly load: (partType: number) => Promise<T>,
    options: GunCacheOptions = {},
  ) {
    this.freeAfter = options.freeAfterMs ?? FREE_AFTER_MS;
    this.retryAfter = options.retryAfterMs ?? RETRY_AFTER_MS;
    this.has = options.has ?? hasGunModel;
  }

  /**
   * Marks the weapon as wanted at `now` (ms) and returns its entry when it is loaded; starts the
   * load when it is not there yet. Null while loading, when the load failed, and for a weapon
   * without a model: the caller then keeps the gold ring.
   */
  want(partType: number, now: number): T | null {
    if (this.destroyed || !this.has(partType)) return null;
    let entry = this.entries.get(partType);
    if (entry?.state === 'failed' && now - (entry.failedAt ?? 0) >= this.retryAfter) {
      this.entries.delete(partType);
      entry = undefined;
    }
    if (!entry) {
      entry = { state: 'loading', wanted: now };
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
        },
        (error: unknown) => {
          if (this.entries.get(partType) !== made) return;
          made.state = 'failed';
          made.failedAt = now;
          console.warn(`photoreal: gun ${partType} not loaded, keeping the ring`, error);
        },
      );
    }
    entry.wanted = now;
    return entry.state === 'ready' ? (entry.value ?? null) : null;
  }

  state(partType: number): GunState {
    return this.entries.get(partType)?.state ?? 'none';
  }

  /** Frees the entries not wanted for `FREE_AFTER_MS` before `now`; returns how many. */
  sweep(now: number): number {
    let freed = 0;
    for (const [id, entry] of this.entries) {
      if (now - entry.wanted < this.freeAfter) continue;
      this.entries.delete(id);
      // A load still running frees its result when it arrives (see `want`).
      entry.value?.destroy();
      if (entry.value) freed++;
    }
    return freed;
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
