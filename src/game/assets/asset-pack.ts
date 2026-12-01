import { PARTS } from '../data/catalog';
import { svgMaskDefinition } from './svg-mask';
import type { Projectile, Tank, TankDesign, TankPart } from '../core/types';
import type { ArtMatrix, Bounds, DisplayPlacement } from '../core/art/art-types';
import { rotate } from '../core/math';
import type { ArtClip } from '../core/art/art-clip';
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
import { PoseStore } from '../core/art/pose-store';
import {
  hitClip,
  hitPart,
  hitTest,
  tankDisplayBounds,
  tankDisplayWidth,
  tankProtectionRadius,
} from '../core/art/tank-shapes';
import { projectileContact } from '../core/art/projectile-art';
import { authoredProjectileBounds } from '../core/art/projectile-geometry';

export interface Raster extends Bounds {
  canvas: HTMLCanvasElement;
  pixels: Uint8ClampedArray;
  resolution: number;
  url: string;
}
type Matrix = ArtMatrix;
const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
function union(bounds: Bounds[]): Bounds {
  if (!bounds.length) return { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.min(...bounds.map((b) => b.x)),
    y = Math.min(...bounds.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...bounds.map((b) => b.x + b.width)) - x,
    height: Math.max(...bounds.map((b) => b.y + b.height)) - y,
  };
}
function intersect(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
function transformBounds(b: Bounds, m: Matrix): Bounds {
  const ps = [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ].map(([x, y]) => ({ x: x * m.a + y * m.c + m.tx / 20, y: x * m.b + y * m.d + m.ty / 20 }));
  const x = Math.min(...ps.map((p) => p.x)),
    y = Math.min(...ps.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...ps.map((p) => p.x)) - x,
    height: Math.max(...ps.map((p) => p.y)) - y,
  };
}
function matrixAttr(m: Matrix) {
  return `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx / 20} ${m.ty / 20})`;
}

