// The bubble atlas of the photoreal test (`public/photoreal/bubbles.webp` + `.json`): film and rim
// sprites per side and size class for route A, and the gun collar per size class for both routes.
// Frames are `film-{blue|pink}-<class>`, `rim-{blue|pink}-<class>` and `collar-<class>`; each frame
// is square and centred on its bubble, `r` being the bubble's radius in atlas pixels.

import { Rectangle, Texture } from 'pixi.js';
import { DEWDROP_SIZE_CLASSES, sizeClassFor } from '../dewdrop-atlas';
import {
  BUBBLE_ATLAS_FILE,
  loadBubbleFrames,
  loadPicture,
  type BubbleAtlasFrames,
  type LoadedPicture,
} from './assets';

/** The size class (an atlas bake radius) a bubble of `radiusPx` device pixels is drawn from. */
export function filmClass(radiusPx: number): number {
  return DEWDROP_SIZE_CLASSES[sizeClassFor(radiusPx)]!;
}

/** A frame of the atlas: its texture and the bake radius (atlas pixels) of the bubble in it. */
export interface FilmFrame {
  texture: Texture;
  r: number;
}

export class FilmAtlas {
  private readonly frames = new Map<string, FilmFrame>();

  constructor(
    private readonly picture: LoadedPicture,
    private readonly map: BubbleAtlasFrames,
  ) {}

  /** The frame called `name`, or undefined when the atlas has none of that name. */
  frame(name: string): FilmFrame | undefined {
    let frame = this.frames.get(name);
    if (frame) return frame;
    const found = this.map.frames[name];
    if (!found) return undefined;
    frame = {
      texture: new Texture({
        source: this.picture.source,
        frame: new Rectangle(found.x, found.y, found.w, found.h),
      }),
      r: found.r,
    };
    this.frames.set(name, frame);
    return frame;
  }

  destroy() {
    for (const { texture } of this.frames.values()) texture.destroy(false);
    this.frames.clear();
    this.picture.source.destroy();
  }
}

/** Fetches the atlas picture and its frame map (the sprites are mipmapped: they are scaled down). */
export async function loadFilmAtlas(): Promise<FilmAtlas> {
  const [picture, map] = await Promise.allSettled([
    loadPicture(BUBBLE_ATLAS_FILE, {
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      autoGenerateMipmaps: true,
    }),
    loadBubbleFrames(),
  ]);
  if (picture.status === 'fulfilled' && map.status === 'fulfilled')
    return new FilmAtlas(picture.value, map.value);
  // One of the two failing frees the one that loaded.
  if (picture.status === 'fulfilled') picture.value.source.destroy();
  throw picture.status === 'rejected' ? picture.reason : (map as PromiseRejectedResult).reason;
}
