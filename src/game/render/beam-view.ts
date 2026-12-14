/**
 * Dewdrop beam view (art-direction step 10): a bright core inside a soft pale wobbling sheath,
 * three thin film strands, a muzzle glow and a splash where the beam touches. Numbers are from the
 * round-7 mock (`beam()` and `impact()` in design/style-lab/styles/_film-kit.js, configs in
 * _world-film.js), scaled from mock-tank size to game size. Render only: nothing in core or the
 * simulation may import this file. Plan: docs/art-direction-plan.md sections 3, 5, 6, 8 (row 10).
 */
import { Container, Mesh, MeshGeometry, Sprite, Texture } from 'pixi.js';
import type { Field, Projectile } from '../core/types';
import type { FieldTransform } from './field-transform';
import { dewdropPalette, mixColor } from './dewdrop-palette';

const DEG = Math.PI / 180;
/** The mock draws the world at 2.3x; game sizes are the mock's divided by it. */
export const MOCK_SCALE = 2.3;
/** Beam width in game px (mock 26). */
export const BEAM_W = 26 / MOCK_SCALE;
/** Splash radius in game px (mock 64). */
export const SPLASH_R = 64 / MOCK_SCALE;
/** Rope points along a beam. */
export const BEAM_POINTS = 40;
/** How long the splash stays after contact was last seen (contact alternates with the tick). */
export const SPLASH_LINGER_MS = 160;
export const DAMAGE_BEAM_COLOR = 0xff8fb8;
/** The dominant colour of today's heal-beam art (symbol 2015: 0x66ffff fills, 0x005ebb deep). */
export const HEAL_BEAM_COLOR = 0x66ffff;
/** Light below this uses the dark-water beam config, from it up the mid one. */
export const BEAM_DARK_LIGHT = 0.35;
/** The sheath texture covers this many half-widths either side of the centre. */
const SHEATH_REACH = 2.4;
const RING_LIFE_MS = 460;
const DROP_LIFE_MS = 400;

export type BeamStyle = {
  name: 'dark' | 'mid';
  /** Shell config applied: wob*1.25, halo*1.15, membrane*0.5, sa*0.5, core 1. */
  wob: number;
  halo: number;
  membrane: number;
  tint: number;
  strands: { hue: number; l: number }[];
  /** Strands draw over (normal blend) rather than add. */
  over: boolean;
  twist: number;
  speed: number;
  amp: number;
  sw: number;
  sa: number;
  core: number;
};

/** `lerp` of the mock's `n(a, b)`. */
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** The mock's `beamDark` / `beamMid` with the shell changes of `beam()` folded in. */
export function beamStyle(light: number): BeamStyle {
  const t = clamp(light);
  if (t < BEAM_DARK_LIGHT)
    return {
      name: 'dark',
      wob: 0.7 * 1.25,
      halo: 0.7 * 1.15,
      membrane: 0.1 * 0.5,
      tint: 0.1,
      strands: [
        { hue: 190, l: 78 },
        { hue: 262, l: 80 },
        { hue: 44, l: 78 },
      ],
      over: false,
      twist: 11,
      speed: 2.4,
      amp: 0.66,
      sw: 2.2,
      sa: 1 * 0.5,
      core: 1,
    };
  return {
    name: 'mid',
    wob: 0.9 * 1.25,
    halo: 0.9 * 1.15,
    membrane: lerp(0.1, 0.2, t) * 0.5,
    tint: 0.12,
    strands: [190, 262, 44].map((hue) => ({ hue, l: 62 })),
    over: true,
    twist: 10,
    speed: 2.4,
    amp: 0.7,
    sw: 2.5,
    sa: lerp(1, 0.72, t) * 0.5,
    core: 1,
  };
}

export const beamColor = (kind: Projectile['kind']): number =>
  kind === 'healBeam' ? HEAL_BEAM_COLOR : DAMAGE_BEAM_COLOR;

