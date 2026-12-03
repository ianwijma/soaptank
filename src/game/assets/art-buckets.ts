import {
  ARTWORK_RETRY_MS,
  ARTWORK_SCALE,
  ARTWORK_SETTLE_MS,
  artworkBucket,
  type ArtworkBucketInput,
} from '../render/sharpness';
import type { AssetPack } from './asset-pack';
import { timePacer, type LoadPacer } from './load-steps';
import { releaseRaster, type Raster } from './raster';

/** Background drawing hands the thread back after this much work, so play keeps its frames. */
const BACKGROUND_BUDGET_MS = 6;

/**
 * The pacer of a bucket change, which runs during play. Unlike the load's, it never treats the
 * page as hidden: a hidden page would then never yield, and the drawing would block the main
 * thread in one piece. Its `paint` waits for a frame, so a change in a hidden page, which gets
 * none, goes on when the page shows again.
 */
export function backgroundPacer(): LoadPacer {
  return timePacer(BACKGROUND_BUDGET_MS, undefined, undefined, () => false);
}

/** The pictures one bucket holds: the leaf shapes, which are all the main game draws from. */
export type LeafArt = Map<number, Raster>;

export interface ArtBucketsOptions {
  /** Draws every leaf at a scale into `into`; stops when `stop` says so. */
  build?: (scale: number, into: LeafArt, pacer: LoadPacer, stop: () => boolean) => Promise<unknown>;
  /** Called with a bucket's pictures before the switch to them, to upload them ahead, spread
   * over frames with `pacer.paint`; `stop` says the work is abandoned. */
  prepare?: (rasters: readonly Raster[], pacer: LoadPacer, stop: () => boolean) => Promise<void>;
  /** The views now draw `bucket` (re-point whatever holds a picture). */
  onSwap?: (bucket: number) => void;
  /** These pictures are not going to be drawn (retired, abandoned, disposed): destroy their
   * textures here. Except for the base's, their pixels are released right after this returns. */
  onRelease?: (rasters: readonly Raster[]) => void;
  settleMs?: number;
  pacer?: () => LoadPacer;
  timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
  now?: () => number;
}

/**
 * The main game's artwork at the scale bucket it needs. `view` is the pack the game's views draw
 * from; it starts on the pack's base copy (`ARTWORK_SCALE`, which the editor reads and which is
 * never released). A new bucket draws the leaf pictures again in the background, in time-budgeted
 * steps, and has them uploaded (`prepare`), while `view` keeps the old ones; then `view` switches
 * to all of them at once, so sharp and soft parts are never mixed. Asking for another bucket before it is done abandons the work;
 * asking for the one the game has cancels it. A wanted bucket must stay wanted for `settleMs`
 * before work starts.
 *
 * A bucket whose drawing fails is not tried again until another bucket is asked for or
 * `ARTWORK_RETRY_MS` has passed. Meanwhile the game takes the largest bucket below it that has
 * worked, unless it already draws a larger one.
 */
export class ArtBuckets {
  /** What the game's views read; its leaf pictures follow the active bucket. */
  readonly view: AssetPack;
  /** How long the last finished bucket took to draw, in milliseconds (a measurement for tests). */
  lastBuild: { bucket: number; ms: number } | null = null;
  private active: { bucket: number; leaves: LeafArt };
  private asked = ARTWORK_SCALE;
  private wanted = ARTWORK_SCALE;
  private readonly worked = new Set([ARTWORK_SCALE]);
  /** Buckets that failed since the request last changed, with the time they did. */
  private readonly failed = new Map<number, number>();
  private warned = false;
  private cancel: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private readonly timers: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
  private readonly now: () => number;

  constructor(
    private readonly base: AssetPack,
    private readonly options: ArtBucketsOptions = {},
  ) {
    this.timers = options.timers ?? globalThis;
    this.now = options.now ?? (() => performance.now());
    this.view = base.leafView();
    this.active = { bucket: ARTWORK_SCALE, leaves: base.leaves };
  }

