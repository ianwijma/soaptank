import type { TankDesign } from '../../../src/game/core/types';
import { distanceTransform } from './mask';
import { rasterCircles, type RasterCircle } from './overlap';

/*
 * Pure: the "house style" of a tank body, as numbers. The built-in tanks are made of loose,
 * imperfect bubbles that overlap a little, mostly at their edges. These metrics describe that, so
 * a new tank (or a fit) can be compared with the built-in ones (see `styleReference`).
 *
 * Bubbles are the body parts of type 1000 to 1999, each a circle at the part's centre with radius
 * `radius * scale`. Parts 1503 and 1504 (tentacles) are limbs: counted, left out of every pair
 * statistic and of the raster.
 *
 * Pair depth of two circles: `(r1 + r2 - d) / min(r1, r2)`. 0 = just touching; 1 = the smaller
 * circle's centre lies on the larger one's rim (for equal circles: each centre on the other's
 * rim); above 1 the smaller circle's centre is inside the larger one. Capped at 2. A pair overlaps
 * when the depth is above 0.
 *
 * Calibration: the built-in tanks have a median pair depth of about 0.8, so an overlap reaching
 * the rim (depth 1) is still "at the edge". The edge and deep limits sit there, not at the 0.35
 * and 0.5 first guessed.
 *
 * Reference range: min..max (+5% of the span) over the players and enemies of tier 1 to 6, so no
 * built-in of those tiers is flagged. The first boss is an outlier: reported, not range-defining.
 */

/** Depth at or above this counts as a neighbour (a near touch is still a neighbour). */
export const TOUCH_DEPTH = -0.1;
/** An overlap with depth up to this is an edge-only overlap (centre not inside the other). */
export const EDGE_DEPTH = 1;
/** A pair deeper than this counts towards `deepShare`. */
export const DEEP_DEPTH = 1;
/** Pair depth is capped here. */
export const DEPTH_CAP = 2;
/** Raster cell (px) of the gap measure. */
export const GAP_CELL = 2;

const LIMB_TYPES = new Set([1503, 1504]);

/** Radius upper bounds of the size classes (px), halfway between the radii of types 1001 to 1005. */
export const SIZE_CLASSES: { name: SizeClass; below: number }[] = [
  { name: 'S', below: 9.8 },
  { name: 'M', below: 17.5 },
  { name: 'L', below: 25.6 },
  { name: 'H', below: 30.7 },
  { name: 'base', below: Infinity },
];
export type SizeClass = 'S' | 'M' | 'L' | 'H' | 'base';

export interface StyleMetrics {
  /** Bubbles in the statistics, and limb parts (tentacles) left out of them. */
  bubbles: number;
  limbs: number;
  /** Overlapping pairs the depth statistics are over. */
  overlappingPairs: number;
  pairDepth: { p25: number; median: number; p75: number; p90: number };
  /** Share of overlapping pairs deeper than `DEEP_DEPTH`. */
  deepShare: number;
  /** Share of bubbles with a neighbour whose every overlap is at most `EDGE_DEPTH` deep. */
  edgeOnlyShare: number;
  /** Share of bubbles whose centre lies inside another bubble. */
  buriedShare: number;
  /** Share of the body's closed outline (union closed by one median radius) not covered. */
  gapShare: number;
  sizeMix: Record<SizeClass, number>;
  /** Coefficient of variation of the radii. */
  sizeCv: number;
  distinctRadii: number;
  /** Coefficient of variation of each bubble's nearest `distance / (r + r')`; 0 on a lattice. */
  irregularity: number;
  /** Share of bubbles without a mirror image (same x and radius, opposite y). */
  asymmetricShare: number;
  /** Median number of neighbours (depth >= `TOUCH_DEPTH`) per bubble. */
  neighbourMedian: number;
}

/** The metrics a reference range covers, with the short name the labels use. */
export const STYLE_KEYS = [
  { key: 'pairDepth', short: 'depth', title: 'pairDepth median' },
  { key: 'deepShare', short: 'deep', title: 'deepShare' },
  { key: 'edgeOnlyShare', short: 'edge', title: 'edgeOnlyShare' },
  { key: 'buriedShare', short: 'buried', title: 'buriedShare' },
  { key: 'gapShare', short: 'gaps', title: 'gapShare' },
  { key: 'sizeCv', short: 'sizeCv', title: 'sizeCv' },
  { key: 'irregularity', short: 'irreg', title: 'irregularity' },
  { key: 'neighbourMedian', short: 'nbrs', title: 'neighbourMedian' },
] as const;
export type StyleKey = (typeof STYLE_KEYS)[number]['key'];

