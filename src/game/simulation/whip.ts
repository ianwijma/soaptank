import { SIMULATION_BOX } from '../core/constants';
import { rotate } from '../core/math';
import { displayPixel } from '../core/display-values';
import type { Projectile, Vec } from '../core/types';
import type { World } from './world';
import { killShot } from './kill-shot';

/** Samples only the named primary whip, not the duplicate translucent artwork. */
export function whipSamples(b: Projectile): Vec[] {
  const pose = b.artPose;
  const placement = pose?.placements.find((child) => child.name === 'whip_mc');
  if (!pose || !placement) return [];
  const whip = pose.children.get(placement.depth)?.clip;
  if (!whip) return [];
  const m = placement.matrix,
    scale = b.artScale ?? 1.25;
  return whip.placements.map((child) => {
    const x = child.matrix.tx / 20,
      y = child.matrix.ty / 20;
    const point = rotate(
      {
        x: (m.a * x + m.c * y + m.tx / 20) * scale,
        y: (m.b * x + m.d * y + m.ty / 20) * scale,
      },
      b.angle,
    );
    return { x: b.x + point.x, y: b.y + point.y };
  });
}

/** The whip checks its old position before following the emitter, retaining launch rotation. */
export function tickWhip(world: World, b: Projectile) {
  const pose = world.projectileTimelines.initialize(b);
  if (pose) b.artPose = pose;
  if (b.artPose?.frame === world.projectileTimelines.totalFrames(b)) {
    killShot(b, 'leave');
    return;
  }
  const points = whipSamples(b);
  // An enemy's whip lashes the player and the allies; the player's lashes the enemies.
  for (const enemy of b.enemy ? [world.player, ...world.allies] : [...world.field.enemies]) {
    if (enemy.dead || b.hit.has(enemy.uid)) continue;
    const point = points.find((point) => world.hitTest(enemy, point.x, point.y));
    if (!point) continue;
    // The collision-detected call is empty. Damage precedes remembering the hit/effect.
    if (!b.enemy) world.recordDamageDone(b.damage);
    world.damage(enemy, b.damage, b);
    b.hit.add(enemy.uid);
    b.missExempt = true;
    // A global point is passed directly into the field-local effect queue.
    world.addCombatEffect(
      {
        x: SIMULATION_BOX.cx + (point.x - world.player.x) * world.viewZoom,
        y: SIMULATION_BOX.cy + (point.y - world.player.y) * world.viewZoom,
      },
      'impact',
    );
    break;
  }
  const owner = world.allTanks().find((tank) => tank.uid === b.owner);
  // Detached emitter references can outlive the owner; retain the last safe position.
  if (owner && b.anchor) {
    const emitter = world.muzzle(owner, b.anchor);
    b.x = displayPixel(emitter.x);
    b.y = displayPixel(emitter.y);
  }
}
