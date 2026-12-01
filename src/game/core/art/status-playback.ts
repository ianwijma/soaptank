import type { StatusDecoration, Tank } from '../types';
import { Random } from '../math';
import { STATUS_ART } from '../../data/status-art';
import { ArtClip, type ClipSource } from './art-clip';

/** The status effect holds only the root frame; descendants retain their own clocks. */
export class StatusPlayback {
  private states = new Map<Tank, { decoration: StatusDecoration; clips: ArtClip[] }>();
  constructor(private source: ClipSource) {}
  clip(tank: Tank, index: number) {
    const decoration = tank.statusDecoration!;
    let state = this.states.get(tank);
    if (state?.decoration !== decoration) {
      const clips = decoration.marks.map((mark, i) => {
        const random = new Random((Math.imul(tank.uid + 1, 0x9e3779b1) ^ i ^ 0x51a7) >>> 0 || 1),
          clip = new ArtClip(STATUS_ART[decoration.kind], this.source, () => random.next());
        clip.start(mark.frame, decoration.kind === 'stun', mark.y);
        return clip;
      });
      state = { decoration, clips };
      this.states.set(tank, state);
    }
    const clip = state.clips[index];
    clip.advance(decoration.artAge + 1, decoration.marks[index].y);
    return clip;
  }
  release(tank: Tank) {
    this.states.delete(tank);
  }
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of this.states.keys()) if (!kept.has(tank)) this.states.delete(tank);
  }
}