/** The mock's `darken(colour, 0.2)` for light water. */
export const lightWaterColor = (color: number): number => mixColor(color, 0x000000, 0.2);

const envelope = (u: number) => Math.pow(Math.sin(Math.PI * clamp(u)), 0.35);

/** Sideways offset of the beam's centre at u (0..1), in px. */
export function centreOffset(u: number, t: number, W: number, wob: number): number {
  return (
    (Math.sin(u * 13 + t * 3.1) * 0.12 + Math.sin(u * 5.2 - t * 2.1) * 0.1) *
    W *
    (0.25 + 0.75 * envelope(u)) *
    wob
  );
}

/** Half the sheath's width at u, in px. */
export function halfWidth(u: number, t: number, W: number): number {
  return (
    (W / 2) *
    (0.78 + 0.16 * Math.sin(u * 9 + t * 2.4) + 0.07 * Math.sin(u * 23 - t)) *
    (0.7 + 0.3 * Math.min(1, u * 5))
  );
}

/** Sideways offset of strand k of n at u, for a sheath half-width h. */
export function strandOffset(
  style: Pick<BeamStyle, 'twist' | 'speed' | 'amp'>,
  k: number,
  n: number,
  u: number,
  t: number,
  h: number,
): number {
  return Math.sin(u * style.twist + t * style.speed + (k / n) * Math.PI * 2) * h * style.amp;
}

/** Whether the splash still shows: contact was last seen at `lastContactMs`. */
export const splashHeld = (lastContactMs: number, nowMs: number): boolean =>
  nowMs - lastContactMs <= SPLASH_LINGER_MS;

/** The splash colour: the beam's, washed toward pale aqua in light water (decision 145). */
export const splashColor = (color: number, lightMix: number): number =>
  mixColor(color, 0xcdeef7, 0.62 * lightMix);

/** The mock's `hsl()` as a Pixi colour. */
export function hslColor(hue: number, sat: number, lightness: number): number {
  const h = (((hue % 360) + 360) % 360) / 360,
    s = sat / 100,
    l = lightness / 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s,
    p = 2 * l - q;
  const channel = (c: number) => {
    const x = (c + 1) % 1;
    const v =
      x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p;
    return Math.round(v * 255);
  };
  return (channel(h + 1 / 3) << 16) | (channel(h) << 8) | channel(h - 1 / 3);
}

const rgbaCss = (color: number, a: number) =>
  `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${a})`;

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// Sheath texture: u along the beam, v across it (-SHEATH_REACH..+SHEATH_REACH half-widths).
const TEX_W = 64;
const TEX_H = 128;
/** Nominal sheath half-width in game px, used to turn px line widths into texture rows. */
const NOMINAL_H = (BEAM_W / 2) * 0.78;
const ROWS_PER_PX = TEX_H / (2 * SHEATH_REACH * NOMINAL_H);

