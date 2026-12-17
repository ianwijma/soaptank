import type { Tank } from '../core/types';
import { createProjectile } from './create-projectile';
import { killShot } from './kill-shot';
import { projectileFlags } from './projectile-flags';
import type { World } from './world';
import projectileArt from '../data/projectile-art.json';

/** Drone conversion scans the live array, then flushes its removal queue. */
export function convertDrones(world: World, owner: Tank) {
  const removed = [];
  if (owner.side === 'enemy') {
    // The mirror: an enemy's converter turns the player side's homing shots into its own seekers.
    for (const old of world.bullets) {
      if (old.enemy || !projectileFlags(old).rotatesTowardTarget) continue;
      removed.push(old);
      world.addBullet(
        createProjectile(world.nextId(), {
          owner: owner.uid,
          enemy: true,
          kind: 'seeker',
          symbol: projectileArt['3009'].symbol,
          x: old.x,
          y: old.y,
          angle: old.angle,
          speed: 10,
          damage: 15,
          targetId: world.player.uid,
        }),
        owner,
        world.player,
      );
    }
  } else
    for (const old of world.bullets) {
      if (!old.enemy || !projectileFlags(old).rotatesTowardTarget) continue;
      removed.push(old);
      const index = Math.floor(world.rng.next() * (world.field.enemies.length - 1));
      world.addBullet(
        createProjectile(world.nextId(), {
          owner: owner.uid,
          enemy: false,
          kind: 'seeker',
          symbol: projectileArt['3009'].symbol,
          x: old.x,
          y: old.y,
          angle: old.angle,
          speed: 10,
          damage: 15,
          targetId: world.field.enemies[index]?.uid ?? null,
        }),
        undefined,
        world.field.enemies[index],
      );
    }
  // Includes failed replacement Setup and any earlier pending Setup removal.
  for (const bullet of world.bullets) if (bullet.removeAfterFrame) removed.push(bullet);
  for (const bullet of removed) {
    killShot(bullet, 'neutralised');
    world.removeBullet(bullet, 'neutralised');
  }
}
