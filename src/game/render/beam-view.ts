/**
 * Dewdrop beam view (art-direction step 10): a bright core inside a soft pale wobbling sheath,
 * thin film strands, a muzzle glow and a splash where the beam touches. Numbers are from the
 * round-7 mock (`beam()` and `impact()` in design/style-lab/styles/_film-kit.js, configs in
 * _world-film.js), with the shell changes folded in and the sizes scaled to the game. Render only:
 * nothing in core or the simulation may import this file. Plan: docs/art-direction-plan.md
 * sections 3, 5, 6, 8 (row 10).
 */
import { Container, Mesh, MeshGeometry, Sprite, Texture } from 'pixi.js';
import type { Field, FxRecord, Projectile } from '../core/types';
import { dewdropPalette, mixColor, type DewdropPalette } from './dewdrop-palette';
import type { FieldTransform } from './field-transform';
import { shortestAngle } from './motion-history';
import { renderTimeMs } from './render-clock';

const DEG = Math.PI / 180;
/** The mock beam is 26 px wide; every mock size here is scaled by `BEAM_W / 26`. */
const MOCK_W = 26;
/**
 * Beam width in game px. Measured, not guessed: in the round-7 mock crop (design/style-lab/out/
 * 23-dewdrop-start.png, left panel) the sheath is about 20 px across (0.78 of the 26 px width)
 * beside a 60 px main bubble of the small tank, a ratio of 1 to 3. The game fixture's player
 * bubble (beam-look, body radius 22.5) is 40 px across in the capture, so the sheath must be
 * about 13 px wide, W = 13 / 0.78 = 17.
 */
export const BEAM_W = 17;
const SCALE = BEAM_W / MOCK_W;
/** Splash radius in game px (mock 64 at the mock's 26 px beam). */
export const SPLASH_R = 64 * SCALE;
/** Rope points along a beam. */
export const BEAM_POINTS = 40;
/** The sim may not step on every render frame: contact is held this long after the last match. */
export const CONTACT_HOLD_MS = 60;
/** A beam's contact record counts when it is this close to the beam's end (field px). */
const CONTACT_REACH = 8;
export const DAMAGE_BEAM_COLOR = 0xff8fb8;
/** The heal beam keeps the green of its classic line (plan: it keeps its green identity). */
export const HEAL_BEAM_COLOR = 0x7dffad;
/** Light below this uses the dark-water beam config, from it up the mid one. */
export const BEAM_DARK_LIGHT = 0.35;
/** The sheath texture covers this many half-widths either side of the centre. */
const SHEATH_REACH = 2.4;
const RING_LIFE_MS = 460;
const DROP_LIFE_MS = 400;
const MAX_CONTACTS = 32;
/** The ring that tints every splash ring: the beam's colour washed toward pale aqua (decision 145). */
const RING_WASH = 0xeefbff;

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

