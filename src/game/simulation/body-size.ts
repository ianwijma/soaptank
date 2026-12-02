import circleData from '../data/body-circles.json';
import { displayPixel, displayRotation } from '../core/display-values';
import type { TankPart } from '../core/types';

/** Per body part: its circles in part-local units. `r` includes half the stroke. */
const circles = circleData as Record<number, { x: number; y: number; r: number }[]>;

/** Added to every radius, for the soft edge pixels the drawn tier measurement counts. */
const EDGE_MARGIN = 0.6;

const RADIANS = 0.017453292519943295;

/**
 * Sine and cosine of an angle in degrees, from additions and multiplications only.
 * `Math.sin` and `Math.cos` may differ in the last digit between JavaScript engines, which
 * can move a cell across a circle's edge. Plain arithmetic gives every engine the same bits.
 */
function sinCos(degrees: number): { sin: number; cos: number } {
  // Fold into a quarter turn around 0, where the series below converge fast.
  const quarter = Math.round(degrees / 90),
    x = (degrees - quarter * 90) * RADIANS,
    xx = x * x;
  let sin = 0,
    cos = 0;
  // Taylor series by Horner's rule: sine to x^17, cosine to x^16.
  for (let n = 17; n >= 3; n -= 2) sin = (sin + 1) * (-xx / (n * (n - 1)));
  sin = (sin + 1) * x;
  for (let n = 16; n >= 2; n -= 2) cos = (cos + 1) * (-xx / (n * (n - 1)));
  cos = cos + 1;
  switch (((quarter % 4) + 4) % 4) {
    case 1:
      return { sin: cos, cos: -sin };
    case 2:
      return { sin: -sin, cos: -cos };
    case 3:
      return { sin: -cos, cos: sin };
    default:
      return { sin, cos };
  }
}

/** The part fields the size depends on. */
export type SizedPart = Pick<TankPart, 'type' | 'x' | 'y' | 'rotation' | 'scale'>;

/**
 * Grid cells, anchored at (0, 0), whose center lies inside a body circle. `covered` counts
 * overlapping circles once (the body size). `summed` adds up every circle's own cells, so
 * overlaps count each time; `summed / covered` is how much the circles are stacked.
 */
export function bodyCells(parts: readonly SizedPart[]): { covered: number; summed: number } {
  const covered = new Set<string>();
  let summed = 0;
  for (const part of parts) {
    const { sin, cos } = sinCos(displayRotation(part.rotation));
    for (const circle of circles[part.type] ?? []) {
      const x = displayPixel(part.x) + (circle.x * cos - circle.y * sin) * part.scale,
        y = displayPixel(part.y) + (circle.x * sin + circle.y * cos) * part.scale,
        r = circle.r * part.scale + EDGE_MARGIN;
      // Cell (column, row) has its center at (column + 0.5, row + 0.5).
      for (let row = Math.ceil(y - r - 0.5); row <= Math.floor(y + r - 0.5); row++)
        for (let column = Math.ceil(x - r - 0.5); column <= Math.floor(x + r - 0.5); column++) {
          const dx = column + 0.5 - x,
            dy = row + 0.5 - y;
          if (dx * dx + dy * dy <= r * r) {
            covered.add(`${column},${row}`);
            summed++;
          }
        }
    }
  }
  return { covered: covered.size, summed };
}

/**
 * The area the body parts cover, without artwork: the number of 1-unit grid cells, anchored
 * at (0, 0), whose center lies inside any body circle. Overlapping circles count once.
 */
export function bodySize(parts: readonly SizedPart[]): number {
  return bodyCells(parts).covered;
}
