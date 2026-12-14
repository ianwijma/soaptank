import type { Rgb, TankShape } from '../../../src/game/render/tank-shapes';
import { TankPose, tankShapes } from '../../../src/game/render/tank-shapes';
import type { TankDesign } from '../../../src/game/core/types';
import { dewdropPalette, mixColor } from '../../../src/game/render/dewdrop-palette';
import {
  WEAPON_RING_WIDTH,
  isWeaponPart,
  weaponRingTones,
} from '../../../src/game/render/dewdrop-weapon';

/*
 * Pure: a tank design as SVG text. The tank faces +x, like the game's own tank space. No fs, no
 * DOM, no image encoder.
 */

export interface TankSvgOptions extends LookOptions {
  /** Width and height of the (square) picture in px. Default 512. */
  size?: number;
  /** Picture px per game px. Default: the tank's extent fits the picture. Fix it to share a scale. */
  pxPerUnit?: number;
  /** A CSS colour. Default none (transparent). */
  background?: string;
  /** Draw a faint ring of this radius (game px) around the centre. */
  ring?: number;
  /** Text lines at the bottom of the picture. */
  label?: string[];
}

const num = (n: number) => String(Math.round(n * 1000) / 1000);
const rgb = (c: Rgb) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;

export const esc = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The largest `|position| + radius * scale` of the parts, at least `min`. */
export function designExtent(design: Pick<TankDesign, 'parts'>, min = 10): number {
  return Math.max(min, ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale));
}

/** Which look to draw: the flat classic ellipses, or a Dewdrop approximation (decision 142). */
export type TankLook = 'classic' | 'new';
export type TankSide = 'player' | 'enemy';

export interface LookOptions {
  /** Default classic (byte-identical to before the look existed). */
  look?: TankLook;
  /** World light 0..1 for the new look. Default 1. */
  light?: number;
  /** Bubble colour of the new look: player or the one enemy colour (#159). Default player. */
  side?: TankSide;
}

/** Light direction of the Dewdrop bakes (radians, y down): up-left, as in dewdrop-atlas.ts. */
export const DEWDROP_LIGHT_ANGLE = -2.3;
/** The Dewdrop shell numbers of the atlas bake (dewdrop-atlas.ts SHELL_D). */
const SHELL = { f: 0.2, body: 0.09, edgeW: 0.018 };

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The look's background tone: the middle of the Dewdrop water gradient at this light. */
export function dewdropBackground(light = 1): string {
  return hex(dewdropPalette(light).bg.stops[1].color);
}

/** The atlas rim colour (`edgeOf` in dewdrop-atlas.ts). */
function edgeColor(color: number, wL: number): number {
  return mixColor(
    mixColor(color, 0xffffff, 0.3),
    mixColor(color, 0, 0.38),
    smoothstep(0.45, 0.95, wL),
  );
}

/** Shared gradient of a bubble colour at a light; symmetric, so part rotation does not matter. */
function bodyGradient(id: string, color: number, light: number): string {
  const pal = dewdropPalette(light);
  const wL = pal.lightMix;
  const edge = hex(edgeColor(color, wL));
  const bc = hex(wL > 0.5 ? mixColor(color, 0, 0.05) : mixColor(color, 0xffffff, 0.45));
  const mid = 4 * wL * (1 - wL);
  const eA = Math.min(1, (0.6 + 0.02 * wL) * (1 + 0.45 * mid));
  const body = SHELL.body;
  const stop = (at: number, c: string, a: number) =>
    `<stop offset="${num(at)}" stop-color="${c}" stop-opacity="${num(a)}"/>`;
  return (
    `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">` +
    stop(0, bc, body * 0.5) +
    stop(1 - SHELL.f, bc, body * (1 + wL)) +
    stop(1 - SHELL.f * 0.45, edge, 0.1 * eA + 0.1) +
    stop(0.88 + 0.04, edge, 0.3 * eA + 0.1) +
    stop(0.96, edge, 0.62 * eA) +
    stop(1, edge, eA) +
    `</radialGradient>`
  );
}

