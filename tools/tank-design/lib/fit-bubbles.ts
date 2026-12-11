import bodyCircles from '../../../src/game/data/body-circles.json';
import {
  BUILT_IN_MIN_HIT,
  canonicalBuild,
  designPartsFromBuild,
  type TankBuild,
} from '../../../src/game/core/tank-build';
import { encodeBuildCode, MAX_CODE_LENGTH } from '../../../src/game/core/tank-code-v2';
import { buildPointsCap, TIERS } from '../../../src/game/core/tiers';
import type { TankPart } from '../../../src/game/core/types';
import { costs, partById } from '../../../src/game/data/catalog';
import { bodyCells } from '../../../src/game/simulation/body-size';
import { classFromPixelCount } from '../../../src/game/simulation/designer';
import { distanceTransform, maskArea, type Mask } from './mask';
import { overlapOfRaster, placedCircles, rasterCircles } from './overlap';
import { pairDepthOf, TOUCH_DEPTH } from './style';

/*
 * Pure: fits a tank body of plain bubbles to a silhouette.
 *
 * Space. The tank faces +x (weapons point along +x, the editor's top-bottom mirror flips y). The
 * default orientation `up` turns the picture so that its "up" becomes the tank's forward: picture
 * (u right, v down) from the picture's centre becomes tank (x, y) = (-v, u) * scale, a pure
 * rotation by a quarter turn (no flip). `right` leaves the picture as it is (picture right = tank
 * forward). `mirror: 'y'` mirrors across the tank's long axis (y = 0), which is the picture's
 * vertical centre line under `up`.
 *
 * Cost. A bubble costs its part's BP whatever its scale (Huge Base Bubble: 1 BP from radius 6.5
 * to 98), so the BP cap acts as a part-count cap and the fit uses a few big bubbles for mass and
 * many small ones for the outline.
 *
 * Method: the picture is resampled into a tank-space raster (cells of `cell` px), optionally made
 * symmetric and thickened (only when the tier needs more body than the ring allows). A lazy greedy
 * pass places the circle (from a ladder of radii) with the best gain per BP, where gain counts
 * newly covered shape cells minus `penalty` per newly covered background cell; mirrored pairs are
 * placed together. A hill climb then moves and resizes every bubble, then leftover BP is spent
 * again. Finally the scale is tuned until the game's own body-cell count gives the requested tier.
 */

export type BubbleFamily = 'base' | 'dark' | 'light';
export type Orientation = 'up' | 'right';

export interface Reserve {
  x: number;
  y: number;
  r: number;
}

export interface FitOptions {
  /** Tier to build for (default 7). */
  tier?: number;
  /** Radius (px) the picture's farthest point is scaled to. Default 0.92 of the tier's ring. */
  targetExtent?: number;
  /** Most body parts (default 400, the build limit; the BP budget is the usual limit). */
  maxBodyParts?: number;
  /** BP for the body. Default: the tier's cap minus `reserveBp`. */
  bpBudget?: number;
  /** BP kept for weapons (default 0). */
  reserveBp?: number;
  /** `y`: the body is symmetric across the tank's long axis, built as mirrored twin pairs. */
  mirror?: 'y' | 'none';
  /** Body bubble types allowed (base family numbers; default 1001 to 1005). */
  sizes?: number[];
  /** Scale parts between `minScale` and 3 (default true); false keeps every part at scale 1. */
  allowScale?: boolean;
  minScale?: number;
  /** Spots kept free for weapons: no bubble centre inside, and they are not scored. */
  reserve?: Reserve[];
  /** Colour families: big deep bubbles `core`, the ones near the edge `outline`. Default all base. */
  palette?: { core?: BubbleFamily; outline?: BubbleFamily; outlineDepth?: number };
  orient?: Orientation;
  /** Raster cell in px (default ring / 70, 1.5 to 4). */
  cell?: number;
  /** Cost of a covered background cell relative to a covered shape cell (default 1). */
  penalty?: number;
  /** Hill-climb rounds (default 6). */
  refine?: number;
  /** When the ring leaves too little body for the tier, grow the shape outward (default true). */
  autoThicken?: boolean;
  /**
   * Target overlap (0 to 1; see `overlap` in the result). A circle whose area is already covered
   * by more than this fraction loses gain in proportion; the hill climb also pays per cell it
   * paints twice. Default: no control.
   */
  maxOverlap?: number;
  /**
   * Smallest bubble radius (px) the main pass may use (default: the ladder's own floor). The
   * outline pass, which spends what is left, may still use smaller ones.
   */
  minRadius?: number;
  /** Skip the outline pass (the second greedy pass with the full radius ladder). */
  noOutline?: boolean;
  /** Most body parts; wins over `maxBodyParts` (the build limit of 400 is the ceiling). */
  maxParts?: number;
  /**
   * `house`: loose bubbles like the built-in tanks (no pair deeper than `maxDepth`, a small seeded
   * jitter of positions and radii, gaps accepted); trades silhouette match for style. `tight`
   * (the default here; the CLI defaults to `house`): cover the silhouette as well as possible.
   */
  style?: 'tight' | 'house';
  /** House style: deepest pair allowed (see `pairDepthOf`; 1 = a centre on the other's rim). Default 1.05. */
  maxDepth?: number;
  /** House style: shallowest overlap allowed; a pair either clears or overlaps by at least this (default 0.7). */
  minDepth?: number;
  /** House style: most neighbours one bubble may have (default 4). */
  maxNeighbours?: number;
  /** House style: seed of the jitter (default 1). */
  seed?: number;
}

