import circleData from '../data/body-circles.json';
import { displayPixel, displayRotation } from '../core/display-values';
import type { TankPart } from '../core/types';

/** Per body part: its circles in part-local units. `r` includes half the stroke. */
const circles = circleData as Record<number, { x: number; y: number; r: number }[]>;

/** Added to every radius, for the soft edge pixels the drawn tier measurement counts. */
const EDGE_MARGIN = 0.6;

const RADIANS = 0.017453292519943295;

/**
 * Sine and cosine of an angle in degrees, from additions and multiplications only.
 * `Math.sin` and `Math.cos` may differ in the last digit between JavaScript engines, which
 * can move a cell across a circle's edge. Plain arithmetic gives every engine the same bits.
 */
function sinCos(degrees: number): { sin: number; cos: number } {
  // Fold into a quarter turn around 0, where the series below converge fast.
  const quarter = Math.round(degrees / 90),
    x = (degrees - quarter * 90) * RADIANS,
    xx = x * x;
  let sin = 0,
    cos = 0;
  // Taylor series by Horner's rule: sine to x^17, cosine to x^16.
  for (let n = 17; n >= 3; n -= 2) sin = (sin + 1) * (-xx / (n * (n - 1)));
  sin = (sin + 1) * x;
  for (let n = 16; n >= 2; n -= 2) cos = (cos + 1) * (-xx / (n * (n - 1)));
  cos = cos + 1;
  switch (((quarter % 4) + 4) % 4) {
    case 1:
      return { sin: cos, cos: -sin };
    case 2:
      return { sin: -sin, cos: -cos };
    case 3:
      return { sin: -cos, cos: sin };
    default:
      return { sin, cos };
  }
}

/** The part fields the size depends on. */
export type SizedPart = Pick<TankPart, 'type' | 'x' | 'y' | 'rotation' | 'scale'>;

