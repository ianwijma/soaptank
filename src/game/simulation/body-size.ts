import circleData from '../data/body-circles.json';
import { displayPixel, displayRotation } from '../core/display-values';
import { rotate } from '../core/math';
import type { TankPart } from '../core/types';

/** Per body part: its circles in part-local units. `r` includes half the stroke. */
const circles = circleData as Record<number, { x: number; y: number; r: number }[]>;

/** Added to every radius, for the soft edge pixels the drawn tier measurement counts. */
const EDGE_MARGIN = 0.6;

/**
 * The area the body parts cover, without artwork: the number of 1-unit grid cells, anchored
 * at (0, 0), whose center lies inside any body circle. Overlapping circles count once.
 */
export function bodySize(
  parts: readonly Pick<TankPart, 'type' | 'x' | 'y' | 'rotation' | 'scale'>[],
): number {
  const covered = new Set<string>();
  for (const part of parts) {
    const rotation = displayRotation(part.rotation);
    for (const circle of circles[part.type] ?? []) {
      const offset = rotate(circle, rotation),
        x = displayPixel(part.x) + offset.x * part.scale,
        y = displayPixel(part.y) + offset.y * part.scale,
        r = circle.r * part.scale + EDGE_MARGIN;
      // Cell (column, row) has its center at (column + 0.5, row + 0.5).
      for (let row = Math.ceil(y - r - 0.5); row <= Math.floor(y + r - 0.5); row++)
        for (let column = Math.ceil(x - r - 0.5); column <= Math.floor(x + r - 0.5); column++)
          if ((column + 0.5 - x) ** 2 + (row + 0.5 - y) ** 2 <= r * r)
            covered.add(`${column},${row}`);
    }
  }
  return covered.size;
}
