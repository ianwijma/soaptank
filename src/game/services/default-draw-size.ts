import { defaultDrawSize } from '../core/draw-size';

/**
 * The draw size for the device this page runs on. Browser only: it reads the primary pointer type
 * and the screen's shorter side, and the rule itself is `defaultDrawSize` in `core/draw-size.ts`.
 *
 * `globals.css` repeats the rule as the media query that sets `--draw-size` for the first paint
 * (before this runs); `tests/default-draw-size.test.ts` keeps the two equal.
 */
export function deviceDrawSize(): number {
  return defaultDrawSize({
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    shortSide: Math.min(window.screen.width, window.screen.height),
  });
}
