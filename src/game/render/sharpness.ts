// The one place that decides how sharp things are drawn. The main stage follows the screen: its
// resolution comes from the stage's CSS scale and the device pixel ratio (`stageResolution`).
// Everything else here is fixed.
//
// Not decided here, and kept at 1x on purpose:
// - the glow filter and its scratch textures (render/glow-filter.ts) run at resolution 1 even when
//   the stage is sharper, so the blur kernel does not scale with the stage;
// - the main background canvas, the stage capture, the pause, upgrade and win bitmaps and the
//   flashes are plain 1x canvases;
// - the empty placeholder raster (assets/raster.ts `emptyRaster`);
//
// The editor and viewer screens (tank-creator, tank-viewer, tank-viewer-art, creator-*) still
// hard-wire 2, 700, 1100 and `scale(2, 2)`. They stay until workstream E.

/** How big the stage is shown: CSS pixels per stage pixel, and device pixels per CSS pixel. */
export interface RenderScale {
  cssScale: number;
  devicePixelRatio: number;
}

/** A stage shown at its own size on a plain screen: what a caller that never says gets. */
export const UNSCALED: RenderScale = { cssScale: 1, devicePixelRatio: 1 };

/** Resolutions are rounded up to a multiple of this, so artwork is never drawn smaller than shown. */
export const RESOLUTION_STEP = 0.25;

/** The longer side of the canvas backing store never gets longer than this many pixels. */
export const MAX_CANVAS_SIDE = 4096;

/** The main stage is always antialiased (what the removed High quality gave). */
export const STAGE_ANTIALIAS = true;

export interface StageResolutionInput extends RenderScale {
  /** The stage's size in stage pixels. */
  stageWidth: number;
  stageHeight: number;
  /** Efficiency Mode: one canvas pixel per stage pixel. */
  efficient: boolean;
}

/**
 * The resolution of the main stage canvas: the pixels shown (CSS scale times device pixel ratio),
 * stepped up to the next multiple of 0.25, never below 1, and capped so the backing store's longer
 * side stays within `MAX_CANVAS_SIDE` (the cap may land between steps). Efficiency Mode is 1.
 */
export function stageResolution(input: StageResolutionInput): number {
  if (input.efficient) return 1;
  const wanted = input.cssScale * input.devicePixelRatio;
  if (!Number.isFinite(wanted) || wanted <= 0) return 1;
  // The small allowance keeps an exact multiple (1.5 x 2 = 3) from rounding up to the next step.
  const stepped = Math.ceil(wanted / RESOLUTION_STEP - 1e-9) * RESOLUTION_STEP;
  const cap = MAX_CANVAS_SIDE / Math.max(input.stageWidth, input.stageHeight);
  return Math.max(1, Math.min(stepped, cap));
}

/**
 * The scale the stand-in artwork is drawn at. This is a compile-time constant on purpose: the
 * editor's pixel hit tests read these pixels. It must not follow settings or the device
 * until they stop reading drawn pixels.
 */
export const ARTWORK_SCALE = 2;

/**
 * The resolution of the offscreen Pixi apps that draw one tank (creator artwork, portrait).
 * Canvases that copy from them assume it.
 */
export const OFFSCREEN_ART_RESOLUTION = 2;
