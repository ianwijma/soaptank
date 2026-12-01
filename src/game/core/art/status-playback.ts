import type { StatusDecoration, Tank } from '../types';
import { Random } from '../math';
import { STATUS_ART } from '../../data/status-art';
import { ArtClip, type ClipSource } from './art-clip';

/**
 * The status effect's clips, one per mark, each on its own private random stream. The effect
 * holds only the root frame; descendants retain their own clocks. The clips start at the mark's
 * first frame (stun roots keep playing) and the pose store moves them with the art age.
 */
export function createStatusClips(tank: Tank, decoration: StatusDecoration, source: ClipSource) {
  return decoration.marks.map((mark, i) => {
    const random = new Random((Math.imul(tank.uid + 1, 0x9e3779b1) ^ i ^ 0x51a7) >>> 0 || 1),
      clip = new ArtClip(STATUS_ART[decoration.kind], source, () => random.next());
    clip.start(mark.frame, decoration.kind === 'stun', mark.y);
    return clip;
  });
}
