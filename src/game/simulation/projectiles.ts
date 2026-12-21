import { angleTo, DEG, direction, distance } from '../core/math';
import { displayPixel } from '../core/display-values';
import * as exactMath from '../core/exact-math';
import type { GunState, InputFrame, Projectile, Tank } from '../core/types';
import type { World } from './world';
import { removeTankChild } from './tank-display';
import { tickHealingBeam } from './healing';
import { tickDamageBeam } from './beams';
import { tickTurret, builderHitsObject } from './turrets';
import { projectileTankContact } from './projectile-contact';
import { endShotAfterFrame, killShot } from './kill-shot';
import { projectileFlags } from './projectile-flags';
import { infectionHeading } from './infection-projectile';
import { projectileImpact, rocketTrail } from './effects';
import { tickSeekerMine, tickStaticMine } from './mines';
import { tickStarburst } from './starburst';
import { tickRepulsor } from './repulsor';
import { tickSpinner } from './spinner';
import { tickSapper } from './sapper';
import { tickAvatarSeeker } from './avatar-seeker';
import { refreshHomingAvatar, tickHomingProjectile } from './homing-projectiles';
import { tickWhip } from './whip';
import { tickGrow } from './grow';
import { tickFlak } from './flak';
import { hasBounceLeft, projectileOutside, reportProjectileMiss } from './projectile-boundary';
import { tickCluster } from './cluster';
import { tickSingularity } from './singularity';
import { deflectFirstEnemy, tickDeflected } from './bubble-buster';
import { createProjectile } from './create-projectile';
import { shieldBlocksShot } from './shield-block';
export { starSplit } from './starburst';

