// The readout's depth buttons (docs/photoreal-test-spec.md, section 7). The render side only asks:
// the shell owns the run and starts the test run at that depth (`simulation/test-run.ts`).

import * as exactMath from '../../core/exact-math';
import { PHOTOREAL_DEPTH_EVENT, type PhotorealDepth } from '../../core/photoreal-switch';
import type { World } from '../../simulation/world';

/** Asks the app to start a new test run at field (depth, 0). */
export function requestDepthJump(depth: PhotorealDepth): void {
  window.dispatchEvent(new CustomEvent<PhotorealDepth>(PHOTOREAL_DEPTH_EVENT, { detail: depth }));
}

/** The distance in fields from the centre of the field the player is in, as the rules count it. */
export function depthOf(world: Pick<World, 'mapPosition'>): number {
  return Math.floor(exactMath.hypot(world.mapPosition.col, world.mapPosition.row));
}