export interface FitScore {
  iou: number;
  precision: number;
  recall: number;
}

export interface FitResult {
  parts: TankPart[];
  /** Against the final target (symmetric / thickened as the fit used it). */
  score: FitScore;
  /** Against the plain resampled picture (no symmetry, no thickening). */
  scoreSource: FitScore;
  /** `1 - union / sum` of the body circle areas on the fit raster: 0 means no bubble overlaps another. */
  overlap: number;
  tier: number;
  requestedTier: number;
  bodyCells: number;
  bp: number;
  bpBudget: number;
  extent: number;
  ring: number;
  code: string;
  /** px per picture pixel. */
  scale: number;
  /** px the shape was grown outward to reach the tier (0 if not). */
  thickenPx: number;
  orient: Orientation;
  mirror: 'y' | 'none';
  /** The tank-space raster that was fitted: rows are y, columns are x, cell centres at (i + 0.5 - N/2) * cell. */
  target: { mask: Mask; cell: number };
  /** What the caller should know: a tier that was missed, growth of the shape, a spent budget. */
  notes: string[];
}

interface Circle {
  x: number;
  y: number;
  r: number;
}
/** One bubble, or a mirrored pair (the second at -y). */
interface Unit extends Circle {
  pair: boolean;
}
interface TypeInfo {
  type: number;
  r: number;
  ox: number;
  oy: number;
  bp: number;
}

const MIN_GAIN = 1.5;
/** House style radius range (px); the built-in tanks' bubbles run from 7 to about 45, median 12. */
const HOUSE_MIN_RADIUS = 9;
const HOUSE_MAX_RADIUS = 36;
const HOUSE_MIN_DEPTH = 0.7;
/** Most neighbours (touching or overlapping bubbles) one bubble may have: the house median is 2 to 3. */
const HOUSE_MAX_NEIGHBOURS = 4;
const LADDER_RATIO = 1.22;
const FAMILY_OFFSET: Record<BubbleFamily, number> = { base: 0, dark: 100, light: 200 };
const DEFAULT_SIZES = [1001, 1002, 1003, 1004, 1005];

function typeInfo(type: number): TypeInfo {
  const circle = (bodyCircles as Record<string, { x: number; y: number; r: number }[]>)[type]?.[0];
  if (!circle) throw new Error(`Part ${type} is not a bubble.`);
  return { type, r: circle.r, ox: circle.x, oy: circle.y, bp: partById(type)?.bp ?? 1 };
}

const circlesOf = (u: Unit): Circle[] => (u.pair ? [u, { x: u.x, y: -u.y, r: u.r }] : [u]);

/** The raster the fit works on: row j is y, column i is x; cell (i, j) has its centre at ((i + 0.5 - H) * g, (j + 0.5 - H) * g). */
class Field {
  readonly H: number;
  readonly cnt: Uint16Array;
  readonly v: Float32Array;
  readonly prefix: Float32Array;
  readonly weight: Float32Array;
  /** Row prefix sums of "this cell is already covered" (kept only when the overlap is controlled). */
  readonly covPrefix: Float32Array | null;

