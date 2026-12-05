import type { GunState } from '../types';
import type { ArtClip } from './art-clip';

/** Where a tank's artwork stands in the frame: the frame number and the half of it the world is in. */
export interface ActorArtworkPhase {
  readonly frame: number;
  readonly phase: 'constructor' | 'enter' | 'exit';
}

/** The playback of one mounted part, stepped by the simulation. Nothing reads it into motion. */
export class PartPlayback {
  private appliedAge = -1;
  constructor(readonly clip: ArtClip) {}
  /** Previous scripts precede the next entry, current scripts wait until after Main. */
  present(state: ActorArtworkPhase, y: number, play?: GunState['mountedPlay']) {
    this.clip.construct();
    const applyPlay = () => {
      if (
        play &&
        (play.artworkFrame ?? play.age) <= this.clip.age &&
        play.age !== this.appliedAge
      ) {
        for (const child of this.clip.children.values())
          if (child.placement.name === play.child) child.clip.play();
        this.appliedAge = play.age;
      }
    };
    while (this.clip.age < state.frame) {
      if (this.clip.age) {
        this.clip.runFrameScripts(y);
        applyPlay();
      }
      this.clip.enterFrame();
    }
    if (state.phase === 'exit') {
      this.clip.runFrameScripts(y);
      applyPlay();
    }
    return this.clip;
  }
}