/** The scalar value of a metric as the reference and the flags use it. */
export function styleValue(m: StyleMetrics, key: StyleKey): number {
  return key === 'pairDepth' ? m.pairDepth.median : m[key];
}

export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const at = Math.min(s.length - 1, Math.max(0, p * (s.length - 1)));
  const lo = Math.floor(at),
    hi = Math.ceil(at);
  return s[lo] + (s[hi] - s[lo]) * (at - lo);
}

const mean = (v: readonly number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
function cv(v: readonly number[]): number {
  const m = mean(v);
  if (v.length < 2 || m === 0) return 0;
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2))) / m;
}
const round = (v: number, places = 3) => Math.round(v * 10 ** places) / 10 ** places;

export function pairDepthOf(a: RasterCircle, b: RasterCircle): number {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  return Math.min(DEPTH_CAP, (a.r + b.r - d) / Math.min(a.r, b.r));
}

/** Share of the closed outline (union closed by `closeBy` px) that the circles do not cover. */
function gapShareOf(circles: readonly RasterCircle[], closeBy: number): number {
  if (!circles.length) return 0;
  const g = GAP_CELL,
    R = closeBy / g;
  const reach = Math.max(...circles.map((c) => Math.max(Math.abs(c.x), Math.abs(c.y)) + c.r));
  const N = 2 * Math.ceil((reach + closeBy + 4) / g);
  const { cover } = rasterCircles(circles, N, g);
  const mask = { width: N, height: N, data: cover };
  const away = distanceTransform(mask, { outside: true });
  const dilated = new Uint8Array(N * N);
  for (let i = 0; i < dilated.length; i++) dilated[i] = away[i] <= R ? 1 : 0;
  const inside = distanceTransform({ width: N, height: N, data: dilated });
  let closed = 0,
    gap = 0;
  for (let i = 0; i < dilated.length; i++) {
    const keep = cover[i] || (dilated[i] && inside[i] > R);
    if (!keep) continue;
    closed++;
    if (!cover[i]) gap++;
  }
  return closed ? gap / closed : 0;
}

export function styleMetrics(design: Pick<TankDesign, 'parts'>): StyleMetrics {
  const body = design.parts.filter((p) => p.type >= 1000 && p.type < 2000);
  const limbs = body.filter((p) => LIMB_TYPES.has(p.type)).length;
  const bubbles = body
    .filter((p) => !LIMB_TYPES.has(p.type))
    .map((p) => ({ x: p.x, y: p.y, r: p.radius * p.scale }))
    .filter((c) => c.r > 0);
  const n = bubbles.length;

  const depths: number[] = [];
  const neighbours = new Array<number>(n).fill(0);
  const hasEdgeOnly = new Array<boolean>(n).fill(true);
  const nearest = new Array<number>(n).fill(Infinity);
  const buried = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = bubbles[i],
        b = bubbles[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const depth = Math.min(DEPTH_CAP, (a.r + b.r - d) / Math.min(a.r, b.r));
      const ratio = d / (a.r + b.r);
      nearest[i] = Math.min(nearest[i], ratio);
      nearest[j] = Math.min(nearest[j], ratio);
      if (d < b.r) buried[i] = true;
      if (d < a.r) buried[j] = true;
      if (depth < TOUCH_DEPTH) continue;
      neighbours[i]++;
      neighbours[j]++;
      if (depth > 0) depths.push(depth);
      if (depth > EDGE_DEPTH) {
        hasEdgeOnly[i] = false;
        hasEdgeOnly[j] = false;
      }
    }

  const withNeighbour = neighbours.map((c) => c > 0);
  const withCount = withNeighbour.filter(Boolean).length;
  const edgeOnly = hasEdgeOnly.filter((ok, i) => ok && withNeighbour[i]).length;
  const radii = bubbles.map((c) => c.r);
  const sizeMix: Record<SizeClass, number> = { S: 0, M: 0, L: 0, H: 0, base: 0 };
  for (const r of radii) sizeMix[SIZE_CLASSES.find((c) => r < c.below)!.name]++;
  const mirrored = bubbles.filter((a) =>
    bubbles.some(
      (b) => Math.abs(a.r - b.r) < 0.5 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y + b.y) < 0.5,
    ),
  ).length;
  const sorted = [...radii].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  return {
    bubbles: n,
    limbs,
    overlappingPairs: depths.length,
    pairDepth: {
      p25: round(percentile(depths, 0.25)),
      median: round(percentile(depths, 0.5)),
      p75: round(percentile(depths, 0.75)),
      p90: round(percentile(depths, 0.9)),
    },
    deepShare: round(
      depths.length ? depths.filter((d) => d > DEEP_DEPTH).length / depths.length : 0,
    ),
    edgeOnlyShare: round(withCount ? edgeOnly / withCount : 0),
    buriedShare: round(n ? buried.filter(Boolean).length / n : 0),
    gapShare: round(gapShareOf(bubbles, median)),
    sizeMix,
    sizeCv: round(cv(radii)),
    distinctRadii: new Set(radii.map((r) => Math.round(r * 2))).size,
    irregularity: round(cv(nearest.filter(Number.isFinite))),
    asymmetricShare: round(n ? 1 - mirrored / n : 0),
    neighbourMedian: percentile(neighbours, 0.5),
  };
}

