import { CanvasSource, Texture } from 'pixi.js';
import type { Raster } from '../assets/asset-pack';
import type { RasterTextures } from './symbol-view';

/** Renderer-owned textures, one per prepared raster. */
export class ArtTextures implements RasterTextures {
  private textures = new Map<Raster, Texture>();
  /**
   * `mipmaps` gives each texture its smaller copies, so artwork drawn smaller than its bucket
   * (resolution 1.25 on bucket 2) is filtered between them instead of skipping texels. They cost a
   * third more GPU memory per texture. The offscreen apps draw at their pictures' own scale and
   * leave them off.
   */
  constructor(private readonly mipmaps = false) {}
  get(raster: Raster) {
    let texture = this.textures.get(raster);
    if (!texture) {
      texture = new Texture({
        source: new CanvasSource({
          resource: raster.canvas,
          resolution: raster.resolution,
          autoGenerateMipmaps: this.mipmaps,
        }),
      });
      this.textures.set(raster, texture);
    }
    return texture;
  }
  /** Destroy the textures of pictures that will not be drawn again. */
  release(rasters: readonly Raster[]) {
    for (const raster of rasters) {
      this.textures.get(raster)?.destroy(true);
      this.textures.delete(raster);
    }
  }
  /** Destroy every texture except those of `live`: the pictures the game draws now. */
  retain(live: ReadonlySet<Raster>) {
    this.release([...this.textures.keys()].filter((raster) => !live.has(raster)));
  }
  /** How many textures are alive. */
  get count() {
    return this.textures.size;
  }
  destroy() {
    for (const texture of this.textures.values()) texture.destroy(true);
    this.textures.clear();
  }
}
