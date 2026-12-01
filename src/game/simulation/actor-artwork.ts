import type { Tank } from '../core/types';
import type { PoseStore } from '../core/art/pose-store';
import { advanceTankArt } from './tank-art';

/** Explicit construction ownership, independent of attachment/Run/paint arrays. Tanks
 * animate in construction order until the World releases them. The pose store holds each
 * tank's poses and the frame they stand at; this class decides when a frame begins.
 */
export class ActorArtwork {
  private born = new WeakMap<Tank, number>();
  private tanks = new Set<Tank>();
  private cohort?: Tank[];
  private epoch = 0;
  constructor(private poses: PoseStore) {}

  get clockCount() {
    return this.tanks.size;
  }
  /** The tank's mounted poses are created here, with the tank. */
  construct(tank: Tank) {
    if (this.born.has(tank)) return;
    this.born.set(tank, this.epoch);
    this.tanks.add(tank);
    this.poses.create(tank);
  }
  /** The tank left the world; its pose stays at the last frame. */
  release(tank: Tank) {
    this.tanks.delete(tank);
    this.poses.release(tank);
  }
  /** Field unload: only the tanks the World still holds keep animating. */
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of this.tanks) if (!kept.has(tank)) this.tanks.delete(tank);
    this.poses.releaseAllBut(kept);
  }
  /** Timelines enter BEFORE Main reads geometry/paint or writes mounted placement. */
  enterFrame() {
    this.epoch++;
    this.cohort = [...this.tanks];
    for (const tank of this.cohort) {
      const frame = this.poses.phase(tank)?.frame;
      if (frame === undefined) continue;
      this.poses.enter(tank, !frame || this.epoch >= this.born.get(tank)! + 2 ? frame + 1 : frame);
    }
  }
  advanceArtwork() {
    // Compatibility/status clocks retain their existing policy; they are not the
    // mounted root's clock. Inside-Main births are initialized below before EXIT.
    for (const tank of this.cohort ?? []) if (this.tanks.has(tank)) advanceTankArt(tank);
    this.cohort = undefined;
    for (const tank of this.tanks) {
      const frame = this.poses.phase(tank)?.frame;
      if (frame === undefined) continue;
      this.poses.exit(tank, frame || 1);
      // The art age has moved, so the field, the marks and the infection move with it.
      this.poses.advanceAttachments(tank);
    }
  }
}
