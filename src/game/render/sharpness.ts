// The one place that decides how sharp things are drawn. The main stage follows the screen: its
// resolution comes from the stage's CSS scale and the device pixel ratio (`stageResolution`).
// The main game's artwork follows it in buckets (`artworkBucket`), and the run's offscreen tank
// apps through `offscreenResolution`. Everything else here is fixed.
// Filters in the main game (colour, alpha, glow) inherit the renderer's resolution; the glow scales
// its kernel so it keeps its size in stage pixels.
//
// Not decided here, and kept at 1x on purpose:
// - the flashes are plain 1x canvases, and the main background has its own rule
//   (`backgroundScale` in main-background-view.ts: at most one canvas pixel per CSS pixel);
// - the empty placeholder raster (assets/raster.ts `emptyRaster`).

/** How big the stage is shown: CSS pixels per stage pixel, and device pixels per CSS pixel. */
export interface RenderScale {
  cssScale: number;
  devicePixelRatio: number;
}

/** A stage shown at its own size on a plain screen: what a caller that never says gets. */
export const UNSCALED: RenderScale = { cssScale: 1, devicePixelRatio: 1 };

/** Resolutions are rounded up to a multiple of this, so artwork is never drawn smaller than shown. */
export const RESOLUTION_STEP = 0.25;

/**
 * The longer side of the canvas backing store when the GPU's own limit is unknown (before the
 * renderer has started, or a browser that does not say).
 */
export const FALLBACK_MAX_CANVAS_SIDE = 4096;

/**
 * The longest backing store side the stage ever asks for, whatever the GPU allows. A starting
 * value (8192 pixels, a 5K screen at 2x is 5120), not confirmed by the maintainer: the memory of a
 * canvas grows with the square of it.
 */
export const MAX_CANVAS_SIDE_BOUND = 8192;

/**
 * The longest backing store side the stage may have: the GPU's real limit (the smaller of its
 * maximum texture and renderbuffer size) when it is known, `FALLBACK_MAX_CANVAS_SIDE` when not,
 * never more than `MAX_CANVAS_SIDE_BOUND`.
 */
export function canvasSideLimit(gpuLimit?: number): number {
  const known = gpuLimit !== undefined && Number.isFinite(gpuLimit) && gpuLimit > 0;
  return Math.min(known ? gpuLimit : FALLBACK_MAX_CANVAS_SIDE, MAX_CANVAS_SIDE_BOUND);
}

/** The main stage is always antialiased (what the removed High quality gave). */
export const STAGE_ANTIALIAS = true;

export interface StageResolutionInput extends RenderScale {
  /** The stage's size in stage pixels. */
  stageWidth: number;
  stageHeight: number;
  /** Efficiency Mode: one canvas pixel per stage pixel. */
  efficient: boolean;
  /** The GPU's largest texture and renderbuffer side, when known (see `canvasSideLimit`). */
  maxCanvasSide?: number;
}

/**
 * The smallest resolution the main stage canvas has: a quarter of a canvas pixel per stage pixel,
 * the first step. A stage drawn at 0.25 CSS pixels per stage pixel on a 1x screen already is this.
 */
export const MIN_STAGE_RESOLUTION = RESOLUTION_STEP;

/**
 * The resolution of the main stage canvas: the device pixels per stage pixel (CSS scale times
 * device pixel ratio), stepped up to the next multiple of 0.25 so artwork is never drawn smaller
 * than shown, at least `MIN_STAGE_RESOLUTION`, then capped so the backing store's longer side stays
 * within `canvasSideLimit` (the cap may land between steps). There is no floor of 1: at draw size
 * 0.5 on a 1x screen a stage pixel is half a device pixel, and a canvas of one pixel per stage
 * pixel would hold four times the pixels the screen shows. Efficiency Mode is one canvas pixel per
 * stage pixel, but never more than the normal result.
 */
export function stageResolution(input: StageResolutionInput): number {
  const wanted = input.cssScale * input.devicePixelRatio;
  if (!Number.isFinite(wanted) || wanted <= 0) return 1;
  // The small allowance keeps an exact multiple (1.5 x 2 = 3) from rounding up to the next step.
  const stepped = Math.ceil(wanted / RESOLUTION_STEP - 1e-9) * RESOLUTION_STEP;
  const side = Math.max(input.stageWidth, input.stageHeight),
    cap = side > 0 ? canvasSideLimit(input.maxCanvasSide) / side : Number.POSITIVE_INFINITY,
    normal = Math.min(Math.max(MIN_STAGE_RESOLUTION, stepped), cap);
  return input.efficient ? Math.min(1, normal) : normal;
}

/**
 * The device pixels per CSS pixel a plain canvas that is laid out in CSS pixels is drawn at (the new
 * editor's canvas and mini-map): the screen's own ratio, at least 1 and at most 3 so a very dense
 * screen does not hold a huge backing store. Read when the canvas is drawn, so a window moved to
 * another screen follows.
 */
export function canvasPixelRatio(): number {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? Math.min(3, Math.max(1, ratio)) : 1;
}