const STYLE_DARK: BeamStyle = {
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
const STYLE_MID: BeamStyle = {
  name: 'mid',
  wob: 0.9 * 1.25,
  halo: 0.9 * 1.15,
  membrane: 0.1 * 0.5,
  tint: 0.12,
  strands: [190, 262, 44, 322].map((hue) => ({ hue, l: 62 })),
  over: true,
  twist: 10,
  speed: 2.4,
  amp: 0.7,
  sw: 2.5,
  sa: 1 * 0.5,
  core: 1,
};

/**
 * The mock's `beamDark` / `beamMid` with the shell changes of `beam()` folded in. Returns one of
 * two shared objects (the mid one's light-dependent numbers are updated in place), so it never
 * allocates; read it before the next call.
 */
export function beamStyle(light: number): BeamStyle {
  const t = clamp(light);
  if (t < BEAM_DARK_LIGHT) return STYLE_DARK;
  STYLE_MID.membrane = lerp(0.1, 0.2, t) * 0.5;
  STYLE_MID.sa = lerp(1, 0.72, t) * 0.5;
  return STYLE_MID;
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

/**
 * Whether a contact record (`world.fxAt('beam', ...)`) belongs to the beam in field `key` that
 * ends at (ex, ey) and points at `angle` degrees: same field, same angle, end within 8 px.
 */
export function contactMatch(
  record: { x: number; y: number; angle: number; field: string },
  key: string,
  ex: number,
  ey: number,
  angle: number,
): boolean {
  if (record.field !== key) return false;
  if (Math.abs(shortestAngle(angle, record.angle)) > 0.01) return false;
  return Math.hypot(record.x - ex, record.y - ey) <= CONTACT_REACH;
}

/** Whether contact still counts: it was last matched at `lastMs` (render time). */
export const contactHeld = (lastMs: number, nowMs: number): boolean =>
  nowMs - lastMs <= CONTACT_HOLD_MS;

/** The time the beam's geometry animates on, in seconds: frozen at 0 in reduced motion. */
export const motionTime = (nowMs: number, reduced: boolean): number => (reduced ? 0 : nowMs / 1000);
/** A splash ring's radius as a share of R at phase p (0..1): it grows, unless motion is reduced. */
export const ringRadius = (p: number, reduced: boolean): number =>
  reduced ? 0.6 : 0.25 + 0.65 * p;
/** Droplets spray unless motion is reduced. */
export const dropsShown = (reduced: boolean): boolean => !reduced;

/** The splash colour: the beam's, washed toward pale aqua in light water (decision 145). */
export const splashColor = (color: number, lightMix: number): number =>
  mixColor(color, 0xcdeef7, 0.62 * lightMix);

/** The splash rings' tint: pale aqua with a hint of the beam's colour, in every light. */
export const ringColor = (color: number): number => mixColor(color, RING_WASH, 0.75);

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

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Beam view needs a 2D canvas');
  return [canvas, g];
}

// Sheath texture: u along the beam, v across it (-SHEATH_REACH..+SHEATH_REACH half-widths).
const TEX_W = 64;
const TEX_H = 192;
/** Nominal sheath half-width in game px, used to turn px line widths into texture rows. */
const NOMINAL_H = (BEAM_W / 2) * 0.78;
const ROWS_PER_PX = TEX_H / (2 * SHEATH_REACH * NOMINAL_H);

/**
 * The mock's halo and tint alphas are tuned for additive light on a mock-size beam; at game size
 * the film strands and the white core drown them, so the beam's own colour (pink, green) gets this
 * factor to stay readable as the colour of the ribbon.
 */
const COLOUR_CARRY = 2.5;

/** Bakes the cross-section of the core and sheath for one colour and water (mock `beam()`). */
function bakeSheath(color: number, uiLight: boolean, style: BeamStyle): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(TEX_W, TEX_H);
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
  if (uiLight) band(px(W * 0.45), 'rgba(8,52,76,.1)');
  g.globalCompositeOperation = add;
  for (const [k, a] of [
    [2.4, 0.05],
    [1.8, 0.08],
    [1.35, 0.1],
  ])
    band(hRows * k, rgbaCss(col, a * style.halo * COLOUR_CARRY));
  // The film membrane: the mock's rainbow along the beam, then the colour tint.
  const gr = g.createLinearGradient(0, 0, TEX_W, 0);
  [322, 268, 190, 150, 48, 322].forEach((hue, i) =>
    gr.addColorStop(i / 5, rgbaCss(hslColor(hue, 70, 70), style.membrane)),
  );
  band(hRows, gr);
  band(hRows, rgbaCss(col, style.tint * COLOUR_CARRY));
  g.globalCompositeOperation = 'source-over';
  // Sheath: a pale falloff inward and outward from each edge, then a thin bright rim.
  // The pale falloff and rim lean toward the beam's colour, so the whole ribbon carries it.
  const soft = mixColor(col, 0xffffff, 0.45),
    rim = mixColor(col, uiLight ? 0x083c5a : 0xd2f0ff, 0.5);
  for (const side of [-1, 1]) {
    const at = side * hRows;
    line(px(W * 0.2), rgbaCss(soft, 0.06), at);
    line(px(W * 0.1), rgbaCss(soft, 0.1), at);
    line(px(3 * SCALE), rgbaCss(soft, 0.2), at);
    line(px(1.4), rgbaCss(rim, uiLight ? 0.45 : 0.7), at);
  }
  // The hot core: a coloured halo, then white.
  if (uiLight) line(px(W * 0.16), 'rgba(10,60,90,.35)');
  g.globalCompositeOperation = add;
  line(px(W * 0.26), rgbaCss(col, 0.12 * style.halo));
  g.globalCompositeOperation = 'source-over';
  line(px(Math.max(1.8, W * 0.07)), `rgba(255,248,252,${style.core})`);
  return canvas;
}

