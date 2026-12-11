import { FIELD_RADIUS } from './constants';
import * as exactMath from './exact-math';
import type { Field } from './types';

/** What a radius is read from: a field, or just its size factor (a normal field of that scale). */
export type FieldSize = number | Pick<Field, 'scale' | 'boss'>;

/**
 * The radius of a field's bubble wall before its scale, by the field's kind. Every kind uses
 * `FIELD_RADIUS` today. Derived from the field, never saved, so no save shape depends on it.
 */
export function fieldBaseRadius(field: Pick<Field, 'boss'>): number {
  return field.boss ? FIELD_RADIUS : FIELD_RADIUS;
}

/** Distance (whole fields) over which a field grows by its own base size (decision 55). */
export const FIELD_GROWTH_DISTANCE = 60;
/** Triple the base size, reached at distance 120. */
export const FIELD_GROWTH_MAX = 3;

/**
 * How much bigger than its base a field is at a map position: `min(3, 1 + d / 60)` with
 * d = floor(hypot(col, row)). A deadhead field (and a boss field, see the plan) does not grow.
 * Applied once, to the field's stored size factor when the field is born (`World.jump`), so
 * every reader of the size (`fieldRadius`, camera, art, transit) sees it.
 */
export function fieldGrowth(col: number, row: number, flat = false): number {
  return flat ? 1 : growthAtDistance(exactMath.hypot(col, row));
}

/** `fieldGrowth` from a distance; a negative distance (the deadhead's -1) does not grow. */
export function growthAtDistance(distance: number): number {
  if (distance < 0) return 1;
  return Math.min(FIELD_GROWTH_MAX, 1 + Math.floor(distance) / FIELD_GROWTH_DISTANCE);
}

/** The radius of a field's wall in pixels: every wall, exit, beam and spawn rule reads this. */
export function fieldRadius(field: FieldSize): number {
  if (typeof field === 'number') return FIELD_RADIUS * field;
  return fieldBaseRadius(field) * field.scale;
}
