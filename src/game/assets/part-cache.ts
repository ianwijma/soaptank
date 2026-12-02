import type { Tank, TankPart } from '../core/types';
import type { ArtClip } from '../core/art/art-clip';
import type { Raster } from './raster';

/** The drawn parts and the lookups into them. `AssetPack` extends this, so the maps are own fields
 * of the pack and a tool or a test can overwrite them on an instance. The stand-in recipe fills
 * them; `AssetPack.build` hands it the three that stay out of reach of the rest of the code. */
export class PartCache {
  frames = new Map<number, Raster[]>();
  leaves = new Map<number, Raster>();
  protected classFrames = new Map<number, Raster>();
  protected classPoses = new Map<number, ArtClip>();
  protected positivePosters = new Map<number, Raster>();
  part(id: number, frame = 0, y = 0): Raster {
    id = id === 2013 ? 5003 : id;
    const variant = y > 0 && this.positivePosters.get(id);
    if (variant) return variant;
    const frames = this.frames.get(id) ?? this.frames.get(1001)!;
    return frames[Math.floor(frame / 5) % frames.length];
  }
  classBody(id: number) {
    return this.classFrames.get(id) ?? this.part(id);
  }
  livePart(tank: Tank, part: TankPart) {
    return this.part(part.type, tank.artAge + tank.phase, part.y);
  }
}
