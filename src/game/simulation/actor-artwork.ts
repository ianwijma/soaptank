import type { Tank } from '../core/types';
import { advanceActorPlayback, setActorArtworkPhase } from '../core/actor-artwork';
import { advanceTankArt } from './tank-art';

/** Explicit construction ownership, independent of attachment/Run/paint arrays. Tanks
 * animate in construction order until the World releases them.
 */
export class ActorArtwork {
  private registered = new WeakMap<Tank, { born: number; frame: number }>();
  private tanks = new Set<Tank>();
  private cohort?: Tank[];
  private epoch = 0;
  /** Whatever holds poses for these tanks drops them where the artwork is released. */
  constructor(
    private poses?: {
      release(tank: Tank): void;
      releaseAllBut(kept: ReadonlySet<Tank>): void;
    },
  ) {}

  get clockCount() {
    return this.tanks.size;
  }
  construct(tank: Tank) {
    if (this.registered.has(tank)) return;
    this.registered.set(tank, { born: this.epoch, frame: 0 });
    this.tanks.add(tank);
    setActorArtworkPhase(tank, { frame: 0, phase: 'constructor' });
  }
  /** The tank left the world; its pose stays at the last frame. */
  release(tank: Tank) {
    this.tanks.delete(tank);
    this.poses?.release(tank);
  }
  /** Field unload: only the tanks the World still holds keep animating. */
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of this.tanks) if (!kept.has(tank)) this.tanks.delete(tank);
    this.poses?.releaseAllBut(kept);
  }
  /** Timelines enter BEFORE Main reads geometry/paint or writes mounted placement. */
  enterFrame() {
    this.epoch++;
    this.cohort = [...this.tanks];
    for (const tank of this.cohort) {
      const clock = this.registered.get(tank)!;
      if (!clock.frame || this.epoch >= clock.born + 2) clock.frame++;
      setActorArtworkPhase(tank, { frame: clock.frame, phase: 'enter' });
      advanceActorPlayback(tank, true);
    }
  }
  advanceArtwork() {
    // Compatibility/status clocks retain their existing policy; they are not the
    // mounted root's clock. Inside-Main births are initialized below before EXIT.
    for (const tank of this.cohort ?? []) if (this.tanks.has(tank)) advanceTankArt(tank);
    this.cohort = undefined;
    for (const tank of this.tanks) {
      const clock = this.registered.get(tank)!;
      if (!clock.frame) clock.frame = 1;
      setActorArtworkPhase(tank, { frame: clock.frame, phase: 'exit' });
      advanceActorPlayback(tank);
    }
  }
}