/** A thin white circle outline; scaled and tinted into the squashed splash rings. */
function bakeRing(): HTMLCanvasElement {
  const size = 128,
    [canvas, g] = makeCanvas(size, size);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
  g.stroke();
  return canvas;
}

/** Radius of the baked tear ring's centre line, as a share of the texture's half size. */
const TEAR_R = 54 / 64;
/** The mock's `tearRing`: a wobbling ring with gaps and small tick marks at the broken ends. */
function bakeTear(): HTMLCanvasElement {
  const size = 128,
    [canvas, g] = makeCanvas(size, size),
    c = size / 2,
    R = TEAR_R * c,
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
  g.lineWidth = 3;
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
  g.lineWidth = 1.6;
  for (const e of ends) {
    const an = e[2] + 0.35;
    g.beginPath();
    g.moveTo(e[0], e[1]);
    g.lineTo(e[0] + Math.cos(an) * R * 0.09, e[1] + Math.sin(an) * R * 0.09);
    g.stroke();
  }
  return canvas;
}

const STRAND_H = 32;
/** A strand's texture spans its line width times this: the glow is 3.4 times as wide, plus a margin. */
const STRAND_SPAN = 3.4 * 1.2;
/** One thin strand: a bright line with a soft glow 3.4 times as wide, white (tinted per strand). */
function bakeStrand(): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(8, STRAND_H);
  const rows = STRAND_H / STRAND_SPAN;
  // The mock's glow is 0.1 of the strand's own 0.7 average alpha.
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.fillRect(0, STRAND_H / 2 - (3.4 * rows) / 2, 8, 3.4 * rows);
  g.fillStyle = 'rgba(255,255,255,1)';
  g.fillRect(0, STRAND_H / 2 - rows / 2, 8, rows);
  return canvas;
}

