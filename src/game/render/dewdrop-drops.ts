/**
 * Dewdrop drop baker (art plan step 6): the green growth bubbles of the round-7 gameplay frame
 * (board 23), baked once per light bucket and colour. The mock code is `pickup()` in
 * design/style-lab/styles/_film-kit.js. A drop is the static parts of that code: the glow, the
 * solid body, the dark outline and the centre dot. The mock's `film` call is not baked: the film is
 * the atlas film sprite placed on top at runtime. The colour is baked in, no tint (#157). Render
 * only: nothing in core may import it. Decisions 157, 164 (pickups are green drops).
 *
 * The additive parts ('lighter' in the dark water) go to a second canvas and are composed exactly
 * as `DewdropAtlas` composes its film.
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

/** Bake radius in px of each drop size class: the pickup's (mock `p.r`). */
export const DROP_SIZE_CLASSES = [3, 6, 12, 24, 48] as const;
/** A frame reaches this many radii from the centre: where the glow ends (mock 3.2r). */
export const DROP_PAD = 3.2;
/** How many (light bucket, colour) bakes stay alive: the light crossfades during transit. */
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
export function dropFrameSide(radius: number): number {
  return 2 * Math.ceil(DROP_PAD * radius) + 2;
}

/** Frames of the drop, one per size class, shelf-packed in one canvas. */
export function layoutDrops(): { width: number; height: number; frames: DewdropFrame[] } {
  const frames: DewdropFrame[] = [];
  let x = 0;
  for (let sizeClass = 0; sizeClass < DROP_SIZE_CLASSES.length; sizeClass++) {
    const radius = DROP_SIZE_CLASSES[sizeClass]!;
    const side = dropFrameSide(radius);
    frames.push({ layer: 'body', sizeClass, x, y: 0, w: side, h: side, radius });
    x += side + GAP;
  }
  const up4 = (n: number) => Math.ceil(n / 4) * 4;
  const side = dropFrameSide(DROP_SIZE_CLASSES[DROP_SIZE_CLASSES.length - 1]!);
  return { width: up4(x - GAP), height: up4(side), frames };
}

/**
 * The least share of the mock's solid body and outline (`pickupSolid`: 0 in the darkest water) a
 * drop keeps, so it stays a coloured drop with a ring at every light.
 */
const SOLID_FLOOR = 0.6;
/** The thinnest outline of a baked drop in px: the smallest classes keep a visible ring. */
const MIN_RING_PX = 1.4;
/** The ink of a drop's outline in the light water. */
const INK = 0x041e34;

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
 * The mock's `pickup()` without film: glow (normal in the light water, additive in the dark),
 * coloured body with a dark edge (`pickupSolid`), and the centre dot. `r` is the mock's `p.r`; the
 * body is 1.25 r. `normal` and `add` are the two canvases' contexts.
 */
function drawPickupDrop(
  normal: Ctx,
  add: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  color: number,
) {
  const p = dewdropPalette(light);
  glow(
    glowIsAdditive(p.uiLight) ? add : normal,
    x,
    y,
    r * DROP_PAD,
    color,
    p.uiLight ? 0.35 : 0.25,
  );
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

/** The baked drops of one light bucket and colour: a texture per size class. */
export type DropFrames<T> = { bucket: number; drop: Record<number, T> };

export type DropAtlasOptions<T extends AtlasTexture = Texture> = {
  createCanvas?: (width: number, height: number) => AtlasCanvas;
  makeTexture?: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  /** How many (light bucket, colour) canvases stay alive. Default `DROP_ATLAS_ENTRIES`. */
  maxBuckets?: number;
};

/**
 * Lazy cache of baked drops, newest entries kept (like `DewdropAtlas`, whose canvas and texture
 * plumbing it reuses; the layout and painter differ, so it is its own small class).
 */
export class DropAtlas<T extends AtlasTexture = Texture> {
  private readonly cache = new Map<string, { frames: DropFrames<T>; textures: T[] }>();
  private readonly createCanvas: (width: number, height: number) => AtlasCanvas;
  private readonly makeTexture: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  private readonly maxBuckets: number;
  private bakes = 0;
  private readonly layout = layoutDrops();

  constructor(options: DropAtlasOptions<T> = {}) {
    this.createCanvas = options.createCanvas ?? defaultCanvas;
    this.makeTexture = options.makeTexture ?? (pixiTexture as unknown as typeof this.makeTexture);
    this.maxBuckets = options.maxBuckets ?? DROP_ATLAS_ENTRIES;
  }

  /** The cache key of a bake. */
  static key(bucket: number, color: number) {
    return `${bucket}:${color}`;
  }
  get bakeCount() {
    return this.bakes;
  }
  get size() {
    return this.cache.size;
  }
  has(light: number, color: number) {
    return this.cache.has(DropAtlas.key(lightBucket(light), color));
  }

  /** The drops of this light and colour; bakes on the first request. */
  frames(light: number, color: number): DropFrames<T> {
    const bucket = lightBucket(light);
    const key = DropAtlas.key(bucket, color);
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.frames;
    }
    const baked = this.bake(bucket, color);
    this.cache.set(key, baked);
    while (this.cache.size > this.maxBuckets) {
      const oldest = this.cache.keys().next().value!;
      this.release(this.cache.get(oldest)!);
      this.cache.delete(oldest);
    }
    return baked.frames;
  }

  private bake(bucket: number, color: number) {
    this.bakes++;
    const { width, height, frames } = this.layout;
    const normal = this.createCanvas(width, height).getContext('2d');
    const add = this.createCanvas(width, height).getContext('2d');
    if (!normal || !add) throw new Error('Dewdrop drops need a 2D canvas');
    const light = bucketLight(bucket);
    for (const frame of frames)
      drawPickupDrop(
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
