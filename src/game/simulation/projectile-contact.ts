import { direction } from '../core/math';
import type { Projectile, Tank } from '../core/types';
import type { World } from './world';
import { projectileImpact } from './effects';
import { applyProjectileStatus } from './status';
import { spawnPickups } from './pickups';
import { collisionSound } from './collision-sound';

/** Callbacks precede direct damage; splash excludes only this contact. */
export function projectileCallback(
  world: World,
  bullet: Projectile,
  target?: Tank | Projectile,
  enemy = bullet.enemy,
) {
  projectileImpact(world, bullet);
  // Sticky's sound follows its target status calls, in the tank callback below.
  if (bullet.symbol !== 1802) collisionSound(world, bullet, enemy);
  // An enemy's leech is a plain hit: it must not hand the player pickups.
  if (bullet.kind === 'leech' && !bullet.enemy) spawnPickups(world, bullet, 1, world.pickups, true);
  if (bullet.explode && bullet.kind !== 'apocalypse')
    world.explode(bullet, bullet.explode, bullet.splashDamage ?? bullet.damage, target);
}
/**
 * The key of the part a contact struck, for the hit FX record only (decision 156). Read-only: it
 * uses the same per-part geometry as hitTest, in the same points, and changes nothing. Null when
 * no single part is touched (shield, forcefield, or no parts).
 */
function struckPartKey(world: World, bullet: Projectile, tank: Tank): string | null {
  const half = direction(bullet.angle, bullet.speed / 2);
  const points = [
    { x: bullet.x, y: bullet.y },
    { x: bullet.x - half.x, y: bullet.y - half.y },
  ];
  if (bullet.symbol === 1794) {
    const radius = world.projectileWidth(bullet) / 2;
    points.push(
      { x: bullet.x + radius, y: bullet.y },
      { x: bullet.x - radius, y: bullet.y },
      { x: bullet.x, y: bullet.y + radius },
      { x: bullet.x, y: bullet.y - radius },
    );
  }
  for (const p of points)
    for (const part of tank.design.parts) if (world.hitPart(tank, part, p.x, p.y)) return part.key;
  return null;
}
export function projectileTankCallback(world: World, bullet: Projectile, tank: Tank) {
  projectileCallback(world, bullet, tank);
  const part = world.fxEnabled ? struckPartKey(world, bullet, tank) : null;
  world.fxAt('hit', tank, bullet, part, bullet.angle, bullet.radius);
  // Render-only (decision 167): a contact that touches no single part was stopped by a shield or forcefield.
  bullet.endCause = part === null ? 'neutralised' : 'hit';
  if (bullet.status) applyProjectileStatus(world, tank, bullet.status);
  if (bullet.symbol === 1802) collisionSound(world, bullet);
  // The friendly branch counts nominal contact damage, before shields.
  // The orbital override deliberately has no recordDamageDone call.
  if (!bullet.enemy && bullet.kind !== 'orbital') world.recordDamageDone(bullet.damage);
  world.damage(tank, bullet.damage, bullet);
  bullet.hit.add(tank.uid);
  // The miss exemption is set only after the explicit enemy-removal flush below.
  if (!bullet.enemy && bullet.kind !== 'orbital' && bullet.kind !== 'pierce')
    bullet.missExempt = true;
}

/** Sampling happens before movement. The layer gate uses no half-step. */
export function projectileTankContact(world: World, bullet: Projectile) {
  const special = bullet.kind === 'orbital' || (bullet.kind === 'seeker' && bullet.enemy);
  if (!special && world.field.enemies.length === 0) return false;
  const massive = bullet.symbol === 1794;
  const half = direction(bullet.angle, bullet.speed / 2);
  const samples = [{ x: bullet.x, y: bullet.y }];
  if (massive) {
    const radius = world.projectileWidth(bullet) / 2;
    samples.push(
      { x: bullet.x + radius, y: bullet.y },
      { x: bullet.x - radius, y: bullet.y },
      { x: bullet.x, y: bullet.y + radius },
      { x: bullet.x, y: bullet.y - radius },
    );
  }
  const hit = (tank: Tank) => samples.some((p) => world.hitTest(tank, p.x, p.y));
  if (
    !bullet.enemy &&
    !special &&
    ![...world.field.enemies, ...world.allies].some((t) => !t.dead && hit(t))
  )
    return false;
  const targets = bullet.enemy
    ? bullet.kind === 'seeker'
      ? [world.player]
      : [world.player, ...world.allies]
    : world.field.enemies;
  for (const tank of targets) {
    if (massive && bullet.hit.has(tank.uid)) continue;
    if (tank.dead || (!hit(tank) && !world.hitTest(tank, bullet.x - half.x, bullet.y - half.y)))
      continue;
    const carrier =
      !bullet.enemy &&
      tank.guns.find(
        (g) => g.part.type === 4013 && world.hitPart(tank, g.part, bullet.x, bullet.y),
      );
    if (carrier) {
      world.releaseCarrier(tank, carrier);
      if (massive) bullet.hit.add(tank.uid);
      return false;
    }
    if (bullet.hit.has(tank.uid)) {
      return false;
    }
    projectileTankCallback(world, bullet, tank);
    if (bullet.kind === 'pierce') {
      world.flushEnemyRemovals();
      if (!bullet.enemy) bullet.missExempt = true;
    }
    return true;
  }
  return false;
}
