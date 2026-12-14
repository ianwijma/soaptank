import { projectileOutside } from './projectile-boundary';
import { direction, distance } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile } from '../core/types';
import type { World } from './world';
import { killShot } from './kill-shot';
import { projectileTankContact } from './projectile-contact';
import { createProjectile } from './create-projectile';
import { WEAPONS } from '../data/weapons';
import projectileArt from '../data/projectile-art.json';

/** The art of a seeker the barrage bursts into: the player's seeker (3009) or the enemy's (4002). */
const SEEKER_SYMBOL = { player: projectileArt['3009'].symbol, enemy: projectileArt['4002'].symbol };

/**
 * The Cluster Barrage shell flies straight and bursts after its fuse. It bursts too where it hits a
 * tank (after its own damage), but not at the wall of the field: the seekers would be born outside.
 */
export function tickCluster(world: World, b: Projectile) {
  if (projectileOutside(world, b)) {
    world.addCombatEffect(b, 'impact');
    killShot(b, 'leave');
    return;
  }
  const burst = WEAPONS[b.partType ?? 3018].burst!;
  const hit = projectileTankContact(world, b);
  if (hit || b.age > burst.fuse) {
    clusterBurst(world, b);
    // Struck a tank: the contact's cause. Fuse ran out in flight: the shell simply ends ('leave').
    killShot(b, hit ? (b.endCause ?? 'hit') : 'leave');
    return;
  }
  const movement = direction(b.angle, b.speed);
  b.x = displayPixel(b.x + movement.x);
  b.y = displayPixel(b.y + movement.y);
}

/** How far from the burst the seekers start: a seeker steers to its target at once, so this spreads them. */
const BURST_RING = 12;

/** A ring of homing seekers, each aimed at the tank nearest to the shell (an enemy shell: the avatar). */
export function clusterBurst(world: World, b: Projectile) {
  const burst = WEAPONS[b.partType ?? 3018].burst!;
  const target = b.enemy
    ? world.player
    : world.field.enemies
        .filter((tank) => !tank.dead)
        .sort((a, c) => distance(a, b) - distance(c, b))[0];
  for (let i = 0; i < burst.count; i++) {
    const angle = b.angle + (i * 360) / burst.count,
      offset = direction(angle, BURST_RING);
    world.addBullet(
      createProjectile(world.nextId(), {
        owner: b.owner,
        enemy: b.enemy,
        kind: 'seeker',
        symbol: b.enemy ? SEEKER_SYMBOL.enemy : SEEKER_SYMBOL.player,
        x: b.x + offset.x,
        y: b.y + offset.y,
        angle,
        speed: burst.speed,
        damage: burst.damage,
        life: burst.life,
        partType: b.partType,
        targetId: target?.uid ?? null,
        orbit: world.transit ? 0 : world.rng.int(0, 359),
      }),
      undefined,
      target,
    );
  }
}