/**
 * Device pixels per CSS pixel of the live reef behind the menus: the screen's own, up to 2. It is a
 * soft picture over the whole window, so more only costs time.
 */
export const menuReefPixelRatio = (): number => Math.min(2, canvasPixelRatio());

/**
 * The resolution of the hidden renderer that draws the photoreal chooser pictures (decision 237):
 * 1, because the picture's own pixel scale is already in the canvas size it is drawn at.
 */
export const THUMBNAIL_RENDERER_RESOLUTION = 1;

/** The most canvas pixels per shown pixel a tank card's picture is ever drawn with. */
export const CARD_PICTURE_MAX_SCALE = 8;

/**
 * The canvas pixels a tank card's picture has for each of its own pixels. `layoutScale` is how
 * many CSS pixels the screen shows one card pixel with (the stage's draw size, 1 when not known);
 * with the screen's pixel ratio (`canvasPixelRatio`) that is the device pixels the picture covers,
 * stepped up to a multiple of `RESOLUTION_STEP` so it is never smaller than shown. Never below the
 * base `ARTWORK_SCALE` (the pictures were always drawn at that), never above
 * `CARD_PICTURE_MAX_SCALE`. Read when a picture is drawn, so a screen or window that changes follows
 * on the next draw.
 */
export function cardPictureScale(layoutScale = 1): number {
  const wanted =
    (Number.isFinite(layoutScale) && layoutScale > 0 ? layoutScale : 1) * canvasPixelRatio();
  const stepped = Math.ceil(wanted / RESOLUTION_STEP - 1e-9) * RESOLUTION_STEP;
  return Math.min(CARD_PICTURE_MAX_SCALE, Math.max(ARTWORK_SCALE, stepped));
}

/**
 * The scale the stand-in artwork is drawn at. This is a compile-time constant on purpose: the
 * editor's pixel hit tests read these pixels. It must not follow settings or the device
 * until they stop reading drawn pixels. The pack always keeps this copy (the "base"); the main
 * game's textures follow `artworkBucket` instead.
 */
export const ARTWORK_SCALE = 2;

/**
 * The scales the main game's artwork can be drawn at: pixels per stage pixel. The smallest is the
 * base copy itself, which is always held, so nothing is drawn twice and no screen is softer than
 * the base.
 */
export const ARTWORK_BUCKETS: readonly number[] = [ARTWORK_SCALE, 4, 8];

/** The largest texture side assumed when the GPU's own limit is unknown. */
export const FALLBACK_MAX_TEXTURE_SIZE = 4096;

/**
 * The most bytes the main game's artwork may hold at any moment, a change of bucket included
 * (`artworkPeakBytes`). A starting value, not confirmed by the maintainer. A pixel is 4 bytes.
 * Counted:
 * - the base copy's canvases (every picture of the pack at `ARTWORK_SCALE`), always held;
 * - the active bucket's leaf canvases (none for the base);
 * - a GPU copy, with its mipmaps, of every leaf picture the game draws from;
 * - during a change, the old bucket's canvases and GPU copies beside the new ones.
 * Not counted: the editor's read-back pixels and PNG urls of base pictures, the textures of the
 * offscreen tank apps, the stage canvas and the background.
 */
export const ARTWORK_MEMORY_BUDGET = 256 * 1024 * 1024;

/** What a GPU copy with mipmaps takes, per byte of its picture: each level is a quarter of the last. */
export const MIPMAPPED_FACTOR = 4 / 3;

/** A bucket the game has is kept until the need falls to this share of the next lower bucket. */
export const ARTWORK_RELEASE_MARGIN = 0.8;

/** A wanted bucket must stay wanted this long before its artwork is drawn (a window drag). */
export const ARTWORK_SETTLE_MS = 300;

/** A bucket whose drawing failed is tried again after this long, if it is still the one needed. */
export const ARTWORK_RETRY_MS = 60_000;

/** A picture's size in stage pixels. */
export interface ArtworkSize {
  width: number;
  height: number;
}

const pixelsAt = (side: number, scale: number) => Math.max(1, Math.ceil(side * scale - 1e-9));

/** Bytes of pixels the pictures take when drawn at `scale`. */
export function artworkBytes(sizes: readonly ArtworkSize[], scale: number): number {
  let bytes = 0;
  for (const s of sizes) bytes += pixelsAt(s.width, scale) * pixelsAt(s.height, scale) * 4;
  return bytes;
}

export interface ArtworkBucketInput {
  /** The main canvas resolution (`stageResolution`). */
  resolution: number;
  /** How much the artwork is drawn larger than the stage: the view zoom, 1 when it is not. */
  magnification: number;
  /** The GPU's largest texture side, or `FALLBACK_MAX_TEXTURE_SIZE`. */
  maxTextureSize: number;
  /** The pictures a bucket draws (the leaves), in stage pixels. */
  sizes: readonly ArtworkSize[];
  /** The bytes of the base copy's canvases, every picture of the pack. */
  baseBytes: number;
  budget: number;
  /** The bucket the game has now, for the hysteresis. */
  current?: number;
}

