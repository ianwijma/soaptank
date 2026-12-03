import type { Projectile, TankDesign, TankPart } from '../core/types';
import type { ArtMatrix, Bounds, DisplayPlacement } from '../core/art/art-types';
import { rotate } from '../core/math';
import type { ArtClipView } from '../core/art/art-clip';
import {
  projectileShapeBounds,
  scriptBounds,
  scriptTwipBounds,
} from '../core/art/projectile-bounds';
import type { ContactMatrix } from '../core/art/contact-transform';
import { ArtLibrary, catalogArt } from '../core/art/art-library';
import { hitClip } from '../core/art/tank-shapes';
import { projectileContact } from '../core/art/projectile-art';
import { authoredProjectileBounds } from '../core/art/projectile-geometry';
import { composeSymbol } from './svg-compose';
import { PartCache } from './part-cache';
import { drawLeafArt, drawStandInArt } from './stand-in-art';
import type { LoadPacer } from './load-steps';
import { alphaHit, drawPlacedRaster, rasterComposed, tankPreview, type Raster } from './raster';

export type { Raster } from './raster';

export class AssetPack extends PartCache {
  /** The numbers behind every pose and shape. Shared and stateless. */
  readonly art: ArtLibrary;
  constructor(art: ArtLibrary = catalogArt) {
    super();
    this.art = art;
  }
  static async build(onProgress: (n: number, label: string) => void = () => {}) {
    const pack = new AssetPack();
    const { positivePosters } = pack;
    await drawStandInArt(pack, { positivePosters }, onProgress);
    return pack;
  }
  async rasterSymbol(id: number, frame = 1): Promise<Raster | null> {
    return rasterComposed(composeSymbol(this, id, frame));
  }
  /** Freeze each retained child at its own frame; raw rasterSymbol remains authored-frame access. */
  async rasterClip(clip: ArtClipView): Promise<Raster | null> {
    return rasterComposed(composeSymbol(this, clip.id, clip.frame, new Set(), clip));
  }
  /**
   * This pack with a leaf map of its own, starting as this one's: what the main game's views hold,
   * so their leaf pictures can be swapped for ones at another scale (`ArtBuckets`). Everything
   * else, the part pictures included, is shared. Never `dispose` it.
   */
  leafView(): AssetPack {
    const view = Object.create(this) as AssetPack;
    view.leaves = this.leaves;
    return view;
  }
  /** Draw every leaf shape at `scale` into `into`, in steps that yield. */
  drawLeaves(
    scale: number,
    into: Map<number, Raster>,
    pacer?: LoadPacer,
    stop?: () => boolean,
  ): Promise<number> {
    return drawLeafArt(into, scale, pacer, stop);
  }
  /** Every picture this pack holds, once each. */
  rasters(): Raster[] {
    return [
      ...new Set([
        ...[...this.frames.values()].flat(),
        ...this.leaves.values(),
        ...this.positivePosters.values(),
      ]),
    ];
  }
  spriteInfo(id: number) {
    return this.art.spriteInfo(id);
  }
  hasPartTimeline(id: number) {
    return this.art.hasPartTimeline(id);
  }
  displayList(id: number, age: number): DisplayPlacement[] {
    return this.art.displayList(id, age);
  }
  childAge(parentId: number, age: number, p: DisplayPlacement) {
    return this.art.childAge(parentId, age, p);
  }
  /** Exact width/height bounds for a supported retained clip and its parent-space matrix.
   * Separate from the continuous metrics; field population/ownership is the caller's work.
   */
  clipScriptTwipBounds(pose: ArtClipView, matrix?: ArtMatrix) {
    return scriptTwipBounds(this.art, pose.id, pose.age, matrix, undefined, [], 0, pose);
  }
  clipScriptBounds(pose: ArtClipView) {
    return scriptBounds(this.art, pose.id, pose.age, undefined, undefined, [], 0, pose);
  }
  hitClip(clip: ArtClipView, x: number, y: number, inverse?: ContactMatrix): boolean {
    return hitClip(this.art, clip, x, y, inverse);
  }
  hitDesignPart(p: TankPart, x: number, y: number) {
    const local = rotate({ x: (x - p.x) / p.scale, y: (y - p.y) / p.scale }, -p.rotation);
    return alphaHit(this.part(p.type, 0, p.y), local.x, local.y);
  }
  hitProjectile = (b: Projectile, x: number, y: number) => projectileContact(b, x, y);
  projectileBounds = (b: Projectile, owner?: { x: number; y: number }): Bounds =>
    authoredProjectileBounds(b, owner) ?? projectileShapeBounds(b);
  preview(design: TankDesign, size = 130): string {
    return tankPreview(design, size, (ctx, p) => this.drawPart(ctx, p));
  }
  drawPart(ctx: CanvasRenderingContext2D, p: TankPart) {
    drawPlacedRaster(ctx, this.part(p.type, 0, p.y), p);
  }
  dispose() {
    this.frames.clear();
    this.leaves.clear();
    this.art.clearCache();
    this.positivePosters.clear();
  }
}
