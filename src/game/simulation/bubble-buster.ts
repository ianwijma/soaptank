import { direction, distance } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile } from '../core/types';
import { projectileOutside } from './projectile-boundary';
import type { World } from './world';
import { killShot } from './kill-shot';

/** Writes only state2 and its current movement vector on the first enemy clip. */
export function deflectFirstEnemy(world: World, buster: Projectile) {
  const other = world.bullets.find(
    (bullet) =>
      // The player's buster turns the enemy shots back; an enemy's turns the player's.
      bullet.enemy !== buster.enemy &&
      distance(bullet, buster) < 11.5 + world.projectileWidth(bullet) / 2,
  );
  if (other) other.deflected = direction(buster.angle, buster.speed);
}

/** Run moves unconditionally, then checks the movement gate and the virtual boundary. */
export function tickDeflected(world: World, bullet: Projectile) {
  bullet.x = displayPixel(bullet.x + bullet.deflected!.x);
  bullet.y = displayPixel(bullet.y + bullet.deflected!.y);
  // Turret is the only built-in subtype that switches the movement gate off.
  if (!(bullet.kind === 'turret' && bullet.stopped) && projectileOutside(world, bullet)) {
    world.addCombatEffect(bullet, 'impact');
    killShot(bullet, 'leave');
  }
}
