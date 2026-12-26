import bodyCircles from '../../../src/game/data/body-circles.json';
import type { TankDesign } from '../../../src/game/core/types';
import type { FitResult } from './fit-bubbles';
import type { Mask } from './mask';
import { esc, tankGroup } from './render-svg';

/*
 * Pure: the comparison sheet of one fit, as SVG text. Five panels: the source picture, the mask the
 * fit aimed at, the bubble render, an overlay (mask tinted, bubbles outlined) and the flat drawing
 * facing right, as in the game. The first four are turned back to the picture's orientation so
 * they can be compared by eye.
 */

export interface CompareInput {
  name: string;
  /** The source picture as a data URL (caller encodes it). */
  sourceDataUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  design: Pick<TankDesign, 'parts'>;
  fit: FitResult;
  /** Width and height of one panel in px (default 360). */
  panel?: number;
  /** Extra text lines under the panels (the style figures and flags). */
  extraLines?: string[];
}

const num = (n: number) => String(Math.round(n * 100) / 100);
const BACKGROUND = '#0f1722';
const PANEL = '#18222f';

/** Runs of the raster as one path, in tank units. */
function rasterPath(mask: Mask, cell: number): string {
  const H = mask.width / 2;
  let d = '';
  for (let j = 0; j < mask.height; j++) {
    let i = 0;
    while (i < mask.width) {
      if (!mask.data[j * mask.width + i]) {
        i++;
        continue;
      }
      let end = i;
      while (end < mask.width && mask.data[j * mask.width + end]) end++;
      d += `M${num((i - H) * cell)} ${num((j - H) * cell)}h${num((end - i) * cell)}v${num(cell)}h${num(-(end - i) * cell)}z`;
      i = end;
    }
  }
  return d;
}

export function compareSvg(input: CompareInput): string {
  const P = input.panel ?? 360,
    gap = 12,
    top = 28,
    textRows = 3 + (input.extraLines?.length ?? 0);
  const { fit } = input;
  const width = 5 * P + 6 * gap,
    height = top + P + textRows * 18 + 2 * gap + 6;
  const ppu = (P / 2 - 10) / Math.max(fit.ring * 0.96, 1);
  // Tank space to the picture's orientation: picture (u, v) = (y, -x) for `up`.
  const turn = fit.orient === 'up' ? 'matrix(0 -1 1 0 0 0)' : '';
  const panelX = (n: number) => gap + n * (P + gap);
  const centre = (n: number) => `translate(${num(panelX(n) + P / 2)} ${num(top + P / 2)})`;
  const frame = (n: number, title: string) =>
    `<rect x="${panelX(n)}" y="${top}" width="${P}" height="${P}" fill="${PANEL}" rx="6"/>` +
    `<text x="${panelX(n) + 8}" y="${top - 9}" font-family="sans-serif" font-size="13" fill="#9fb0c3">${esc(title)}</text>`;
  const clip = (n: number) =>
    `<clipPath id="c${n}"><rect x="${panelX(n)}" y="${top}" width="${P}" height="${P}"/></clipPath>`;
  const ringCircle = (r: number) =>
    `<circle r="${num(r)}" fill="none" stroke="#7f8ea3" stroke-opacity="0.4" stroke-width="${num(1 / ppu)}" stroke-dasharray="${num(5 / ppu)} ${num(4 / ppu)}"/>`;
  const inTank = (n: number, body: string, rotate = true) =>
    `<g clip-path="url(#c${n})"><g transform="${centre(n)} scale(${num(ppu)}) ${rotate ? turn : ''}">${body}</g></g>`;

  const bubbleOutlines = input.design.parts
    .map((p) => {
      const c = (bodyCircles as Record<string, { x: number; y: number; r: number }[]>)[p.type]?.[0];
      if (!c) return '';
      return `<circle cx="${num(p.x + c.x * p.scale)}" cy="${num(p.y + c.y * p.scale)}" r="${num(c.r * p.scale)}" fill="#ffffff" fill-opacity="0.08" stroke="#ffd166" stroke-width="${num(1.1 / ppu)}"/>`;
    })
    .join('');
  const maskPath = rasterPath(fit.target.mask, fit.target.cell);

  // Source picture, contained in its panel.
  const fitScale = Math.min((P - 20) / input.sourceWidth, (P - 20) / input.sourceHeight);
  const sw = input.sourceWidth * fitScale,
    sh = input.sourceHeight * fitScale;
  const source = `<image href="${esc(input.sourceDataUrl)}" x="${num(panelX(0) + (P - sw) / 2)}" y="${num(top + (P - sh) / 2)}" width="${num(sw)}" height="${num(sh)}"/>`;

  const s = fit.score,
    o = fit.scoreSource;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const lines = [
    `${input.name}  |  tier ${fit.tier} (asked ${fit.requestedTier})  |  mirror ${fit.mirror}  |  forward = ${fit.orient === 'up' ? 'picture up' : 'picture right'}`,
    `IoU ${pct(s.iou)}  precision ${pct(s.precision)}  recall ${pct(s.recall)}  (vs plain picture: IoU ${pct(o.iou)})  |  overlap ${pct(fit.overlap)}`,
    `${fit.parts.length} parts  |  BP ${fit.bp}/${fit.bpBudget}  |  ${fit.bodyCells} body cells  |  extent ${fit.extent.toFixed(0)}/${fit.ring}${fit.thickenPx > 0 ? `  |  grown ${fit.thickenPx.toFixed(1)} px` : ''}`,
    ...(input.extraLines ?? []),
  ];
  const text = lines
    .map(
      (line, i) =>
        `<text x="${gap}" y="${top + P + gap + 14 + i * 18}" font-family="sans-serif" font-size="13" fill="${i === 0 ? '#e6edf5' : '#b7c4d4'}">${esc(line)}</text>`,
    )
    .join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>${[0, 1, 2, 3, 4].map(clip).join('')}</defs>` +
    `<rect width="${width}" height="${height}" fill="${BACKGROUND}"/>` +
    frame(0, 'source') +
    source +
    frame(1, 'mask the fit aimed at') +
    inTank(1, `<path d="${maskPath}" fill="#8fb4ff"/>`) +
    frame(2, 'bubbles') +
    inTank(2, tankGroup(input.design, 0, 0, 1)) +
    frame(3, 'overlay') +
    inTank(3, `<path d="${maskPath}" fill="#3b82f6" fill-opacity="0.55"/>${bubbleOutlines}`) +
    frame(4, 'flat drawing (faces right)') +
    inTank(4, ringCircle(fit.ring) + tankGroup(input.design, 0, 0, 1), false) +
    text +
    `</svg>`
  );
}
