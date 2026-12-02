import type { Settings } from '../core/types';

// The one place that decides how sharp things are drawn. Today every value is fixed or follows the
// quality setting only; nothing here reads the screen, devicePixelRatio or the window size.
//
// Not decided here, and kept at 1x on purpose:
// - the glow filter and its scratch textures (render/glow-filter.ts) run at resolution 1 even when
//   the stage is at 2, so the blur kernel does not scale with the stage;
// - the main background canvas, the stage capture, the pause, upgrade and win bitmaps and the
//   flashes are plain 1x canvases;
// - the empty placeholder raster (assets/raster.ts `emptyRaster`);
// - the tier measurement (assets/class-measurement.ts) counts pixels at 1x of the 2x artwork.
//
// The editor and viewer screens (tank-creator, tank-viewer, tank-viewer-art, creator-*) still
// hard-wire 2, 700, 1100 and `scale(2, 2)`. They stay until workstream E.

export type Quality = Settings['quality'];

export interface StageSharpness {
  resolution: number;
  antialias: boolean;
  imageRendering: 'pixelated' | 'auto';
}

/**
 * How sharp the main stage is drawn. Today it follows the quality setting only.
 * The caller decides when each value is applied: the renderer sets `antialias` once at init, and
 * `resolution` and `imageRendering` when the quality changes.
 */
export function stageSharpness(quality: Quality): StageSharpness {
  return {
    resolution: quality === 'high' ? 2 : 1,
    antialias: quality === 'high',
    imageRendering: quality === 'low' ? 'pixelated' : 'auto',
  };
}

/**
 * The scale the stand-in artwork is drawn at. This is a compile-time constant on purpose: the
 * editor's pixel hit tests and the tier measurement (assets/class-measurement.ts, which sets a saved
 * design's `classId`) read these pixels. It must not follow quality, settings or the device until
 * the numeric size calculation replaces the measurement (plan, workstream K).
 */
export const ARTWORK_SCALE = 2;

/**
 * The resolution of the offscreen Pixi apps that draw one tank (creator artwork, portrait).
 * Canvases that copy from them assume it.
 */
export const OFFSCREEN_ART_RESOLUTION = 2;
