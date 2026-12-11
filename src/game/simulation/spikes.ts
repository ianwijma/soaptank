import { SIMULATION_BOX } from '../core/constants';
import type { GunState, Tank, Vec } from '../core/types';
import emitters from '../data/emitters.json';
import { actorDirection } from './actor-movement';
import { displayPixel } from '../core/display-values';
import { spikePush } from '../core/tiers';
import { createBehaviorTarget } from './behavior-targets';
import { pushTank } from './player-velocity';
import type { World } from './world';

/** An unparented or deactivated clip read escapes the spike's behavior run listener. */
export class SpikeTargetReadError extends Error {}

/** Seven authored emitters; one hit per Run and fifteen active calls of clip-reference memory. */
export function tickSpike(world: World, owner: Tank, gun: GunState) {
  const state = (gun.targeting ??= createBehaviorTarget()),
    allies = world.runtimeFor(world.currentWrapper).allies;
  // Inherited Run calls the spike's target acquisition (master only), empty aim,
  // then the enemy ally-count refresh. No ordinary target selection occurs.
  if (!state.target || !world.actorParents.hasParent(state.target)) state.master = owner.side;
  if (state.master === 'enemy' && state.allies !== allies.length) {
    state.master = owner.side;
    state.allies = allies.length;
  }
  const contacts = (gun.spikeContacts ??= []);
  gun.spikeContacts = contacts.filter((contact) => --contact.remaining !== 0);
  const avatar = world.actorParents.point(world.player, world.field);
  if (!avatar) throw new SpikeTargetReadError('Spike read an unparented avatar');
  // The stage at zoom 1, moved by the run's shake. The zoom setting is not a rule.
  const global = (point: Vec) => ({
    x: displayPixel(SIMULATION_BOX.cx + (point.x - avatar.x) + world.shake.position.x),
    y: displayPixel(SIMULATION_BOX.cy + (point.y - avatar.y) + world.shake.position.y),
  });
  const vectorLength = (v: Vec) => Math.sqrt(v.x * v.x + v.y * v.y);
  const candidates = [...allies, world.player];
  for (const target of candidates) {
    // A remembered earlier candidate returns from the whole behavior run.
    if (gun.spikeContacts.some((contact) => contact.target === target)) return;
    const center = world.actorParents.point(target, world.field);
    if (!center) throw new SpikeTargetReadError('Spike read an unparented target');
    for (let index = 0; index < emitters['4026'].length; index++) {
      const point = global(world.muzzle(owner, gun, 13, index)),
        targetPoint = global(center);
      if (!(vectorLength(targetPoint) - target.radius <= vectorLength(point) + 15)) continue;
      if (
        !world.hitTest(
          target,
          target.x + (point.x - targetPoint.x),
          target.y + (point.y - targetPoint.y),
        )
      )
        continue;
      world.damage(target, 3);
      // Damage deactivates NPC clips before the behavior run reads the class.
      if (target.dead && target.side !== 'player')
        throw new SpikeTargetReadError('Spike read deactivated target data after damage');
      const force = actorDirection(owner.rotation + gun.angle, 1),
        normalize = 1 / vectorLength(force);
      force.x *= normalize;
      force.y *= normalize;
      force.x *= spikePush(target.design.classId);
      force.y *= spikePush(target.design.classId);
      if (target.design.avatar) pushTank(target, force);
      else {
        force.x *= 2;
        force.y *= 2;
        target.velocity = force;
      }
      gun.spikeContacts.push({ target, remaining: 15 });
      return;
    }
  }
}
