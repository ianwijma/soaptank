import { angleTo, distance, rotate } from '../core/math';
import type { Projectile, Tank, Vec } from '../core/types';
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

/**
 * The heading of an infection shot toward its target. Like the seekers (`tankHitDetail`), it steers
 * to the part nearest the tank's centre rather than to the centre itself, which may be empty (a
 * tank with a hollow centre): the shot then reaches a part and always ends. Unlike the seekers'
 * cached point it skips parts the tank has lost, so a hole left by a popped part is no aim point.
 */
export function infectionHeading(bullet: Projectile, target: Tank) {
  let best = Infinity,
    point: Vec = { x: 0, y: 0 };
  for (const part of target.design.parts) {
    if (target.removedParts.has(part.key)) continue;
    const d = part.x * part.x + part.y * part.y;
    if (d < best) {
      best = d;
      point = part;
    }
  }
  const offset = rotate({ x: point.x, y: point.y }, target.rotation);
  return angleTo(bullet, { x: target.x + offset.x, y: target.y + offset.y });
}