/** Bakes the cross-section of the core and sheath for one colour and water (mock `beam()`). */
function bakeSheath(color: number, uiLight: boolean, style: BeamStyle): HTMLCanvasElement {
  const canvas = makeCanvas(TEX_W, TEX_H),
    g = canvas.getContext('2d');
  if (!g) throw new Error('Beam view needs a 2D canvas');
  const col = uiLight ? lightWaterColor(color) : color;
  const mid = TEX_H / 2,
    px = (v: number) => v * ROWS_PER_PX;
  const band = (half: number, fill: string | CanvasGradient) => {
    g.fillStyle = fill;
    g.fillRect(0, mid - half, TEX_W, half * 2);
  };
  const line = (width: number, css: string, offset = 0) => {
    g.fillStyle = css;
    g.fillRect(0, mid + offset - width / 2, TEX_W, width);
  };
  const add = uiLight ? 'source-over' : 'lighter';
  const hRows = px(NOMINAL_H);
  const W = BEAM_W;
  // The sheath edges sit at +-h. W already carries the mock's scale, so the mock's px widths
  // are used as they are. The alphas are lifted over the mock's so the ribbon reads at game size.
  const rim = px(1.4),
    edge3 = px(3);
  if (uiLight) band(px(W * 0.45), 'rgba(8,52,76,.1)');
  g.globalCompositeOperation = add;
  for (const [k, a] of [
    [2.4, 0.05],
    [1.8, 0.08],
    [1.35, 0.1],
  ])
    band(hRows * k, rgbaCss(col, a * style.halo * SHEATH_LIFT));
  // The film membrane: the mock's rainbow along the beam, then the colour tint.
  const gr = g.createLinearGradient(0, 0, TEX_W, 0);
  [322, 268, 190, 150, 48, 322].forEach((hue, i) =>
    gr.addColorStop(i / 5, rgbaCss(hslColor(hue, 100, 70), style.membrane * SHEATH_LIFT)),
  );
  band(hRows, gr);
  band(hRows, rgbaCss(col, style.tint * SHEATH_LIFT));
  g.globalCompositeOperation = 'source-over';
  // Sheath: a pale falloff inward and outward from each edge, then a thin bright rim.
  for (const side of [-1, 1]) {
    const at = side * hRows;
    line(px(W * 0.2), `rgba(255,255,255,${0.06 * SHEATH_LIFT})`, at);
    line(px(W * 0.1), `rgba(255,255,255,${0.1 * SHEATH_LIFT})`, at);
    line(edge3, `rgba(255,255,255,${0.2 * SHEATH_LIFT})`, at);
    line(rim, uiLight ? 'rgba(8,60,90,.45)' : 'rgba(210,240,255,.7)', at);
  }
  // The hot core: a coloured halo, then white at least 2 px wide.
  if (uiLight) line(px(W * 0.16), 'rgba(10,60,90,.35)');
  g.globalCompositeOperation = add;
  line(px(W * 0.26), rgbaCss(col, 0.12 * style.halo * SHEATH_LIFT));
  g.globalCompositeOperation = 'source-over';
  line(px(Math.max(2, W * 0.07)), `rgba(255,248,252,${style.core})`);
  return canvas;
}

/** A thin white circle outline; scaled and tinted into the splash rings. */
function bakeRing(): HTMLCanvasElement {
  const size = 128,
    canvas = makeCanvas(size, size),
    g = canvas.getContext('2d');
  if (!g) throw new Error('Beam view needs a 2D canvas');
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
  g.stroke();
  return canvas;
}

const STRAND_H = 32;
/** A strand's line width in game px (at least 1.6), with its glow 3.4 times as wide. */
const STRAND_PX = 2;
/** The sheath's alphas over the mock's, so the ribbon reads at game size. */
const SHEATH_LIFT = 2.5;
/** One thin strand: a bright line with a soft glow 3.4 times as wide, white (tinted per strand). */
function bakeStrand(): HTMLCanvasElement {
  const canvas = makeCanvas(8, STRAND_H),
    g = canvas.getContext('2d');
  if (!g) throw new Error('Beam view needs a 2D canvas');
  const rows = STRAND_H / (STRAND_PX * 3.4 * 1.2);
  g.fillStyle = 'rgba(255,255,255,.22)';
  g.fillRect(0, STRAND_H / 2 - (STRAND_PX * 3.4 * rows) / 2, 8, STRAND_PX * 3.4 * rows);
  g.fillStyle = 'rgba(255,255,255,1)';
  g.fillRect(0, STRAND_H / 2 - (STRAND_PX * rows) / 2, 8, STRAND_PX * rows);
  return canvas;
}
const strandHalf = () => (STRAND_PX * 3.4 * 1.2) / 2;

