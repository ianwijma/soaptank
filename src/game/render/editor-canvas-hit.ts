import type { Vec } from '../core/types';
import type { Ellipse, TankShape } from './tank-shapes';

/**
 * Which part of the drawn tank lies under a point. Pure geometry on the shapes the canvas draws,
 * so the click lands on what the player sees: a weapon's art counts as well as the bubble's.
 * No DOM or canvas. Points and `slop` are in tank units.
 */

/** Whether `point` (tank space) is inside `ellipse` under the leaf's matrix, `slop` units outside included. */
function inside(shape: TankShape, ellipse: Ellipse, point: Vec, slop: number): boolean {
  const [a, b, c, d, e, f] = shape.matrix,
    det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return false;
  // Back from tank space into the leaf, then into the ellipse's own frame.
  const px = point.x - e,
    py = point.y - f,
    lx = (d * px - c * py) / det - ellipse.x,
    ly = (-b * px + a * py) / det - ellipse.y,
    cos = Math.cos(ellipse.rotation),
    sin = Math.sin(ellipse.rotation),
    u = lx * cos + ly * sin,
    v = -lx * sin + ly * cos,
    // The leaf is scaled alike in both directions; its stroke lies half outside the ellipse.
    grow = (ellipse.stroke?.width ?? 0) / 2 + slop / Math.sqrt(Math.abs(det)),
    rx = ellipse.rx + grow,
    ry = ellipse.ry + grow;
  if (rx <= 0 || ry <= 0) return false;
  return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
}

/** Whether the art of the part `key` covers `point`. */
export function partHitsPoint(
  shapes: readonly TankShape[],
  key: string,
  point: Vec,
  slop = 0,
): boolean {
  return shapes.some(
    (shape) => shape.part === key && shape.ellipses.some((e) => inside(shape, e, point, slop)),
  );
}

/**
 * The key of the part drawn on top at `point` (the last one in the draw order), if any. The art
 * itself wins over the slop: a part that only lies within the slop of the point is taken only
 * when no part's art is under it, so padding never steals a click from the part below.
 */
export function partAtPoint(
  shapes: readonly TankShape[],
  point: Vec,
  slop = 0,
): string | undefined {
  for (const grow of slop > 0 ? [0, slop] : [0])
    for (let i = shapes.length - 1; i >= 0; i--)
      if (shapes[i].ellipses.some((e) => inside(shapes[i], e, point, grow))) return shapes[i].part;
  return undefined;
}
