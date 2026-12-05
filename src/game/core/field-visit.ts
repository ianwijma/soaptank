import type { Field } from './types';

/** A piñata does not hold a field: it is a bonus, and the field clears without it. */
export function holdsNoField(enemies: readonly { pinata?: boolean }[]) {
  return enemies.every((enemy) => enemy.pinata);
}

/** The XP pull of a cleared field waits while any piñata is alive. */
export function pinataAlive(enemies: readonly { pinata?: boolean; dead?: boolean }[]) {
  return enemies.some((enemy) => enemy.pinata && !enemy.dead);
}

/** The visit belongs to a live Bubblefield wrapper, never its cached enemy list. */
export class FieldVisit {
  completed = false;
  constructor(public starting = false) {}

  canComplete(field: Field) {
    return !this.starting && !this.completed && !field.destroyed && holdsNoField(field.enemies);
  }

  tryComplete(field: Field) {
    if (!this.canComplete(field)) return false;
    this.completed = true;
    return true;
  }
}
