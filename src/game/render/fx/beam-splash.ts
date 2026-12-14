/**
 * The Dewdrop beam's splash where it touches (art-direction step 10, round-7 mock `impact()` kind
 * 'beam' in design/style-lab/styles/_film-kit.js): a glow, squashed pale rings, a torn arc ring, a
 * fan of short spokes and a spray of droplets. It is drawn by the FxSystem's pooled effects, in the
 * field's own coordinates, so it follows the field layer like the beam does. Render only.
 */
import { Texture } from 'pixi.js';
import { mixColor } from '../dewdrop-palette';
import { fxRandom, fxSeed } from './fx-random';
import type { FxSystem, SpriteSpec } from './fx-system';

/** Ring set and droplet cadence, in render milliseconds. */
export const RING_EVERY_MS = 150;
export const RING_LIFE_MS = 460;
export const TEAR_LIFE_MS = 736;
export const DROP_EVERY_MS = 60;
export const DROP_LIFE_MS = 400;
export const SPOKE_LIFE_MS = 400;
/**
 * A glow sprite is refreshed every frame the beam touches (so it stays at full alpha); when the
 * beam lets go it fades out over this long, with an ease-out.
 */
export const GLOW_LIFE_MS = 160;
/** Rings squash by this along the beam axis, as in the mock. */
export const RING_SQUASH = 0.55;
/** The arc ring's radius as a share of the splash radius. */
export const TEAR_RADIUS = 0.7;
/** The wash that tints every ring: pale aqua with a hint of the beam colour (decision 145). */
const RING_WASH = 0xeefbff;
const RING_HINT = 0.6;

/** The rings' tint: pale aqua with a hint of the beam's colour, in every light. */
export const ringColor = (color: number): number => mixColor(color, RING_WASH, RING_HINT);

/** The glow's colour: the beam's, washed toward pale aqua in light water (decision 145). */
export const splashColor = (color: number, lightMix: number): number =>
  mixColor(color, 0xcdeef7, 0.62 * lightMix);

export interface BeamSplashSpec {
  /** The beam's uid: its cadence and its glow are keyed by it. */
  key: number;
  /** `col,row` of the field the point is in. */
  field: string;
  x: number;
  y: number;
  /** The beam's heading in radians. */
  angle: number;
  color: number;
  lightMix: number;
  /** Splash radius in px. */
  radius: number;
}

const makeCanvas = (
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('The beam splash needs a 2D canvas');
  return [canvas, g];
};

/** Circle outline texture: its drawn radius, so a sprite scale is radius / this. */
export const RING_TEX_R = 45;
export function bakeRing(): HTMLCanvasElement {
  const size = 112,
    [canvas, g] = makeCanvas(size, size);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(size / 2, size / 2, RING_TEX_R, 0, Math.PI * 2);
  g.stroke();
  return canvas;
}

/** The torn ring's centre line radius in texels. */
export const TEAR_TEX_R = 54;
/** The torn ring's canvas size in texels (texture scale depends on radii only, not on this). */
export const TEAR_TEX_SIZE = 160;
/** The mock's `tearRing`: a wobbling ring with gaps and small ticks at the broken ends. */
export function bakeTear(): HTMLCanvasElement {
  // The canvas is wider than the ring: its wobble and end ticks reach ~69 texels from the centre.
  const size = TEAR_TEX_SIZE,
    [canvas, g] = makeCanvas(size, size),
    c = size / 2,
    R = TEAR_TEX_R,
    seed = 3,
    n = 84;
  const rnd = (a: number, b: number) => {
    const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const point = (j: number) => {
    const an = (j / n) * Math.PI * 2,
      rr =
        R *
        (1 +
          0.07 * Math.sin(an * 5 + seed) +
          0.05 * Math.sin(an * 11 + seed * 2) +
          (rnd(j, seed) - 0.5) * 0.06);
    return [c + Math.cos(an) * rr, c + Math.sin(an) * rr, an];
  };
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(255,255,255,1)';
  const ends: number[][] = [];
  let pen = false;
  for (let j = 0; j <= n; j++) {
    const p = point(j);
    if (rnd(Math.floor(j / 4), seed) < 0.28) {
      if (pen) {
        g.stroke();
        pen = false;
        ends.push(point(j - 1));
      }
      continue;
    }
    if (!pen) {
      g.beginPath();
      g.moveTo(p[0], p[1]);
      pen = true;
      ends.push(p);
    } else g.lineTo(p[0], p[1]);
  }
  if (pen) g.stroke();
  g.lineWidth = 3;
  for (const e of ends) {
    const an = e[2] + 0.35;
    g.beginPath();
    g.moveTo(e[0], e[1]);
    g.lineTo(e[0] + Math.cos(an) * R * 0.12, e[1] + Math.sin(an) * R * 0.12);
    g.stroke();
  }
  return canvas;
}

/** Radius of the fan texture's longest spoke tip, in texels. */
export const FAN_TEX_R = 60;
/** The fan's canvas size in texels. */
export const FAN_TEX_SIZE = 160;
/** Short white spokes fanning along +x (the sprite is rotated to point backwards). */
export function bakeFan(): HTMLCanvasElement {
  // The longest spoke tips reach ~70.6 texels from the centre, so the canvas is wider than 128.
  const size = FAN_TEX_SIZE,
    [canvas, g] = makeCanvas(size, size),
    c = size / 2;
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 2;
  g.lineCap = 'round';
  for (let n = 0; n < 9; n++) {
    const a = (n - 4) * 0.34,
      l0 = FAN_TEX_R * 0.3,
      l1 = FAN_TEX_R * (0.62 + 0.18 * ((n * 7) % 3)) * 1.2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * l0, c + Math.sin(a) * l0);
    g.lineTo(c + Math.cos(a) * l1, c + Math.sin(a) * l1);
    g.stroke();
  }
  return canvas;
}