function bodyColor(side: TankSide, light: number): number {
  const pal = dewdropPalette(light);
  return side === 'enemy' ? pal.enemy : pal.player;
}

function filmColor(light: number): string {
  const pal = dewdropPalette(light);
  const stop = pal.filmStops.reduce((a, b) => (b.k > a.k ? b : a));
  return `hsl(${Math.round(((stop.hue % 360) + 360) % 360)},100%,${Math.round(Math.min(92, Math.max(6, stop.l + pal.lOff)))}%)`;
}

/**
 * One bubble in the new look. `m` is the shape matrix. The body and the film band are drawn in the
 * ellipse's own frame; the crescent highlight is drawn in a frame undone back to sheet axes (the
 * inverse of the ellipse-to-sheet linear map), so it stays up-left however the part turns.
 */
function dewdropEllipseSvg(
  e: TankShape['ellipses'][number],
  m: TankShape['matrix'],
  gradientId: string,
  edge: string,
  film: string,
  light: number,
): string {
  const pal = dewdropPalette(light);
  const r = Math.min(e.rx, e.ry);
  const turn = e.rotation
    ? ` transform="rotate(${num((e.rotation * 180) / Math.PI)} ${num(e.x)} ${num(e.y)})"`
    : '';
  const wL = pal.lightMix;
  const edgeWidth = Math.max(0.3, r * SHELL.edgeW);
  const body = `<ellipse cx="${num(e.x)}" cy="${num(e.y)}" rx="${num(e.rx)}" ry="${num(e.ry)}" fill="url(#${gradientId})" stroke="${edge}" stroke-opacity="${num(wL > 0.5 ? 0.55 : 0.5)}" stroke-width="${num(edgeWidth)}"${turn}/>`;
  const band = `<ellipse cx="${num(e.x)}" cy="${num(e.y)}" rx="${num(e.rx * 0.97)}" ry="${num(e.ry * 0.97)}" fill="none" stroke="${film}" stroke-opacity="${num(0.3 * pal.shellIri)}" stroke-width="${num(r * 0.045)}"${turn}/>`;
  // The crescent sits in a group whose transform is s * inverse(matrix): under the shape matrix
  // the group's axes are the sheet's axes (scaled by s = sqrt|det|), whatever the part's turn.
  const [a, b, c, d] = m;
  const det = a * d - b * c;
  let crescent = '';
  if (Math.abs(det) > 1e-9) {
    const s = Math.sqrt(Math.abs(det));
    const inv = [d / det, -b / det, -c / det, a / det].map((v) => num(v * s)).join(' ');
    const arcR = r * 0.8;
    const half = 0.55;
    const at = (t: number) =>
      `${num(Math.cos(DEWDROP_LIGHT_ANGLE + t) * arcR)} ${num(Math.sin(DEWDROP_LIGHT_ANGLE + t) * arcR)}`;
    crescent = `<g class="crescent" transform="matrix(${inv} ${num(e.x)} ${num(e.y)})"><path d="M ${at(-half)} A ${num(arcR)} ${num(arcR)} 0 0 1 ${at(half)}" fill="none" stroke="#ffffff" stroke-opacity="${num(0.55 - 0.15 * wL)}" stroke-width="${num(r * 0.07)}" stroke-linecap="round"/></g>`;
  }
  return `${body}${band}${crescent}`;
}

/** Part keys of the weapons of a design: their bubbles are the gold ring (decision 161). */
function weaponKeys(design: Pick<TankDesign, 'parts'>): Set<string> {
  return new Set(design.parts.filter((p) => isWeaponPart(p.type)).map((p) => p.key));
}

