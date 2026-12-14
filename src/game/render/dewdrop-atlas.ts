/**
 * Dewdrop atlas baker: the round-7 mock bubble (`shellFilm`, shell 'D', in
 * design/style-lab/styles/_film-kit.js) baked once per light bucket, size class and layer, so the
 * game can draw a bubble as two sprites instead of a dozen gradient fills. Render only: nothing in
 * core, simulation or rules may import this file. Plan: docs/art-direction-plan.md section 3.
 * Decisions 141, 142, 143, 147, 153, 157, 158.
 *
 * Two layers per size class, drawn at the same centre:
 *  - body: contact shadow, lens, body colour, underside shade, fresnel rim, crisp edge. The bubble
 *    colour (player, enemy or piñata) is baked in; sprites are drawn untinted (#157). The weapon
 *    set swaps this layer for the gold ring (#161, dewdrop-weapon.ts).
 *  - film: thin-film band, bounce blob, crescent and window blob. The runtime counter-rotates it so
 *    the light stays up and to the left.
 * At light 0 the rim keeps the normal blend; the mock's brighter rim there is a blend leak (#158).
 */
import { BufferImageSource, Rectangle, Texture } from 'pixi.js';
import { clamp } from '../core/math';
import { dewdropPalette, mixColor, type DewdropPalette } from './dewdrop-palette';
import { drawWeaponRingBody } from './dewdrop-weapon';

/** Bake radius in px of each size class. */
export const DEWDROP_SIZE_CLASSES = [12, 24, 48, 96, 192] as const;
export const DEWDROP_LIGHT_STEPS = 9;
/**
 * A frame reaches 1.4 radii from the centre: the contact shadow ring ends at 1.3 radii around a
 * centre 0.09 radii lower, so it reaches 1.39 below the bubble. A tighter frame cut it off.
 */
const PAD = 1.4;
const GAP = 2;
const MAX_WIDTH = 1100;
/** World angle of the key light (up and to the left), as in the mock. */
const LIGHT_ANGLE = -2.3;
const TAU = Math.PI * 2;
// Mock SHELL.D numbers.
const SHELL_D = { f: 0.2, body: 0.09, shade: 0.16, bounce: 0.14, edgeW: 0.018 };

export type DewdropLayer = 'body' | 'film';

export type DewdropFrame = {
  layer: DewdropLayer;
  /** Index into DEWDROP_SIZE_CLASSES. */
  sizeClass: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Bake radius in px; the bubble centre is the middle of the frame. */
  radius: number;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Light bucket 0 to 8 for a light value; out of range is clamped. */
export function lightBucket(light: number): number {
  return Math.round(clamp(light, 0, 1) * (DEWDROP_LIGHT_STEPS - 1));
}
export function bucketLight(bucket: number): number {
  return bucket / (DEWDROP_LIGHT_STEPS - 1);
}

/** Smallest size class that is at least `radiusPx`, else the largest. */
export function sizeClassFor(radiusPx: number): number {
  // A plain loop: this runs for every bubble of every tank every frame, so it makes no closure.
  const classes = DEWDROP_SIZE_CLASSES;
  for (let i = 0; i < classes.length; i++) if (classes[i]! >= radiusPx) return i;
  return classes.length - 1;
}

/** Side in px of the square frame of one size class. */
export function frameSide(radius: number): number {
  return 2 * Math.ceil(PAD * radius) + 2;
}

/** Shelf-packed positions of the 10 frames (5 classes, 2 layers) in one canvas. */
export function layoutDewdropAtlas(): { width: number; height: number; frames: DewdropFrame[] } {
  const frames: DewdropFrame[] = [];
  let x = 0;
  let y = 0;
  let shelf = 0;
  let width = 0;
  // Largest first, so every shelf is as tall as its first frame.
  for (let sizeClass = DEWDROP_SIZE_CLASSES.length - 1; sizeClass >= 0; sizeClass--) {
    const radius = DEWDROP_SIZE_CLASSES[sizeClass]!;
    const side = frameSide(radius);
    for (const layer of ['body', 'film'] as const) {
      if (x > 0 && x + side > MAX_WIDTH) {
        y += shelf + GAP;
        x = 0;
        shelf = 0;
      }
      frames.push({ layer, sizeClass, x, y, w: side, h: side, radius });
      x += side + GAP;
      shelf = Math.max(shelf, side);
      width = Math.max(width, x - GAP);
    }
  }
  const up4 = (n: number) => Math.ceil(n / 4) * 4;
  return { width: up4(width), height: up4(y + shelf), frames };
}

// Colour helpers on Pixi numbers.
const rgbaOf = (color: number, a: number) =>
  `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${a})`;
const lighten = (color: number, t: number) => mixColor(color, 0xffffff, t);
const darken = (color: number, t: number) => mixColor(color, 0, t);

/**
 * The even water tone the lens shows: the middle of the background gradient at this light.
 * Step 3 may replace this with its own even tone.
 */
export function lensTone(light: number): number {
  const stops = dewdropPalette(light).bg.stops;
  const at = 0.5;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (at <= b.at) return mixColor(a.color, b.color, (at - a.at) / (b.at - a.at));
  }
  return stops[stops.length - 1]!.color;
}

