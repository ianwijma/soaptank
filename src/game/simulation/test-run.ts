// The photoreal test's depth jump (docs/photoreal-test-spec.md, section 7): a new run is put at
// field (depth, 0) by the rules' own crossing, so the field's size and enemies are those the game
// rolls for that distance. Uses only public World calls; the run is a `testRun`, never saved.

import { World, emptyInput } from './world';

/** More steps than the longest planned transit (105) plus the ordinary one: a guard, not a rule. */
const MAX_PLACE_STEPS = 1000;

/**
 * Moves a fresh world to field (`depth`, 0): the map position is put one field short of it and the
 * world crosses, then runs its steps until the crossing is done. A depth of 0 leaves the world as
 * it is. Returns whether the world stands in that field.
 */
export function placeAtDepth(world: World, depth: number): boolean {
  if (depth <= 0) return true;
  world.mapPosition = { col: depth - 1, row: 0 };
  world.jump({ x: 1, y: 0 });
  for (let i = 0; world.transit && i < MAX_PLACE_STEPS; i++) world.step(emptyInput());
  return !world.transit && world.mapPosition.col === depth && world.mapPosition.row === 0;
}