  constructor(
    readonly N: number,
    readonly g: number,
    target: Uint8Array,
    neutral: Uint8Array,
    penalty: number,
    /** Target overlap, or undefined for no control. */
    readonly maxOverlap?: number,
  ) {
    this.H = N / 2;
    this.cnt = new Uint16Array(N * N);
    this.weight = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) this.weight[i] = neutral[i] ? 0 : target[i] ? 1 : -penalty;
    this.v = new Float32Array(this.weight);
    this.prefix = new Float32Array(N * (N + 1));
    this.covPrefix = maxOverlap === undefined ? null : new Float32Array(N * (N + 1));
    this.rebuild(0, N - 1);
  }

  rebuild(j0: number, j1: number) {
    const { N, v, prefix, covPrefix, cnt } = this;
    for (let j = j0; j <= j1; j++) {
      let sum = 0,
        covered = 0;
      const row = j * (N + 1);
      prefix[row] = 0;
      if (covPrefix) covPrefix[row] = 0;
      for (let i = 0; i < N; i++) {
        sum += v[j * N + i];
        prefix[row + i + 1] = sum;
        if (covPrefix) {
          covered += cnt[j * N + i] ? 1 : 0;
          covPrefix[row + i + 1] = covered;
        }
      }
    }
  }

  /** Marginal values follow the counts: covered cells are worth nothing more. */
  resetFromCounts() {
    for (let i = 0; i < this.v.length; i++) this.v[i] = this.cnt[i] ? 0 : this.weight[i];
    this.rebuild(0, this.N - 1);
  }

  /** The share (0 to 1) of the circle's cells that earlier circles already cover. */
  coveredShare(c: Circle): number {
    const { N, covPrefix } = this;
    if (!covPrefix) return 0;
    const [j0, j1] = this.rowRange(c);
    let cells = 0,
      covered = 0;
    for (let j = j0; j <= j1; j++) {
      const s = this.span(c, j);
      if (!s) continue;
      cells += s[1] - s[0] + 1;
      covered += covPrefix[j * (N + 1) + s[1] + 1] - covPrefix[j * (N + 1) + s[0]];
    }
    return cells === 0 ? 0 : covered / cells;
  }

  /** 1 when the circle overlaps no more than `maxOverlap`, falling to 0 as it overlaps more. */
  overlapFactor(c: Circle): number {
    if (this.maxOverlap === undefined) return 1;
    const excess = this.coveredShare(c) - this.maxOverlap;
    return excess <= 0 ? 1 : Math.max(0, 1 - (3 * excess) / (1 - this.maxOverlap));
  }

  rowRange(c: Circle): [number, number] {
    const { N, g, H } = this;
    return [
      Math.max(0, Math.ceil((c.y - c.r) / g + H - 0.5)),
      Math.min(N - 1, Math.floor((c.y + c.r) / g + H - 0.5)),
    ];
  }

  /** The columns of row j inside the circle, or null. */
  span(c: Circle, j: number): [number, number] | null {
    const { N, g, H } = this;
    const dy = (j + 0.5 - H) * g - c.y,
      h2 = c.r * c.r - dy * dy;
    if (h2 < 0) return null;
    const half = Math.sqrt(h2);
    const i0 = Math.max(0, Math.ceil((c.x - half) / g + H - 0.5)),
      i1 = Math.min(N - 1, Math.floor((c.x + half) / g + H - 0.5));
    return i0 <= i1 ? [i0, i1] : null;
  }

  /** Sum of the marginal values inside the circle. */
  gainCircle(c: Circle): number {
    const { N, prefix } = this;
    const [j0, j1] = this.rowRange(c);
    let sum = 0;
    for (let j = j0; j <= j1; j++) {
      const s = this.span(c, j);
      if (s) sum += prefix[j * (N + 1) + s[1] + 1] - prefix[j * (N + 1) + s[0]];
    }
    return sum;
  }

  gainUnit(u: Unit): number {
    const gain = this.rawGainUnit(u);
    return gain > 0 && this.maxOverlap !== undefined ? gain * this.overlapFactor(u) : gain;
  }

  private rawGainUnit(u: Unit): number {
    if (!u.pair) return this.gainCircle(u);
    const { N, prefix } = this;
    let gain = 2 * this.gainCircle(u);
    if (u.y < u.r) {
      // The two circles overlap: the shared cells were counted twice.
      const [j0, j1] = this.rowRange(u);
      for (let j = j0; j <= j1; j++) {
        const a = this.span(u, j),
          b = this.span(u, N - 1 - j);
        if (!a || !b) continue;
        const i0 = Math.max(a[0], b[0]),
          i1 = Math.min(a[1], b[1]);
        if (i0 <= i1) gain -= prefix[j * (N + 1) + i1 + 1] - prefix[j * (N + 1) + i0];
      }
    }
    return gain;
  }

  /** Count the circle in (the greedy pass): covered cells lose their value. */
  cover(c: Circle) {
    const { N } = this;
    const [j0, j1] = this.rowRange(c);
    for (let j = j0; j <= j1; j++) {
      const s = this.span(c, j);
      if (!s) continue;
      for (let i = s[0]; i <= s[1]; i++) {
        this.cnt[j * N + i]++;
        this.v[j * N + i] = 0;
      }
    }
    this.rebuild(j0, j1);
  }

  /** Add (+1) or remove (-1) a circle's count; returns the change of the score (sum of weights of covered cells). */
  paint(c: Circle, sign: 1 | -1): number {
    const { N, cnt, weight } = this;
    const [j0, j1] = this.rowRange(c);
    let delta = 0;
    for (let j = j0; j <= j1; j++) {
      const s = this.span(c, j);
      if (!s) continue;
      for (let i = s[0]; i <= s[1]; i++) {
        const k = j * N + i;
        if (sign === 1) {
          if (cnt[k] === 0) delta += weight[k];
          else this.dup++;
          cnt[k]++;
        } else {
          cnt[k]--;
          if (cnt[k] === 0) delta -= weight[k];
        }
      }
    }
    return delta;
  }

  /** Cells the last `paintUnit(…, 1)` painted on top of cells that were already covered. */
  dup = 0;

  paintUnit(u: Unit, sign: 1 | -1): number {
    let delta = 0;
    this.dup = 0;
    for (const c of circlesOf(u)) delta += this.paint(c, sign);
    return delta;
  }
}

interface Ctx {
  field: Field;
  target: Uint8Array;
  depth: Float32Array;
  ladder: number[];
  ladderBp: number[];
  mirror: boolean;
  limit: number;
  reserve: Reserve[];
  bpLeft: number;
  partsLeft: number;
  typeFor: (r: number) => { info: TypeInfo; scale: number } | null;
  /** House style: the depth limit, the jitter source and the bounds the jitter keeps radii in. */
  house?: {
    maxDepth: number;
    minDepth: number;
    maxNeighbours: number;
    rand: () => number;
    jitterRadius: boolean;
  };
}

