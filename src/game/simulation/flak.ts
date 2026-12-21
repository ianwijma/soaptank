import { projectileOutside } from './projectile-boundary';
import { direction } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile, Tank } from '../core/types';
import { killShot } from './kill-shot';
import type { World } from './world';

/** The flak's air burst; the shield circle (decision 256) sets it off too, excluding the shielded tank. */
export function flakBurst(world: World, bullet: Projectile, except?: Tank) {
  if (bullet.burstFired) return;
  bullet.burstFired = true;
  world.explode(bullet, 60, 2, undefined, except);
}

/** The flak polls the independent authored clip; paused frame15 can be missed entirely. */
export function tickFlak(world: World, bullet: Projectile) {
  if (projectileOutside(world, bullet)) {
    world.addCombatEffect(bullet, 'impact');
    killShot(bullet, 'leave');
    return;
  }
  const total = world.projectileTimelines.totalFrames(bullet);
  if (bullet.artFrame === total - 8) flakBurst(world, bullet);
  if (bullet.artFrame === total) {
    killShot(bullet, 'leave');
    return;
  }
  const movement = direction(bullet.angle, bullet.speed);
  bullet.x = displayPixel(bullet.x + movement.x);
  bullet.y = displayPixel(bullet.y + movement.y);
}
