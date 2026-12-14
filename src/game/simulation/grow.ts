import { projectileOutside } from './projectile-boundary';
import { direction } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile } from '../core/types';
import { projectileTankContact } from './projectile-contact';
import { killShot } from './kill-shot';
import type { World } from './world';

/** An already transparent grow shot is removed before wall checks or this Run's fade. */
export function tickGrow(world: World, bullet: Projectile) {
  if ((bullet.artAlpha ?? 1) <= 0) {
    killShot(bullet, 'leave');
    // Removing the bullet splices now: the live bullet iterator skips the shifted next entry.
    world.removeBullet(bullet, 'leave');
    return;
  }
  if (projectileOutside(world, bullet)) {
    world.addCombatEffect(bullet, 'impact');
    killShot(bullet, 'leave');
    return;
  }
  const scale = bullet.artScale ?? 1;
  bullet.artScale = scale + 0.05;
  bullet.radius *= bullet.artScale / scale;
  bullet.artAlpha = Math.max(0, Math.min(1, (bullet.artAlpha ?? 1) - 0.05));
  // Rotation remains the authored heading; only the movement setting receives the jitter.
  bullet.angle = bullet.heading + world.rng.int(-5, 5);
  projectileTankContact(world, bullet);
  const movement = direction(bullet.angle, bullet.speed);
  bullet.x = displayPixel(bullet.x + movement.x);
  bullet.y = displayPixel(bullet.y + movement.y);
}
