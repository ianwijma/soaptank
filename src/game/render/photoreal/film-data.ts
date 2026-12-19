// The film's per-bubble data (docs/photoreal-test-spec.md, package 8): which bubbles of one tank
// touch each other, and how every bubble of a frame is packed into the float data texture the film
// shader reads. Pure numbers, no Pixi and no DOM, so a test can run all of it.
//
// One bubble is `TEXELS` RGBA32F texels in one row of the texture (texel x = 0..4, row = bubble):
//   0: centre x, centre y, radius (all in the film layer's units), tint (0 player, 1 enemy, 2 piñata)
//   1: seed (0..1, stable per bubble), alpha (0..1, the bubble's visibility), spare, spare
//   2: neighbours 0..3 (indices of other bubbles in this texture, -1 = none)
//   3: neighbours 4..7
//   4: the shape (package 5): oval x, oval y (the two-lobed wobble, `R (1 + x cos 2t + y sin 2t)`),
//      dent angle (in the layer), dent param (0 none; positive: a hit's dent depth; negative: the
//      wall's flat cut at k = -param of the radius). The shader gives the bubble's edge and its
//      neighbours' edges from these, so a shared wall follows the dented shape.
// Texel 1 `z` is 1 for a gun bubble (the weapon's gold ring lies under it), else 0.
// The centre and radius already hold the wobble's offset and breathing (`film-motion.ts`).
// Hook point of the later package 6: texel 1 `y` is what popping drives to fade a bubble out.

