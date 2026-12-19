import * as exactMath from '../core/exact-math';
import { direction } from '../core/math';
import type { Projectile, ProjectileKind, Tank } from '../core/types';
import { markShieldHit } from './damage';
import { killShot } from './kill-shot';
import type { World } from './world';

/**
 * Decision 232: an active shield circle destroys every opposing travelling shot that touches it.
 * Beams, mines, turrets, area weapons and shots that move in place keep the old rule (the shield
 * only ignores their damage).
 */
const NOT_BLOCKED: ReadonlySet<ProjectileKind> = new Set([
  'beam',
  'healBeam',
  'whip',
  'mine',
  'seekerMine',
  'turret',
  'apocalypse',
  'singularity',
  // Unclear whether these travel or act in place around the owner: kept as before (QUESTION).
  'push',
  'spin',
  'sapper',
  'orbital',
  'buster',
  'builder',
]);

/** The shield circle's radius, or 0 when the tank has no active shield. */
function shieldRadius(tank: Tank): number {
  if (tank.dead || !(tank.shield > 0)) return 0;
  return (tank.shieldDiameter ?? tank.radius * 2) / 2;
}

/**
 * Destroys the shot when it touches a shield of the opposing side. Returns true when it did, and
 * the caller must stop ticking the shot. The test sweeps the segment from the previous position
 * to the current one, so a fast shot cannot pass through the circle.
 */
export function shieldBlocksShot(world: World, b: Projectile): boolean {
  if (b.deflected || b.wipe || NOT_BLOCKED.has(b.kind)) return false;
  const targets = b.enemy ? [world.player, ...world.allies] : world.field.enemies;
  const shotRadius = b.symbol === 1794 ? world.projectileWidth(b) / 2 : b.radius;
  // A shot's first tick has no earlier position inside this field: its muzzle is the segment.
  const step = b.age <= 1 ? { x: 0, y: 0 } : direction(b.angle, b.speed);
  const from = { x: b.x - step.x, y: b.y - step.y };
  for (const tank of targets) {
    const radius = shieldRadius(tank);
    if (radius <= 0) continue;
    const near = closestPoint(from, b, tank);
    const gap = exactMath.hypot(near.x - tank.x, near.y - tank.y);
    if (gap > radius + shotRadius) continue;
    markShieldHit(tank, b);
    const toward =
      gap > 0 ? { x: (near.x - tank.x) / gap, y: (near.y - tank.y) / gap } : direction(b.angle, -1);
    world.fxAt(
      'shield-hit',
      tank,
      { x: tank.x + toward.x * radius, y: tank.y + toward.y * radius },
      null,
      b.angle,
      radius,
      world.stats.frames,
    );
    killShot(b, 'neutralised');
    return true;
  }
  return false;
}

/** The point of the segment a-b nearest to the centre. */
function closestPoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
  centre: { x: number; y: number },
) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { x: a.x, y: a.y };
  const t = Math.max(
    0,
    Math.min(1, ((centre.x - a.x) * dx + (centre.y - a.y) * dy) / lengthSquared),
  );
  return { x: a.x + dx * t, y: a.y + dy * t };
}
