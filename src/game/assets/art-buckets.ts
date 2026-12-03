import { ARTWORK_SCALE, ARTWORK_SETTLE_MS } from '../render/sharpness';
import type { AssetPack } from './asset-pack';
import { timePacer, type LoadPacer } from './load-steps';
import { releaseRaster, type Raster } from './raster';

/** Background drawing hands the thread back after this much work, so play keeps its frames. */
const BACKGROUND_BUDGET_MS = 6;

/**
 * The pacer of a bucket change, which runs during play. Unlike the load's, it never treats the
 * page as hidden: a hidden page would then never yield, and a bucket 8 draw (about 0.5 s) would
 * block the main thread in one piece. `nextTask` is not throttled in a background tab, so the
 * change finishes in the same small pieces whether the page is visible or not.
 */
export function backgroundPacer(): LoadPacer {
  return timePacer(BACKGROUND_BUDGET_MS, undefined, undefined, () => false);
}

export interface ArtBucketsOptions {
  /** Draws the whole pack at a scale into a new variant; stops (and returns what it has) when `stop` says so. */
  build?: (scale: number, pacer: LoadPacer, stop: () => boolean) => Promise<AssetPack>;
  /** Called once the new bucket's pictures are drawn and before the switch: draw the field disc.
   * May take long and yield; `stop` says the work is abandoned. */
  prepare?: (bucket: number, stop: () => boolean) => void | Promise<void>;
  /** The views now draw `bucket` (re-point whatever holds a picture). */
  onSwap?: (bucket: number) => void;
  /** These pictures will never be drawn again (retired, abandoned, disposed): destroy their
   * textures here. Their pixels are released right after this returns. */
  onRelease?: (rasters: readonly Raster[]) => void;
  settleMs?: number;
  pacer?: () => LoadPacer;
  timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
}

/**
 * The main game's artwork at the scale bucket it needs. `view` is the pack the game's views draw
 * from; it starts on the pack's base copy (`ARTWORK_SCALE`, which the editor reads and which is
 * never released). A new bucket is drawn in the background in time-budgeted steps while `view` keeps
 * the old one, and then `view` switches to all of it at once, so sharp and soft parts are never
 * mixed. Asking for another bucket before it is done abandons the work; asking for the one the game
 * has cancels it. A wanted bucket must stay wanted for `settleMs` before work starts.
 */
export class ArtBuckets {
  /** What the game's views read; its pictures follow the active bucket. */
  readonly view: AssetPack;
  /** How long the last finished bucket took to draw, in milliseconds (a measurement for tests). */
  lastBuild: { bucket: number; ms: number } | null = null;
  private active: { bucket: number; art: AssetPack };
  private wanted = ARTWORK_SCALE;
  private cancel: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private readonly timers: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;

  constructor(
    private readonly base: AssetPack,
    private readonly options: ArtBucketsOptions = {},
  ) {
    this.timers = options.timers ?? globalThis;
    this.view = base.artVariant();
    this.view.useArt(base);
    this.active = { bucket: ARTWORK_SCALE, art: base };
  }

  get bucket() {
    return this.active.bucket;
  }

  /** The pictures kept beyond the base: the active bucket's, or none while the base is active. */
  get extraRasters(): Raster[] {
    return this.active.art === this.base ? [] : this.active.art.rasters();
  }

  /** The bucket the game wants now; cheap to call every frame. */
  request(bucket: number) {
    if (this.disposed || bucket === this.wanted) return;
    this.wanted = bucket;
    this.cancelWork();
    if (bucket === this.active.bucket) return;
    this.timer = this.timers.setTimeout(
      () => void this.change(bucket),
      this.options.settleMs ?? ARTWORK_SETTLE_MS,
    );
  }

  dispose() {
    this.disposed = true;
    this.cancelWork();
    this.release(this.extraRasters);
    this.active = { bucket: ARTWORK_SCALE, art: this.base };
    this.view.useArt(this.base);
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
      started = performance.now();
    let art: AssetPack | undefined;
    try {
      art = bucket === ARTWORK_SCALE ? this.base : await this.draw(bucket, stop);
      if (!stop()) await this.options.prepare?.(bucket, stop);
    } catch (error) {
      console.warn('Artwork could not be drawn at its new scale.', error);
      cancelled = true;
      this.wanted = this.active.bucket;
    }
    if (stop() || !art) {
      if (art && art !== this.base) this.release(art.rasters());
      return;
    }
    this.cancel = null;
    const retired = this.extraRasters;
    this.view.useArt(art);
    this.active = { bucket, art };
    this.lastBuild = { bucket, ms: performance.now() - started };
    this.options.onSwap?.(bucket);
    this.release(retired);
  }

  private release(rasters: readonly Raster[]) {
    this.options.onRelease?.(rasters);
    for (const r of rasters) releaseRaster(r);
  }

  private async draw(bucket: number, stop: () => boolean) {
    const pacer = (this.options.pacer ?? backgroundPacer)();
    const art = this.options.build
      ? await this.options.build(bucket, pacer, stop)
      : await this.drawPack(bucket, pacer, stop);
    // The leaves' PNG urls were only for composing the posters; the game draws their pixels.
    for (const leaf of art.leaves.values()) leaf.url = undefined;
    return art;
  }

  private async drawPack(bucket: number, pacer: LoadPacer, stop: () => boolean) {
    const art = this.base.artVariant();
    try {
      await art.drawArt(bucket, pacer, stop);
    } catch (error) {
      this.release(art.rasters()); // what a failed drawing made
      throw error;
    }
    return art;
  }
}
