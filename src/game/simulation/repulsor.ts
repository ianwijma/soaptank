import { projectileOutside } from './projectile-boundary';
import { direction, distance } from '../core/math';
import { displayPixel } from '../core/display-values';
import { repulsorPush } from '../core/tiers';
import type { Projectile } from '../core/types';
import { killShot } from './kill-shot';
import type { World } from './world';

/** The repulsor fades only during bullet movement; its enemy-layer pixel gate precedes the range scan. */
export function tickRepulsor(world: World, b: Projectile) {
  b.artAlpha = (b.artAlpha ?? 1) - 0.04;
  if (b.artAlpha <= 0 || projectileOutside(world, b)) {
    killShot(b, 'leave');
    return;
  }
  if (
    world.field.enemies.length &&
    [...world.field.enemies, ...world.allies].some(
      (tank) => !tank.dead && world.hitTest(tank, b.x, b.y),
    )
  ) {
    for (const tank of world.field.enemies) {
      if (tank.dead || Math.trunc(distance(b, tank) - tank.radius) >= 70) continue;
      // The first earlier contact blocks the rest of the array, rather than being skipped.
      if (b.hit.has(tank.uid)) break;
      const force = direction(b.angle, repulsorPush(tank.design.classId) * b.artAlpha * 2);
      tank.velocity.x += force.x;
      tank.velocity.y += force.y;
      world.recordDamageDone(b.damage);
      world.damage(tank, b.damage, b);
      b.hit.add(tank.uid);
      world.flushEnemyRemovals();
      b.missExempt = true;
      break;
    }
  }
  const movement = direction(b.angle, b.speed);
  b.x = displayPixel(b.x + movement.x);
  b.y = displayPixel(b.y + movement.y);
}