import {
  FILM_ALPHA,
  FILM_FIRST_GUN_TYPE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../tank-film-hook';

/** Texels per bubble, and floats per bubble. */
export const FILM_TEXELS = 6;
export const FILM_FLOATS = FILM_TEXELS * 4;
/**
 * Where the pop texel starts (package 6, `pop.ts`): texel 5 holds stretch (0..1, the film swells and
 * thins), tear progress (0..1, a hole crosses the bubble), the tear's origin angle in the layer, and
 * a spare. All zero for a bubble that is not popping.
 */
export const FILM_POP_AT = 20;
/** Where the shape texel starts in a bubble's floats. */
export const FILM_SHAPE_AT = 16;
/** The most neighbours a bubble keeps (those of its own tank whose circles overlap it). */
export const MAX_NEIGHBOURS = 8;
/** The most bubbles one frame holds (a texture side every GPU takes); further ones are not drawn. */
export const MAX_FILM_BUBBLES = 4096;
export const TINT_PLAYER = 0;
export const TINT_ENEMY = 1;
/** The piñata's tint (decisions 240 and 242): green, and the film's strongest. */
export const TINT_PINATA = 2;

/** The tint of a tank's film (and of its pops): the piñata is green, enemies pink, the rest blue. */
export function tintOf(tank: { side: 'player' | 'enemy' | 'ally'; pinata?: boolean }): number {
  return tank.pinata === true ? TINT_PINATA : tank.side === 'enemy' ? TINT_ENEMY : TINT_PLAYER;
}

/** The neighbours of one tank's bubbles, kept until its build changes. */
export interface NeighbourCache {
  count: number;
  /** The design part index of every bubble: what the cache was built for. */
  parts: Int32Array;
  /** `MAX_NEIGHBOURS` tank-local bubble indices per bubble, -1 where there are no more. */
  list: Int16Array;
  /** Each bubble's place among the bubbles of its own kind (gun or body) in the tank's list. */
  rank: Int16Array;
  /** How many gun bubbles and body bubbles the tank has. */
  guns: number;
  bodies: number;
}

export function newNeighbourCache(): NeighbourCache {
  return {
    count: -1,
    parts: new Int32Array(0),
    list: new Int16Array(0),
    rank: new Int16Array(0),
    guns: 0,
    bodies: 0,
  };
}

/** True for the bubble of a weapon part: it holds a gun. */
export function isGunType(type: number): boolean {
  return type >= FILM_FIRST_GUN_TYPE;
}

/**
 * True when `cache` was built for these bubbles: the same number of bubbles of the same parts in the
 * same order. That is what the tank's build decides (popped or hidden parts drop out of the list).
 */
export function neighbourCacheFits(
  cache: NeighbourCache,
  circles: Float64Array,
  count: number,
): boolean {
  if (cache.count !== count) return false;
  for (let i = 0; i < count; i++)
    if (cache.parts[i] !== circles[i * FILM_STRIDE + FILM_PART]) return false;
  return true;
}

/**
 * Rebuilds `cache` for the bubbles in `circles`: every bubble keeps the (at most 8) bubbles whose
 * circles overlap it, the nearest first. Two circles overlap when their centres are closer than
 * the sum of their radii, with a pixel's margin. A gun bubble never competes with a body bubble:
 * its neighbours are only the gun bubbles of its own part, and body bubbles ignore guns (the gun
 * is drawn on top of the body, so the big core bubble does not take the gun's pixels).
 */
export function buildNeighbours(cache: NeighbourCache, circles: Float64Array, count: number) {
  cache.count = count;
  cache.parts = new Int32Array(count);
  cache.list = new Int16Array(count * MAX_NEIGHBOURS).fill(-1);
  cache.rank = new Int16Array(count);
  cache.guns = cache.bodies = 0;
  const gap = new Float64Array(MAX_NEIGHBOURS),
    best = new Int16Array(MAX_NEIGHBOURS);
  for (let i = 0; i < count; i++) {
    const o = i * FILM_STRIDE,
      x = circles[o + FILM_X]!,
      y = circles[o + FILM_Y]!,
      r = circles[o + FILM_R]!,
      gun = isGunType(circles[o + FILM_TYPE]!);
    cache.parts[i] = circles[o + FILM_PART]!;
    cache.rank[i] = gun ? cache.guns++ : cache.bodies++;
    let kept = 0;
    for (let j = 0; j < count; j++) {
      if (j === i) continue;
      const q = j * FILM_STRIDE;
      if (isGunType(circles[q + FILM_TYPE]!) !== gun) continue;
      if (gun && circles[q + FILM_PART] !== circles[o + FILM_PART]) continue;
      const dx = circles[q + FILM_X]! - x,
        dy = circles[q + FILM_Y]! - y,
        // How far the circles reach into each other (negative: they do).
        g = Math.hypot(dx, dy) - r - circles[q + FILM_R]!;
      if (g >= 1) continue;
      // Insertion into the list of the nearest, smallest gap first.
      let at = kept < MAX_NEIGHBOURS ? kept : MAX_NEIGHBOURS - 1;
      if (kept === MAX_NEIGHBOURS && g >= gap[at]!) continue;
      while (at > 0 && gap[at - 1]! > g) {
        gap[at] = gap[at - 1]!;
        best[at] = best[at - 1]!;
        at--;
      }
      gap[at] = g;
      best[at] = j;
      if (kept < MAX_NEIGHBOURS) kept++;
    }
    for (let k = 0; k < kept; k++) cache.list[i * MAX_NEIGHBOURS + k] = best[k]!;
  }
}

/**
 * Copies the `gunCount` staged gun bubbles of `guns` into `data` right after the `bodies` body
 * bubbles (so they draw above every body), making their neighbour indices global. `data` must hold
 * `total` bubbles. Returns the total, which is at most `MAX_FILM_BUBBLES`.
 */
export function appendGuns(
  data: Float32Array,
  bodies: number,
  guns: Float32Array,
  gunCount: number,
): number {
  const total = Math.min(bodies + gunCount, MAX_FILM_BUBBLES);
  for (let g = 0; bodies + g < total; g++) {
    const from = g * FILM_FLOATS,
      to = (bodies + g) * FILM_FLOATS;
    for (let f = 0; f < 8; f++) data[to + f] = guns[from + f]!;
    for (let k = 8; k < FILM_SHAPE_AT; k++) {
      const n = guns[from + k]!;
      data[to + k] = n >= 0 && bodies + n < total ? bodies + n : -1;
    }
    for (let k = FILM_SHAPE_AT; k < FILM_FLOATS; k++) data[to + k] = guns[from + k]!;
  }
  return total;
}

/** A stable number in 0..1 for a bubble: the same tank and part always give the same one. */
export function bubbleSeed(uid: number, part: number): number {
  const s = Math.sin(uid * 12.9898 + part * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Writes the `count` bubbles of one tank into `out` from bubble index `base` on. The matrix takes
 * the tank's space into the film layer's; the radius follows its scale. Neighbour indices are made
 * global (plus `base`). Returns the number written (fewer when the texture is full).
 * Only one kind is written: the body bubbles, or with `guns` the gun bubbles (the film puts those
 * after all bodies, so they draw on top; the caller adds the body total to their neighbours).
 */
export function packTank(
  out: Float32Array,
  base: number,
  cache: NeighbourCache,
  uid: number,
  tint: number,
  matrix: FilmMatrix,
  circles: Float64Array,
  count: number,
  guns = false,
  limit = MAX_FILM_BUBBLES,
  /** Per circle (index in `circles`): oval x, oval y, dent angle, dent param (`film-motion.ts`). */
  shapes: Float32Array | null = null,
  /** Weapon parts drawn as a model (`gun-live.ts`): their bubble leaves its inside to the gun. */
  covered: ReadonlySet<number> | null = null,
  /** Per circle (index in `circles`): the pop state, `POP_FLOATS` (4) each (`pop.ts`). */
  pops: Float32Array | null = null,
): number {
  const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
  const room = Math.max(0, Math.min(guns ? cache.guns : cache.bodies, limit - base));
  for (let i = 0; i < count; i++) {
    const o = i * FILM_STRIDE;
    if (isGunType(circles[o + FILM_TYPE]!) !== guns) continue;
    const rank = cache.rank[i]!;
    if (rank >= room) continue;
    const x = circles[o + FILM_X]!,
      y = circles[o + FILM_Y]!,
      at = (base + rank) * FILM_FLOATS;
    out[at] = matrix.a * x + matrix.c * y + matrix.tx;
    out[at + 1] = matrix.b * x + matrix.d * y + matrix.ty;
    out[at + 2] = circles[o + FILM_R]! * scale;
    out[at + 3] = tint;
    out[at + 4] = bubbleSeed(uid, circles[o + FILM_PART]!);
    out[at + 5] = circles[o + FILM_ALPHA]!;
    // 1 for a gun bubble (its gold ring gets a glow of its own); the last float is 1 when a model is drawn.
    out[at + 6] = guns ? 1 : 0;
    out[at + 7] = guns && covered?.has(circles[o + FILM_PART]!) ? 1 : 0;
    for (let k = 0; k < MAX_NEIGHBOURS; k++) {
      const n = cache.list[i * MAX_NEIGHBOURS + k]!;
      // A neighbour that did not fit in the texture is none.
      out[at + 8 + k] = n >= 0 && cache.rank[n]! < room ? base + cache.rank[n]! : -1;
    }
    for (let k = 0; k < 4; k++) out[at + FILM_SHAPE_AT + k] = shapes ? shapes[i * 4 + k]! : 0;
    for (let k = 0; k < 4; k++) out[at + FILM_POP_AT + k] = pops ? pops[i * 4 + k]! : 0;
  }
  return room;
}