/**
 * One weapon bubble in the new look: the atlas's gold ring (dewdrop-weapon.ts) with a clear,
 * gold-tinted centre, a thick ring in the gold, its lit side in the pale tone toward the up-left
 * light (drawn in the sheet frame like the crescent, so it ignores the part's turn), a thin dark
 * inner line and a pale outer edge.
 */
function weaponEllipseSvg(
  e: TankShape['ellipses'][number],
  m: TankShape['matrix'],
  weapon: WeaponContext,
  light: number,
): string {
  const r = Math.min(e.rx, e.ry);
  const wL = dewdropPalette(light).lightMix;
  const turn = e.rotation
    ? ` transform="rotate(${num((e.rotation * 180) / Math.PI)} ${num(e.x)} ${num(e.y)})"`
    : '';
  const w = r * WEAPON_RING_WIDTH;
  const shrink = (k: number) =>
    `cx="${num(e.x)}" cy="${num(e.y)}" rx="${num(Math.max(0.01, e.rx * 0.99 - k))}" ry="${num(Math.max(0.01, e.ry * 0.99 - k))}"`;
  const centre = `<ellipse class="weapon-centre" cx="${num(e.x)}" cy="${num(e.y)}" rx="${num(e.rx * 0.985)}" ry="${num(e.ry * 0.985)}" fill="url(#${weapon.centreId})"${turn}/>`;
  const ring = `<ellipse class="weapon-ring" ${shrink(w / 2)} fill="none" stroke="${hex(weapon.tones.body)}" stroke-opacity="0.97" stroke-width="${num(w)}"${turn}/>`;
  const inner = `<ellipse ${shrink(w)} fill="none" stroke="${hex(weapon.inner)}" stroke-opacity="${num(0.55 + 0.2 * wL)}" stroke-width="${num(Math.max(0.2, r * 0.03))}"${turn}/>`;
  const outer = `<ellipse ${shrink(0)} fill="none" stroke="${hex(weapon.outer)}" stroke-opacity="0.8" stroke-width="${num(Math.max(0.2, r * 0.02))}"${turn}/>`;
  const [a, b, c, d] = m;
  const det = a * d - b * c;
  let lit = '';
  if (Math.abs(det) > 1e-9) {
    const s = Math.sqrt(Math.abs(det));
    const inv = [d / det, -b / det, -c / det, a / det].map((v) => num(v * s)).join(' ');
    const arcR = r * (0.99 - WEAPON_RING_WIDTH / 2);
    const half = 0.9;
    const at = (t: number) =>
      `${num(Math.cos(DEWDROP_LIGHT_ANGLE + t) * arcR)} ${num(Math.sin(DEWDROP_LIGHT_ANGLE + t) * arcR)}`;
    lit = `<g class="weapon-lit" transform="matrix(${inv} ${num(e.x)} ${num(e.y)})"><path d="M ${at(-half)} A ${num(arcR)} ${num(arcR)} 0 0 1 ${at(half)}" fill="none" stroke="${hex(weapon.tones.lit)}" stroke-opacity="0.9" stroke-width="${num(w * 0.8)}" stroke-linecap="round"/></g>`;
  }
  return `${centre}${ring}${lit}${inner}${outer}`;
}

interface WeaponContext {
  centreId: string;
  tones: ReturnType<typeof weaponRingTones>;
  inner: number;
  outer: number;
}

interface DewdropContext {
  gradientId: string;
  edge: string;
  film: string;
  light: number;
  weapon: WeaponContext;
  weaponKeys: ReadonlySet<string>;
}

