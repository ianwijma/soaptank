import type { TankDesign } from '../../../src/game/core/types';
import {
  dewdropBackground,
  designExtent,
  esc,
  tankGroup,
  type TankLook,
  type TankSide,
} from './render-svg';
import type { TankFacts } from './tank-facts';

/*
 * Pure: many tanks on one sheet at one scale, each with text lines under it.
 */

export interface SheetItem {
  design: Pick<TankDesign, 'parts'>;
  labels: string[];
  /** A fill colour per label line (same index as `labels`); a missing one uses the default. */
  labelColors?: (string | undefined)[];
  /** This tank's own ring radius (its tier ring); overrides `SheetOptions.ring`. */
  ring?: number;
  /** Half-side of a faint dotted square around the tank (the tier 5+ placement area). */
  square?: number;
  /** Bubble colour in the new look (enemy tanks use the enemy colour). Default player. */
  side?: TankSide;
}

export interface SheetOptions {
  /** Default classic. */
  look?: TankLook;
  /** Light 0..1 of the new look. Default 1. */
  light?: number;
  columns: number;
  /** Width and height of a tank's drawing area in px. */
  cell: number;
  /** Fixed scale for every tank. Default: the largest tank on the sheet fits its cell. */
  pxPerUnit?: number;
  title?: string;
  /** Item indexes that start a new row (besides the columns wrapping). */
  rowBreaks?: number[];
  background?: string;
  /** Faint ring radius drawn behind each tank, game px. */
  ring?: number;
}

const FONT = 12;
const LINE = 15;
const LABEL_LINES = 6;
const PAD = 10;
const CHAR_WIDTH = FONT * 0.56;

/** Break a line at spaces so each piece fits `maxChars`; long words are cut with an ellipsis. */
export function wrapLabel(text: string, maxChars: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const w = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
    if (line && line.length + 1 + w.length > maxChars) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/**
 * The standard label lines of a tank: name (after an optional `label ·`), tier, parts and animated
 * parts, GP and BP, then its weapons.
 */
export function tankLabels(
  name: string,
  facts: TankFacts,
  styleLine?: string,
  label?: string,
): string[] {
  const weapons = Object.entries(facts.weapons).map(([n, c]) => (c > 1 ? `${c}x ${n}` : n));
  return [
    label ? `${label} · ${name}` : name,
    `T${facts.tier} · ${facts.parts} parts${facts.animatedParts ? ` · ${facts.animatedParts} animated` : ''}`,
    `GP ${facts.gp}/${facts.gpCap} · BP ${facts.bp}/${facts.bpCap}`,
    ...(styleLine ? [styleLine] : []),
    ...(weapons.length ? [weapons.join(', ')] : []),
  ];
}

/** Row of every item: the row break indexes and the column wrap, in order. */
export function sheetRows(count: number, columns: number, rowBreaks: number[] = []): number[][] {
  const breaks = new Set(rowBreaks);
  const rows: number[][] = [];
  for (let i = 0; i < count; i++) {
    const last = rows[rows.length - 1];
    if (!last || last.length >= columns || breaks.has(i)) rows.push([i]);
    else last.push(i);
  }
  return rows;
}

/** The scale that fits the largest tank of the items in a cell. */
export function sharedScale(items: SheetItem[], cell: number): number {
  // A tank's own ring counts too, so the ring fits the cell (the square does not; it is clipped).
  return (
    (cell / 2 - 6) /
    Math.max(10, ...items.map((i) => Math.max(designExtent(i.design), i.ring ?? 0)))
  );
}

export function contactSheetSvg(items: SheetItem[], options: SheetOptions): string {
  const { cell } = options;
  const pxPerUnit = options.pxPerUnit ?? sharedScale(items, cell);
  const rows = sheetRows(items.length, options.columns, options.rowBreaks);
  const columns = Math.max(1, ...rows.map((r) => r.length));
  const cellWidth = cell + PAD * 2;
  const maxChars = Math.floor((cellWidth - 8) / CHAR_WIDTH);
  // At least 6 label lines; more when an item has more (the style figures).
  const labelLines = Math.max(
    LABEL_LINES,
    ...items.map((i) => i.labels.flatMap((l) => wrapLabel(l, maxChars)).length),
  );
  const cellHeight = cell + labelLines * LINE + PAD * 2;
  const titleHeight = options.title ? 44 : 0;
  const width = columns * cellWidth;
  const height = titleHeight + rows.length * cellHeight;
  const parts: string[] = [
    `<rect width="${width}" height="${height}" fill="${esc(options.background ?? '#101a2b')}"/>`,
  ];
  if (options.title)
    parts.push(
      `<text x="${PAD}" y="30" font-family="sans-serif" font-size="22" font-weight="bold" fill="#ffffff">${esc(options.title)}</text>`,
    );
  rows.forEach((row, r) =>
    row.forEach((index, c) => {
      const item = items[index];
      const x = c * cellWidth;
      const y = titleHeight + r * cellHeight;
      parts.push(
        `<rect x="${x + 2}" y="${y + 2}" width="${cellWidth - 4}" height="${cellHeight - 4}" rx="8" fill="${options.look === 'new' ? dewdropBackground(options.light) : '#16243b'}" stroke="#2a3b57"/>`,
        // Clipped to the drawing area, so a big square does not run into the next cell.
        `<svg x="${x + PAD}" y="${y + PAD}" width="${cell}" height="${cell}" overflow="hidden">${tankGroup(item.design, cell / 2, cell / 2, pxPerUnit, item.ring ?? options.ring, item.square, { look: options.look, light: options.light, side: item.side })}</svg>`,
      );
      const lines = item.labels
        .flatMap((l, k) =>
          wrapLabel(l, maxChars).map((text) => ({ text, color: item.labelColors?.[k] })),
        )
        .slice(0, labelLines);
      lines.forEach((line, i) =>
        parts.push(
          `<text x="${x + cellWidth / 2}" y="${y + PAD + cell + 16 + i * LINE}" text-anchor="middle" font-family="sans-serif" font-size="${FONT}" font-weight="${i === 0 ? 'bold' : 'normal'}" fill="${line.color ?? (i === 0 ? '#ffffff' : '#c3d0e2')}">${esc(line.text)}</text>`,
        ),
      );
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`;
}