export function tickBullet(world: World, b: Projectile, _input: InputFrame) {
  if (b.dead) return;
  if (b.readyForDelete) {
    killShot(b, 'leave');
    return;
  }
  // The arena's "enemy fire off" switch ends every enemy beam that is out, whatever its owner is
  // doing (stunned, jammed, in a crossing): the owner's next trigger would be too late or never
  // come. The mount makes its beam again once the switch is back on.
  if (b.kind === 'beam' && b.enemy && !world.enemyFire) {
    killShot(b, 'leave');
    return;
  }
  b.age++;
  if (--b.life <= 0) {
    killShot(b, 'leave');
    return;
  }
  if (shieldBlocksShot(world, b)) return;
  refreshHomingAvatar(world, b);
  if (b.deflected) {
    tickDeflected(world, b);
    return;
  }
  if (b.kind === 'seekerMine') {
    tickSeekerMine(world, b);
    return;
  }
  if (b.kind === 'orbital' || (b.kind === 'seeker' && b.enemy))
    return tickHomingProjectile(world, b);
  if (b.kind === 'mine') {
    tickStaticMine(world, b);
    return;
  }
  if (b.wipe) {
    projectileImpact(world, b);
    killShot(b, 'leave');
    return;
  }
  if (b.kind === 'whip') return tickWhip(world, b);
  if (b.kind === 'grow') return tickGrow(world, b);
  if (b.kind === 'flak') return tickFlak(world, b);
  if (b.kind === 'star') return tickStarburst(world, b);
  if (b.kind === 'cluster') return tickCluster(world, b);
  if (b.kind === 'singularity') return tickSingularity(world, b);
  if (b.kind === 'push') return tickRepulsor(world, b);
  if (b.kind === 'spin') return tickSpinner(world, b);
  if (b.kind === 'sapper') return tickSapper(world, b);
  if (b.kind === 'seeker' && !b.enemy) return tickAvatarSeeker(world, b);
  if (b.kind === 'healBeam') {
    tickHealingBeam(world, b);
    return;
  }
  if (b.kind === 'turret') {
    tickTurret(world, b);
    return;
  }
  if (b.kind === 'apocalypse') {
    if (b.detonating) {
      b.artFrame = ++b.detonating + 1;
      if (b.detonating >= 54) {
        const next = direction(b.angle, b.speed);
        world.beginCollapse(exactMath.atan2(b.y + next.y, b.x + next.x) / DEG);
        killShot(b, 'leave');
      }
      return;
    }
    if (projectileOutside(world, b)) {
      // An enemy's shot only hits the player side; it never detonates or collapses a field.
      if (b.enemy) {
        killShot(b, 'leave');
        return;
      }
      if (
        world.bullets.some(
          (other) => other !== b && !other.dead && other.kind === 'apocalypse' && other.detonating,
        )
      ) {
        killShot(b, 'leave');
      } else {
        world.runtimeFor(world.field).apocalypse = true;
        b.detonating = 1;
        b.artFrame = 2;
      }
      return;
    }
    b.artFrame = 1;
  }
  if (
    !['apocalypse', 'beam', 'healBeam', 'turret'].includes(b.kind) &&
    projectileOutside(world, b)
  ) {
    if ((b.kind === 'ricochet' && (b.bounces ?? 0) <= 5) || hasBounceLeft(b)) {
      b.bounces = (b.bounces ?? 0) + 1;
      b.angle = 2 * angleTo({ x: 0, y: 0 }, b) - b.angle + 180;
      // A slug that bounced can hurt what it already passed through on the way back.
      if (b.kind === 'pierce') b.hit.clear();
    } else {
      world.addCombatEffect(b, 'impact');
      if (b.kind === 'ricochet') reportProjectileMiss(world, b);
      killShot(b, 'leave');
      return;
    }
  }
  if (b.kind === 'builder' && builderHitsObject(world, b)) return;
  const targets = b.enemy ? [world.player, ...world.allies] : world.field.enemies;
  let target = targets.find((t) => t.uid === b.targetId && !t.dead);
  if (!target)
    target = targets.filter((t) => !t.dead).sort((a, c) => distance(a, b) - distance(c, b))[0];
  if (b.kind === 'beam') {
    tickDamageBeam(world, b, targets);
    return;
  }
  if (b.kind === 'infect' && target) b.angle = infectionHeading(b, target);
  if (b.kind === 'buster') {
    deflectFirstEnemy(world, b);
  }
  if (b.kind !== 'buster') {
    const hit = projectileTankContact(world, b);
    // The contact callback has set why: a part was hit, or a shield stopped the shot.
    if (hit && b.kind === 'infect') endShotAfterFrame(b, b.endCause ?? 'hit');
    if (hit && !['pierce', 'apocalypse', 'infect'].includes(b.kind)) {
      killShot(b, b.endCause ?? 'hit');
      return;
    }
  }
  if (b.kind === 'rocket') {
    b.angle =
      b.heading +
      (exactMath.sin((45 + b.age) * (b.wobbleFrequency ?? 0.15)) *
        (b.wobbleAmplitude ?? 0.4) *
        180) /
        Math.PI;
  }
  const velocity = direction(b.angle, b.speed);
  b.x = displayPixel(b.x + velocity.x);
  b.y = displayPixel(b.y + velocity.y);
  if (b.kind === 'rocket' && !b.dead) rocketTrail(world, b);
}
export function releaseCarrier(world: World, t: Tank, gun: GunState) {
  // Guns are spliced from the tank's list before the part-call trigger; the child and
  // the seeker carrier refs survive through all six births until deactivation/removeChild.
  t.guns = t.guns.filter((g) => g !== gun);
  // The emitter is converted first; its six offsets are on the outgoing field axes.
  const global = world.actorParents.localToGlobal(t, gun.part),
    point = world.actorParents.fieldLocal(global, world.currentWrapper);
  if (!point) throw new Error('Carrier trigger has no current field transform');
  for (const [x, y] of [
    [-22, 0],
    [22, 0],
    [0, -22],
    [0, 22],
    [-9, 0],
    [9, 0],
  ]) {
    world.addBullet(
      createProjectile(world.nextId(), {
        owner: t.uid,
        enemy: true,
        kind: 'seeker',
        symbol: 1809,
        x: point.x + x,
        y: point.y + y,
        angle: t.rotation + gun.angle,
        speed: 5,
        damage: 2,
        targetId: world.player.uid,
        // Preserve accepted-shot RNG consumption pending the full constructor audit.
        orbit: world.transit ? 0 : world.rng.int(0, 359),
      }),
      t,
      world.player,
    );
  }
  t.removedParts.add(gun.part.key);
  world.fxAt('remove', t, point, gun.part.key, 0, gun.part.radius * gun.part.scale);
  if (gun.targeting) gun.targeting.target = null;
  removeTankChild(t, `part:${gun.part.key}`);
  if (t.design.parts.every((p) => p.type === 4013) && !t.guns.some((g) => g.part.type === 4013))
    world.kill(t);
}
export function explode(
  world: World,
  b: Projectile,
  radius: number,
  damage: number,
  directTarget?: Tank | Projectile,
  /** A shielded tank whose circle set the burst off (decision 256): it takes no splash at all. */
  except?: Tank,
) {
  const inRange = (pos: { x: number; y: number }, center: { x: number; y: number }) =>
    distance(pos, center) < radius * 1.15;
  if (b.enemy) {
    if (world.player !== except && distance(world.player, b) - world.player.radius <= radius)
      world.damage(world.player, damage);
    for (const tank of world.allies)
      if (tank !== directTarget && tank !== except && !tank.dead && inRange(tank, b))
        world.damage(tank, damage);
  } else {
    for (const tank of world.field.enemies)
      if (tank !== directTarget && tank !== except && !tank.dead && inRange(tank, b))
        world.damage(tank, damage);
  }
  // Enemy area cleanup centers on the direct target (the contact), unlike tank damage centered on the
  // shot. The flak bursts in the air and clears around itself, whoever fired it.
  const center = b.enemy && b.kind !== 'flak' ? directTarget : b;
  if (center)
    for (let index = 0; index < world.bullets.length; index++) {
      const shot = world.bullets[index];
      if (shot.enemy !== b.enemy && projectileFlags(shot).destroyable && inRange(shot, center)) {
        killShot(shot, 'neutralised');
        world.removeBullet(shot, 'neutralised');
        index--;
      }
    }
  world.flushEnemyRemovals();
}
