import { SIMULATION_BOX } from '../core/constants';
import type { Vec } from '../core/types';

/**
 * Aim assist (plan, section 6, workstream B): for touch and gamepad aim only, a gentle pull toward
 * the nearest enemy in a narrow cone around the aim direction. It is part of the input: it changes
 * the aim point before that goes into the input record, so the rules and the recordings know
 * nothing of it. The four numbers are starting values, not confirmed, to be tuned in the test
 * arena. They count input steps, never time.
 */
/** An enemy counts when it is at most this far to either side of the aim direction. */
export const AIM_ASSIST_CONE_DEGREES = 12;
/** The share of the angle from the aim direction to the enemy that the aim is turned by. */
export const AIM_ASSIST_PULL = 0.4;
/** The outer part of the cone over which the pull fades to nothing at its edge. */
export const AIM_ASSIST_FADE_DEGREES = 4;
/** The most the pull changes in one step, so that a change of enemy turns the aim smoothly. */
export const AIM_ASSIST_STEP_DEGREES = 0.5;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const HALF_CONE = radians(AIM_ASSIST_CONE_DEGREES);
const FADE = radians(AIM_ASSIST_FADE_DEGREES);
const STEP = radians(AIM_ASSIST_STEP_DEGREES);

/** An angle difference brought into -180 to 180 degrees, in radians. */
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
/** The direction of an aim point from the tank, which is at the box's centre, and its distance. */
const fromTank = (aim: Vec) => {
  const x = aim.x - SIMULATION_BOX.cx,
    y = aim.y - SIMULATION_BOX.cy;
  return { direction: Math.atan2(y, x), reach: Math.hypot(x, y) };
};

/**
 * The angle, in radians, the pull is heading for: toward the nearest enemy in the cone, less the
 * nearer that enemy is to the cone's edge, and 0 with none. `aim` is in the simulation box,
 * `enemies` are places seen from the tank, in the same pixels.
 */
export function wantedPull(aim: Vec, enemies: readonly Vec[]) {
  const { direction, reach } = fromTank(aim);
  if (!reach) return 0;
  let nearest: { distance: number; off: number } | undefined;
  for (const enemy of enemies) {
    const distance = Math.hypot(enemy.x, enemy.y),
      off = wrap(Math.atan2(enemy.y, enemy.x) - direction);
    if (distance && Math.abs(off) <= HALF_CONE && !(nearest && nearest.distance <= distance))
      nearest = { distance, off };
  }
  if (!nearest) return 0;
  const fade = Math.min(1, (HALF_CONE - Math.abs(nearest.off)) / FADE);
  return nearest.off * AIM_ASSIST_PULL * fade;
}

/** The pull as it stands: it moves toward the wanted one a little each step. */
export class AimAssist {
  private pulled = 0;
  /**
   * One input step: the aim point turned about the tank by the pull, at the same distance. With no
   * pull it is `aim` itself. `enemies` is null while assist is not in force (the switch is off, or
   * the aim is no stick's): the pull is then gone at once.
   */
  step(aim: Vec, enemies: readonly Vec[] | null): Vec {
    if (!enemies) {
      this.pulled = 0;
      return aim;
    }
    const change = wantedPull(aim, enemies) - this.pulled;
    this.pulled += Math.max(-STEP, Math.min(STEP, change));
    if (!this.pulled) return aim;
    const { direction, reach } = fromTank(aim),
      turned = direction + this.pulled;
    return {
      x: SIMULATION_BOX.cx + Math.cos(turned) * reach,
      y: SIMULATION_BOX.cy + Math.sin(turned) * reach,
    };
  }
}