  get bucket() {
    return this.active.bucket;
  }

  /** The pictures kept beyond the base: the active bucket's, or none while the base is active. */
  get extraRasters(): Raster[] {
    return this.active.leaves === this.base.leaves ? [] : [...this.active.leaves.values()];
  }

  /** Decide the bucket the screen needs, with the one the game draws now for the hysteresis, and
   * ask for it. Cheap to call every frame. */
  follow(need: Omit<ArtworkBucketInput, 'current'>) {
    this.request(artworkBucket({ ...need, current: this.active.bucket }));
  }

  /** The bucket the game wants now; cheap to call every frame. */
  request(bucket: number) {
    if (this.disposed) return;
    if (bucket !== this.asked) {
      this.asked = bucket;
      this.failed.clear();
    }
    const target = this.target(bucket);
    if (target === this.wanted) return;
    this.wanted = target;
    this.cancelWork();
    if (target === this.active.bucket) return;
    this.timer = this.timers.setTimeout(
      () => void this.change(target),
      this.options.settleMs ?? ARTWORK_SETTLE_MS,
    );
  }

  dispose() {
    this.disposed = true;
    this.cancelWork();
    this.release(this.extraRasters);
    this.active = { bucket: ARTWORK_SCALE, leaves: this.base.leaves };
    this.view.leaves = this.base.leaves;
  }

  /** What to work towards for a request: itself, or the fallback while it is failing. */
  private target(asked: number): number {
    for (const [bucket, at] of this.failed)
      if (this.now() - at >= ARTWORK_RETRY_MS) this.failed.delete(bucket);
    if (!this.failed.has(asked)) return asked;
    if (this.active.bucket > asked) return this.active.bucket;
    const below = [...this.worked].filter((b) => b < asked && !this.failed.has(b));
    return Math.max(this.active.bucket, ...below);
  }

  private cancelWork() {
    this.timers.clearTimeout(this.timer);
    this.timer = undefined;
    this.cancel?.();
    this.cancel = null;
  }

  private async change(bucket: number) {
    let cancelled = false;
    this.cancel = () => {
      cancelled = true;
    };
    const stop = () => cancelled || this.disposed,
      started = performance.now(),
      leaves: LeafArt = bucket === ARTWORK_SCALE ? this.base.leaves : new Map();
    const abandon = () => {
      // The base's pixels stay; only what may have been uploaded of it goes.
      if (leaves === this.base.leaves) this.options.onRelease?.([...leaves.values()]);
      else this.release([...leaves.values()]);
    };
    try {
      const pacer = (this.options.pacer ?? backgroundPacer)();
      if (leaves !== this.base.leaves) await this.draw(bucket, leaves, pacer, stop);
      if (!stop()) await this.options.prepare?.([...leaves.values()], pacer, stop);
    } catch (error) {
      abandon();
      if (!stop()) this.fail(bucket, error);
      return;
    }
    if (stop()) return abandon();
    this.cancel = null;
    const retired = this.extraRasters;
    this.view.leaves = leaves;
    this.active = { bucket, leaves };
    this.worked.add(bucket);
    this.lastBuild = { bucket, ms: performance.now() - started };
    this.options.onSwap?.(bucket);
    this.release(retired);
  }

  private fail(bucket: number, error: unknown) {
    this.cancel = null;
    this.wanted = this.active.bucket;
    this.failed.set(bucket, this.now());
    if (this.warned) return;
    this.warned = true;
    console.warn(`Artwork could not be drawn at scale ${bucket}.`, error);
  }

  private release(rasters: readonly Raster[]) {
    this.options.onRelease?.(rasters);
    for (const r of rasters) releaseRaster(r);
  }

  private async draw(bucket: number, into: LeafArt, pacer: LoadPacer, stop: () => boolean) {
    if (this.options.build) await this.options.build(bucket, into, pacer, stop);
    else await this.base.drawLeaves(bucket, into, pacer, stop);
  }
}
