import { projectileOutside } from './projectile-boundary';
import { actorAngle, actorDirection, actorHeading } from './actor-movement';
import { displayPixel } from '../core/display-values';
import type { Projectile, Tank } from '../core/types';
import { tankHitDetail } from './hit-location';
import { projectileTankContact } from './projectile-contact';
import type { World } from './world';
import { HomingTargetReadError } from './homing-projectiles';
import { collisionSound } from './collision-sound';
import { endShotAfterFrame, killShot } from './kill-shot';

/** A NaN distance never wins the scan, so the target index stays at its initial zero. */
function steer(world: World, b: Projectile) {
  let target = b.homing!.target;
  if (!target || !world.actorParents.inField(target, world.field)) {
    target = world.field.enemies[0];
    if (target) b.homing!.target = target;
  }
  if (!target) {
    endShotAfterFrame(b, 'leave');
    b.movementEnabled = false;
    world.addCombatEffect(b, 'seekerExplosion');
    collisionSound(world, b, true);
    b.motion = actorDirection(b.angle, b.speed);
    return;
  }
  b.targetId = target.uid;
  const origin = world.bulletGlobal(b) ?? world.actorParents.fieldGlobal(b, world.field);
  if (!origin) throw new HomingTargetReadError('Friendly seeker read its projectile parent');
  const point = world.actorParents.localToGlobal(target, tankHitDetail(target));
  const angle = actorHeading(origin, point);
  b.angle = actorAngle(angle);
  b.motion = actorDirection(angle, b.speed);
}

/** Base Setup invokes homing before the new projectile is appended. */
export function initializeAvatarSeeker(world: World, b: Projectile, target?: Tank) {
  if (b.kind !== 'seeker' || b.enemy || b.homing) return;
  b.angle = actorAngle(b.angle);
  b.homing = {
    target: target ?? world.field.enemies.find((tank) => tank.uid === b.targetId),
    avatar: world.player,
    close: false,
  };
  steer(world, b);
}

export function tickAvatarSeeker(world: World, b: Projectile) {
  // Spawning re-enables the movement gate after virtual Setup, without clearing its
  // removal queue. A failure inside this Run still completes the selected tail.
  if (b.movementEnabled === false) return;
  if (projectileOutside(world, b)) {
    world.addCombatEffect(b, 'impact');
    killShot(b, 'leave');
    return;
  }
  if (b.homing) steer(world, b);
  else initializeAvatarSeeker(world, b);
  if (projectileTankContact(world, b)) {
    killShot(b, b.endCause ?? 'hit');
    return;
  }
  const movement = b.motion!;
  b.x = displayPixel(b.x + movement.x);
  b.y = displayPixel(b.y + movement.y);
}
