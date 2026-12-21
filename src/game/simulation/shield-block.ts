import * as exactMath from '../core/exact-math';
import { direction } from '../core/math';
import type { Projectile, ProjectileKind, Tank } from '../core/types';
import { markShieldHit } from './damage';
import { clusterBurst } from './cluster';
import { flakBurst } from './flak';
import { killShot } from './kill-shot';
import type { World } from './world';

/**
 * Decisions 232 and 243: an active shield circle destroys the opposing shots that the shield
 * already made harmless before the circle existed, and nothing else. "Harmless" means every effect
 * of the shot on the shielded tank was cancelled: damage (`damageTank`) and status
 * (`applyProjectileStatus`). A kind with an effect that bypassed the shield keeps the old rule.
 *
 * Audit of the code before the circle (true = destroyed at the circle):
 */
export const SHIELD_BLOCKS: Readonly<Record<ProjectileKind, boolean>> = {
  // Contact shots (projectile-contact.ts): damage and status only, both cancelled by a shield.
  shell: true,
  seeker: true, // enemy: homing contact, damage only (homing-projectiles.ts); the avatar only
  pierce: true,
  ricochet: true,
  grow: true,
  rocket: true,
  infect: false, // status 'infect' is applied before the shield check (status.ts); decision 256
  star: true,
  cluster: true, // its seekers are new shots, each blocked on its own
  mine: true, // static mine: contact damage only
  seekerMine: true, // damage only, and only to the avatar (mines.ts)
  spin: true, // damage only (spinner.ts)
  orbital: true, // damage only (homing-projectiles.ts)
  flak: true, // an air burst: damage only (flak.ts, world.explode)
  sapper: true, // a shield already destroyed it at contact; it only ever hits the avatar (sapper.ts)
  // The player's leech hands out a pull-in bubble on contact even through a shield (see below).
  leech: true,
  // Effects that bypass the shield:
  push: false, // knockback (repulsor.ts, pushTank)
  singularity: false, // pulls the tank in (singularity.ts)
  // Nothing at the tank to cancel, or no point that can touch a circle:
  beam: false, // a ray from the muzzle (beams.ts); also releases carriers
  healBeam: false, // heals, never harms
  whip: false, // a swipe attached to its emitter (whip.ts)
  buster: false, // only turns shots around, never touches a tank
  builder: false, // builds on turrets, no effect on a tank
  turret: false, // a deployed object, not a shot
  apocalypse: false, // collapses the whole field
};

/** The shots a kind-table "true" is narrowed by, for one shielded tank. */
function effectsGetThrough(world: World, b: Projectile, tank: Tank): boolean {
  // Ink: the screen effect and the avatar's ink status are applied before the shield check.
  if (b.status === 'ink') return true;
  // The player's leech: a forced bubble is created on contact, shield or not.
  if (b.kind === 'leech' && !b.enemy) return true;
  // A shot that hits a carrier part of a shielded enemy still releases the carrier.
  if (!b.enemy && tank.guns.some((gun) => gun.part.type === 4013)) return true;
  // These only ever harmed the avatar; they never had an effect on an ally to cancel.
  if (
    (b.kind === 'sapper' || b.kind === 'seekerMine' || (b.kind === 'seeker' && b.enemy)) &&
    tank !== world.player
  )
    return true;
  return false;
}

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
  if (b.deflected || b.wipe || !SHIELD_BLOCKS[b.kind]) return false;
  const targets = b.enemy ? [world.player, ...world.allies] : world.field.enemies;
  const shotRadius = b.symbol === 1794 ? world.projectileWidth(b) / 2 : b.radius;
  // A shot's first tick has no earlier position inside this field: its muzzle is the segment.
  const step = b.age <= 1 ? { x: 0, y: 0 } : direction(b.angle, b.speed);
  const from = { x: b.x - step.x, y: b.y - step.y };
  for (const tank of targets) {
    const radius = shieldRadius(tank);
    if (radius <= 0 || b.hit.has(tank.uid) || effectsGetThrough(world, b, tank)) continue;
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
    shotEffectsAtCircle(world, b, tank);
    if (b.kind === 'pierce') {
      // Decision 256: a pierce shot passes through the circle and carries on to tanks behind.
      b.hit.add(tank.uid);
      if (!b.enemy) b.missExempt = true;
      continue;
    }
    killShot(b, 'neutralised');
    return true;
  }
  return false;
}

/**
 * Decision 256: everything the shot did to other tanks before the circle existed still happens, at
 * the circle. Splash (never on the shielded tank), the cluster's seekers and the flak's air burst.
 */
function shotEffectsAtCircle(world: World, b: Projectile, tank: Tank) {
  if (b.kind === 'cluster') clusterBurst(world, b);
  else if (b.kind === 'flak') flakBurst(world, b, tank);
  else if (b.explode && b.kind !== 'apocalypse')
    world.explode(b, b.explode, b.splashDamage ?? b.damage, tank, tank);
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