/** A small deterministic random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * True when every pair the circles of `u` make with the other units' circles (or with its own
 * twin) is either apart/touching or overlaps by a depth from `minDepth` to `maxDepth`: the
 * built-in tanks overlap clearly at the edges, not by a mere kiss, and not deeply.
 */
function looseEnough(
  u: Unit,
  others: readonly Unit[],
  skip: number,
  house: { maxDepth: number; minDepth: number; maxNeighbours: number },
): boolean {
  const ok = (a: Circle, b: Circle) => {
    const depth = pairDepthOf(a, b);
    return depth <= 0 || (depth >= house.minDepth && depth <= house.maxDepth);
  };
  const near = (a: Circle, b: Circle) => pairDepthOf(a, b) >= TOUCH_DEPTH;
  const mine = circlesOf(u);
  if (mine.length === 2 && !ok(mine[0], mine[1])) return false;
  // Pairs: depth limits, and the neighbours the new bubble would get (itself: the first circle).
  let own = mine.length === 2 && near(mine[0], mine[1]) ? 1 : 0;
  const touched: number[] = [];
  for (let k = 0; k < others.length; k++) {
    if (k === skip) continue;
    let hit = false;
    for (const o of circlesOf(others[k]))
      for (const c of mine) {
        if (!ok(c, o)) return false;
        if (near(c, o)) {
          hit = true;
          if (c === mine[0]) own++;
        }
      }
    if (hit) touched.push(k);
  }
  if (own > house.maxNeighbours) return false;
  // The bubbles it touches must stay within the neighbour cap too.
  for (const k of touched) {
    const first = circlesOf(others[k])[0];
    let count = mine.filter((c) => near(c, first)).length;
    for (let m = 0; m < others.length; m++) {
      if (m === k || m === skip) continue;
      if (circlesOf(others[m]).some((o) => near(first, o))) count++;
      if (count > house.maxNeighbours) return false;
    }
    if (count > house.maxNeighbours) return false;
  }
  return true;
}

/** The unit nudged by the house jitter: position by up to half a cell, radius by up to 6 %. */
function jittered(ctx: Ctx, u: Unit, axis: boolean): Unit {
  const { house, field, ladder } = ctx;
  if (!house) return u;
  const g = field.g;
  const j = () => (house.rand() - 0.5) * g;
  const r = house.jitterRadius
    ? Math.min(
        ladder[ladder.length - 1],
        Math.max(ladder[0], u.r * (1 + (house.rand() - 0.5) * 0.12)),
      )
    : u.r;
  const y = axis ? 0 : u.y + j();
  return { x: u.x + j(), y: u.pair && y < 0 ? u.y : y, r, pair: u.pair };
}

const inReserve = (ctx: Ctx, x: number, y: number) =>
  ctx.reserve.some((s) => (x - s.x) ** 2 + (y - s.y) ** 2 < s.r * s.r);

/** The cheapest allowed type for a radius, or null. */
function makeTypeFor(sizes: TypeInfo[], allowScale: boolean, minScale: number) {
  const cache = new Map<number, { info: TypeInfo; scale: number } | null>();
  return (r: number) => {
    const key = Math.round(r * 1000);
    if (cache.has(key)) return cache.get(key)!;
    let best: { info: TypeInfo; scale: number } | null = null;
    let bestKey: number[] = [];
    for (const info of sizes) {
      const scale = r / info.r;
      const ok = allowScale
        ? scale >= minScale - 1e-9 && scale <= 3 + 1e-9
        : Math.abs(scale - 1) < 0.02;
      if (!ok) continue;
      // Cheapest BP, then no art offset (keeps twins exact), then the scale nearest 1.
      const k = [info.bp, info.ox || info.oy ? 1 : 0, Math.abs(Math.log(scale))];
      if (
        !best ||
        k[0] < bestKey[0] ||
        (k[0] === bestKey[0] && (k[1] < bestKey[1] || (k[1] === bestKey[1] && k[2] < bestKey[2])))
      ) {
        best = { info, scale };
        bestKey = k;
      }
    }
    cache.set(key, best);
    return best;
  };
}

