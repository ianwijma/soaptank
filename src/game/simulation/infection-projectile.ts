import { distance } from '../core/math';
import type { Projectile } from '../core/types';
import type { World } from './world';

/**
 * Decision 189: an infection shot aims at the nearest live tank of the other side at launch (an
 * enemy's shot: the player or an ally), never its own shooter. A dying tank's spread shots skip
 * that tank. With no such tank the shot flies straight on, like the other aimed shots, and takes
 * the nearest one that appears (`tickProjectile`).
 */
export function aimInfection(world: World, bullet: Projectile) {
  const targets = bullet.enemy ? [world.player, ...world.allies] : world.field.enemies;
  const target = targets
    .filter((t) => !t.dead && t.uid !== bullet.owner)
    .sort((a, c) => distance(a, bullet) - distance(c, bullet))[0];
  if (target) bullet.targetId = target.uid;
}
