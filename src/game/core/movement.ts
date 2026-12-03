import type { Movement } from './types';

/** The four directions of a digital control, each held or not. */
export interface Directions {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

/**
 * Maps held directions onto the movement of the input record. A diagonal has length 1, not
 * length √2. Opposite directions cancel in the vector and mark their axis as held.
 */
export function movementFrom({
  up = false,
  down = false,
  left = false,
  right = false,
}: Partial<Directions>): Movement {
  const x = (right ? 1 : 0) - (left ? 1 : 0),
    y = (down ? 1 : 0) - (up ? 1 : 0);
  const part = x && y ? Math.SQRT1_2 : 1;
  return {
    // `|| 0`: never -0.
    move: { x: x * part || 0, y: y * part || 0 },
    held: { x: left && right, y: up && down },
  };
}