export interface StyleRange {
  min: number;
  max: number;
}
export type StyleReference = Record<StyleKey, StyleRange>;

/** Margin added on each side of the observed span: this share of the span, plus `RANGE_PAD`. */
export const RANGE_MARGIN = 0.05;
export const RANGE_PAD = 0.005;

/**
 * The house range per metric: the minimum to the maximum over the given tanks' metrics, widened by
 * `RANGE_MARGIN` of the span (+ `RANGE_PAD`) on both sides. So every tank the range is taken from
 * lies inside it (a p10..p90 range flagged real built-ins). Which tanks to pass in is decided in
 * style-house.ts (the boss is left out there).
 */
export function styleReference(entries: readonly StyleMetrics[]): StyleReference {
  const out = {} as StyleReference;
  for (const { key } of STYLE_KEYS) {
    const values = entries.map((m) => styleValue(m, key));
    const lo = values.length ? Math.min(...values) : 0,
      hi = values.length ? Math.max(...values) : 0;
    const margin = (hi - lo) * RANGE_MARGIN + RANGE_PAD;
    // Every metric is 0 or more; the shares are at most 1.
    const top = key.endsWith('Share') ? 1 : Infinity;
    out[key] = { min: round(Math.max(0, lo - margin)), max: round(Math.min(top, hi + margin)) };
  }
  return out;
}

export interface StyleFlag {
  key: StyleKey;
  value: number;
  range: StyleRange;
  /** "pairDepth median 0.92 > house 0.10-0.40" */
  text: string;
}

/** The metrics outside the reference range. */
export function styleFlags(m: StyleMetrics, reference: StyleReference): StyleFlag[] {
  const flags: StyleFlag[] = [];
  for (const { key, title } of STYLE_KEYS) {
    const value = styleValue(m, key),
      range = reference[key];
    if (value >= range.min - 1e-9 && value <= range.max + 1e-9) continue;
    flags.push({
      key,
      value,
      range,
      text: `${title} ${value} ${value > range.max ? '>' : '<'} house ${range.min}-${range.max}`,
    });
  }
  return flags;
}

const ORANGE = '#ffb347',
  RED = '#ff6b6b';

/**
 * One line per key figure with the house range ("depth 0.31 (house 0.10-0.40)"); a figure outside
 * the range is orange, or red when it is off by more than the range is wide.
 */
export function styleFigureLines(
  m: StyleMetrics,
  reference: StyleReference,
): { text: string; color: string | undefined }[] {
  return STYLE_KEYS.filter((k) => k.key !== 'neighbourMedian').map(({ key, short }) => {
    const value = styleValue(m, key),
      { min, max } = reference[key];
    const off = value > max ? value - max : value < min ? min - value : 0;
    const width = Math.max(max - min, 0.05);
    return {
      text: `${short} ${value} (house ${min}-${max})`,
      color: off === 0 ? undefined : off > width ? RED : ORANGE,
    };
  });
}

/** The one label line of a contact sheet: "style: ok" or "style: 2 off (depth, buried)". */
export function styleLabel(flags: readonly StyleFlag[]): string {
  if (!flags.length) return 'style: ok';
  const short = flags.map((f) => STYLE_KEYS.find((k) => k.key === f.key)!.short);
  return `style: ${flags.length} off (${short.join(', ')})`;
}