type Ctx = CanvasRenderingContext2D;

/** The mock's `looks`: cross-fades the glow look (additive) and the light-water look (normal). */
function looks(
  g: Ctx,
  wL: number,
  fn: (mode: GlobalCompositeOperation) => void,
  only: FilmShare = 'all',
) {
  for (const [isLight, a] of [
    [false, 1 - wL],
    [true, wL],
  ] as const) {
    if (a < 0.002) continue;
    if (only === 'normal' && !isLight) continue;
    if (only === 'additive' && isLight) continue;
    g.save();
    g.globalAlpha *= a;
    fn(isLight ? 'source-over' : 'lighter');
    g.restore();
  }
}

/** The mock's soft elliptical blob. `rgb` is "r,g,b". */
function blob(
  g: Ctx,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ang: number,
  rgb: string,
  a: number,
) {
  g.save();
  g.translate(cx, cy);
  g.rotate(ang);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  const cs = (al: number) => `rgba(${rgb},${al})`;
  gr.addColorStop(0, cs(a));
  gr.addColorStop(0.45, cs(a * 0.42));
  gr.addColorStop(1, cs(0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, rx, 0, TAU);
  g.fill();
  g.restore();
}

/** Mock conic rainbow: the film stops mirrored so the colour is strongest at the bottom. */
function conic(g: Ctx, pal: DewdropPalette, cx: number, cy: number, start: number, a: number) {
  const hc = (h: number, l: number, al: number) =>
    `hsla(${((h % 360) + 360) % 360},100%,${clamp(l + pal.lOff, 6, 92)}%,${clamp(al, 0, 1)})`;
  const stops = pal.filmStops;
  const full = [
    ...stops,
    ...stops
      .slice(0, -1)
      .reverse()
      .map((s) => ({ ...s, at: 1 - s.at })),
  ];
  const c = g.createConicGradient(start, cx, cy);
  for (const s of full) c.addColorStop(s.at, hc(s.hue, s.l, a * s.k));
  return c;
}

function edgeOf(color: number, wL: number) {
  return mixColor(lighten(color, 0.3), darken(color, 0.38), smoothstep(0.45, 0.95, wL));
}

/** Body layer, centred on (x, y) with radius r at 1:1, in the bubble colour `color` (#157). */
export function drawDewdropBody(
  g: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  color: number,
) {
  const wL = dewdropPalette(light).lightMix;
  const ux = Math.cos(LIGHT_ANGLE);
  const uy = Math.sin(LIGHT_ANGLE);
  const edge = edgeOf(color, wL);
  const ink = wL > 0.5 ? '8,50,90' : '2,10,30';
  const P = SHELL_D;
  g.save();
  // a faint contact shadow ring just outside the shell, only in light water
  if (wL > 0.02) {
    const sx = x + r * 0.05;
    const sy = y + r * 0.09;
    const sg = g.createRadialGradient(sx, sy, 0, sx, sy, r * 1.3);
    sg.addColorStop(0, 'rgba(4,30,55,0)');
    sg.addColorStop(0.66, 'rgba(4,30,55,0)');
    sg.addColorStop(0.8, `rgba(4,30,55,${0.1 * wL})`);
    sg.addColorStop(1, 'rgba(4,30,55,0)');
    g.fillStyle = sg;
    g.beginPath();
    g.arc(sx, sy, r * 1.3, 0, TAU);
    g.fill();
  }
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.clip();
  // small drops stay light so dense tanks do not turn muddy
  const bk = 0.4 + 0.6 * smoothstep(10, 70, r);
  if (r > 16) {
    // The lens: the even water tone, brightened and shifted toward the key light.
    const tone = lensTone(light);
    const lift = (c: number) => Math.min(255, Math.round(c * 1.12));
    const lensColor =
      (lift((tone >> 16) & 255) << 16) | (lift((tone >> 8) & 255) << 8) | lift(tone & 255);
    const prevAlpha = g.globalAlpha;
    g.globalAlpha = prevAlpha * lerp(0.45, 0.32, wL) * bk;
    g.fillStyle = rgbaOf(lensColor, 1);
    g.beginPath();
    g.arc(x + ux * r * 0.1, y + uy * r * 0.1, r, 0, TAU);
    g.fill();
    g.globalAlpha = prevAlpha;
  }
  // a whisper of body colour
  const bc = wL > 0.5 ? darken(color, 0.05) : lighten(color, 0.45);
  const body = g.createRadialGradient(x - ux * r * 0.15, y - uy * r * 0.15, 0, x, y, r);
  body.addColorStop(0, rgbaOf(bc, P.body * 0.5 * bk));
  body.addColorStop(1, rgbaOf(bc, P.body * (1 + wL) * bk));
  g.fillStyle = body;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  // soft shade on the side away from the light; dewdrops are a little darker underneath
  const hx = x + ux * r * 0.5;
  const hy = y + uy * r * 0.5;
  const sh = g.createRadialGradient(hx, hy, 0, hx, hy, r * 1.7);
  sh.addColorStop(0, `rgba(${ink},0)`);
  sh.addColorStop(0.5, `rgba(${ink},0)`);
  sh.addColorStop(1, `rgba(${ink},${P.shade * (1 + 0.5 * wL + 0.5 * 4 * wL * (1 - wL)) * bk})`);
  g.fillStyle = sh;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
  // fresnel rim: dense at the very edge, fading inward within a sliver of the radius
  const fr = g.createRadialGradient(x, y, r * (1 - P.f), x, y, r);
  const mid = 4 * wL * (1 - wL);
  const eK = 1 + 0.45 * mid;
  const eA = Math.min(1, lerp(0.6, 0.62, wL) * eK);
  fr.addColorStop(0, rgbaOf(edge, 0));
  fr.addColorStop(0.45, rgbaOf(edge, 0.1 * eA));
  fr.addColorStop(0.7, rgbaOf(edge, 0.3 * eA));
  fr.addColorStop(0.88, rgbaOf(edge, 0.62 * eA));
  fr.addColorStop(1, rgbaOf(edge, eA));
  g.fillStyle = fr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  // thin crisp outer edge
  g.lineWidth = Math.max(0.9, r * P.edgeW * (eK > 1 ? 1.5 : 1));
  g.strokeStyle = rgbaOf(edge, Math.min(1, (wL > 0.5 ? 0.55 : 0.5) * eK));
  g.beginPath();
  g.arc(x, y, r * 0.996, 0, TAU);
  g.stroke();
  g.restore();
}

/** Which blend share of the film to draw: the glow look (additive), the light-water look (normal), or both. */
export type FilmShare = 'all' | 'normal' | 'additive';

/**
 * Film and highlight layer. Seed 0.5 in the mock: no hue shift. The baker draws the 'normal' share
 * (film weighted wL, plus the reflections) and the 'additive' share (film weighted 1 - wL, no
 * reflections) on two canvases and composes them with `composePremultiplied`.
 */
export function drawDewdropFilm(
  g: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  share: FilmShare = 'all',
) {
  const pal = dewdropPalette(light);
  const wL = pal.lightMix;
  const st = pal.shellIri;
  const Lg = LIGHT_ANGLE;
  const down = Math.PI / 2;
  const ux = Math.cos(Lg);
  const uy = Math.sin(Lg);
  g.save();
  // subtle thin-film colour, living only inside the rim falloff
  const band = (mode: GlobalCompositeOperation) => {
    g.globalCompositeOperation = mode;
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.clip();
    if (r > 20) g.filter = `blur(${Math.max(0.4, r * 0.02)}px)`;
    for (let i = 0; i < 4; i++) {
      g.lineWidth = r * 0.045;
      g.strokeStyle = conic(g, pal, x, y, down, 0.3 * st * Math.pow(1 - i / 4, 2.4));
      g.beginPath();
      g.arc(x, y, r * (0.985 - i * 0.022), 0, TAU);
      g.stroke();
    }
    g.restore();
  };
  looks(g, wL, band, share);
  if (share === 'additive') {
    g.restore();
    return;
  }
  // reflections
  blob(
    g,
    x - ux * r * 0.6,
    y - uy * r * 0.6,
    r * 0.26,
    r * 0.07,
    Lg + Math.PI / 2,
    wL > 0.5 ? '255,255,255' : '190,235,255',
    SHELL_D.bounce,
  );
  const R1 = r * 0.8;
  const a = 0.62;
  const th = r * 0.09;
  const cu = 2 * (R1 - th) - R1 * Math.cos(a);
  const cg = g.createConicGradient(Lg - a, x, y);
  const sp = a / Math.PI;
  cg.addColorStop(0, 'rgba(255,255,255,0)');
  cg.addColorStop(sp * 0.5, 'rgba(255,255,255,0.85)');
  cg.addColorStop(sp, 'rgba(255,255,255,0)');
  cg.addColorStop(1, 'rgba(255,255,255,0)');
  g.save();
  g.shadowColor = 'rgba(255,255,255,.8)';
  g.shadowBlur = Math.max(1, r * 0.04);
  g.fillStyle = cg;
  g.beginPath();
  g.arc(x, y, R1, Lg - a, Lg + a);
  g.quadraticCurveTo(
    x + ux * cu,
    y + uy * cu,
    x + Math.cos(Lg - a) * R1,
    y + Math.sin(Lg - a) * R1,
  );
  g.closePath();
  g.fill();
  g.restore();
  blob(
    g,
    x + ux * r * 0.47,
    y + uy * r * 0.47,
    r * 0.06,
    r * 0.04,
    Lg + Math.PI / 2,
    '255,255,255',
    0.9,
  );
  g.restore();
}

/** What the atlas needs from a canvas: the real one or a test stub. */
export type AtlasCanvas = {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D | null;
};
/** What the atlas needs from a texture. */
export type AtlasTexture = { destroy(destroySource?: boolean): void };
/** The baked atlas: premultiplied RGBA bytes, row by row. */
export type AtlasPixels = { width: number; height: number; data: Uint8Array };

/**
 * Premultiplied RGBA from the normal canvas A and the additive canvas B (both straight alpha, as
 * `getImageData` gives): rgb = A.rgb * A.a + B.rgb * B.a clamped to 255, alpha = A.a. Drawn with the
 * normal blend, where A is transparent this adds B's light to what is behind, like the mock's
 * additive look. `b` may be null when there is no additive share.
 */
export function composePremultiplied(
  a: ArrayLike<number>,
  b: ArrayLike<number> | null,
): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i += 4) {
    const aa = a[i + 3]! / 255;
    const ba = b ? b[i + 3]! / 255 : 0;
    for (let c = 0; c < 3; c++) {
      out[i + c] = Math.min(255, Math.round(a[i + c]! * aa + (b ? b[i + c]! * ba : 0)));
    }
    out[i + 3] = a[i + 3]!;
  }
  return out;
}