/** A white radial: alpha `inner` flat to `flat` of the radius, then linearly to 0 at the edge. */
function bakeRadial(inner: number, flat: number): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size);
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(255,255,255,${inner})`);
  gr.addColorStop(flat, `rgba(255,255,255,${inner})`);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** A strip of quads along a polyline, one vertex pair per point; positions are rewritten in place. */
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
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < points - 1) {
        const a = i * 2,
          o = i * 6;
        indices[o] = a;
        indices[o + 1] = a + 1;
        indices[o + 2] = a + 2;
        indices[o + 3] = a + 1;
        indices[o + 4] = a + 3;
        indices[o + 5] = a + 2;
      }
    }
    this.geometry = new MeshGeometry({ positions: this.positions, uvs, indices });
    this.mesh = new Mesh({ geometry: this.geometry, texture });
  }
  set(i: number, x0: number, y0: number, x1: number, y1: number) {
    const p = this.positions,
      o = i * 4;
    p[o] = x0;
    p[o + 1] = y0;
    p[o + 2] = x1;
    p[o + 3] = y1;
  }
  commit() {
    this.geometry.buffers[0].update();
  }
  destroy() {
    if (!this.mesh.destroyed) this.mesh.destroy();
    this.geometry.destroy(true);
  }
}

const STRAND_MAX = 4;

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
  tear: Sprite;
  spokes: Sprite[];
  drops: Sprite[];
  /** Render time of the last contact match. */
  lastContact: number;
  /** What the colour fields below were made for. */
  colorFor: number;
  lightFor: number;
  muzzleTint: number;
  glowTint: number;
  ringTint: number;
}

/** A stable pseudo-random number in [0, 1) for a droplet and its cycle (render only). */
function hash01(a: number, b: number, c: number, d: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453;
  return s - Math.floor(s);
}

export type BeamStats = { beams: number; ropes: number; splash: boolean };

interface FieldLayer {
  container: Container;
  /** The `col,row` key the sim's FX records carry. */
  key: string;
}

export class BeamView {
  private readonly nodes = new Map<number, BeamNode>();
  private readonly free: BeamNode[] = [];
  private readonly layers = new Map<Field, FieldLayer>();
  private readonly sheaths = new Map<number, Texture>();
  private strandTexture?: Texture;
  private hotTexture?: Texture;
  private glowTexture?: Texture;
  private ringTexture?: Texture;
  private tearTexture?: Texture;
  private readonly seen = new Set<number>();
  private readonly stats: BeamStats = { beams: 0, ropes: 0, splash: false };
  private ropes = 0;
  private splashNow = false;
  private reduced = false;
  private paletteLight = NaN;
  private palette: DewdropPalette | undefined;
  // The beam contact records of this frame, in a fixed buffer.
  private readonly contacts: FxRecord[] = [];
  private contactCount = 0;

  constructor(private readonly parent: Container) {}

  beamStats(): BeamStats {
    return { ...this.stats };
  }

  /** Reduced motion (step 13 wires the setting): no wobble, rings only fade, no droplets. */
  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** Keeps this frame's beam contact records: call once per frame, before the beams are drawn. */
  noteContacts(records: readonly FxRecord[]): void {
    let n = 0;
    for (let i = 0; i < records.length && n < MAX_CONTACTS; i++)
      if (records[i].kind === 'beam') this.contacts[n++] = records[i];
    this.contactCount = n;
  }

  /**
   * Draws one beam for this frame. `moved` is the smoothed place of its origin and heading (the
   * renderer's `motion.bullet`), or undefined when it is drawn where the sim has it.
   */
  draw(
    field: Field,
    transform: FieldTransform,
    b: Projectile,
    moved: { x: number; y: number; angles: ArrayLike<number> } | undefined,
    light: number,
  ): void {
    const length = b.beamLength ?? b.speed;
    if (!(length >= 2)) return;
    const layer = this.layer(field);
    layer.container.position.set(transform.x, transform.y);
    layer.container.scale.set(transform.scale);
    const now = renderTimeMs(),
      t = motionTime(now, this.reduced);
    if (light !== this.paletteLight) {
      this.paletteLight = light;
      this.palette = dewdropPalette(light);
    }
    const palette = this.palette!,
      style = beamStyle(light),
      color = beamColor(b.kind);
    const node = this.node(b.uid);
    this.seen.add(b.uid);
    if (node.root.parent !== layer.container) layer.container.addChild(node.root);
    node.root.visible = true;
    if (node.colorFor !== color || node.lightFor !== light)
      this.recolor(node, color, palette, light);
    node.sheath.mesh.texture = this.sheathTexture(color, palette.uiLight, style, light);
    // Contact: a record of this frame at this beam's end (unsmoothed, in field coords).
    const sdx = Math.cos(b.angle * DEG),
      sdy = Math.sin(b.angle * DEG);
    for (let i = 0; i < this.contactCount; i++)
      if (
        contactMatch(this.contacts[i], layer.key, b.x + sdx * length, b.y + sdy * length, b.angle)
      )
        node.lastContact = now;
    // The smoothed origin and heading, as `blendProjectile` moves the classic line.
    const ox = moved ? moved.x : b.x,
      oy = moved ? moved.y : b.y,
      angle = moved ? b.angle + shortestAngle(b.angle, moved.angles[0]) : b.angle,
      dx = Math.cos(angle * DEG),
      dy = Math.sin(angle * DEG),
      nx = -dy,
      ny = dx,
      W = BEAM_W,
      n = BEAM_POINTS,
      nStrands = style.strands.length,
      lw = Math.max(1.3, style.sw * SCALE),
      sh = (lw * STRAND_SPAN) / 2;
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        wob = centreOffset(u, t, W, style.wob),
        h = halfWidth(u, t, W),
        cx = ox + dx * length * u + nx * wob,
        cy = oy + dy * length * u + ny * wob,
        reach = h * SHEATH_REACH;
      node.sheath.set(i, cx - nx * reach, cy - ny * reach, cx + nx * reach, cy + ny * reach);
      for (let k = 0; k < nStrands; k++) {
        const o = strandOffset(style, k, nStrands, u, t, h),
          sx = cx + nx * o,
          sy = cy + ny * o;
        node.strands[k].set(i, sx - nx * sh, sy - ny * sh, sx + nx * sh, sy + ny * sh);
      }
    }
    node.sheath.commit();
    this.ropes++;
    for (let k = 0; k < STRAND_MAX; k++) {
      const strand = node.strands[k].mesh;
      strand.visible = k < nStrands;
      if (k >= nStrands) continue;
      node.strands[k].commit();
      this.ropes++;
      strand.tint = hslColor(
        style.strands[k].hue,
        100,
        clamp(style.strands[k].l + palette.lOff, 6, 92),
      );
      strand.alpha = 0.7 * style.sa;
      strand.blendMode = style.over ? 'normal' : 'add';
    }
    // Muzzle glow.
    node.muzzle.position.set(ox, oy);
    node.muzzle.width = node.muzzle.height = W * 3;
    node.muzzle.tint = node.muzzleTint;
    node.muzzle.alpha = 0.8;
    // Splash while the beam touches.
    const held = contactHeld(node.lastContact, now);
    node.splash.visible = held;
    if (held) {
      node.splash.position.set(ox + dx * length, oy + dy * length);
      node.splashGlow.width = node.splashGlow.height = SPLASH_R * 1.5;
      node.splashGlow.tint = node.glowTint;
      node.splashHot.width = node.splashHot.height = SPLASH_R * 0.5;
      this.splashNow = true;
      this.spray(node, b.uid, angle * DEG, palette, now);
    }
  }

  /** Hides the beams that were not drawn this frame and returns their nodes to the pool. */
  endFrame(): void {
    let beams = 0;
    for (const [uid, node] of this.nodes)
      if (this.seen.has(uid)) beams++;
      else {
        node.root.visible = false;
        node.root.removeFromParent();
        this.nodes.delete(uid);
        this.free.push(node);
      }
    this.stats.beams = beams;
    this.stats.ropes = this.ropes;
    this.stats.splash = this.splashNow;
    this.ropes = 0;
    this.splashNow = false;
    this.seen.clear();
  }

  /** Drops the layers of fields that are no longer drawn (the renderer prunes its own the same way). */
  prune(active: readonly Field[]): void {
    for (const [field, layer] of this.layers)
      if (!active.includes(field)) {
        // The beams in it stay pooled: they are re-parented when drawn again, or freed by endFrame.
        layer.container.removeChildren();
        layer.container.destroy();
        this.layers.delete(field);
      }
  }

  destroy(): void {
    const all = [...this.nodes.values(), ...this.free];
    for (const node of all) {
      node.root.destroy({ children: true });
      node.sheath.destroy();
      for (const strand of node.strands) strand.destroy();
    }
    this.nodes.clear();
    this.free.length = 0;
    for (const layer of this.layers.values()) layer.container.destroy({ children: true });
    this.layers.clear();
    for (const texture of this.sheaths.values()) texture.destroy(true);
    this.sheaths.clear();
    for (const texture of [
      this.strandTexture,
      this.hotTexture,
      this.glowTexture,
      this.ringTexture,
      this.tearTexture,
    ])
      texture?.destroy(true);
    this.strandTexture =
      this.hotTexture =
      this.glowTexture =
      this.ringTexture =
      this.tearTexture =
        undefined;
  }

  /** The tints that only change with the beam's colour or the light (not per frame). */
  private recolor(node: BeamNode, color: number, palette: DewdropPalette, light: number) {
    const col = palette.uiLight ? lightWaterColor(color) : color;
    node.colorFor = color;
    node.lightFor = light;
    node.muzzleTint = mixColor(col, 0xffebf8, 0.5);
    node.glowTint = splashColor(col, palette.lightMix);
    node.ringTint = ringColor(col);
  }

  /**
   * Rings, tear ring, spokes and droplets at the end point. They live in the beam's own container
   * (children of `node.splash`, which sits at the end point), so they share its coordinate
   * space; their state is a pure function of time.
   */
  private spray(node: BeamNode, uid: number, angle: number, palette: DewdropPalette, now: number) {
    const R = SPLASH_R,
      back = angle + Math.PI,
      lm = palette.lightMix,
      still = this.reduced;
    // Rings squashed along the beam, growing outward (when still, only fading).
    for (let n = 0; n < node.rings.length; n++) {
      const ring = node.rings[n],
        p = (now / RING_LIFE_MS + n / node.rings.length) % 1,
        r = R * ringRadius(p, still);
      ring.rotation = angle;
      ring.width = 2 * r * 0.55;
      ring.height = 2 * r;
      ring.alpha = 0.7 * (1 - p) * (1 - 0.6 * lm);
      ring.tint = node.ringTint;
    }
    // The torn ring: a broken arc around the core, fading over its own cycle.
    const tp = (now / (RING_LIFE_MS * 1.6)) % 1;
    node.tear.width = node.tear.height = (R * 0.7 * 2) / TEAR_R;
    node.tear.alpha = (0.8 * Math.pow(1 - tp, 1.1) + 0.1) * (1 - 0.7 * lm);
    node.tear.tint = node.ringTint;
    // Short white spokes fanning backwards.
    for (let n = 0; n < node.spokes.length; n++) {
      const spoke = node.spokes[n],
        a = back + (n - 4) * 0.34,
        l0 = R * 0.3,
        l1 = R * (0.62 + 0.18 * ((n * 7) % 3));
      spoke.position.set(Math.cos(a) * l0, Math.sin(a) * l0);
      spoke.rotation = a;
      spoke.width = l1 - l0;
      spoke.height = 1.3 * SCALE + 0.4;
    }
    // Droplets spraying back, in the film hues.
    for (let i = 0; i < node.drops.length; i++) {
      const drop = node.drops[i];
      drop.visible = dropsShown(still);
      if (still) continue;
      const cycle = now / DROP_LIFE_MS + i / node.drops.length,
        p = cycle % 1,
        c = Math.floor(cycle),
        a = back + (hash01(uid, i, c, 1) * 2 - 1) * 1.3,
        dist = (8 + 72 * hash01(uid, i, c, 2)) * SCALE * p;
      drop.position.set(Math.cos(a) * dist, Math.sin(a) * dist);
      drop.width = drop.height = 2.4 * (0.6 + 0.6 * hash01(uid, i, c, 3)) * Math.max(SCALE, 0.8);
      drop.alpha = (0.9 - 0.3 * lm) * (1 - p);
      drop.tint = hslColor(palette.pHues[(i + c) % palette.pHues.length], 75, 78);
    }
  }

  private layer(field: Field): FieldLayer {
    let layer = this.layers.get(field);
    if (!layer) {
      layer = { container: new Container(), key: `${field.col},${field.row}` };
      this.layers.set(field, layer);
      this.parent.addChild(layer.container);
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
        strands = Array.from(
          { length: STRAND_MAX },
          () => new Ribbon(BEAM_POINTS + 1, this.strand()),
        ),
        muzzle = new Sprite(this.hot()),
        splashGlow = new Sprite(this.glow()),
        splashHot = new Sprite(this.hot()),
        rings = [0, 1, 2].map(() => new Sprite(this.ring())),
        tear = new Sprite(this.tearRing()),
        spokes = Array.from({ length: 9 }, () => new Sprite(Texture.WHITE)),
        drops = Array.from({ length: 10 }, () => new Sprite(this.hot()));
      for (const s of [muzzle, splashGlow, splashHot, ...rings, tear, ...drops]) s.anchor.set(0.5);
      for (const s of [muzzle, splashGlow, splashHot, ...rings, tear, ...spokes, ...drops])
        s.blendMode = 'add';
      for (const s of spokes) {
        s.anchor.set(0, 0.5);
        s.alpha = 0.75;
      }
      splash.addChild(splashGlow, splashHot, ...rings, tear, ...spokes, ...drops);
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
        tear,
        spokes,
        drops,
        lastContact: -Infinity,
        colorFor: -1,
        lightFor: NaN,
        muzzleTint: 0xffffff,
        glowTint: 0xffffff,
        ringTint: 0xffffff,
      };
    }
    node.lastContact = -Infinity;
    this.nodes.set(uid, node);
    return node;
  }

  private sheathTexture(color: number, uiLight: boolean, style: BeamStyle, light: number) {
    // The mid style changes with the light; a quarter step keeps the number of textures small.
    const bucket = style.name === 'mid' ? Math.round(light * 4) : 0;
    const key = ((color * 2 + (uiLight ? 1 : 0)) * 2 + (style.name === 'mid' ? 1 : 0)) * 8 + bucket;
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
  private tearRing() {
    return (this.tearTexture ??= Texture.from(bakeTear()));
  }
}