/** Lazy greedy: the unit with the best gain per BP, again and again (gains only fall). */
function greedy(ctx: Ctx, existing: readonly Unit[] = []): Unit[] {
  const { field, target, depth, ladder, ladderBp, mirror, limit } = ctx;
  const { N, g, H } = field;
  const cxs: number[] = [],
    cys: number[] = [],
    ks: number[] = [],
    pairs: boolean[] = [],
    keys: number[] = [];
  const consider = (cx: number, cy: number, depthPx: number, pair: boolean) => {
    if (inReserve(ctx, cx, cy)) return;
    for (let k = 0; k < ladder.length; k++) {
      const r = ladder[k];
      if (r > 2.2 * depthPx + 2 * g) break;
      if (Math.hypot(cx, cy) + r > limit) break;
      const u: Unit = { x: cx, y: cy, r, pair };
      const gain = field.gainUnit(u);
      if (gain < MIN_GAIN) continue;
      cxs.push(cx);
      cys.push(cy);
      ks.push(k);
      pairs.push(pair);
      keys.push(gain / (ladderBp[k] * (pair ? 2 : 1)));
    }
  };
  for (let j = mirror ? H : 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      if (!target[idx]) continue;
      consider((i + 0.5 - H) * g, (j + 0.5 - H) * g, (depth[idx] - 0.5) * g, mirror);
    }
  if (mirror)
    for (let i = 0; i < N; i++) {
      const idx = H * N + i;
      if (target[idx]) consider((i + 0.5 - H) * g, 0, (depth[idx] - 0.5) * g, false);
    }

  // Binary max-heap of candidate ids by key.
  const heap: number[] = [];
  const push = (id: number) => {
    let at = heap.push(id) - 1;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (keys[heap[up]] >= keys[id]) break;
      heap[at] = heap[up];
      at = up;
    }
    heap[at] = id;
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      let at = 0;
      for (;;) {
        let child = 2 * at + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && keys[heap[child + 1]] > keys[heap[child]]) child++;
        if (keys[heap[child]] <= keys[last]) break;
        heap[at] = heap[child];
        at = child;
      }
      heap[at] = last;
    }
    return top;
  };
  for (let id = 0; id < keys.length; id++) push(id);

  const units: Unit[] = [];
  while (heap.length && ctx.bpLeft > 0 && ctx.partsLeft > 0) {
    const id = pop();
    const count = pairs[id] ? 2 : 1;
    const asked: Unit = { x: cxs[id], y: cys[id], r: ladder[ks[id]], pair: pairs[id] };
    const u = jittered(ctx, asked, mirror && !asked.pair);
    const cost = (ctx.house ? ctx.typeFor(u.r)!.info.bp : ladderBp[ks[id]]) * count;
    if (cost > ctx.bpLeft || count > ctx.partsLeft) continue;
    if (ctx.house) {
      if (inReserve(ctx, u.x, u.y) || Math.hypot(u.x, u.y) + u.r > limit) continue;
      if (!looseEnough(u, [...existing, ...units], -1, ctx.house)) continue;
    }
    const gain = field.gainUnit(u);
    if (gain < MIN_GAIN) continue;
    const score = gain / cost;
    if (heap.length && score < keys[heap[0]] - 1e-9) {
      keys[id] = score;
      push(id);
      continue;
    }
    for (const c of circlesOf(u)) field.cover(c);
    units.push(u);
    ctx.bpLeft -= cost;
    ctx.partsLeft -= count;
  }
  return units;
}

/** Hill climb: every unit tries small moves and resizes; the best one that raises the score is kept. */
function refine(ctx: Ctx, units: Unit[], rounds: number) {
  const { field, limit, ladder } = ctx;
  const g = field.g;
  // With an overlap target, every cell painted on top of another costs half a shape cell.
  const dupCost = field.maxOverlap === undefined && !ctx.house ? 0 : 0.5;
  const rMin = ladder[0],
    rMax = ladder[ladder.length - 1];
  const bpOf = (u: Unit) => {
    const t = ctx.typeFor(u.r);
    return t ? t.info.bp * (u.pair ? 2 : 1) : Infinity;
  };
  for (let round = 0; round < rounds; round++) {
    const sigma = g * [1.2, 0.6, 0.3][round % 3];
    for (let n = 0; n < units.length; n++) {
      const old = units[n];
      field.paintUnit(old, -1);
      const axis = ctx.mirror && !old.pair;
      let best = old,
        bestValue = field.paintUnit(old, 1) - dupCost * field.dup;
      field.paintUnit(old, -1);
      for (const dx of [-sigma, 0, sigma])
        for (const dy of axis ? [0] : [-sigma, 0, sigma])
          for (const dr of [-0.6 * sigma, 0, 0.6 * sigma]) {
            if (!dx && !dy && !dr) continue;
            const u: Unit = { x: old.x + dx, y: old.y + dy, r: old.r + dr, pair: old.pair };
            if (u.pair && u.y < 0) continue;
            if (u.r < rMin || u.r > rMax) continue;
            if (Math.hypot(u.x, u.y) + u.r > limit) continue;
            if (inReserve(ctx, u.x, u.y)) continue;
            if (bpOf(u) > bpOf(old) + ctx.bpLeft) continue;
            if (ctx.house && !looseEnough(u, units, n, ctx.house)) continue;
            const value = field.paintUnit(u, 1) - dupCost * field.dup;
            field.paintUnit(u, -1);
            if (value > bestValue + 1e-6) {
              bestValue = value;
              best = u;
            }
          }
      if (best !== old) {
        ctx.bpLeft += bpOf(old) - bpOf(best);
        units[n] = best;
      }
      field.paintUnit(best, 1);
    }
  }
}

interface Sampler {
  mask: Mask;
  orient: Orientation;
  /** Farthest picture point from the picture's centre, in picture px. */
  extent: number;
}

function samplerOf(mask: Mask, orient: Orientation): Sampler {
  const cu = mask.width / 2,
    cv = mask.height / 2;
  let extent = 0;
  for (let y = 0; y < mask.height; y++)
    for (let x = 0; x < mask.width; x++)
      if (mask.data[y * mask.width + x]) {
        const d = Math.hypot(x + 0.5 - cu, y + 0.5 - cv) + 0.5;
        if (d > extent) extent = d;
      }
  return { mask, orient, extent };
}