/** A white radial: alpha `inner` flat to `flat` of the radius, then linearly to 0 at the edge. */
function bakeRadial(inner: number, flat: number): HTMLCanvasElement {
  const size = 64,
    canvas = makeCanvas(size, size),
    g = canvas.getContext('2d');
  if (!g) throw new Error('Beam view needs a 2D canvas');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(255,255,255,${inner})`);
  gr.addColorStop(flat, `rgba(255,255,255,${inner})`);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** A strip of quads along a polyline, one vertex pair per point; positions are rewritten per frame. */
class Ribbon {
  readonly geometry: MeshGeometry;
  readonly mesh: Mesh;
  private readonly positions: Float32Array;
  constructor(points: number, texture: Texture) {
    this.positions = new Float32Array(points * 4);
    const uvs = new Float32Array(points * 4),
      indices = new Uint32Array((points - 1) * 6);
    for (let i = 0; i < points; i++) {
      const u = i / (points - 1);
      uvs.set([u, 0, u, 1], i * 4);
      if (i < points - 1) {
        const a = i * 2;
        indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
      }
    }
    this.geometry = new MeshGeometry({ positions: this.positions, uvs, indices });
    this.mesh = new Mesh({ geometry: this.geometry, texture });
  }
  set(i: number, x0: number, y0: number, x1: number, y1: number) {
    this.positions.set([x0, y0, x1, y1], i * 4);
  }
  commit() {
    this.geometry.buffers[0].update();
  }
}

interface BeamNode {
  root: Container;
  sheath: Ribbon;
  strands: Ribbon[];
  muzzle: Sprite;
  splashGlow: Sprite;
  splashHot: Sprite;
  /** The splash's container: placed at the beam's end point. */
  splash: Container;
  rings: Sprite[];
  spokes: Sprite[];
  drops: Sprite[];
  lastContact: number;
}

/** A stable pseudo-random number in [0, 1) for a droplet and its cycle (render only). */
function hash01(a: number, b: number, c: number, d: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453;
  return s - Math.floor(s);
}

export type BeamStats = { beams: number; ropes: number; splash: boolean };

export class BeamView {
  private readonly nodes = new Map<number, BeamNode>();
  private readonly free: BeamNode[] = [];
  private readonly layers = new Map<Field, Container>();
  private readonly sheaths = new Map<string, Texture>();
  private strandTexture?: Texture;
  private hotTexture?: Texture;
  private glowTexture?: Texture;
  private ringTexture?: Texture;
  private seen = new Set<number>();
  private stats: BeamStats = { beams: 0, ropes: 0, splash: false };
  private splashNow = false;

  constructor(private readonly parent: Container) {}

  beamStats(): BeamStats {
    return { ...this.stats };
  }

  /** Draws one beam for this frame; `t` is render time in seconds. */
  draw(field: Field, transform: FieldTransform, b: Projectile, t: number, light: number): void {
    const length = b.beamLength ?? b.speed;
    if (!(length >= 2)) return;
    const layer = this.layer(field);
    layer.position.set(transform.x, transform.y);
    layer.scale.set(transform.scale);
    const palette = dewdropPalette(light),
      style = beamStyle(light),
      color = beamColor(b.kind),
      now = t * 1000;
    const node = this.node(b.uid);
    this.seen.add(b.uid);
    if (node.root.parent !== layer) layer.addChild(node.root);
    node.root.visible = true;
    node.sheath.mesh.texture = this.sheathTexture(color, palette.uiLight, style, light);
    const W = BEAM_W,
      dx = Math.cos(b.angle * DEG),
      dy = Math.sin(b.angle * DEG),
      nx = -dy,
      ny = dx,
      n = BEAM_POINTS,
      sh = strandHalf();
    const nStrands = style.strands.length;
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        wob = centreOffset(u, t, W, style.wob),
        h = halfWidth(u, t, W),
        cx = b.x + dx * length * u + nx * wob,
        cy = b.y + dy * length * u + ny * wob;
      const reach = h * SHEATH_REACH;
      node.sheath.set(i, cx - nx * reach, cy - ny * reach, cx + nx * reach, cy + ny * reach);
      for (let k = 0; k < nStrands; k++) {
        const o = strandOffset(style, k, nStrands, u, t, h),
          sx = cx + nx * o,
          sy = cy + ny * o;
        node.strands[k].set(i, sx - nx * sh, sy - ny * sh, sx + nx * sh, sy + ny * sh);
      }
    }
    node.sheath.commit();
    const lOff = palette.lOff;
    for (let k = 0; k < nStrands; k++) {
      const strand = node.strands[k].mesh;
      node.strands[k].commit();
      strand.tint = hslColor(style.strands[k].hue, 100, clamp(style.strands[k].l + lOff, 6, 92));
      strand.alpha = Math.min(1, 0.7 * style.sa * 2.4);
      strand.blendMode = style.over ? 'normal' : 'add';
      strand.visible = true;
    }
    // Muzzle glow.
    const col = palette.uiLight ? lightWaterColor(color) : color;
    node.muzzle.position.set(b.x, b.y);
    node.muzzle.width = node.muzzle.height = W * 3;
    node.muzzle.tint = mixColor(col, 0xffebf8, 0.55);
    node.muzzle.alpha = 0.8;
    node.muzzle.visible = true;
    // Splash while the beam touches (the flag alternates 1/0 with the tick, so it lingers).
    if ((b.contactFrames ?? 0) > 0) node.lastContact = now;
    const held = splashHeld(node.lastContact, now);
    node.splash.visible = held;
    if (held) {
      const ex = b.x + dx * length,
        ey = b.y + dy * length,
        tint = splashColor(palette.uiLight ? mixColor(color, 0, 0.1) : color, palette.lightMix);
      node.splash.position.set(ex, ey);
      node.splashGlow.width = node.splashGlow.height = SPLASH_R * 1.5;
      node.splashGlow.tint = tint;
      node.splashHot.width = node.splashHot.height = SPLASH_R * 0.5;
      this.splashNow = true;
      this.spray(node, b.uid, b.angle * DEG, tint, palette, now);
    }
  }

  /** Hides the beams that were not drawn this frame and returns their nodes to the pool. */
  endFrame(): void {
    let beams = 0;
    for (const [uid, node] of this.nodes)
      if (this.seen.has(uid)) beams++;
      else {
        node.root.visible = false;
        this.nodes.delete(uid);
        this.free.push(node);
      }
    this.stats = { beams, ropes: beams * 4, splash: this.splashNow };
    this.splashNow = false;
    this.seen.clear();
  }

  destroy(): void {
    for (const layer of this.layers.values()) layer.destroy({ children: true });
    this.layers.clear();
    this.nodes.clear();
    this.free.length = 0;
    for (const texture of this.sheaths.values()) texture.destroy(true);
    this.sheaths.clear();
    for (const texture of [this.strandTexture, this.hotTexture, this.glowTexture, this.ringTexture])
      texture?.destroy(true);
    this.strandTexture = this.hotTexture = this.glowTexture = this.ringTexture = undefined;
  }

  /**
   * Rings, spokes and droplets at the end point. They live in the beam's own container (children
   * of `node.splash`, which sits at the end point), so they share its coordinate space; their
   * state is a pure function of time.
   */
  private spray(
    node: BeamNode,
    uid: number,
    angle: number,
    tint: number,
    palette: ReturnType<typeof dewdropPalette>,
    now: number,
  ) {
    const R = SPLASH_R,
      back = angle + Math.PI,
      lm = palette.lightMix;
    // Rings squashed along the beam, growing outward.
    node.rings.forEach((ring, n) => {
      const p = (now / RING_LIFE_MS + n / node.rings.length) % 1;
      const r = R * (0.25 + 0.65 * p);
      ring.rotation = angle;
      ring.width = 2 * r * 0.55;
      ring.height = 2 * r;
      ring.alpha = 0.7 * (1 - p) * (1 - 0.6 * lm);
      ring.tint = tint;
    });
    // Short white spokes fanning backwards.
    node.spokes.forEach((spoke, n) => {
      const a = back + (n - 4) * 0.34,
        l0 = R * 0.3,
        l1 = R * (0.62 + 0.18 * ((n * 7) % 3));
      spoke.position.set(Math.cos(a) * l0, Math.sin(a) * l0);
      spoke.rotation = a;
      spoke.width = l1 - l0;
      spoke.height = 1.3;
    });
    // Droplets spraying back, in the film hues.
    node.drops.forEach((drop, i) => {
      const cycle = now / DROP_LIFE_MS + i / node.drops.length,
        p = cycle % 1,
        c = Math.floor(cycle),
        a = back + (hash01(uid, i, c, 1) * 2 - 1) * 1.3,
        dist = (8 + 72 * hash01(uid, i, c, 2)) * p;
      drop.position.set(Math.cos(a) * dist, Math.sin(a) * dist);
      drop.width = drop.height = 2.4 * (0.6 + 0.6 * hash01(uid, i, c, 3));
      drop.alpha = (0.9 - 0.3 * lm) * (1 - p);
      drop.tint = hslColor(palette.pHues[(i + c) % palette.pHues.length], 75, 78);
    });
  }

  private layer(field: Field): Container {
    let layer = this.layers.get(field);
    if (!layer) {
      layer = new Container();
      this.layers.set(field, layer);
      this.parent.addChild(layer);
    }
    return layer;
  }

  private node(uid: number): BeamNode {
    let node = this.nodes.get(uid);
    if (node) return node;
    node = this.free.pop();
    if (!node) {
      const root = new Container(),
        splash = new Container(),
        sheath = new Ribbon(BEAM_POINTS + 1, Texture.WHITE),
        strands = [0, 1, 2].map(() => new Ribbon(BEAM_POINTS + 1, this.strand())),
        muzzle = new Sprite(this.hot()),
        splashGlow = new Sprite(this.glow()),
        splashHot = new Sprite(this.hot()),
        rings = [0, 1, 2].map(() => new Sprite(this.ring())),
        spokes = Array.from({ length: 9 }, () => new Sprite(Texture.WHITE)),
        drops = Array.from({ length: 10 }, () => new Sprite(this.hot()));
      for (const s of [muzzle, splashGlow, splashHot, ...rings, ...drops]) s.anchor.set(0.5);
      for (const s of [muzzle, splashGlow, splashHot, ...rings, ...spokes, ...drops])
        s.blendMode = 'add';
      for (const s of spokes) {
        s.anchor.set(0, 0.5);
        s.alpha = 0.75;
      }
      splash.addChild(splashGlow, splashHot, ...rings, ...spokes, ...drops);
      root.addChild(sheath.mesh, ...strands.map((s) => s.mesh), muzzle, splash);
      node = {
        root,
        splash,
        sheath,
        strands,
        muzzle,
        splashGlow,
        splashHot,
        rings,
        spokes,
        drops,
        lastContact: -Infinity,
      };
    }
    node.lastContact = -Infinity;
    this.nodes.set(uid, node);
    return node;
  }

  private sheathTexture(color: number, uiLight: boolean, style: BeamStyle, light: number) {
    // The mid style changes with the light; a quarter step keeps the number of textures small.
    const bucket = style.name === 'mid' ? Math.round(light * 4) : 0;
    const key = `${color}|${uiLight}|${style.name}|${bucket}`;
    let texture = this.sheaths.get(key);
    if (!texture) {
      texture = Texture.from(bakeSheath(color, uiLight, style));
      this.sheaths.set(key, texture);
    }
    return texture;
  }
  private strand() {
    return (this.strandTexture ??= Texture.from(bakeStrand()));
  }
  private hot() {
    return (this.hotTexture ??= Texture.from(bakeRadial(1, 0)));
  }
  private glow() {
    return (this.glowTexture ??= Texture.from(bakeRadial(0.6, 0.3)));
  }
  private ring() {
    return (this.ringTexture ??= Texture.from(bakeRing()));
  }
}
