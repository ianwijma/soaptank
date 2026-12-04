import { captureCheckpoint, type CaptureResult } from './checkpoint';
import type { World } from './world';

/**
 * Whether a cleared field is still pulling bubbles in. They are in no checkpoint and the field
 * would not drop them again, so a save waits until they have landed (plan, workstream C). In a
 * field that is not cleared, bubbles on their way are lost with the others, as decided.
 */
export function bubblesInFlight(world: World) {
  const field = world.currentWrapper;
  return (
    field.cleared && world.runtimeFor(field).pickups.some((pickup) => pickup.forced && !pickup.dead)
  );
}

export type SaveResult = CaptureResult | { safe: false; reason: 'bubbles' };

/** `captureCheckpoint` for a save: it also waits for the bubbles of a field clear. */
export function captureForSave(world: World): SaveResult {
  return bubblesInFlight(world) ? { safe: false, reason: 'bubbles' } : captureCheckpoint(world);
}
