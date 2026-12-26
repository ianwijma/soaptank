import type { Rgb, TankBubble, TankShape } from '../../../src/game/render/tank-shapes';
import { TankPose, tankShapes } from '../../../src/game/render/tank-shapes';
import type { TankDesign } from '../../../src/game/core/types';

/*
 * Pure: a tank design as SVG text, in flat ellipses. The tank faces +x, like the game's own tank
 * space. No fs, no DOM, no image encoder.
 */

export interface TankSvgOptions {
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
  /** Default: light text, for a dark background. */
  textColor?: string;
}

/** The height the label lines take at the bottom of a picture. */
export const labelHeight = (lines: number) => (lines ? lines * 16 + 10 : 0);

/** Text that reads on a background: light on dark, dark on light, mid grey on none. */
export function textColorOn(background: string): string {
  if (background === 'none') return '#7f8ea3';
  const hex = background.slice(1);
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 140 ? '#101a2b' : '#e6edf5';
}

const num = (n: number) => String(Math.round(n * 1000) / 1000);
const rgb = (c: Rgb) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;

export const esc = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The largest `|position| + radius * scale` of the parts, at least `min`. */
export function designExtent(design: Pick<TankDesign, 'parts'>, min = 10): number {
  return Math.max(min, ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale));
}

function shapeSvg(shape: TankShape): string {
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
): string {
  return shapesGroup(tankShapes(design), cx, cy, pxPerUnit, ring, square);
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
): string {
  const ringSvg = ring
    ? `<circle cx="0" cy="0" r="${num(ring)}" fill="none" stroke="#7f8ea3" stroke-opacity="0.45" stroke-width="${num(1 / pxPerUnit)}" stroke-dasharray="${num(6 / pxPerUnit)} ${num(4 / pxPerUnit)}"/>`
    : '';
  // Fainter and dotted, so it reads apart from the ring.
  const squareSvg = square
    ? `<rect x="${num(-square)}" y="${num(-square)}" width="${num(square * 2)}" height="${num(square * 2)}" fill="none" stroke="#7f8ea3" stroke-opacity="0.3" stroke-width="${num(1 / pxPerUnit)}" stroke-dasharray="${num(1 / pxPerUnit)} ${num(4 / pxPerUnit)}"/>`
    : '';
  return `<g transform="translate(${num(cx)} ${num(cy)}) scale(${num(pxPerUnit)})">${squareSvg}${ringSvg}${shapes.map(shapeSvg).join('')}</g>`;
}

/** The body of one picture (background, tank, label) at the origin of a `size` square. */
function pictureBody(
  shapes: TankShape[],
  design: Pick<TankDesign, 'parts'>,
  options: TankSvgOptions,
): string {
  const size = options.size ?? 512;
  const label = options.label ?? [];
  const drawn = size - labelHeight(label.length);
  // A small picture gets a smaller margin, so the scale stays above 0.
  const margin = size < 200 ? size / 25 : 8;
  const pxPerUnit = options.pxPerUnit ?? (drawn / 2 - margin) / designExtent(design);
  const background = options.background
    ? `<rect width="${size}" height="${size}" fill="${esc(options.background)}"/>`
    : '';
  const text = label
    .map(
      (line, i) =>
        `<text x="${size / 2}" y="${drawn + 16 + i * 16}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="${options.textColor ?? '#e6edf5'}">${esc(line)}</text>`,
    )
    .join('');
  return `${background}${shapesGroup(shapes, size / 2, drawn / 2, pxPerUnit, options.ring)}${text}`;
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

/** The bubbles at the frames of `tankFrames`, for the photoreal picture. */
export function tankBubbleFrames(
  design: Pick<TankDesign, 'parts'>,
  frames: number,
  step: number,
): { frame: number; bubbles: TankBubble[] }[] {
  const pose = new TankPose(design);
  return Array.from({ length: Math.max(1, frames) }, () => {
    const at = { frame: pose.frame, bubbles: pose.bubbles() };
    for (let k = 0; k < step; k++) pose.step();
    return at;
  });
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