function shapeSvg(shape: TankShape, dewdrop?: DewdropContext): string {
  if (dewdrop) {
    const isWeapon = dewdrop.weaponKeys.has(shape.part);
    const ellipses = shape.ellipses
      .map((e) =>
        isWeapon
          ? weaponEllipseSvg(e, shape.matrix, dewdrop.weapon, dewdrop.light)
          : dewdropEllipseSvg(
              e,
              shape.matrix,
              dewdrop.gradientId,
              dewdrop.edge,
              dewdrop.film,
              dewdrop.light,
            ),
      )
      .join('');
    const opacity = shape.alpha < 1 ? ` opacity="${num(shape.alpha)}"` : '';
    return `<g transform="matrix(${shape.matrix.map(num).join(' ')})"${opacity}>${ellipses}</g>`;
  }
  const ellipses = shape.ellipses
    .map((e) => {
      const turn = e.rotation
        ? ` transform="rotate(${num((e.rotation * 180) / Math.PI)} ${num(e.x)} ${num(e.y)})"`
        : '';
      const stroke = e.stroke
        ? ` stroke="${rgb(e.stroke.color)}" stroke-width="${num(e.stroke.width)}"`
        : '';
      return `<ellipse cx="${num(e.x)}" cy="${num(e.y)}" rx="${num(e.rx)}" ry="${num(e.ry)}" fill="${rgb(e.fill)}"${stroke}${turn}/>`;
    })
    .join('');
  const opacity = shape.alpha < 1 ? ` opacity="${num(shape.alpha)}"` : '';
  return `<g transform="matrix(${shape.matrix.map(num).join(' ')})"${opacity}>${ellipses}</g>`;
}

/**
 * The tank as SVG elements, centred on (cx, cy) of the caller's picture, at `pxPerUnit`. Used by
 * `tankSvg` and the contact sheet.
 */
export function tankGroup(
  design: Pick<TankDesign, 'parts'>,
  cx: number,
  cy: number,
  pxPerUnit: number,
  ring?: number,
  square?: number,
  look?: LookOptions,
): string {
  return shapesGroup(
    tankShapes(design),
    cx,
    cy,
    pxPerUnit,
    ring,
    square,
    look,
    look?.look === 'new' ? weaponKeys(design) : undefined,
  );
}

/** Half-side of the placement square tiers 5 and up use (game px). */
export const PLACEMENT_SQUARE = 283.5;

function shapesGroup(
  shapes: TankShape[],
  cx: number,
  cy: number,
  pxPerUnit: number,
  ring?: number,
  square?: number,
  look?: LookOptions,
  weapons?: ReadonlySet<string>,
): string {
  let defs = '';
  let dewdrop: DewdropContext | undefined;
  if (look?.look === 'new') {
    const light = Math.min(1, Math.max(0, look.light ?? 1));
    const color = bodyColor(look.side ?? 'player', light);
    const gradientId = `dd-${hex(color).slice(1)}-${Math.round(light * 100)}`;
    const gold = dewdropPalette(light).weapon;
    const centreId = `dw-${hex(gold).slice(1)}-${Math.round(light * 100)}`;
    const wL = dewdropPalette(light).lightMix;
    const stop = (at: number, c: number, a: number) =>
      `<stop offset="${at}" stop-color="${hex(c)}" stop-opacity="${a}"/>`;
    // the clear, gold-tinted centre of the weapon bubble (the atlas's `tint`)
    const centre =
      `<radialGradient id="${centreId}" cx="0.5" cy="0.5" r="0.5" fx="0.54" fy="0.55">` +
      stop(0, mixColor(gold, 0xffffff, 0.4), 0.14) +
      stop(1, gold, 0.3) +
      `</radialGradient>`;
    defs = `<defs>${bodyGradient(gradientId, color, light)}${centre}</defs>`;
    dewdrop = {
      gradientId,
      edge: hex(edgeColor(color, dewdropPalette(light).lightMix)),
      film: filmColor(light),
      light,
      weapon: {
        centreId,
        tones: weaponRingTones(gold),
        inner: mixColor(gold, 0, 0.45),
        outer: mixColor(gold, 0xffffff, 0.72 - 0.3 * wL),
      },
      weaponKeys: weapons ?? new Set(),
    };
  }
  const ringSvg = ring
    ? `<circle cx="0" cy="0" r="${num(ring)}" fill="none" stroke="#7f8ea3" stroke-opacity="0.45" stroke-width="${num(1 / pxPerUnit)}" stroke-dasharray="${num(6 / pxPerUnit)} ${num(4 / pxPerUnit)}"/>`
    : '';
  // Fainter and dotted, so it reads apart from the ring.
  const squareSvg = square
    ? `<rect x="${num(-square)}" y="${num(-square)}" width="${num(square * 2)}" height="${num(square * 2)}" fill="none" stroke="#7f8ea3" stroke-opacity="0.3" stroke-width="${num(1 / pxPerUnit)}" stroke-dasharray="${num(1 / pxPerUnit)} ${num(4 / pxPerUnit)}"/>`
    : '';
  return `<g transform="translate(${num(cx)} ${num(cy)}) scale(${num(pxPerUnit)})">${defs}${squareSvg}${ringSvg}${shapes.map((s) => shapeSvg(s, dewdrop)).join('')}</g>`;
}

