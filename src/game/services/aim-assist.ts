import { SIMULATION_BOX } from '../core/constants';
import type { Vec } from '../core/types';

/**
 * Aim assist (plan, section 6, workstream B): for touch and gamepad aim only, a gentle pull toward
 * the nearest enemy in a narrow cone around the aim direction. It is part of the input: it changes
 * the aim point before that goes into the input record, so the rules and the recordings know
 * nothing of it. Both numbers are starting values, not confirmed, to be tuned in the test arena.
 */
/** An enemy counts when it is at most this far to either side of the aim direction. */
export const AIM_ASSIST_CONE_DEGREES = 12;
/** The share of the angle from the aim direction to the enemy that the aim is turned by. */
export const AIM_ASSIST_PULL = 0.4;

const HALF_CONE = (AIM_ASSIST_CONE_DEGREES * Math.PI) / 180;

/** An angle difference brought into -180 to 180 degrees, in radians. */
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * The aim point turned about the tank, which is at the box's centre, toward the nearest enemy in
 * the cone; its distance from the tank stays. `aim` is in the simulation box, `enemies` are
 * places seen from the tank, in the same pixels. With none in the cone it is `aim` itself.
 */
export function assistAim(aim: Vec, enemies: readonly Vec[]): Vec {
  const x = aim.x - SIMULATION_BOX.cx,
    y = aim.y - SIMULATION_BOX.cy,
    reach = Math.hypot(x, y);
  if (!reach) return aim;
  const direction = Math.atan2(y, x);
  let nearest: { distance: number; off: number } | undefined;
  for (const enemy of enemies) {
    const distance = Math.hypot(enemy.x, enemy.y),
      off = wrap(Math.atan2(enemy.y, enemy.x) - direction);
    if (distance && Math.abs(off) <= HALF_CONE && !(nearest && nearest.distance <= distance))
      nearest = { distance, off };
  }
  if (!nearest) return aim;
  const turned = direction + nearest.off * AIM_ASSIST_PULL;
  return {
    x: SIMULATION_BOX.cx + Math.cos(turned) * reach,
    y: SIMULATION_BOX.cy + Math.sin(turned) * reach,
  };
}
