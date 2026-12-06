// How the new editor's canvas reads the wheel and two fingers into view changes (the view itself is
// `core/editor-view.ts`). Presentation only: not a rule, so it is free to use the engine's Math.

import type { Vec } from '../core/types';

/** `WheelEvent.deltaMode`: the delta is in pixels, lines or pages. */
const DELTA_LINE = 1;
/** Pixels a line of wheel counts for; a page counts for as many as a tall window. */
const LINE_PIXELS = 16;
const PAGE_PIXELS = 400;
/** One wheel event counts for at most this many pixels, so a spin does not jump across the range. */
const MAX_DELTA = 240;
/** The zoom changes by this share for each pixel of wheel (a notch of 100 pixels is about 16 %). */
const PER_PIXEL = 0.0015;

/** The factor one wheel event multiplies the zoom by: above 1 for a wheel pushed away. */
export function wheelZoomFactor(deltaY: number, deltaMode: number = 0): number {
  if (!Number.isFinite(deltaY)) return 1;
  const pixels = deltaY * (deltaMode === DELTA_LINE ? LINE_PIXELS : deltaMode ? PAGE_PIXELS : 1),
    limited = Math.max(-MAX_DELTA, Math.min(MAX_DELTA, pixels));
  return Math.exp(-limited * PER_PIXEL);
}

export type Touches = readonly [Vec, Vec];

/** The middle of two fingers. */
export const touchMiddle = ([a, b]: Touches): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Two fingers moved from `before` to `after`: the factor to zoom by (their distance over the old
 * one), and how far their middle moved, which pans the view. Fingers on one spot change nothing.
 */
export function pinchStep(before: Touches, after: Touches) {
  const was = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y),
    now = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y),
    from = touchMiddle(before),
    to = touchMiddle(after);
  return {
    factor: was > 0 && now > 0 ? now / was : 1,
    dx: to.x - from.x,
    dy: to.y - from.y,
    at: to,
  };
}