/** The picture resampled into the tank-space raster at `scale` px per picture pixel. */
function resample(sampler: Sampler, scale: number, N: number, g: number): Uint8Array {
  const { mask, orient } = sampler;
  const cu = mask.width / 2,
    cv = mask.height / 2,
    H = N / 2;
  const out = new Uint8Array(N * N);
  const offsets = [-g / 3, 0, g / 3];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      let hits = 0;
      for (const oy of offsets)
        for (const ox of offsets) {
          const x = (i + 0.5 - H) * g + ox,
            y = (j + 0.5 - H) * g + oy;
          const u = orient === 'up' ? cu + y / scale : cu + x / scale,
            v = orient === 'up' ? cv - x / scale : cv + y / scale;
          const pu = Math.floor(u),
            pv = Math.floor(v);
          if (pu >= 0 && pv >= 0 && pu < mask.width && pv < mask.height)
            hits += mask.data[pv * mask.width + pu];
        }
      out[j * N + i] = hits >= 5 ? 1 : 0;
    }
  return out;
}

/** Keep the heavier half and mirror it across y = 0. */
function symmetrise(target: Uint8Array, N: number): Uint8Array {
  let upper = 0,
    lower = 0;
  for (let j = 0; j < N / 2; j++)
    for (let i = 0; i < N; i++) {
      lower += target[j * N + i];
      upper += target[(N - 1 - j) * N + i];
    }
  const out = new Uint8Array(N * N);
  for (let j = 0; j < N / 2; j++)
    for (let i = 0; i < N; i++) {
      const value = upper >= lower ? target[(N - 1 - j) * N + i] : target[j * N + i];
      out[j * N + i] = value;
      out[(N - 1 - j) * N + i] = value;
    }
  return out;
}

/** Grow the shape outward by `d` px. */
function thicken(target: Uint8Array, N: number, g: number, d: number): Uint8Array {
  if (d <= 0) return target;
  const dist = distanceTransform({ width: N, height: N, data: target }, { outside: true });
  const out = new Uint8Array(target);
  for (let i = 0; i < out.length; i++) if (dist[i] * g <= d) out[i] = 1;
  return out;
}

function scoreOf(covered: Uint8Array, target: Uint8Array, neutral: Uint8Array): FitScore {
  let both = 0,
    c = 0,
    t = 0;
  for (let i = 0; i < covered.length; i++) {
    if (neutral[i]) continue;
    if (covered[i]) c++;
    if (target[i]) t++;
    if (covered[i] && target[i]) both++;
  }
  const union = c + t - both;
  return {
    iou: union === 0 ? 1 : both / union,
    precision: c === 0 ? 1 : both / c,
    recall: t === 0 ? 1 : both / t,
  };
}

/** Raster coverage of the true bubble circles (art offsets included). */
function rasterOf(parts: readonly TankPart[], N: number, g: number) {
  return rasterCircles(placedCircles(parts), N, g);
}

interface Attempt {
  parts: TankPart[];
  units: Unit[];
  target: Uint8Array;
  source: Uint8Array;
  scale: number;
  thick: number;
  covered: number;
  bp: number;
  score: FitScore;
  overlap: number;
}

/** The family a bubble of this depth is drawn in. */
function typeOf(base: number, family: BubbleFamily) {
  return base + FAMILY_OFFSET[family];
}

/**
 * Fit bubbles to a mask (any size; crop it to the shape's bounding box first, `maskFromRgba` does).
 * See the header for the space and orientation. Deterministic: no randomness. The extent limit is
 * the tier's ring: the default target is 0.92 of it, and the shape is stretched toward the ring
 * (then grown outward by `autoThicken`) only when the tier needs more body.
 */
