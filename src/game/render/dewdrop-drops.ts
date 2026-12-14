/**
 * Dewdrop drop baker (art plan step 6): the solid coloured drops of the round-7 gameplay frame
 * (board 23), baked once per light bucket, colour and kind. The mock code is `pickup()` and the
 * non-big branch of `projectile()` in design/style-lab/styles/_film-kit.js. A drop is the static
 * parts of that code: the glow, the solid body, the dark outline and the core or centre dot. The
 * mock's trail and its `film` call are not baked: the trail is drawn from drop sprites and the film
 * is the atlas film sprite placed on top at runtime. The colour is baked in, no tint (#157).
 * Render only: nothing in core may import it. Decisions 157, 164 (pickups are green drops).
 *
 * The additive parts ('lighter' in the dark water, the shot core always) go to a second canvas and
 * are composed exactly as `DewdropAtlas` composes its film.
 */
import { Texture } from 'pixi.js';
import {
  composePremultiplied,
  defaultCanvas,
  lightBucket,
  bucketLight,
  pixiTexture,
  type AtlasCanvas,
  type AtlasPixels,
  type AtlasTexture,
  type DewdropFrame,
} from './dewdrop-atlas';
import { dewdropPalette, mixColor } from './dewdrop-palette';

/** Bake radius in px of each drop size class: the shot's radius, or the pickup's (mock `p.r`). */
export const DROP_SIZE_CLASSES = [3, 6, 12, 24, 48] as const;
/** The two kinds of drop: a normal shot (#157) and a growth bubble (#166). */
export type DropKind = 'shot' | 'pickup';
/** A frame reaches this many radii from the centre: where the glow ends (mock 2.6r and 3.2r). */
export const DROP_PAD: Record<DropKind, number> = { shot: 2.6, pickup: 3.2 };
/** Drop sets x 2 light buckets crossfading during transit: player shot, enemy shot, pickup. */
export const DROP_ATLAS_ENTRIES = 6;
const GAP = 2;
const TAU = Math.PI * 2;

/** Smallest drop class that is at least `radiusPx`, else the largest. */
export function dropClassFor(radiusPx: number): number {
  const classes = DROP_SIZE_CLASSES;
  for (let i = 0; i < classes.length; i++) if (classes[i]! >= radiusPx) return i;
  return classes.length - 1;
}

/** Side in px of the square frame of a drop of bake radius `radius`. */
export function dropFrameSide(kind: DropKind, radius: number): number {
  return 2 * Math.ceil(DROP_PAD[kind] * radius) + 2;
}

/** Frames of one drop kind, one per size class, shelf-packed in one canvas. */
export function layoutDrops(kind: DropKind): {
  width: number;
  height: number;
  frames: DewdropFrame[];
} {
  const frames: DewdropFrame[] = [];
  let x = 0;
  for (let sizeClass = 0; sizeClass < DROP_SIZE_CLASSES.length; sizeClass++) {
    const radius = DROP_SIZE_CLASSES[sizeClass]!;
    const side = dropFrameSide(kind, radius);
    frames.push({ layer: 'body', sizeClass, x, y: 0, w: side, h: side, radius });
    x += side + GAP;
  }
  const up4 = (n: number) => Math.ceil(n / 4) * 4;
  const side = dropFrameSide(kind, DROP_SIZE_CLASSES[DROP_SIZE_CLASSES.length - 1]!);
  return { width: up4(x - GAP), height: up4(side), frames };
}

/**
 * The least share of the mock's solid body and outline (`projOutline`, `pickupSolid`: 0 in the
 * darkest water) a drop keeps, so it stays a coloured drop with a ring at every light.
 */
export const SOLID_FLOOR = 0.6;
/** The thinnest outline of a baked drop in px: the smallest classes keep a visible ring. */
export const MIN_RING_PX = 1.4;
/** The ink of a drop's outline in the light water. */
const INK = 0x041e34;

/** How a shot's body is painted at a light: the same for the baked drop and for Graphics pieces. */
export type ShotStyle = {
  /** The side colour after the mock's darkening in the light water. */
  col: number;
  fill: number;
  fillAlpha: number;
  ring: number;
  ringAlpha: number;
};

