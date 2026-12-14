import { projectileOutside } from './projectile-boundary';
import { angleTo, direction, distance } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile, Tank } from '../core/types';
import type { World } from './world';
import { killShot } from './kill-shot';
import { pushTank } from './player-velocity';
import { WEAPONS } from '../data/weapons';

/**
 * The Singularity orb drifts straight on. Every frame it pulls the tanks of the other side that are
 * within its range toward itself, and every few frames it hurts the ones it touches. When its life is
 * over (or it reaches the wall) it explodes. An enemy orb has the same rules and pulls the avatar and
 * its allies.
 */
export function tickSingularity(world: World, b: Projectile) {
  const rules = WEAPONS[b.partType ?? 3020].singularity!;
  if (b.age >= rules.life || projectileOutside(world, b)) {
    world.addCombatEffect(b, 'impact');
    world.explode(
      b,
      WEAPONS[b.partType ?? 3020].explode ?? 0,
      WEAPONS[b.partType ?? 3020].splashDamage ?? 0,
    );
    killShot(b, 'leave');
    return;
  }
  const targets = b.enemy ? [world.player, ...world.allies] : world.field.enemies;
  for (const tank of targets) {
    if (tank.dead || distance(b, tank) > rules.range) continue;
    pull(tank, b, rules.pull);
    if (b.age % rules.every === 0 && world.hitTest(tank, b.x, b.y)) {
      if (!b.enemy) world.recordDamageDone(b.damage);
      world.damage(tank, b.damage, b);
    }
  }
  world.flushEnemyRemovals();
  const movement = direction(b.angle, b.speed);
  b.x = displayPixel(b.x + movement.x);
  b.y = displayPixel(b.y + movement.y);
}

/** Brings the tank's speed toward the orb up to `speed` pixels per frame; it never adds more than that. */
function pull(tank: Tank, orb: Projectile, speed: number) {
  const unit = direction(angleTo(tank, orb), 1),
    gap = distance(tank, orb),
    toward = tank.velocity.x * unit.x + tank.velocity.y * unit.y,
    add = Math.min(Math.max(0, speed - toward), gap);
  if (add <= 0) return;
  const force = { x: unit.x * add, y: unit.y * add };
  if (tank.side === 'player') pushTank(tank, force);
  else {
    tank.velocity.x += force.x;
    tank.velocity.y += force.y;
  }
}
