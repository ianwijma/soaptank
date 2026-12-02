import { PARTS } from '../data/catalog';
import type { Projectile, Tank, TankDesign, TankPart } from '../core/types';
import type { ArtMatrix, Bounds, DisplayPlacement } from '../core/art/art-types';
import { rotate } from '../core/math';
import type { ArtClip, ArtClipView } from '../core/art/art-clip';
import { partSnapshot } from './part-snapshot';
import {
  projectileShapeBounds,
  scriptBounds,
  scriptTwipBounds,
} from '../core/art/projectile-bounds';
import { partArt, partLeaf } from './part-art';
import type { ContactMatrix } from '../core/art/contact-transform';
import partTimelines from '../data/part-timelines.json';
import { ArtLibrary, catalogArt } from '../core/art/art-library';
import { hitClip } from '../core/art/tank-shapes';
import { projectileContact } from '../core/art/projectile-art';
import { authoredProjectileBounds } from '../core/art/projectile-geometry';
import { transformBounds } from './art-bounds';
import { composeSymbol } from './svg-compose';
import {
  alphaHit,
  drawPlacedRaster,
  emptyRaster,
  rasterComposed,
  tankPreview,
  type Raster,
} from './raster';

export type { Raster } from './raster';

export class AssetPack {
  frames = new Map<number, Raster[]>();
  leaves = new Map<number, Raster>();
  private classFrames = new Map<number, Raster>();
  private classPoses = new Map<number, ArtClip>();
  private positivePosters = new Map<number, Raster>();
  /** The numbers behind every pose and shape. Shared and stateless. */
  readonly art: ArtLibrary;
  constructor(art: ArtLibrary = catalogArt) {
    this.art = art;
  }
  static async build(onProgress: (n: number, label: string) => void = () => {}) {
    const pack = new AssetPack();
    for (const { id, bounds: b } of partTimelines.shapes) {
      const raster = partLeaf(id, {
        x: b.xMin / 20,
        y: b.yMin / 20,
        width: (b.xMax - b.xMin) / 20,
        height: (b.yMax - b.yMin) / 20,
      });
      if (raster) pack.leaves.set(id, raster);
    }
    for (const [i, part] of PARTS.entries()) {
      if (part.id < 2000) {
        const pose = partSnapshot(part, pack),
          poster = await pack.rasterClip(pose);
        if (!poster && pose.placements.length)
          throw new Error(`No procedural body poster for ${part.id}.`);
        pack.frames.set(part.id, [poster ?? emptyRaster()]);
        const positive = partSnapshot(part, pack, 'poster', 1);
        if (positive.frame !== pose.frame) {
          const variant = await pack.rasterClip(positive);
          if (variant) pack.positivePosters.set(part.id, variant);
        }
        const classPose = partSnapshot(part, pack, 'class');
        pack.classPoses.set(part.id, classPose);
        const sample = await pack.rasterClip(classPose);
        if (sample) pack.classFrames.set(part.id, sample);
      } else pack.frames.set(part.id, [partArt(part.id)]);
      onProgress((i + 1) / PARTS.length, 'Drawing bubbles');
    }
    return pack;
  }
  async rasterSymbol(id: number, frame = 1): Promise<Raster | null> {
    return rasterComposed(composeSymbol(this, id, frame));
  }
  /** Freeze each retained child at its own frame; raw rasterSymbol remains authored-frame access. */
  async rasterClip(clip: ArtClipView): Promise<Raster | null> {
    return rasterComposed(composeSymbol(this, clip.id, clip.frame, new Set(), clip));
  }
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
  classBodyBounds(part: TankPart) {
    const angle = (part.rotation * Math.PI) / 180;
    const matrix = {
      a: Math.cos(angle) * part.scale,
      b: Math.sin(angle) * part.scale,
      c: -Math.sin(angle) * part.scale,
      d: Math.cos(angle) * part.scale,
      tx: part.x * 20,
      ty: part.y * 20,
    };
    const pose = this.classPoses.get(part.type);
    if (pose) return scriptBounds(this.art, pose.id, pose.age, matrix, undefined, [], 0, pose);
    const raster = this.classBody(part.type),
      pad = 3;
    return transformBounds(
      {
        x: raster.x + pad,
        y: raster.y + pad,
        width: raster.width - pad * 2,
        height: raster.height - pad * 2,
      },
      matrix,
    );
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
  livePart(tank: Tank, part: TankPart) {
    return this.part(part.type, tank.artAge + tank.phase, part.y);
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
  drawPart(ctx: CanvasRenderingContext2D, p: TankPart, purpose: 'poster' | 'class' = 'poster') {
    const r = purpose === 'class' ? this.classBody(p.type) : this.part(p.type, 0, p.y);
    drawPlacedRaster(ctx, r, p);
  }
  dispose() {
    this.frames.clear();
    this.leaves.clear();
    this.art.clearCache();
    this.classFrames.clear();
    this.classPoses.clear();
    this.positivePosters.clear();
  }
}
