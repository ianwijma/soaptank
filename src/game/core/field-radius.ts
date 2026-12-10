import { FIELD_RADIUS } from './constants';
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

/** The radius of a field's wall in pixels: every wall, exit, beam and spawn rule reads this. */
export function fieldRadius(field: FieldSize): number {
  if (typeof field === 'number') return FIELD_RADIUS * field;
  return fieldBaseRadius(field) * field.scale;
}