/** The body and outline of a shot of side colour `color` at `light` (mock `projectile()`). */
export function shotStyle(light: number, color: number): ShotStyle {
  const p = dewdropPalette(light);
  const col = p.uiLight ? darken(color, 0.15) : color;
  const po = Math.max(p.projOutline, SOLID_FLOOR);
  return {
    col,
    fill: darken(col, 0.1),
    fillAlpha: 0.75 * po,
    // Dark ink on light water; on dark water a lighter ring of the colour is what shows.
    ring: p.uiLight ? INK : lighten(col, 0.4),
    ringAlpha: 0.8 * po,
  };
}

/** Whether the glow of a drop is drawn additively: in the dark water ('lighter'), not in the light. */
export function glowIsAdditive(uiLight: boolean): boolean {
  return !uiLight;
}

const rgba = (color: number, a: number) =>
  `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${a})`;
const darken = (color: number, t: number) => mixColor(color, 0, t);
const lighten = (color: number, t: number) => mixColor(color, 0xffffff, t);

type Ctx = CanvasRenderingContext2D;

function disc(g: Ctx, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

/** A radial glow of `color` out to `reach`, at `alpha` in the middle. */
function glow(g: Ctx, x: number, y: number, reach: number, color: number, alpha: number) {
  const gl = g.createRadialGradient(x, y, 0, x, y, reach);
  gl.addColorStop(0, rgba(color, alpha));
  gl.addColorStop(1, rgba(color, 0));
  g.fillStyle = gl;
  disc(g, x, y, reach);
  g.fill();
}

/**
 * The mock's `projectile()`, non-big, without trail or film: glow (normal in the light water,
 * additive in the dark), body `darken(col, 0.1)` at 0.75 share, dark outline, bright core
 * (always additive). `normal` and `add` are the two canvases' contexts; `color` is the side colour.
 */
export function drawShotDrop(
  normal: Ctx,
  add: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  color: number,
) {
  const p = dewdropPalette(light);
  const style = shotStyle(light, color);
  const col = style.col;
  glow(glowIsAdditive(p.uiLight) ? add : normal, x, y, r * 2.6, col, 0.5 * p.trailK);
  normal.fillStyle = rgba(style.fill, style.fillAlpha);
  disc(normal, x, y, r * 1.02);
  normal.fill();
  normal.lineWidth = Math.max(MIN_RING_PX, r * 0.14);
  normal.strokeStyle = rgba(style.ring, style.ringAlpha);
  disc(normal, x, y, r * 1.05);
  normal.stroke();
  const core = add.createRadialGradient(x, y, 0, x, y, r * 0.6);
  core.addColorStop(0, 'rgba(255,240,248,.9)');
  core.addColorStop(1, rgba(col, 0));
  add.fillStyle = core;
  disc(add, x, y, r * 0.6);
  add.fill();
}

/**
 * The mock's `pickup()` without film: glow, coloured body with a dark edge (`pickupSolid`), and the
 * centre dot. `r` is the mock's `p.r`; the body is 1.25 r.
 */
export function drawPickupDrop(
  normal: Ctx,
  add: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  color: number,
) {
  const p = dewdropPalette(light);
  glow(glowIsAdditive(p.uiLight) ? add : normal, x, y, r * 3.2, color, p.uiLight ? 0.35 : 0.25);
  // As in the mock, but the solid share never drops below SOLID_FLOOR: in the dark water the
  // pickup keeps its green body and a ring instead of only a glow.
  const ps = Math.max(p.pickupSolid, SOLID_FLOOR);
  normal.fillStyle = rgba(darken(color, 0.12), 0.62 * ps);
  disc(normal, x, y, r * 1.25);
  normal.fill();
  normal.lineWidth = Math.max(MIN_RING_PX, r * 0.13);
  normal.strokeStyle = rgba(p.uiLight ? INK : lighten(color, 0.4), 0.8 * ps);
  disc(normal, x, y, r * 1.27);
  normal.stroke();
  normal.fillStyle = rgba(p.uiLight ? 0xffffff : lighten(color, 0.6), 0.9);
  disc(normal, x, y, r * 0.28);
  normal.fill();
}

const PAINTERS: Record<DropKind, typeof drawShotDrop> = {
  shot: drawShotDrop,
  pickup: drawPickupDrop,
};

/** The baked drops of one light bucket, colour and kind: a texture per size class. */
export type DropFrames<T> = { bucket: number; drop: Record<number, T> };

export type DropAtlasOptions<T extends AtlasTexture = Texture> = {
  createCanvas?: (width: number, height: number) => AtlasCanvas;
  makeTexture?: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  /** How many (light bucket, kind, colour) canvases stay alive. Default `DROP_ATLAS_ENTRIES`. */
  maxBuckets?: number;
};

/**
 * Lazy cache of baked drops, newest entries kept (like `DewdropAtlas`, whose canvas and texture
 * plumbing it reuses; the layout and painters differ, so it is its own small class).
 */
export class DropAtlas<T extends AtlasTexture = Texture> {
  private readonly cache = new Map<string, { frames: DropFrames<T>; textures: T[] }>();
  private readonly createCanvas: (width: number, height: number) => AtlasCanvas;
  private readonly makeTexture: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  private readonly maxBuckets: number;
  private bakes = 0;
  private readonly layouts = {
    shot: layoutDrops('shot'),
    pickup: layoutDrops('pickup'),
  };

  constructor(options: DropAtlasOptions<T> = {}) {
    this.createCanvas = options.createCanvas ?? defaultCanvas;
    this.makeTexture = options.makeTexture ?? (pixiTexture as unknown as typeof this.makeTexture);
    this.maxBuckets = options.maxBuckets ?? DROP_ATLAS_ENTRIES;
  }

  /** The cache key of a bake. */
  static key(bucket: number, kind: DropKind, color: number) {
    return `${bucket}:${kind}:${color}`;
  }
  get bakeCount() {
    return this.bakes;
  }
  get size() {
    return this.cache.size;
  }
  has(light: number, kind: DropKind, color: number) {
    return this.cache.has(DropAtlas.key(lightBucket(light), kind, color));
  }

  /** The drops of this light, kind and colour; bakes on the first request. */
  frames(light: number, kind: DropKind, color: number): DropFrames<T> {
    const bucket = lightBucket(light);
    const key = DropAtlas.key(bucket, kind, color);
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.frames;
    }
    const baked = this.bake(bucket, kind, color);
    this.cache.set(key, baked);
    while (this.cache.size > this.maxBuckets) {
      const oldest = this.cache.keys().next().value!;
      this.release(this.cache.get(oldest)!);
      this.cache.delete(oldest);
    }
    return baked.frames;
  }

  private bake(bucket: number, kind: DropKind, color: number) {
    this.bakes++;
    const { width, height, frames } = this.layouts[kind];
    const normal = this.createCanvas(width, height).getContext('2d');
    const add = this.createCanvas(width, height).getContext('2d');
    if (!normal || !add) throw new Error('Dewdrop drops need a 2D canvas');
    const light = bucketLight(bucket);
    for (const frame of frames)
      PAINTERS[kind](
        normal,
        add,
        frame.x + frame.w / 2,
        frame.y + frame.h / 2,
        frame.radius,
        light,
        color,
      );
    const pixels: AtlasPixels = {
      width,
      height,
      data: composePremultiplied(
        normal.getImageData(0, 0, width, height).data,
        add.getImageData(0, 0, width, height).data,
      ),
    };
    const out: DropFrames<T> = { bucket, drop: {} };
    const textures: T[] = [];
    for (const frame of frames) {
      const texture = this.makeTexture(pixels, frame, false);
      textures.push(texture);
      out.drop[frame.sizeClass] = texture;
    }
    return { frames: out, textures };
  }

  private release(baked: { textures: T[] }) {
    // The textures share one source: destroy it with the last one.
    baked.textures.forEach((texture, i) => texture.destroy(i === baked.textures.length - 1));
  }

  destroy() {
    for (const baked of this.cache.values()) this.release(baked);
    this.cache.clear();
  }
}
