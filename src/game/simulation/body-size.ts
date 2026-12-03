import circleData from '../data/body-circles.json';
import { displayPixel, displayRotation } from '../core/display-values';
import type { TankPart } from '../core/types';

/** Per body part: its circles in part-local units. `r` includes half the stroke. */
const circles = circleData as Record<number, { x: number; y: number; r: number }[]>;

/** Added to every radius, for the soft edge pixels the former drawn tier measurement counted, so sizes keep its scale. */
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
   * The effective number of body parts (bubbles; a part with several circles is one bubble).
   * Every covered cell is owned by the largest bubble covering it, largest meaning the most own
   * cells; bubbles that tie for largest on a cell share it equally. A bubble's share is the cells
   * it owns over its own cell count, and this is the sum of the shares.
   *
   * So the count depends only on which cells each bubble owns, and adding a bubble that covers
   * no new cell never raises it: on every cell the largest bubble stays or gets larger. A bubble
   * hidden under a larger one owns nothing and adds 0, n identical bubbles on one spot add 1 in
   * total, a small bubble half outside a big one adds about a half, and two equal bubbles share
   * their overlap.
   *
   * A bubble smaller than FULL_BUBBLE_CELLS counts for less than one: its share is the cells it
   * owns over FULL_BUBBLE_CELLS. So dots that cover the same cells as one small bubble count the
   * same as that bubble, not once each.
   */
  effectiveBubbles: number;
}

/**
 * A bubble with at least this many own cells counts as a whole bubble; a smaller one counts in
 * proportion. 52 is the smallest bubble any built-in tank uses (the small bubble at half scale),
 * so no built-in tank is affected. A starting value, like the other stat constants.
 */
export const FULL_BUBBLE_CELLS = 52;

/**
 * The body cells of a build, by scanline: per grid row, the columns each circle covers are merged
 * per part; then the parts' runs are painted largest part first, so each cell is counted once,
 * for its largest covering part.
 *
 * Exact and independent of the part order. The owners of a cell all have the same own cell
 * count M (ties are equal by definition), so the shares they take from that cell add up to
 * exactly 1 / M, and the sum of all shares is the sum over the covered cells of 1 / M. The scan
 * only adds integers: the number of cells per M. Then it divides once per M, in ascending M.
 * That table of integers depends only on which parts there are, not on their order, so neither
 * does a single bit of the result. n identical bubbles of s cells give s cells at M = s: s / s,
 * exactly 1.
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

  // Pass 2: per row, paint the runs largest part first; the cells a run paints first are the
  // cells whose largest covering part has that run's own count M. Count cells per M.
  let covered = 0;
  const cellsByLargest = new Map<number, number>(); // M -> cells
  for (const flat of rows.values()) {
    const runs: [size: number, first: number, last: number][] = [];
    for (let i = 0; i < flat.length; i += 3) runs.push([own[flat[i]], flat[i + 1], flat[i + 2]]);
    // Runs of equal size may come in any order: they paint for the same M.
    runs.sort((a, b) => b[0] - a[0]);
    let painted: [first: number, last: number][] = []; // disjoint
    for (const [size, first, last] of runs) {
      let fresh = last - first + 1,
        low = first,
        high = last;
      const apart: [number, number][] = [];
      for (const segment of painted)
        if (segment[1] < first - 1 || segment[0] > last + 1) apart.push(segment);
        else {
          fresh -= Math.max(0, Math.min(segment[1], last) - Math.max(segment[0], first) + 1);
          low = Math.min(low, segment[0]);
          high = Math.max(high, segment[1]);
        }
      apart.push([low, high]);
      painted = apart;
      if (fresh === 0) continue;
      covered += fresh;
      cellsByLargest.set(size, (cellsByLargest.get(size) ?? 0) + fresh);
    }
  }

  let effectiveBubbles = 0;
  for (const size of [...cellsByLargest.keys()].sort((a, b) => a - b))
    effectiveBubbles += cellsByLargest.get(size)! / Math.max(size, FULL_BUBBLE_CELLS);
  return { covered, effectiveBubbles };
}

/**
 * The area the body parts cover, without artwork: the number of 1-unit grid cells, anchored
 * at (0, 0), whose center lies inside any body circle. Overlapping circles count once.
 */
export function bodySize(parts: readonly SizedPart[]): number {
  return bodyCells(parts).covered;
}
