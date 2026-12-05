import type { Field } from './types';

/** The visit belongs to a live Bubblefield wrapper, never its cached enemy list. */
export class FieldVisit {
  completed = false;
  constructor(public starting = false) {}

  canComplete(field: Field) {
    // A piñata does not hold a field: it is a bonus, and the field clears without it.
    return (
      !this.starting &&
      !this.completed &&
      !field.destroyed &&
      field.enemies.every((enemy) => enemy.pinata)
    );
  }

  tryComplete(field: Field) {
    if (!this.canComplete(field)) return false;
    this.completed = true;
    return true;
  }
}
