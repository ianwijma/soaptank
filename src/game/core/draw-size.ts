/**
 * Draw size: screen (CSS) pixels per game (stage) pixel. The game is drawn at one size; it replaces
 * the zoom setting. Pure data and arithmetic, no DOM access.
 *
 * Decided by the maintainer on 2026-12-03:
 * - the settings slider moves in steps of 0.25;
 * - a phone is a device whose main pointer is coarse AND whose shorter screen side is below 600 CSS
 *   pixels (tablets and touch laptops count as desktop).
 */
/** 0.5 divided by the tier 8 ring's ratio to tier 6's (about 1.62), rounded down to a step. */
export const DRAW_SIZE_MIN = 0.25;
export const DRAW_SIZE_MAX = 3;
export const DRAW_SIZE_STEP = 0.25;
export const DRAW_SIZE_DESKTOP = 2;
export const DRAW_SIZE_PHONE = 1;
/** A screen whose shorter side is below this many CSS pixels, with a coarse pointer, is a phone. */
export const PHONE_SHORT_SIDE = 600;

/** Snaps any number to a valid step in range; NaN gives the desktop default. */
export function clampDrawSize(value: number): number {
  if (Number.isNaN(value)) return DRAW_SIZE_DESKTOP;
  if (value <= DRAW_SIZE_MIN) return DRAW_SIZE_MIN;
  if (value >= DRAW_SIZE_MAX) return DRAW_SIZE_MAX;
  const steps = Math.round((value - DRAW_SIZE_MIN) / DRAW_SIZE_STEP);
  return Math.min(DRAW_SIZE_MAX, Math.max(DRAW_SIZE_MIN, DRAW_SIZE_MIN + steps * DRAW_SIZE_STEP));
}

/** Whether the screen counts as a phone (see above). */
export const isPhone = ({
  coarsePointer,
  shortSide,
}: {
  coarsePointer: boolean;
  shortSide: number;
}): boolean => coarsePointer && shortSide < PHONE_SHORT_SIDE;

/** The draw size a first run starts with: 1 on a phone, 2 otherwise. */
export const defaultDrawSize = (screen: { coarsePointer: boolean; shortSide: number }): number =>
  isPhone(screen) ? DRAW_SIZE_PHONE : DRAW_SIZE_DESKTOP;