/** The body of one picture (background, tank, label) at the origin of a `size` square. */
function pictureBody(
  shapes: TankShape[],
  design: Pick<TankDesign, 'parts'>,
  options: TankSvgOptions,
): string {
  const size = options.size ?? 512;
  const label = options.label ?? [];
  const labelHeight = label.length ? label.length * 16 + 10 : 0;
  const drawn = size - labelHeight;
  const pxPerUnit = options.pxPerUnit ?? (drawn / 2 - 8) / designExtent(design);
  const background = options.background
    ? `<rect width="${size}" height="${size}" fill="${esc(options.background)}"/>`
    : '';
  const text = label
    .map(
      (line, i) =>
        `<text x="${size / 2}" y="${drawn + 16 + i * 16}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#e6edf5">${esc(line)}</text>`,
    )
    .join('');
  const weapons = options.look === 'new' ? weaponKeys(design) : undefined;
  return `${background}${shapesGroup(shapes, size / 2, drawn / 2, pxPerUnit, options.ring, undefined, options, weapons)}${text}`;
}

/** A standalone SVG of one tank. */
export function tankSvg(design: Pick<TankDesign, 'parts'>, options: TankSvgOptions = {}): string {
  const size = options.size ?? 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${pictureBody(tankShapes(design), design, options)}</svg>`;
}

/**
 * The tank at `frames` poses, `step` game frames apart (frame 1, 1 + step, ...), as shapes. Pure and
 * deterministic: `TankPose.step()` advances the animation by one frame, nothing reads a clock.
 */
export function tankFrames(
  design: Pick<TankDesign, 'parts'>,
  frames: number,
  step: number,
): TankShape[][] {
  const pose = new TankPose(design);
  const out: TankShape[][] = [];
  for (let i = 0; i < Math.max(1, frames); i++) {
    out.push(pose.shapes());
    for (let k = 0; k < step; k++) pose.step();
  }
  return out;
}

/** One standalone SVG per frame of `tankFrames` (same scale in all). */
export function tankFrameSvgs(
  design: Pick<TankDesign, 'parts'>,
  frames: number,
  step: number,
  options: TankSvgOptions = {},
): string[] {
  const size = options.size ?? 512;
  return tankFrames(design, frames, step).map(
    (shapes) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${pictureBody(shapes, design, options)}</svg>`,
  );
}

/** The frames side by side in one SVG (frame i at x = i * size). */
export function tankStripSvg(
  design: Pick<TankDesign, 'parts'>,
  frames: number,
  step: number,
  options: TankSvgOptions = {},
): string {
  const size = options.size ?? 512;
  const all = tankFrames(design, frames, step);
  const body = all
    .map(
      (shapes, i) =>
        `<g transform="translate(${i * size} 0)">${pictureBody(shapes, design, options)}</g>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * all.length}" height="${size}" viewBox="0 0 ${size * all.length} ${size}">${body}</svg>`;
}