export function fitBubbles(mask: Mask, options: FitOptions = {}): FitResult {
  const tier = options.tier ?? 7;
  const row = TIERS[tier - 1];
  if (!row) throw new Error(`Tier ${tier} does not exist.`);
  const ring = row.ring,
    lo = tier > 1 ? TIERS[tier - 2].maxBodyPixels! : 0,
    hi = row.maxBodyPixels ?? Infinity;
  const mirror = options.mirror === 'y';
  const orient = options.orient ?? 'up';
  const targetExtent = Math.min(options.targetExtent ?? 0.92 * ring, ring - 2);
  const extentCap = ring - 1.5;
  const g = options.cell ?? Math.min(4, Math.max(1.5, ring / 70));
  const N = 2 * Math.ceil((ring + 4) / g);
  const penalty = options.penalty ?? 2;
  const reserve = options.reserve ?? [];
  const bpCap = buildPointsCap(tier);
  const bpBudget = Math.max(1, options.bpBudget ?? bpCap - (options.reserveBp ?? 0));
  const maxParts = Math.max(1, Math.min(400, options.maxParts ?? options.maxBodyParts ?? 400));
  const allowScale = options.allowScale !== false,
    minScale = options.minScale ?? 0.2;
  const sizes = (options.sizes ?? DEFAULT_SIZES).map(typeInfo);
  const typeFor = makeTypeFor(sizes, allowScale, minScale);
  const notes: string[] = [];
  const area = maskArea(mask);
  if (area === 0) throw new Error('The mask is empty.');
  const sampler = samplerOf(mask, orient);

  // Radii the fit may use.
  const ladder: number[] = [];
  if (allowScale) {
    // House style keeps to the built-in tanks' radii (7 to about 45 px, the median about 12).
    const house = options.style === 'house';
    const rLow = Math.max(
        minScale * Math.min(...sizes.map((s) => s.r)),
        1.1 * g,
        house ? HOUSE_MIN_RADIUS : 0,
      ),
      rHigh = Math.min(3 * Math.max(...sizes.map((s) => s.r)), house ? HOUSE_MAX_RADIUS : Infinity);
    for (let r = rLow; r < rHigh * LADDER_RATIO; r *= LADDER_RATIO) {
      const radius = Math.min(r, rHigh);
      if (typeFor(radius) && !ladder.includes(radius)) ladder.push(radius);
    }
  } else for (const s of [...sizes].sort((a, b) => a.r - b.r)) ladder.push(s.r);
  const ladderBp = ladder.map((r) => typeFor(r)!.info.bp);
  // The main pass may be limited to bigger bubbles; the outline pass uses the whole ladder.
  const mainLadder =
    options.minRadius !== undefined && ladder.some((r) => r >= options.minRadius! - 1e-9)
      ? ladder.filter((r) => r >= options.minRadius! - 1e-9)
      : ladder;
  const mainLadderBp = mainLadder.map((r) => typeFor(r)!.info.bp);

  // Neutral cells: the weapon spots.
  const neutral = new Uint8Array(N * N);
  for (const s of reserve)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++)
        if (Math.hypot((i + 0.5 - N / 2) * g - s.x, (j + 0.5 - N / 2) * g - s.y) <= s.r)
          neutral[j * N + i] = 1;

  const attempt = (scale: number, thick: number): Attempt => {
    const source = resample(sampler, scale, N, g);
    let target = mirror ? symmetrise(source, N) : source;
    target = thicken(target, N, g, thick);
    const depth = distanceTransform({ width: N, height: N, data: target });
    const field = new Field(N, g, target, neutral, penalty, options.maxOverlap);
    const ctx: Ctx = {
      field,
      target,
      depth,
      ladder: mainLadder,
      ladderBp: mainLadderBp,
      mirror,
      limit: extentCap,
      reserve,
      bpLeft: bpBudget,
      partsLeft: maxParts,
      typeFor,
      house:
        options.style === 'house'
          ? {
              maxDepth: options.maxDepth ?? 1.05,
              minDepth: options.minDepth ?? HOUSE_MIN_DEPTH,
              maxNeighbours: options.maxNeighbours ?? HOUSE_MAX_NEIGHBOURS,
              rand: seeded(options.seed ?? 1),
              jitterRadius: allowScale,
            }
          : undefined,
    };
    const units = greedy(ctx);
    refine(ctx, units, Math.max(0, options.refine ?? 6));
    if (!options.noOutline) {
      // The outline pass: what is left of the budget goes to bubbles of any size.
      field.resetFromCounts();
      ctx.ladder = ladder;
      ctx.ladderBp = ladderBp;
      units.push(...greedy(ctx, units));
      refine(ctx, units, 3);
    }

    // Families by depth, then parts: big first so small bubbles sit on top.
    let maxDepth = 0;
    for (let i = 0; i < depth.length; i++) if (depth[i] > maxDepth) maxDepth = depth[i];
    const core = options.palette?.core ?? 'base',
      outline = options.palette?.outline ?? core;
    const outlineDepth = (options.palette?.outlineDepth ?? 0.3) * maxDepth * g;
    const ordered = [...units].sort((a, b) => b.r - a.r || a.x - b.x || a.y - b.y);
    const raw: TankPart[] = [];
    for (const u of ordered) {
      const t = typeFor(u.r)!;
      const ix = Math.min(N - 1, Math.max(0, Math.floor(u.x / g + N / 2))),
        iy = Math.min(N - 1, Math.max(0, Math.floor(Math.abs(u.y) / g + N / 2)));
      const depthPx = (depth[iy * N + ix] - 0.5) * g;
      const family = depthPx < outlineDepth ? outline : core;
      const type = typeOf(t.info.type, family);
      const sc = Math.min(3, Math.max(1e-4, Math.round(t.scale * 1e4) / 1e4));
      // Part positions are exact mirrors; the art offset is compensated along x only for twins.
      const x = u.x - t.info.ox * sc,
        y = u.pair ? u.y : mirror ? 0 : u.y - t.info.oy * sc;
      const at = raw.length;
      const make = (py: number, index: number, twin: number): TankPart => ({
        key: `part-${index}`,
        type,
        twin: twin < 0 ? '' : `part-${twin}`,
        x: Math.round(x * 100) / 100,
        y: Math.round(py * 100) / 100 || 0,
        rotation: 0,
        scale: sc,
        radius: 0,
      });
      if (u.pair) {
        raw.push(make(y, at, at + 1), make(-y, at + 1, at));
      } else raw.push(make(y, at, -1));
    }
    const build: TankBuild = canonicalBuild(raw, { enemy: false, player: true }, BUILT_IN_MIN_HIT);
    const parts = designPartsFromBuild(build, BUILT_IN_MIN_HIT);
    const covered = bodyCells(parts).covered;
    const raster = rasterOf(parts, N, g);
    return {
      overlap: overlapOfRaster(raster),
      parts,
      units,
      target,
      source,
      scale,
      thick,
      covered,
      bp: costs(parts).bp,
      score: scoreOf(raster.cover, target, neutral),
    };
  };

  // Tune the scale (and, if the ring is the limit, the thickness) until the tier is right.
  const middle = Number.isFinite(hi) ? lo + 0.5 * (hi - lo) : Math.max(lo * 1.25, 1);
  // Just above the tier's lower edge: what a shape that is short of body is grown to.
  const barely = Math.max(lo * 1.06, 1);
  const inTier = (cells: number) =>
    classFromPixelCount(cells) === tier || (tier >= TIERS.length && cells > lo);
  const growCap = (d: number) => (extentCap - d) / sampler.extent;
  let aim = middle;
  let scale = Math.min(targetExtent / sampler.extent, Math.sqrt(middle / area));
  let thick = 0;
  if (scale * scale * area < barely) {
    // The target extent leaves too little body: stretch toward the ring, then grow outward.
    aim = barely;
    const reach = growCap(0);
    if (reach * reach * area >= barely) scale = Math.sqrt(barely / area);
    else {
      scale = reach;
      if (options.autoThicken !== false) {
        const perimeter = Math.max(1, boundaryLength(resample(sampler, scale, N, g), N)) * g;
        thick = Math.min(0.3 * targetExtent, (barely - scale * scale * area) / perimeter);
        scale = growCap(thick);
      }
    }
  }
  let best: Attempt | undefined;
  const closeness = (a: Attempt) =>
    Math.abs(Math.log(a.covered / aim)) + (inTier(a.covered) ? 0 : 10);
  for (let step = 0; step < 6; step++) {
    const a = attempt(scale, thick);
    if (!best || closeness(a) < closeness(best)) best = a;
    if (inTier(a.covered)) {
      best = a;
      break;
    }
    const ratio = aim / Math.max(1, a.covered);
    const perimeter = Math.max(1, boundaryLength(a.target, N)) * g;
    if (ratio < 1) {
      if (thick > 0) thick = Math.max(0, thick - (a.covered - aim) / perimeter);
      else scale *= Math.sqrt(ratio);
    } else {
      const wanted = scale * Math.sqrt(ratio),
        cap = growCap(thick);
      if (wanted <= cap) scale = wanted;
      else {
        scale = cap;
        if (options.autoThicken !== false) {
          const gained = a.covered * (cap / a.scale) ** 2;
          thick = Math.min(0.35 * targetExtent, thick + (aim - gained) / perimeter);
          scale = Math.min(scale, growCap(thick));
        }
      }
    }
  }
  const result = best!;
  const tankTier = classFromPixelCount(result.covered);
  if (tankTier !== tier)
    notes.push(
      `Tier ${tankTier} reached, not ${tier}: ${result.covered} body cells (tier ${tier} needs ${lo + 1} to ${Number.isFinite(hi) ? hi : 'more'}).`,
    );
  if (result.thick > 0)
    notes.push(
      `Grew the shape outward by ${result.thick.toFixed(1)} px: the ring left too little body for the tier.`,
    );
  if (result.bp >= bpBudget) notes.push(`Used the whole BP budget (${bpBudget}).`);

  let extent = 0;
  for (const p of result.parts)
    extent = Math.max(extent, Math.hypot(p.x, p.y) + p.radius * p.scale);
  if (extent > ring)
    notes.push(`Extent ${extent.toFixed(1)} is past the tier ${tier} ring (${ring}).`);
  const code = encodeBuildCode(
    canonicalBuild(result.parts, { enemy: false, player: true }, BUILT_IN_MIN_HIT),
    BUILT_IN_MIN_HIT,
  );
  if (code.length > MAX_CODE_LENGTH)
    notes.push(`Code is ${code.length} long, over ${MAX_CODE_LENGTH}.`);
  const rasterSource = scoreOf(rasterOf(result.parts, N, g).cover, result.source, neutral);

  return {
    parts: result.parts,
    score: result.score,
    scoreSource: rasterSource,
    overlap: result.overlap,
    tier: tankTier,
    requestedTier: tier,
    bodyCells: result.covered,
    bp: result.bp,
    bpBudget,
    extent,
    ring,
    code,
    scale: result.scale,
    thickenPx: result.thick,
    orient,
    mirror: mirror ? 'y' : 'none',
    target: { mask: { width: N, height: N, data: result.target }, cell: g },
    notes,
  };
}

/** Number of shape cells that touch a background cell. */
function boundaryLength(target: Uint8Array, N: number): number {
  let n = 0;
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      if (target[k] && (!target[k - 1] || !target[k + 1] || !target[k - N] || !target[k + N])) n++;
    }
  return n;
}