export class AssetPack {
  frames = new Map<number, Raster[]>();
  leaves = new Map<number, Raster>();
  private classFrames = new Map<number, Raster>();
  private classPoses = new Map<number, ArtClip>();
  private positivePosters = new Map<number, Raster>();
  /** The numbers behind every pose and shape. Shared and stateless. */
  readonly art: ArtLibrary;
  /** The animation poses the hit tests read, one set per pack for now. */
  private poses: PoseStore;
  constructor(art: ArtLibrary = catalogArt) {
    this.art = art;
    this.poses = new PoseStore(art);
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
  private compile(
    id: number,
    frame = 1,
    seen = new Set<number>(),
    pose?: ArtClip,
  ): { body: string; bounds: Bounds } | null {
    if (seen.has(id) || seen.size > 24) return null;
    const next = new Set(seen);
    next.add(id);
    const procedural = this.leaves.get(id);
    if (procedural) {
      const b = this.art.shapeBounds(id);
      return {
        body: `<image x="${procedural.x}" y="${procedural.y}" width="${procedural.width}" height="${procedural.height}" xlink:href="${procedural.url}"/>`,
        bounds: b
          ? {
              x: b.xMin / 20,
              y: b.yMin / 20,
              width: (b.xMax - b.xMin) / 20,
              height: (b.yMax - b.yMin) / 20,
            }
          : procedural,
      };
    }
    if (!this.art.spriteInfo(id)) return null;
    const placements = pose?.placements ?? this.displayList(id, frame);
    const children: { body: string; bounds: Bounds }[] = [];
    const masks: { id: string; depth: number; end: number; bounds: Bounds; body: string }[] = [];
    for (const p of placements) {
      const childPose = pose?.children.get(p.depth)?.clip;
      const m = p.matrix ?? identity;
      const child = this.compile(p.charId, frame, next, childPose);
      if (!child) continue;
      if (p.clipDepth !== undefined) {
        masks.push({
          id: `mask${id}_${p.depth}_${seen.size}`,
          depth: p.depth,
          end: p.clipDepth,
          bounds: transformBounds(child.bounds, m),
          body: `<g transform="${matrixAttr(m)}">${child.body}</g>`,
        });
        continue;
      }
      let attrs = `transform="${matrixAttr(m)}"`,
        filter = '';
      if (p.color) {
        const { mult, add } = p.color;
        if (mult.slice(0, 3).every((n) => n === 1) && add.every((n) => n === 0))
          attrs += ` opacity="${mult[3]}"`;
        else {
          const fid = `cx${id}_${p.depth}_${seen.size}`;
          const values = [
            mult[0],
            0,
            0,
            0,
            add[0] / 255,
            0,
            mult[1],
            0,
            0,
            add[1] / 255,
            0,
            0,
            mult[2],
            0,
            add[2] / 255,
            0,
            0,
            0,
            mult[3],
            add[3] / 255,
          ].join(' ');
          filter = `<defs><filter id="${fid}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${values}"/></filter></defs>`;
          attrs += ` filter="url(#${fid})"`;
        }
      }
      let body = `${filter}<g ${attrs}>${child.body}</g>`,
        bounds = transformBounds(child.bounds, m);
      for (const mask of masks.filter((mask) => p.depth > mask.depth && p.depth <= mask.end)) {
        body = `<g mask="url(#${mask.id})">${body}</g>`;
        bounds = intersect(bounds, mask.bounds);
      }
      if (bounds.width > 0 && bounds.height > 0) children.push({ body, bounds });
    }
    const definitions = masks.length
      ? `<defs>${masks.map((mask) => svgMaskDefinition(mask.id, mask.body, mask.bounds)).join('')}</defs>`
      : '';
    return children.length
      ? {
          body: definitions + children.map((c) => c.body).join(''),
          bounds: union(children.map((c) => c.bounds)),
        }
      : null;
  }
  async rasterSymbol(id: number, frame = 1): Promise<Raster | null> {
    return this.rasterCompiled(this.compile(id, frame));
  }
  /** Freeze each retained child at its own frame; raw rasterSymbol remains authored-frame access. */
  async rasterClip(clip: ArtClip): Promise<Raster | null> {
    return this.rasterCompiled(this.compile(clip.id, clip.frame, new Set(), clip));
  }
  private async rasterCompiled(compiled: { body: string; bounds: Bounds } | null) {
    if (!compiled) return null;
    const b = compiled.bounds;
    if (b.width <= 0 || b.height <= 0 || b.width > 2500 || b.height > 2500) return null;
    const pad = 2,
      bounds = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${bounds.width}" height="${bounds.height}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}">${compiled.body}</svg>`;
    return rasterSvg(svg, bounds);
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
  partClip(tank: Tank, part: TankPart) {
    return this.poses.partClip(tank, part);
  }
  livePart(tank: Tank, part: TankPart) {
    return this.part(part.type, tank.artAge + tank.phase, part.y);
  }
  forcefieldRadius(tank: Tank) {
    return this.poses.forcefieldRadius(tank);
  }
  forcefieldPartClip(tank: Tank, part: TankPart) {
    return this.poses.forcefieldPartClip(tank, part);
  }
  /** Exact width/height bounds for a supported retained clip and its parent-space matrix.
   * Separate from the continuous metrics; field population/ownership is the caller's work.
   */
  clipScriptTwipBounds(pose: ArtClip, matrix?: ArtMatrix) {
    return scriptTwipBounds(this.art, pose.id, pose.age, matrix, undefined, [], 0, pose);
  }
  clipScriptBounds(pose: ArtClip) {
    return scriptBounds(this.art, pose.id, pose.age, undefined, undefined, [], 0, pose);
  }
  protectionRadius = (tank: Tank) => tankProtectionRadius(this.poses, tank);
  tankDisplayBounds = (tank: Tank) => tankDisplayBounds(this.poses, tank);
  tankDisplayWidth = (tank: Tank) => tankDisplayWidth(this.poses, tank);
  statusClip(tank: Tank, index: number) {
    return this.poses.statusClip(tank, index);
  }
  infectionClip(tank: Tank) {
    return this.poses.infectionClip(tank);
  }
  hitClip(clip: ArtClip, x: number, y: number, inverse?: ContactMatrix): boolean {
    return hitClip(this.art, clip, x, y, inverse);
  }
  hitTest = (t: Tank, x: number, y: number) => hitTest(this.poses, t, x, y);
  hitPart = (t: Tank, p: TankPart, x: number, y: number) => hitPart(this.poses, t, p, x, y);
  hitDesignPart(p: TankPart, x: number, y: number) {
    const local = rotate({ x: (x - p.x) / p.scale, y: (y - p.y) / p.scale }, -p.rotation);
    return alphaHit(this.part(p.type, 0, p.y), local.x, local.y);
  }
  hitProjectile = (b: Projectile, x: number, y: number) => projectileContact(b, x, y);
  projectileBounds = (b: Projectile, owner?: { x: number; y: number }): Bounds =>
    authoredProjectileBounds(b, owner) ?? projectileShapeBounds(b);
  preview(design: TankDesign, size = 130): string {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * 2;
    const ctx = canvas.getContext('2d')!;
    const extent = Math.max(
      24,
      ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale),
    );
    const s = Math.min(1.5, (size - 16) / (extent * 2));
    ctx.translate(size, size);
    ctx.scale(s * 2, s * 2);
    for (const p of design.parts) this.drawPart(ctx, p);
    return canvas.toDataURL('image/png');
  }
  drawPart(ctx: CanvasRenderingContext2D, p: TankPart, purpose: 'poster' | 'class' = 'poster') {
    const r = purpose === 'class' ? this.classBody(p.type) : this.part(p.type, 0, p.y);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate((p.rotation * Math.PI) / 180);
    ctx.scale(p.scale, p.scale);
    ctx.drawImage(r.canvas, r.x, r.y, r.width, r.height);
    ctx.restore();
  }
  dispose() {
    this.frames.clear();
    this.leaves.clear();
    this.art.clearCache();
    this.classFrames.clear();
    this.classPoses.clear();
    this.positivePosters.clear();
    this.poses.dispose();
  }
}
function alphaHit(r: Raster, x: number, y: number) {
  const px = Math.floor((x - r.x) * r.resolution),
    py = Math.floor((y - r.y) * r.resolution);
  return (
    px >= 0 &&
    py >= 0 &&
    px < r.canvas.width &&
    py < r.canvas.height &&
    (r.pixels[(py * r.canvas.width + px) * 4 + 3] ?? 0) > 16
  );
}
/** An authored empty frame stays empty; never substitute a generic body. */
function emptyRaster(): Raster {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return {
    canvas,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    pixels: new Uint8ClampedArray(4),
    resolution: 1,
    url: canvas.toDataURL(),
  };
}
async function rasterSvg(svg: string, bounds: Bounds): Promise<Raster> {
  const url = svgUrl(svg),
    img = new Image();
  img.src = url;
  await img.decode();
  const resolution = 2,
    canvas = document.createElement('canvas');
  canvas.width = Math.ceil(bounds.width * resolution);
  canvas.height = Math.ceil(bounds.height * resolution);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return {
    ...bounds,
    canvas,
    pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    resolution,
    url,
  };
}
