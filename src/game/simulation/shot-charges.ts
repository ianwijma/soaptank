// What the drawing reads of a shot that charges before it leaves (the Massive Cannon, decision
// 302): a small record on the gun, kept from the pending shot itself. Drawing only: no rule reads
// it, a save does not hold it, and it changes no random number.
//
// The pending shot's own clock also counts the steps of a paused game and of an open menu, and
// wraps there, while the shot can only leave on a step that runs the rules. So the record is moved
// only on those steps: it stands still otherwise, and it is marked by the shot itself.

import type { GunState, ShotCharge } from '../core/types';
import type { PendingEffect } from './registered-effects';

/** The record lasts this many steps after the shot left. */
export const SHOT_RELEASE_STEPS = 9;

export class ShotCharges {
  private readonly pending = new Set<PendingEffect>();
  private readonly released = new Set<GunState>();

  /** A shot was scheduled. */
  add(carrier: PendingEffect) {
    carrier.gun.charge = blank(carrier);
    this.released.delete(carrier.gun);
    this.pending.add(carrier);
  }

  /**
   * Once per step that can fire a pending shot, before it does. `waits` says whether a shot is
   * still to come: one that was dropped (its field left) takes its record with it.
   */
  step(waits: (carrier: PendingEffect) => boolean) {
    for (const gun of this.released)
      if (++gun.charge!.shot >= SHOT_RELEASE_STEPS) {
        delete gun.charge;
        this.released.delete(gun);
      }
    for (const carrier of this.pending) {
      const { gun } = carrier;
      if (!waits(carrier)) {
        this.pending.delete(carrier);
        if (gun.charge && gun.charge.shot < 0) delete gun.charge;
        continue;
      }
      const charge = (gun.charge ??= blank(carrier));
      // Never back: after a pause the shot's clock may stand earlier, and the boil then holds.
      charge.frame = Math.max(charge.frame, carrier.frame);
      charge.steps++;
    }
  }

  /** The shot left. */
  fired(carrier: PendingEffect) {
    if (!this.pending.delete(carrier)) return;
    const charge = (carrier.gun.charge ??= blank(carrier));
    charge.shot = 0;
    this.released.add(carrier.gun);
  }
}

const blank = ({ total }: PendingEffect): ShotCharge => ({ frame: 0, total, steps: 0, shot: -1 });
