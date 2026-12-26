import type { TankDesign } from '../../../src/game/core/types';
import { designExtent, esc, tankGroup, textColorOn } from './render-svg';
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
}

export interface SheetOptions {
  columns: number;
  /** Width and height of a tank's drawing area in px. */
  cell: number;
  /** Fixed scale for every tank. Default: the largest tank on the sheet fits its cell. */
  pxPerUnit?: number;
  title?: string;
  /** Item indexes that start a new row (besides the columns wrapping). */
  rowBreaks?: number[];
  /** A #colour, or "none" for a transparent sheet without panels. */
  background?: string;
  /** Faint ring radius drawn behind each tank, game px. */
  ring?: number;
  /** false leaves the tanks out (their pictures are laid on top); rings and squares stay. */
  shapes?: boolean;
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

export interface SheetCell {
  /** The item's index. */
  index: number;
  /** The top left of the cell. */
  x: number;
  y: number;
  /** The top left of its drawing area (`cell` px square). */
  drawX: number;
  drawY: number;
}

export interface SheetLayout {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
  labelLines: number;
  maxChars: number;
  cells: SheetCell[];
}

/** Where everything on a sheet goes. */
export function sheetLayout(items: SheetItem[], options: SheetOptions): SheetLayout {
  const { cell } = options;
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
  const cells = rows.flatMap((row, r) =>
    row.map((index, c) => {
      const x = c * cellWidth;
      const y = titleHeight + r * cellHeight;
      return { index, x, y, drawX: x + PAD, drawY: y + PAD };
    }),
  );
  return { width, height, cellWidth, cellHeight, labelLines, maxChars, cells };
}

/** One tank's drawing area: clipped, so a big square does not run into the next cell. */
function drawingArea(
  item: SheetItem,
  { drawX, drawY }: SheetCell,
  options: SheetOptions,
  pxPerUnit: number,
  shapes: boolean,
): string {
  const { cell } = options;
  const design = shapes ? item.design : { parts: [] };
  return `<svg x="${drawX}" y="${drawY}" width="${cell}" height="${cell}" overflow="hidden">${tankGroup(design, cell / 2, cell / 2, pxPerUnit, item.ring ?? options.ring, item.square)}</svg>`;
}

const svgOf = ({ width, height }: SheetLayout, parts: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`;

/** Only the rings and squares, to lay over pictures that have a background of their own. */
export function sheetRingsSvg(items: SheetItem[], options: SheetOptions): string {
  const pxPerUnit = options.pxPerUnit ?? sharedScale(items, options.cell);
  const layout = sheetLayout(items, options);
  return svgOf(
    layout,
    layout.cells.map((c) => drawingArea(items[c.index]!, c, options, pxPerUnit, false)),
  );
}

export function contactSheetSvg(items: SheetItem[], options: SheetOptions): string {
  const { cell } = options;
  const pxPerUnit = options.pxPerUnit ?? sharedScale(items, cell);
  const layout = sheetLayout(items, options);
  const { width, height, cellWidth, cellHeight, labelLines, maxChars } = layout;
  const background = options.background ?? '#101a2b';
  const none = background === 'none';
  // The standard dark sheet keeps its panels and colours; another colour is the panels' too.
  const standard = background === '#101a2b';
  const ink = standard ? undefined : textColorOn(background);
  const parts: string[] = none
    ? []
    : [`<rect width="${width}" height="${height}" fill="${esc(background)}"/>`];
  if (options.title)
    parts.push(
      `<text x="${PAD}" y="30" font-family="sans-serif" font-size="22" font-weight="bold" fill="${ink ?? '#ffffff'}">${esc(options.title)}</text>`,
    );
  for (const place of layout.cells) {
    const item = items[place.index]!;
    const { x, y } = place;
    if (!none)
      parts.push(
        `<rect x="${x + 2}" y="${y + 2}" width="${cellWidth - 4}" height="${cellHeight - 4}" rx="8" fill="${standard ? '#16243b' : esc(background)}" stroke="#2a3b57"/>`,
      );
    parts.push(drawingArea(item, place, options, pxPerUnit, options.shapes !== false));
    const lines = item.labels
      .flatMap((l, k) =>
        wrapLabel(l, maxChars).map((text) => ({ text, color: item.labelColors?.[k] })),
      )
      .slice(0, labelLines);
    lines.forEach((line, i) =>
      parts.push(
        `<text x="${x + cellWidth / 2}" y="${y + PAD + cell + 16 + i * LINE}" text-anchor="middle" font-family="sans-serif" font-size="${FONT}" font-weight="${i === 0 ? 'bold' : 'normal'}" fill="${line.color ?? ink ?? (i === 0 ? '#ffffff' : '#c3d0e2')}">${esc(line.text)}</text>`,
      ),
    );
  }
  return svgOf(layout, parts);
}