/**
 * The mock's core gradient (white at the centre, the colour at 0.6 by 0.3 of the radius, then 0),
 * baked once as two white layers: a hot core and a soft body. The soft body is tinted with the
 * beam's colour by its sprite, so no texture depends on the colour.
 */
export function bakeGlowCore(): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,245,252,1)');
  gr.addColorStop(0.3, 'rgba(255,245,252,0)');
  gr.addColorStop(1, 'rgba(255,245,252,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}
export function bakeGlowSoft(): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.6)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** A small round droplet: a white disc with a soft edge. */
export function bakeDrop(): HTMLCanvasElement {
  const size = 16,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.55, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

interface Cadence {
  ring: number;
  tear: number;
  drop: number;
  spoke: number;
  /** Count of droplet batches, for the stable random. */
  batch: number;
}

/** Turns a baked canvas into a texture (swapped in tests, which have no canvas). */
export type MakeTexture = (canvas: HTMLCanvasElement) => Texture;

/** The six white textures, baked once; every colour comes from the sprite's tint. */
interface SplashTextures {
  ring: Texture;
  tear: Texture;
  fan: Texture;
  drop: Texture;
  glowCore: Texture;
  glowSoft: Texture;
}

const due = (now: number, last: number, every: number) => now - last >= every || now < last;

/** Spawns the splash effects of beams that touch, on a per-beam cadence, into an FxSystem. */
export class BeamSplash {
  private textures?: SplashTextures;
  private readonly cadence = new Map<number, Cadence>();
  /** The one spec every spawn writes into (the FxSystem copies it into its pooled entry). */
  private readonly scratch: SpriteSpec = {
    texture: Texture.EMPTY,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX0: 1,
    scaleX1: 1,
    scaleY0: 1,
    scaleY1: 1,
    alpha0: 1,
    alpha1: 0,
    life: 1,
    blend: 'add',
    tint: 0xffffff,
  };

  constructor(
    private readonly fx: FxSystem,
    private readonly makeTexture: MakeTexture = (canvas) => Texture.from(canvas),
  ) {}

  spawn(spec: BeamSplashSpec, now: number): void {
    const tex = (this.textures ??= {
      ring: this.makeTexture(bakeRing()),
      tear: this.makeTexture(bakeTear()),
      fan: this.makeTexture(bakeFan()),
      drop: this.makeTexture(bakeDrop()),
      glowCore: this.makeTexture(bakeGlowCore()),
      glowSoft: this.makeTexture(bakeGlowSoft()),
    });
    let c = this.cadence.get(spec.key);
    if (!c) {
      c = { ring: -Infinity, tear: -Infinity, drop: -Infinity, spoke: -Infinity, batch: 0 };
      this.cadence.set(spec.key, c);
    }
    const R = spec.radius,
      lm = spec.lightMix,
      { field, x, y, angle } = spec,
      pale = ringColor(spec.color),
      glowScale = (R * 1.5) / 64;
    // The glow: a hot white core and a soft body in the beam's colour, both refreshed every frame
    // (two keys per beam), so they hold while it touches and fade out when it lets go.
    this.emit(tex.glowSoft, 'rings', spec.key * 2 + 1, field, x, y, 0, 0, 0, 'glow');
    this.size(glowScale, glowScale, glowScale, glowScale);
    this.fade(1, 0, GLOW_LIFE_MS, 'add', splashColor(spec.color, lm), true);
    this.fx.spawnSprite(this.scratch, now);
    this.emit(tex.glowCore, 'rings', spec.key * 2, field, x, y, 0, 0, 0, 'glow');
    this.size(glowScale, glowScale, glowScale, glowScale);
    this.fade(1, 0, GLOW_LIFE_MS, 'add', 0xffffff, true);
    this.fx.spawnSprite(this.scratch, now);
    // Rings squashed along the beam, growing outward; one every 150 ms, three alive at once.
    if (due(now, c.ring, RING_EVERY_MS)) {
      c.ring = now;
      this.emit(tex.ring, 'rings', undefined, field, x, y, 0, 0, angle, 'ring');
      this.size(
        (0.25 * R * RING_SQUASH) / RING_TEX_R,
        (0.9 * R * RING_SQUASH) / RING_TEX_R,
        (0.25 * R) / RING_TEX_R,
        (0.9 * R) / RING_TEX_R,
      );
      this.fade(0.9 * (1 - 0.5 * lm), 0, RING_LIFE_MS, 'add', pale, false);
      this.fx.spawnSprite(this.scratch, now);
    }
    // The torn arc ring around the core: fades to nothing at the end of its life.
    if (due(now, c.tear, TEAR_LIFE_MS)) {
      c.tear = now;
      const s = (R * TEAR_RADIUS) / TEAR_TEX_R;
      this.emit(tex.tear, 'rings', undefined, field, x, y, 0, 0, angle, 'ring');
      this.size(s * RING_SQUASH, s * RING_SQUASH, s, s);
      this.fade(1 - 0.4 * lm, 0, TEAR_LIFE_MS, 'add', pale, true);
      this.fx.spawnSprite(this.scratch, now);
    }
    const back = angle + Math.PI;
    // Spokes fanning backwards (particles: none in reduced motion).
    if (due(now, c.spoke, SPOKE_LIFE_MS)) {
      c.spoke = now;
      const s = R / FAN_TEX_R;
      this.emit(tex.fan, 'particles', undefined, field, x, y, 0, 0, back);
      this.size(s, s * 1.15, s, s * 1.15);
      this.fade(0.75 * (1 - 0.4 * lm), 0, SPOKE_LIFE_MS, 'add', 0xffffff, false);
      this.fx.spawnSprite(this.scratch, now);
    }
    // Two droplets every 60 ms, spraying back; they travel 8 to 80 mock px over their life.
    if (due(now, c.drop, DROP_EVERY_MS)) {
      c.drop = now;
      const rnd = fxRandom(fxSeed(spec.key, 'beam-drop', c.batch++)),
        unit = R / 64;
      for (let i = 0; i < 2; i++) {
        const a = back + (rnd() * 2 - 1) * 1.3,
          dist = (8 + 72 * rnd()) * unit,
          speed = (dist / DROP_LIFE_MS) * 1000,
          size = (2.4 * (0.6 + 0.6 * rnd()) * Math.max(unit, 0.8)) / 16;
        this.emit(
          tex.drop,
          'particles',
          undefined,
          field,
          x,
          y,
          Math.cos(a) * speed,
          Math.sin(a) * speed,
          0,
        );
        this.size(size, size * 0.6, size, size * 0.6);
        this.fade(0.9 - 0.3 * lm, 0, DROP_LIFE_MS, 'add', 0xffffff, false);
        this.fx.spawnSprite(this.scratch, now);
      }
    }
    // Forget beams that have not touched for a while.
    if (this.cadence.size > 32)
      for (const [key, other] of this.cadence)
        if (now - other.ring > 5000 || now < other.ring) this.cadence.delete(key);
  }

  destroy(): void {
    const t = this.textures;
    if (t)
      for (const texture of [t.ring, t.tear, t.fan, t.drop, t.glowCore, t.glowSoft])
        texture.destroy(true);
    this.textures = undefined;
    this.cadence.clear();
  }

  /** Starts the scratch spec: what it is, where it is, and how it drifts and turns. */
  private emit(
    texture: Texture,
    pool: 'rings' | 'particles',
    key: number | undefined,
    field: string,
    x: number,
    y: number,
    vx: number,
    vy: number,
    rotation: number,
    splash?: 'glow' | 'ring',
  ) {
    const s = this.scratch;
    s.splash = splash;
    s.texture = texture;
    s.pool = pool;
    s.key = key;
    s.field = field;
    s.x = x;
    s.y = y;
    s.vx = vx;
    s.vy = vy;
    s.rotation = rotation;
  }
  private size(x0: number, x1: number, y0: number, y1: number) {
    const s = this.scratch;
    s.scaleX0 = x0;
    s.scaleX1 = x1;
    s.scaleY0 = y0;
    s.scaleY1 = y1;
  }
  private fade(
    alpha0: number,
    alpha1: number,
    life: number,
    blend: 'add' | 'normal',
    tint: number,
    ease: boolean,
  ) {
    const s = this.scratch;
    s.alpha0 = alpha0;
    s.alpha1 = alpha1;
    s.life = life;
    s.blend = blend;
    s.tint = tint;
    s.easeAlpha = ease;
  }
}