/** One body circle on the grid, with the rows and columns a cell-by-cell loop would visit. */
interface Disc {
  x: number;
  y: number;
  rr: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function discsOf(part: SizedPart): Disc[] {
  const { sin, cos } = sinCos(displayRotation(part.rotation));
  const discs: Disc[] = [];
  for (const circle of circles[part.type] ?? []) {
    const x = displayPixel(part.x) + (circle.x * cos - circle.y * sin) * part.scale,
      y = displayPixel(part.y) + (circle.x * sin + circle.y * cos) * part.scale,
      r = circle.r * part.scale + EDGE_MARGIN;
    // Cell (column, row) has its center at (column + 0.5, row + 0.5).
    const disc = {
      x,
      y,
      rr: r * r,
      left: Math.ceil(x - r - 0.5),
      right: Math.floor(x + r - 0.5),
      top: Math.ceil(y - r - 0.5),
      bottom: Math.floor(y + r - 0.5),
    };
    // Written so that NaN bounds (a NaN scale or rotation) cover nothing, as the cell loop did.
    if (disc.left <= disc.right && disc.top <= disc.bottom) discs.push(disc);
  }
  return discs;
}

/**
 * The columns `[first, last]` of one row whose cell center lies inside the disc, or undefined.
 * It is the cell loop's own test, `dx * dx + dy * dy <= r * r` in the same bits. Along a row
 * that test only gets harder away from the column `floor(x)`, so the covered columns are one
 * run through it: a square root guesses both ends and the exact test moves them onto the cell.
 */
function rowSpan(disc: Disc, row: number): [number, number] | undefined {
  const dy = row + 0.5 - disc.y,
    dyy = dy * dy;
  const inside = (column: number) => {
    const dx = column + 0.5 - disc.x;
    return dx * dx + dyy <= disc.rr;
  };
  const middle = Math.min(disc.right, Math.max(disc.left, Math.floor(disc.x)));
  if (!inside(middle)) return undefined;
  const half = Math.sqrt(Math.max(0, disc.rr - dyy));
  let first = Math.min(middle, Math.max(disc.left, Math.ceil(disc.x - half - 0.5)));
  if (inside(first)) while (first > disc.left && inside(first - 1)) first--;
  else while (!inside(first)) first++;
  let last = Math.max(middle, Math.min(disc.right, Math.floor(disc.x + half - 0.5)));
  if (inside(last)) while (last < disc.right && inside(last + 1)) last++;
  else while (!inside(last)) last--;
  return [first, last];
}

export interface BodyCells {
  /** Grid cells covered by any body circle: the body size. */
  covered: number;
  /**
   * The effective number of body parts. Every covered cell is worth 1, split among the parts
   * covering it in proportion to their own cell counts; a part's share is what it receives over
   * its own cell count. A part nothing overlaps adds 1, n identical parts on one spot add 1 in
   * total, and a small part inside a big one adds about small / big.
   */
  effectiveBubbles: number;
}

/**
 * The body cells of a build, by scanline: per grid row, the columns each circle covers are merged
 * per part, then swept across the parts. A part with several circles counts once per cell.
 *
 * Exact and independent of the part order: the sweep only adds integers (each cell's number of
 * parts k and the sum W of their own cell counts), counted per (W, k) pair. A cell then adds
 * k / W, so the divisions are done once per pair, in ascending W and then k.
 *
 * Inputs are expected within the limits of profile validation: finite numbers, |x| and |y| at
 * most 2000, a scale above 0 and at most 3, at most 400 parts. Outside them the result equals
 * the old cell-by-cell loop wherever that loop ends, but the scan takes as long as the circles
 * are tall, so a huge scale is slow; `tankStats` drops such parts first.
 */
export function bodyCells(parts: readonly SizedPart[]): BodyCells {
  // Pass 1: per part and row, its covered columns with its circles merged; its own cell count.
  const rows = new Map<number, number[]>(); // row -> part, first, last, part, first, last, ...
  const own: number[] = [];
  parts.forEach((part, index) => {
    const spans = new Map<number, [number, number][]>();
    for (const disc of discsOf(part))
      for (let row = disc.top; row <= disc.bottom; row++) {
        const span = rowSpan(disc, row);
        if (!span) continue;
        const list = spans.get(row);
        if (list) list.push(span);
        else spans.set(row, [span]);
      }
    let count = 0;
    for (const [row, list] of spans) {
      let flat = rows.get(row);
      if (!flat) rows.set(row, (flat = []));
      list.sort((a, b) => a[0] - b[0]);
      let [first, last] = list[0];
      for (let i = 1; i <= list.length; i++) {
        if (i < list.length && list[i][0] <= last + 1) {
          last = Math.max(last, list[i][1]);
          continue;
        }
        flat.push(index, first, last);
        count += last - first + 1;
        if (i < list.length) [first, last] = list[i];
      }
    }
    own.push(count);
  });

  // Pass 2: per row, sweep the parts' runs; count cells per (W, k).
  let covered = 0;
  const cellsByWeight = new Map<number, Map<number, number>>(); // W -> k -> cells
  for (const flat of rows.values()) {
    const events: [column: number, parts: number, weight: number][] = [];
    for (let i = 0; i < flat.length; i += 3) {
      const weight = own[flat[i]];
      events.push([flat[i + 1], 1, weight], [flat[i + 2] + 1, -1, -weight]);
    }
    events.sort((a, b) => a[0] - b[0]);
    let k = 0,
      weight = 0;
    for (let i = 0; i < events.length;) {
      const column = events[i][0];
      for (; i < events.length && events[i][0] === column; i++) {
        k += events[i][1];
        weight += events[i][2];
      }
      if (k === 0) continue;
      const length = events[i][0] - column;
      covered += length;
      let byK = cellsByWeight.get(weight);
      if (!byK) cellsByWeight.set(weight, (byK = new Map()));
      byK.set(k, (byK.get(k) ?? 0) + length);
    }
  }

  let effectiveBubbles = 0;
  for (const weight of [...cellsByWeight.keys()].sort((a, b) => a - b)) {
    const byK = cellsByWeight.get(weight)!;
    for (const k of [...byK.keys()].sort((a, b) => a - b))
      effectiveBubbles += (byK.get(k)! * k) / weight;
  }
  return { covered, effectiveBubbles };
}

/**
 * The area the body parts cover, without artwork: the number of 1-unit grid cells, anchored
 * at (0, 0), whose center lies inside any body circle. Overlapping circles count once.
 */
export function bodySize(parts: readonly SizedPart[]): number {
  return bodyCells(parts).covered;
}
