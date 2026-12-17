import { fieldRadius, type FieldSize } from '../core/field-radius';
import * as exactMath from '../core/exact-math';
import { direction, length } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { GunState, Projectile, Tank, Vec } from '../core/types';
import type { World } from './world';
import { actorAngle, actorDirection, actorHeading } from './actor-movement';
import { createProjectile } from './create-projectile';
import { killShot } from './kill-shot';
import { WEAPONS } from '../data/weapons';

/** The two mounts that keep a damage beam while the fire button is held. */
export const isBeamCannon = (type: number) => type === 2017 || type === 2024;

/** The beam cannon keeps beam_mc even when spawning declines or its parent is removed. */
export function stopDamageBeam(world: World, gun: GunState) {
  for (const beam of gun.beamRefs ?? (gun.beamRef ? [gun.beamRef] : []))
    if (world.removeBullet(beam, 'leave', world.currentWrapper)) killShot(beam, 'leave');
  gun.beamRef = undefined;
  gun.beamRefs = undefined;
  gun.beamId = undefined;
}

export function fireDamageBeam(world: World, owner: Tank, gun: GunState) {
  if ((owner !== world.player && !world.actorParents.hasParent(owner)) || owner.status.jam > 0) {
    stopDamageBeam(world, gun);
    return;
  }
  // One beam, or one for each angle of the weapon (the Prism Beam's three).
  const spec = WEAPONS[gun.part.type],
    offsets = spec.angles ?? [0],
    origin = world.muzzle(owner, gun),
    aimed = owner.rotation + gun.angle;
  // Beams that were left in another field (this tank went away and came back) are gone: the
  // player's original beam cannon keeps its own, a newer mount or an enemy's makes its beams again.
  if (
    gun.beamRefs &&
    (gun.part.type !== 2017 || owner.side === 'enemy') &&
    !gun.beamRefs.every((b) => world.bullets.includes(b))
  )
    stopDamageBeam(world, gun);
  if (gun.beamRefs) {
    gun.beamRefs.forEach((beam, index) => {
      beam.x = displayPixel(origin.x);
      beam.y = displayPixel(origin.y);
      beam.angle = actorAngle(aimed + offsets[index]);
    });
    return;
  }
  let accepted = true;
  const beams = offsets.map((offset) => {
    const angle = actorAngle(aimed + offset);
    const beam = createProjectile(world.nextId(), {
      owner: owner.uid,
      // A boss's beam hurts the player and the allies, not the enemies.
      enemy: owner.side === 'enemy',
      kind: 'beam',
      symbol: 1992,
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      damage: spec.damage,
      anchor: gun,
      partType: gun.part.type,
      contactFrames: 0,
      // Keep the existing accepted-shot entropy adapter pending constructor evidence.
      orbit: world.transit ? 0 : world.rng.int(0, 359),
    });
    const added = world.addBullet(beam, owner, undefined, () => {
      beam.x = origin.x;
      beam.y = origin.y;
      beam.angle = beam.heading = angle;
    });
    accepted &&= added;
    return beam;
  });
  // Only the player's original beam cannon keeps a beam that spawning declined (releasing the fire
  // button drops it). A beam of the newer mounts (the Prism Beam), or an enemy's, that was declined,
  // in a crossing say, is made again by the next trigger: an enemy never lets go of the trigger.
  if (!accepted && (gun.part.type !== 2017 || owner.side === 'enemy')) return;
  gun.beamRef = beams[0];
  gun.beamRefs = beams;
  gun.beamId = beams[0].uid;
}

/** Returns the first sampled point beyond the authored bubble wall. */
export function beamWallDistance(origin: Vec, angle: number, field: FieldSize, step: number) {
  const unit = direction(angle),
    radius = fieldRadius(field);
  let n = 0;
  for (; n < radius * 2; n += step)
    if (length({ x: origin.x + unit.x * n, y: origin.y + unit.y * n }) > radius) break;
  return n;
}

export function tickDamageBeam(world: World, beam: Projectile, targets: Tank[]) {
  const origin = world.bulletGlobal(beam);
  if (!origin) return;
  const radius = fieldRadius(world.field),
    unit = actorDirection(beam.angle, 1),
    spec = beam.partType === undefined ? undefined : WEAPONS[beam.partType],
    reach = spec?.reach ?? Infinity,
    tick = spec?.tick ?? 2;
  let min = 99999,
    max = -1;
  const candidates = targets.filter((tank) => {
    const point = world.actorParents.localToGlobal(tank, { x: 0, y: 0 }),
      dx = point.x - origin.x,
      dy = point.y - origin.y,
      distance = Math.sqrt(dx * dx + dy * dy),
      angle = actorAngle(actorHeading(origin, point) - beam.angle);
    // The beam test uses a signed sine, so retain the asymmetric broad-phase filter.
    if (
      Math.abs(angle) > 90
        ? distance > tank.radius
        : exactMath.sin((angle * Math.PI) / 180) * distance > tank.radius
    )
      return false;
    min = Math.min(min, distance - tank.radius);
    max = Math.max(max, distance + tank.radius);
    return true;
  });
  // Every target shares this grid; starting a ray separately per target changes pixel hits.
  for (let n = candidates.length ? min | 0 : 0; n < radius * 2; n += 6) {
    if (n > reach) {
      beam.beamLength = reach;
      break;
    }
    const global = { x: origin.x + unit.x * n, y: origin.y + unit.y * n },
      local = world.actorParents.fieldLocal(global, world.field)!;
    beam.beamLength = n;
    if (exactMath.hypot(local.x, local.y) > radius) {
      beam.beamLength = Math.max(0, n - 5);
      break;
    }
    if (n > max) candidates.length = 0;
    for (let index = 0; index < candidates.length; index++) {
      const tank = candidates[index],
        point = world.actorParents.localToGlobal(tank, { x: 0, y: 0 });
      if (!world.hitTest(tank, global.x - point.x + tank.x, global.y - point.y + tank.y)) continue;
      // The raw enemies[index] entry is used, NOT the filtered contact actor.
      const raw = targets[index],
        rawPoint = world.actorParents.localToGlobal(raw, { x: 0, y: 0 }),
        carrier = raw.guns.find(
          (gun) =>
            gun.part.type === 4013 &&
            world.hitPart(
              raw,
              gun.part,
              global.x - rawPoint.x + raw.x,
              global.y - rawPoint.y + raw.y,
            ),
        );
      world.fxAt('beam', tank, local, null, beam.angle, 0);
      if (carrier) world.releaseCarrier(raw, carrier);
      else if ((beam.contactFrames = (beam.contactFrames ?? 0) + 1) === tick) {
        world.damage(tank, beam.damage, beam);
        beam.contactFrames = 0;
      }
      return;
    }
  }
}
