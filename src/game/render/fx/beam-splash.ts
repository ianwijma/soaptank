/**
 * The Dewdrop beam's splash where it touches (art-direction step 10, round-7 mock `impact()` kind
 * 'beam' in design/style-lab/styles/_film-kit.js): a glow, squashed pale rings, a torn arc ring, a
 * fan of short spokes and a spray of droplets. It is drawn by the FxSystem's pooled effects, in the
 * field's own coordinates, so it follows the field layer like the beam does. Render only.
 */
import { Texture } from 'pixi.js';
import { mixColor } from '../dewdrop-palette';
import { fxRandom, fxSeed } from './fx-random';
import type { FxSystem } from './fx-system';

/** Ring set and droplet cadence, in render milliseconds. */
export const RING_EVERY_MS = 150;
export const RING_LIFE_MS = 460;
export const TEAR_LIFE_MS = 736;
export const DROP_EVERY_MS = 60;
export const DROP_LIFE_MS = 400;
export const SPOKE_LIFE_MS = 400;
/** A glow sprite lives this long, refreshed every frame the beam touches. */
export const GLOW_LIFE_MS = 90;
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
function bakeRing(): HTMLCanvasElement {
  const size = 96,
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
/** The mock's `tearRing`: a wobbling ring with gaps and small ticks at the broken ends. */
function bakeTear(): HTMLCanvasElement {
  const size = 128,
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
/** Short white spokes fanning along +x (the sprite is rotated to point backwards). */
function bakeFan(): HTMLCanvasElement {
  const size = 128,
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

const rgb = (color: number, a: number) =>
  `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${a})`;

/** The mock's core gradient: white at the centre, the colour at 0.6 by 0.3 of the radius, then 0. */
function bakeGlow(color: number): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,245,252,1)');
  gr.addColorStop(0.3, rgb(color, 0.6));
  gr.addColorStop(1, rgb(color, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** A small round droplet: a white disc with a soft edge. */
function bakeDrop(): HTMLCanvasElement {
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

/** Spawns the splash effects of beams that touch, on a per-beam cadence, into an FxSystem. */
export class BeamSplash {
  private ring?: Texture;
  private tear?: Texture;
  private fan?: Texture;
  private drop?: Texture;
  private readonly glows = new Map<number, Texture>();
  private readonly cadence = new Map<number, Cadence>();

  constructor(private readonly fx: FxSystem) {}

  spawn(spec: BeamSplashSpec, now: number): void {
    const ring = (this.ring ??= Texture.from(bakeRing())),
      tear = (this.tear ??= Texture.from(bakeTear())),
      fan = (this.fan ??= Texture.from(bakeFan())),
      drop = (this.drop ??= Texture.from(bakeDrop()));
    let c = this.cadence.get(spec.key);
    if (!c) {
      c = { ring: -Infinity, tear: -Infinity, drop: -Infinity, spoke: -Infinity, batch: 0 };
      this.cadence.set(spec.key, c);
    }
    const R = spec.radius,
      lm = spec.lightMix,
      { field, x, y, angle } = spec,
      pale = ringColor(spec.color),
      due = (last: number, every: number) => now - last >= every || now < last;
    // The glow: white core, the beam colour behind it; one per beam, refreshed every frame.
    this.fx.spawnSprite(
      {
        texture: this.glow(splashColor(spec.color, lm)),
        key: spec.key,
        field,
        x,
        y,
        rotation: 0,
        scaleX0: (R * 1.5) / 64,
        scaleX1: (R * 1.5) / 64,
        scaleY0: (R * 1.5) / 64,
        scaleY1: (R * 1.5) / 64,
        alpha0: 1,
        alpha1: 1,
        life: GLOW_LIFE_MS,
        blend: 'add',
        tint: 0xffffff,
      },
      now,
    );
    // Rings squashed along the beam, growing outward; one every 150 ms, three alive at once.
    if (due(c.ring, RING_EVERY_MS)) {
      c.ring = now;
      this.fx.spawnSprite(
        {
          texture: ring,
          field,
          x,
          y,
          rotation: angle,
          scaleX0: (0.25 * R * RING_SQUASH) / RING_TEX_R,
          scaleX1: (0.9 * R * RING_SQUASH) / RING_TEX_R,
          scaleY0: (0.25 * R) / RING_TEX_R,
          scaleY1: (0.9 * R) / RING_TEX_R,
          alpha0: 0.9 * (1 - 0.5 * lm),
          alpha1: 0,
          life: RING_LIFE_MS,
          blend: 'add',
          tint: pale,
        },
        now,
      );
    }
    // The torn arc ring around the core.
    if (due(c.tear, TEAR_LIFE_MS)) {
      c.tear = now;
      const s = (R * TEAR_RADIUS) / TEAR_TEX_R;
      this.fx.spawnSprite(
        {
          texture: tear,
          field,
          x,
          y,
          rotation: angle,
          scaleX0: s * RING_SQUASH,
          scaleX1: s * RING_SQUASH,
          scaleY0: s,
          scaleY1: s,
          alpha0: 1 - 0.4 * lm,
          alpha1: 0.15,
          life: TEAR_LIFE_MS,
          blend: 'add',
          tint: pale,
        },
        now,
      );
    }
    const back = angle + Math.PI;
    // Spokes fanning backwards (particles: none in reduced motion).
    if (due(c.spoke, SPOKE_LIFE_MS)) {
      c.spoke = now;
      const s = R / FAN_TEX_R;
      this.fx.spawnSprite(
        {
          texture: fan,
          pool: 'particles',
          field,
          x,
          y,
          rotation: back,
          scaleX0: s,
          scaleX1: s * 1.15,
          scaleY0: s,
          scaleY1: s * 1.15,
          alpha0: 0.75 * (1 - 0.4 * lm),
          alpha1: 0,
          life: SPOKE_LIFE_MS,
          blend: 'add',
          tint: 0xffffff,
        },
        now,
      );
    }
    // Two droplets every 60 ms, spraying back; they travel 8 to 80 mock px over their life.
    if (due(c.drop, DROP_EVERY_MS)) {
      c.drop = now;
      const rnd = fxRandom(fxSeed(spec.key, 'beam-drop', c.batch++)),
        unit = R / 64;
      for (let i = 0; i < 2; i++) {
        const a = back + (rnd() * 2 - 1) * 1.3,
          dist = (8 + 72 * rnd()) * unit,
          speed = (dist / DROP_LIFE_MS) * 1000,
          size = (2.4 * (0.6 + 0.6 * rnd()) * Math.max(unit, 0.8)) / 16;
        this.fx.spawnSprite(
          {
            texture: drop,
            pool: 'particles',
            field,
            x,
            y,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            rotation: 0,
            scaleX0: size,
            scaleX1: size * 0.6,
            scaleY0: size,
            scaleY1: size * 0.6,
            alpha0: 0.9 - 0.3 * lm,
            alpha1: 0,
            life: DROP_LIFE_MS,
            blend: 'add',
            tint: 0xffffff,
          },
          now,
        );
      }
    }
    // Forget beams that have not touched for a while.
    if (this.cadence.size > 32)
      for (const [key, other] of this.cadence)
        if (now - other.ring > 5000 || now < other.ring) this.cadence.delete(key);
  }

  destroy(): void {
    for (const texture of [this.ring, this.tear, this.fan, this.drop, ...this.glows.values()])
      texture?.destroy(true);
    this.ring = this.tear = this.fan = this.drop = undefined;
    this.glows.clear();
    this.cadence.clear();
  }

  private glow(color: number): Texture {
    let texture = this.glows.get(color);
    if (!texture) {
      texture = Texture.from(bakeGlow(color));
      this.glows.set(color, texture);
    }
    return texture;
  }
}
