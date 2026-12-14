import { projectileOutside } from './projectile-boundary';
import * as exactMath from '../core/exact-math';
import { direction } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile, Tank } from '../core/types';
import { createProjectile } from './create-projectile';
import { killShot } from './kill-shot';
import type { World } from './world';

const clocks = new WeakMap<Projectile, { counter: number; angle: number }>();

/** The spinner's collision return is ignored, so contact neither stops nor consumes it. */
export function tickSpinner(world: World, b: Projectile) {
  if (projectileOutside(world, b)) {
    world.addCombatEffect(b, 'impact');
    killShot(b, 'leave');
    return;
  }
  let clock = clocks.get(b);
  if (!clock) clocks.set(b, (clock = { counter: 0, angle: 0 }));
  const velocity = direction(b.angle, b.speed);
  const radius = world.projectileWidth(b) / 2;
  if (++clock.counter === 5) {
    clock.counter = 0;
    clock.angle += 6;
    for (let a = clock.angle + 45; a < clock.angle + 405; a += 90) {
      const radial = direction(a, 10);
      const vx = velocity.x + radial.x,
        vy = velocity.y + radial.y;
      world.addBullet(
        createProjectile(world.nextId(), {
          owner: b.owner,
          enemy: true,
          kind: 'shell',
          symbol: 1717,
          // The degree-valued angle is passed directly to cos/sin here.
          x: b.x + radius * exactMath.cos(a),
          y: b.y + radius * exactMath.sin(a),
          angle: (exactMath.atan2(vy, vx) * 180) / Math.PI,
          speed: exactMath.hypot(vx, vy),
          damage: 1,
        }),
      );
    }
  }
  const samples = [
    { x: b.x, y: b.y },
    { x: b.x + radius, y: b.y },
    { x: b.x - radius, y: b.y },
    { x: b.x, y: b.y + radius },
    { x: b.x, y: b.y - radius },
  ];
  const hit = (tank: Tank) => samples.some((p) => world.hitTest(tank, p.x, p.y));
  // enemyLayer_mc holds enemies and allies, but not the avatar. Half-step cannot open it.
  if ([...world.field.enemies, ...world.allies].some((tank) => !tank.dead && hit(tank))) {
    for (const tank of [...world.allies, world.player]) {
      if (
        tank.dead ||
        (!hit(tank) && !world.hitTest(tank, b.x - velocity.x / 2, b.y - velocity.y / 2))
      )
        continue;
      world.addCombatEffect(b, 'impact');
      world.recordDamageDone(b.damage);
      world.damage(tank, b.damage, b);
      b.hit.add(tank.uid);
      b.missExempt = true;
      break;
    }
  }
  b.x = displayPixel(b.x + velocity.x);
  b.y = displayPixel(b.y + velocity.y);
}
