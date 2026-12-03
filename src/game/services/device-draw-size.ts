import { DRAW_SIZE_DESKTOP } from '../core/draw-size';

/**
 * The device's default draw size as the stylesheet decides it now: `--draw-size` on the root (2, or
 * 1 by the phone media query). A chosen draw size is set on the shell, so it does not show here.
 */
export function deviceDrawSize(): number {
  const value = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--draw-size'),
  );
  return Number.isFinite(value) ? value : DRAW_SIZE_DESKTOP;
}
