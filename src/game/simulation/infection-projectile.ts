import type { Projectile } from '../core/types';
import { endShotAfterFrame } from './kill-shot';
import type { World } from './world';

/** Infection shots intentionally never retarget: the remaining random draws are consumed, then the shot is marked for removal and its explosion queued. */
export function expireInfectionTarget(world: World, bullet: Projectile) {
  const attempts = world.field.enemies.length * 2;
  while ((bullet.infectionTries ?? 0) < attempts) {
    world.rng.int(0, world.field.enemies.length - 1);
    bullet.infectionTries = (bullet.infectionTries ?? 0) + 1;
  }
  endShotAfterFrame(bullet, 'leave');
  world.addCombatEffect(bullet, 'seekerExplosion', { randomRotation: false });
}