/**
 * Which look a baked set has: the round Dewdrop bubble ('bubble', coloured per side) or the gold
 * ring of weapon bubbles ('weapon', #161). Each set bakes its own canvas; the film is shared.
 */
export type DewdropSet = 'bubble' | 'weapon';

const BODY_PAINTERS: Record<
  DewdropSet,
  (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    light: number,
    color: number,
  ) => void
> = { bubble: drawDewdropBody, weapon: drawWeaponRingBody };

export type DewdropAtlasOptions<T extends AtlasTexture = Texture> = {
  createCanvas?: (width: number, height: number) => AtlasCanvas;
  /** Makes the texture of one frame; all frames of one bake get the same `pixels` object. */
  makeTexture?: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  mipmaps?: boolean;
  /** How many (light bucket, colour) canvases stay alive. Default `DEWDROP_ATLAS_ENTRIES`. */
  maxBuckets?: number;
};

export type DewdropFrames<T> = {
  bucket: number;
  /** Textures by size class index. */
  body: Record<number, T>;
  film: Record<number, T>;
};

type Baked<T> = { frames: DewdropFrames<T>; textures: T[] };

export function defaultCanvas(width: number, height: number): AtlasCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Default LRU size: 4 sets (player, enemy #159, piñata #160, weapon gold ring #161; #157) x 2 light
 * buckets crossfading during transit, so a crossfade never re-bakes.
 */
export const DEWDROP_ATLAS_ENTRIES = 8;

const sources = new WeakMap<AtlasPixels, BufferImageSource>();

/** One texture per frame over one shared, already premultiplied source. */
export function pixiTexture(pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean): Texture {
  let source = sources.get(pixels);
  if (!source) {
    source = new BufferImageSource({
      resource: pixels.data,
      width: pixels.width,
      height: pixels.height,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      autoGenerateMipmaps: mipmaps,
    });
    sources.set(pixels, source);
  }
  return new Texture({ source, frame: new Rectangle(frame.x, frame.y, frame.w, frame.h) });
}

/**
 * Lazy atlas: the first request for a light bucket and colour bakes all five size classes and both
 * layers into one canvas. Only the newest `maxBuckets` stay alive.
 */
export class DewdropAtlas<T extends AtlasTexture = Texture> {
  private readonly cache = new Map<string, Baked<T>>();
  private readonly createCanvas: (width: number, height: number) => AtlasCanvas;
  private readonly makeTexture: (pixels: AtlasPixels, frame: DewdropFrame, mipmaps: boolean) => T;
  private readonly mipmaps: boolean;
  private readonly maxBuckets: number;
  private bakes = 0;
  readonly layout = layoutDewdropAtlas();

  constructor(options: DewdropAtlasOptions<T> = {}) {
    this.createCanvas = options.createCanvas ?? defaultCanvas;
    this.makeTexture = options.makeTexture ?? (pixiTexture as unknown as typeof this.makeTexture);
    this.mipmaps = options.mipmaps ?? false;
    this.maxBuckets = options.maxBuckets ?? DEWDROP_ATLAS_ENTRIES;
  }

  private key(bucket: number, color: number, set: DewdropSet) {
    return `${bucket}:${set}:${color}`;
  }

  /** How many bakes have run. */
  get bakeCount() {
    return this.bakes;
  }
  /** How many canvases are alive. */
  get size() {
    return this.cache.size;
  }
  /** Whether the bucket of this light is baked in this colour now. */
  has(light: number, color: number, set: DewdropSet = 'bubble') {
    return this.cache.has(this.key(lightBucket(light), color, set));
  }

  /**
   * Frames of this light in the colour `color` (player, enemy, piñata or weapon gold), baked in
   * (#157). `set` picks the body look: the round bubble or the weapon's gold ring (#161).
   */
  frames(light: number, color: number, set: DewdropSet = 'bubble'): DewdropFrames<T> {
    const bucket = lightBucket(light);
    const key = this.key(bucket, color, set);
    const hit = this.cache.get(key);
    if (hit) {
      // Most recently used goes last.
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.frames;
    }
    const baked = this.bake(bucket, color, set);
    this.cache.set(key, baked);
    while (this.cache.size > this.maxBuckets) {
      const oldest = this.cache.keys().next().value!;
      this.release(this.cache.get(oldest)!);
      this.cache.delete(oldest);
    }
    return baked.frames;
  }

  private bake(bucket: number, color: number, set: DewdropSet): Baked<T> {
    this.bakes++;
    const { width, height, frames } = this.layout;
    const g = this.createCanvas(width, height).getContext('2d');
    if (!g) throw new Error('Dewdrop atlas needs a 2D canvas');
    const light = bucketLight(bucket);
    // The glow share of the film goes on a second canvas, only when this light has one.
    const hasGlow = 1 - dewdropPalette(light).lightMix >= 0.002;
    const glow = hasGlow ? this.createCanvas(width, height).getContext('2d') : null;
    if (hasGlow && !glow) throw new Error('Dewdrop atlas needs a 2D canvas');
    for (const frame of frames) {
      const cx = frame.x + frame.w / 2;
      const cy = frame.y + frame.h / 2;
      if (frame.layer === 'body') BODY_PAINTERS[set](g, cx, cy, frame.radius, light, color);
      else {
        drawDewdropFilm(g, cx, cy, frame.radius, light, 'normal');
        if (glow) drawDewdropFilm(glow, cx, cy, frame.radius, light, 'additive');
      }
    }
    const pixels: AtlasPixels = {
      width,
      height,
      data: composePremultiplied(
        g.getImageData(0, 0, width, height).data,
        glow ? glow.getImageData(0, 0, width, height).data : null,
      ),
    };
    const out: DewdropFrames<T> = { bucket, body: {}, film: {} };
    const textures: T[] = [];
    for (const frame of frames) {
      const texture = this.makeTexture(pixels, frame, this.mipmaps);
      textures.push(texture);
      out[frame.layer][frame.sizeClass] = texture;
    }
    return { frames: out, textures };
  }

  private release(baked: Baked<T>) {
    // The textures share one source: destroy it with the last one.
    baked.textures.forEach((texture, i) => texture.destroy(i === baked.textures.length - 1));
  }

  destroy() {
    for (const baked of this.cache.values()) this.release(baked);
    this.cache.clear();
  }
}
