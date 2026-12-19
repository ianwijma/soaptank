import { BULLET_RADIUS } from '../core/constants';
import { pinataAlive } from '../core/field-visit';
import { length } from '../core/math';
import { captureCheckpoint, type CaptureResult, type Checkpoint } from './checkpoint';
import { splitBubble } from './pickups';
import type { World } from './world';

/** The bubbles a cleared field is still pulling in. */
function flying(world: World) {
  const field = world.currentWrapper;
  return field.cleared
    ? world.runtimeFor(field).pickups.filter((pickup) => pickup.forced && !pickup.dead)
    : [];
}

/**
 * The bubbles a cleared field holds back for its living piñata. A save does not wait for the
 * piñata: the checkpoint credits them as landed, so Continue keeps their XP.
 */
function waiting(world: World) {
  const field = world.currentWrapper;
  return field.cleared && pinataAlive(field.enemies)
    ? world.runtimeFor(field).pickups.filter((pickup) => !pickup.forced && !pickup.dead)
    : [];
}

/**
 * Whether a cleared field is still pulling bubbles in. They are in no checkpoint and the field
 * would not drop them again, so a save waits until they have landed (plan, workstream C). In a
 * field that is not cleared, bubbles on their way stay in the field while the run lasts
 * (decision 233), but no checkpoint holds them: a Continue loses the bubbles lying in any field.
 */
export function bubblesInFlight(world: World) {
  return flying(world).length > 0;
}

/** Adds to the checkpoint, not to the world, what the flying bubbles will give when they land. */
function creditFlying(world: World, checkpoint: Checkpoint) {
  const { maxLife } = world.player;
  const bound = BULLET_RADIUS * world.currentWrapper.scale;
  for (const pickup of [...flying(world), ...waiting(world)]) {
    // One outside the field is removed uncollected on its next move.
    if (!pickup.collected && length(pickup) > bound) continue;
    const { tank } = checkpoint;
    const split = splitBubble(
      pickup.value,
      { life: tank.life, maxLife },
      checkpoint.growth,
      world.growthLength,
    );
    // As `healTank` adds it: a whole number, never over the bar.
    tank.life = (tank.life + (split.toHealth | 0)) | 0;
    if (tank.life > maxLife) tank.life = maxLife | 0;
    checkpoint.growth = split.growth;
    checkpoint.stats.collected++;
  }
}

export type SaveResult = CaptureResult | { safe: false; reason: 'bubbles' };

/**
 * `captureCheckpoint` for a save: it also waits for the bubbles of a field clear. A player who is
 * `leaving` (the run or the tab) gives them no frames to land in, so the checkpoint then holds them
 * as landed; the world itself is not changed.
 */
export function captureForSave(world: World, leaving = false): SaveResult {
  if (!leaving && bubblesInFlight(world)) return { safe: false, reason: 'bubbles' };
  const result = captureCheckpoint(world);
  if (result.safe) creditFlying(world, result.checkpoint);
  return result;
}
