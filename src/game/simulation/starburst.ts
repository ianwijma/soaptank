import { projectileOutside } from './projectile-boundary';
import { direction } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile } from '../core/types';
import type { World } from './world';
import { projectileTankContact } from './projectile-contact';
import { createProjectile } from './create-projectile';
import { killShot } from './kill-shot';

const fuses = new WeakMap<Projectile, number>();

/** The starburst tests wall/contact before its 45 movement frames and following-Run split. */
export function tickStarburst(world: World, b: Projectile) {
  if (projectileOutside(world, b)) {
    world.addCombatEffect(b, 'impact');
    killShot(b, 'leave');
    return;
  }
  if (projectileTankContact(world, b)) {
    killShot(b, b.endCause ?? 'hit');
    return;
  }
  const fuse = fuses.get(b) ?? 45;
  if (fuse <= 0) {
    starSplit(world, b);
    killShot(b, 'leave');
    return;
  }
  fuses.set(b, fuse - 1);
  const movement = direction(b.angle, b.speed);
  b.x = displayPixel(b.x + movement.x);
  b.y = displayPixel(b.y + movement.y);
}

export function starSplit(world: World, b: Projectile) {
  for (let angle = 0; angle < 360; angle += 10)
    world.addBullet(
      createProjectile(world.nextId(), {
        owner: b.owner,
        // The pieces stay on the side of the shot that split.
        enemy: b.enemy,
        kind: 'shell',
        symbol: 1721,
        x: b.x,
        y: b.y,
        angle: b.angle + angle,
        speed: 7,
        damage: 5,
      }),
    );
}
