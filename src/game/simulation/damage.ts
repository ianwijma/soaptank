import type { Projectile, Tank } from '../core/types';
import { angleTo } from '../core/math';
import * as exactMath from '../core/exact-math';
import type { World } from './world';
import { degradeTank } from './degradation';
import { countTargetHit } from './arena';

/** The shield's hit animation state: where the shot came from, restarted when not mid-animation. */
export function markShieldHit(tank: Tank, bullet: Projectile) {
  tank.shieldHitAngle = angleTo(tank, bullet) - tank.rotation;
  if (tank.shieldHitAge >= 16) tank.shieldHitAge = 0;
  if (tank.shieldHitClip) {
    tank.shieldHitClip.angle = tank.shieldHitAngle;
    if (tank.shieldHitClip.age >= 16) tank.shieldHitClip.age = 0;
  }
}

/** Int argument, weaken, shield, recursive forcefield overflow, then life. */
export function damageTank(world: World, tank: Tank, amount: number, bullet?: Projectile) {
  if (tank.dead) return;
  const damage = ((amount | 0) * (tank.status.weaken > 0 ? 2 : 1)) | 0;
  const target = world.practiceTarget;
  if (target?.tank === tank) {
    countTargetHit(target, damage, world.stats.frames);
    return;
  }
  if (tank === world.player && world.invulnerable) return;
  if (tank.shield > 0) {
    if (bullet) markShieldHit(tank, bullet);
    return;
  }
  if (tank.design.parts.some((part) => part.type === 5005) && tank.forcefieldReady) {
    const overflow = damage - tank.forcefield;
    tank.forcefield -= damage;
    if (tank.forcefield <= 0) {
      tank.forcefieldReady = false;
      tank.forcefield = -15;
      tank.forcefieldFrame = 26;
    }
    // Damage is called again, including a second weaken pass on overflow.
    if (overflow > 0) damageTank(world, tank, overflow, bullet);
    if (bullet) {
      tank.forcefieldAngle = angleTo(tank, bullet) - tank.rotation;
      if (tank.forcefieldFrame === 1) tank.forcefieldFrame = 2;
    }
    return;
  }
  tank.life -= damage;
  if (tank.side === 'player') {
    // No game over in the arena: the same tank comes back in the middle of the field.
    if (world.arena && tank === world.player && tank.life <= 0) {
      world.respawnInArena();
      return;
    }
    if (tank === world.player && tank.life <= 0 && world.progression.level === 0) {
      world.escapeAtLevelZero();
      return;
    }
    if (tank.life > 0 && tank.hurtCounter === -1) {
      world.emit('hurt');
      tank.hurtCounter = 7;
    }
    // The life correction is empty and this branch never degrades the tank.
    return;
  }
  if (tank.life <= 0) {
    tank.life = 0;
    world.kill(tank);
  } else
    degradeTank(tank, damage, (part) => {
      // The part's tank-local spot turned into field space: a render hint, never read by a rule.
      const turn = (tank.rotation * Math.PI) / 180,
        cos = exactMath.cos(turn),
        sin = exactMath.sin(turn);
      world.fxAt(
        'degrade',
        tank,
        { x: tank.x + part.x * cos - part.y * sin, y: tank.y + part.x * sin + part.y * cos },
        part.key,
        0,
        part.radius * part.scale,
      );
    });
}