/** Bytes a bucket adds to the base copy while the game draws from it: its canvases (none for the
 * base, which has them already) and the GPU copies with mipmaps. */
export function artworkBucketBytes(input: ArtworkBucketInput, bucket: number): number {
  const pictures = artworkBytes(input.sizes, bucket);
  return (bucket === ARTWORK_SCALE ? 0 : pictures) + Math.ceil(pictures * MIPMAPPED_FACTOR);
}

/** Bytes held while the game draws from `bucket`. */
export function artworkHeldBytes(input: ArtworkBucketInput, bucket: number): number {
  return input.baseBytes + artworkBucketBytes(input, bucket);
}

/**
 * The most bytes held while changing to `bucket` from a smaller one: the old bucket and the new are
 * alive together. A change from a bigger bucket is covered by that bucket's own number.
 */
export function artworkPeakBytes(input: ArtworkBucketInput, bucket: number): number {
  const smaller = ARTWORK_BUCKETS.filter((b) => b < bucket).map((b) =>
    artworkBucketBytes(input, b),
  );
  return artworkHeldBytes(input, bucket) + Math.max(0, ...smaller);
}

function fits(input: ArtworkBucketInput, bucket: number): boolean {
  const longest = Math.max(0, ...input.sizes.map((s) => Math.max(s.width, s.height)));
  return (
    pixelsAt(longest, bucket) <= input.maxTextureSize &&
    artworkPeakBytes(input, bucket) <= input.budget
  );
}

/**
 * The scale bucket the main game's artwork is drawn at: the smallest bucket that is at least the
 * pixels shown per stage pixel (the canvas resolution times the view zoom), so a part at its
 * authored size is not drawn smaller than shown, up to the largest bucket. A bucket that breaks a
 * cap (no picture longer than the GPU's texture limit, the peak within the budget) gives way to the
 * largest one that fits, or the base. With `current`, a bigger bucket is taken at once, but a
 * smaller one only when the need has fallen to `ARTWORK_RELEASE_MARGIN` of the next lower bucket.
 *
 * A part's own scale (up to 2 for player tanks, 2.52 for the boss) and a bubble's inflating (1.23)
 * are left out on purpose: any allowance for them would move resolution 2 and 4, which sit exactly
 * on a bucket, to the next one, four times the bucket's pixels for every such screen.
 */
export function artworkBucket(input: ArtworkBucketInput): number {
  const need = input.resolution * input.magnification,
    buckets = ARTWORK_BUCKETS,
    top = buckets[buckets.length - 1],
    wanted = Number.isFinite(need) ? (buckets.find((b) => b >= need) ?? top) : buckets[0],
    allowed = buckets.filter((b) => b <= wanted && fits(input, b)),
    target = allowed.length ? allowed[allowed.length - 1] : buckets[0],
    current = input.current;
  if (current !== undefined && current > target && fits(input, current)) {
    const lower = buckets.filter((b) => b < current).pop() ?? current;
    if (need > lower * ARTWORK_RELEASE_MARGIN) return current;
  }
  return target;
}

/**
 * The resolution the offscreen Pixi apps that draw one tank start from, and the creator and viewer
 * keep: canvases that copy from those assume it.
 */
export const OFFSCREEN_ART_RESOLUTION = 2;

/**
 * Device pixels per CSS pixel of the UI kit's parts (`render/kit`): the screen's own, up to 2. Above
 * that their soft edges look the same and cost more.
 */
export const kitResolution = ({
  devicePixelRatio,
}: Pick<RenderScale, 'devicePixelRatio'>): number =>
  Math.min(2, Math.max(1, devicePixelRatio || 1));

/**
 * The offscreen apps' resolutions are multiples of this: their sides (550, 450) times a multiple of
 * 0.5 are whole pixels, so a canvas is not squeezed by a fraction of a pixel.
 */
export const OFFSCREEN_RESOLUTION_STEP = 0.5;

/**
 * The most an offscreen app is drawn at. Above it the memory grows fast and little is gained: the
 * textures stay the 2x base, and an upgrade card shows only part of its canvas.
 */
export const OFFSCREEN_MAX_RESOLUTION = 4;

/**
 * The resolution of the offscreen apps shown during a run (portrait, upgrade menu): the stage's
 * rule (`stageResolution`, with the app's size as the stage size), rounded up to the next
 * `OFFSCREEN_RESOLUTION_STEP`, never below `OFFSCREEN_ART_RESOLUTION` and never above
 * `OFFSCREEN_MAX_RESOLUTION`. Efficiency Mode stays at the lower end.
 */
export function offscreenResolution(input: StageResolutionInput): number {
  if (input.efficient) return OFFSCREEN_ART_RESOLUTION;
  const stepped =
    Math.ceil(stageResolution(input) / OFFSCREEN_RESOLUTION_STEP - 1e-9) *
    OFFSCREEN_RESOLUTION_STEP;
  return Math.min(OFFSCREEN_MAX_RESOLUTION, Math.max(OFFSCREEN_ART_RESOLUTION, stepped));
}
