import { partRadius } from '../core/tank-build';
import type { TankShape } from './tank-shapes';

/** The room left between a part's art and the edge of its icon, in CSS pixels. */
export const ICON_MARGIN = 1;

/**
 * How far a picture reaches from its origin, in the units of its own space: the largest distance
 * on either axis to the edge of any ellipse, with the width of each outline. Exact (it is
 * measured from the ellipses, not sampled), so a picture can be scaled to fit a box of known size.
 */
export function shapesExtent(shapes: readonly TankShape[]): number {
  let reach = 0;
  for (const { matrix, ellipses } of shapes) {
    const [a, b, c, d, e, f] = matrix;
    for (const { x, y, rx, ry, rotation, stroke } of ellipses) {
      if (!(rx > 0) || !(ry > 0)) continue;
      const cos = Math.cos(rotation),
        sin = Math.sin(rotation);
      // The two axes of the ellipse (rotated, then under the matrix), as vectors.
      const ux = a * (cos * rx) + c * (sin * rx),
        uy = b * (cos * rx) + d * (sin * rx),
        vx = a * (-sin * ry) + c * (cos * ry),
        vy = b * (-sin * ry) + d * (cos * ry);
      // The outline is drawn half inside and half outside the edge, and scaled by the matrix too.
      const half = stroke ? (stroke.width / 2) * Math.max(Math.hypot(a, b), Math.hypot(c, d)) : 0;
      const cx = a * x + c * y + e,
        cy = b * x + d * y + f;
      reach = Math.max(
        reach,
        Math.abs(cx) + Math.hypot(ux, vx) + half,
        Math.abs(cy) + Math.hypot(uy, vy) + half,
      );
    }
  }
  return reach;
}

/**
 * The scale a part's picture is drawn at in an icon `size` pixels wide, its origin in the middle.
 * Big parts shrink to fit and small ones are drawn a little larger so they can be told apart; a
 * part whose art reaches past its radius (a long barrel, a wide fin) shrinks until all of it fits.
 */
export function iconScale(type: number, shapes: readonly TankShape[], size: number): number {
  const byRadius = (size / 2 - 3) / Math.max(8, partRadius(type)),
    reach = shapesExtent(shapes),
    byArt = reach > 0 ? (size / 2 - ICON_MARGIN) / reach : Infinity;
  return Math.min(2.2, byRadius, byArt);
}
