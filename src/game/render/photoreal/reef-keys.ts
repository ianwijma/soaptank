// The reef background's arithmetic (docs/photoreal-test-spec.md, package 4), kept free of Pixi so
// it can be tested: which two depth keys show at a world light and how they blend, and where the
// reef sits on the screen so that it stays put in the world (with a slight parallax) instead of
// swimming with the camera.

/** The world light each key image was made for: A-1 (shallow) to A-5 (abyss), `reef-<i>.webp`. */
export const REEF_KEY_LIGHTS = [1, 0.75, 0.5, 0.25, 0] as const;
export const REEF_KEYS = REEF_KEY_LIGHTS.length;

export interface ReefBlend {
  /** The key drawn at full strength. */
  lower: number;
  /** The key blended in over it, by `t`. */
  upper: number;
  /** 0 shows `lower` alone, 1 `upper` alone. */
  t: number;
}

/**
 * The two neighbouring keys around a world light and the share of the second: light 1 is key 0
 * alone, light 0 the last key alone, linear between the keys' own lights. Efficiency Mode takes
 * the nearest key and no blend (docs/photoreal-test-spec.md, section 3).
 */
export function reefBlend(light: number, efficient = false): ReefBlend {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(light) ? light : 1));
  const u = (1 - clamped) * (REEF_KEYS - 1);
  if (efficient) {
    const nearest = Math.round(u);
    return { lower: nearest, upper: nearest, t: 0 };
  }
  const lower = Math.min(REEF_KEYS - 2, Math.floor(u));
  return { lower, upper: lower + 1, t: u - lower };
}

/** How much of the camera's move the reef makes: 1 would be fixed to the arena floor. */
export const REEF_PARALLAX = 0.85;
/**
 * Stage pixels one pixel of the key pictures (A-1..A-5, 1650 x 1350) covers: a coral mound is a
 * few tanks wide.
 */
export const REEF_PIXELS_PER_SOURCE = (0.5 * 1024) / 1350;
/** The sand tile (`sand-<i>.webp`): its side in texels, and in key-picture pixels it was cut from. */
export const REEF_SAND_SIDE = 512;
export const REEF_SAND_SOURCE = 560;
/** The coral atlas (`reef-<i>.webp`): its side in texels. */
export const REEF_ATLAS_SIDE = 1024;
/** The side of one cell of the tiling that breaks the sand's repetition, in sand tiles. */
export const REEF_CELL = 0.9;
/** Stage pixels per cell of the sand's tiling. */
export const REEF_CELL_PIXELS = REEF_CELL * REEF_SAND_SOURCE * REEF_PIXELS_PER_SOURCE;
/**
 * The cells' random offsets repeat after this many cells in each lattice direction (the shader's
 * hash takes the cell index modulo this, the mounds' hash modulo half of it). Only so the reef's
 * origin can be kept small, for the float precision of phone GPUs; it is about 12 000 stage
 * pixels, far beyond any screen.
 */
export const REEF_HASH_PERIOD = 64;

/**
 * The coral mounds: at most one on each point of a triangle lattice twice as wide as the sand's
 * cells, moved off the point by up to `REEF_MOUND_JITTER` stage pixels in x and y, turned at
 * random, sized within `REEF_MOUND_SCALE` and shown with chance `REEF_MOUND_KEEP`. A mound must
 * stay within the reach of its lattice point (`moundReach`), so the shader only needs the three
 * points around a pixel.
 */
export const REEF_MOUND_SPACING = 2 * REEF_CELL_PIXELS;
export const REEF_MOUND_JITTER = 100;
export const REEF_MOUND_SCALE = [0.6, 1] as const;
export const REEF_MOUND_KEEP = 0.8;
/**
 * The middle of an arena stays sand, so tanks and the help text read well: a mound shrinks, then
 * fades, as it comes nearer the arena's centre than these shares of the arena's radius (its
 * middle, from full to gone).
 */
export const REEF_ARENA_CLEAR = [0.9, 0.5] as const;

/** How far a mound can reach from its lattice point, and how far it may: in stage pixels. */
export function moundReach(sizes: readonly { sourceW: number; sourceH: number }[]) {
  const half = Math.max(...sizes.map((m) => Math.hypot(m.sourceW, m.sourceH) / 2));
  return {
    reach: half * REEF_PIXELS_PER_SOURCE * REEF_MOUND_SCALE[1] + REEF_MOUND_JITTER * Math.SQRT2,
    // the nearest point of the lattice that is not a corner of a pixel's triangle
    limit: (REEF_MOUND_SPACING * Math.sqrt(3)) / 2,
  };
}

const CELL_PIXELS = REEF_CELL_PIXELS;
/**
 * The tiling's lattice periods in stage pixels: (P, 0) and (P/2, P*sqrt(3)/2) with P the hash
 * period in cells. In the shader's lattice coordinates both are whole multiples of the period, so
 * moving the origin by one of them draws exactly the same picture.
 */
const PERIOD_A = REEF_HASH_PERIOD * CELL_PIXELS;
const PERIOD_B = { x: PERIOD_A / 2, y: (PERIOD_A * Math.sqrt(3)) / 2 };

export interface Point {
  x: number;
  y: number;
}

/** The origin moved by whole lattice periods to lie within one period of (0, 0). */
export function wrapReefOrigin(origin: Point): Point {
  const k = Math.floor(origin.y / PERIOD_B.y);
  let x = origin.x - k * PERIOD_B.x;
  const y = origin.y - k * PERIOD_B.y;
  x -= Math.floor(x / PERIOD_A) * PERIOD_A;
  return { x, y };
}

/** A stable small number per field, so each run's first field starts at its own part of the reef. */
function fieldSeed(col: number, row: number): Point {
  let h = (Math.imul(col | 0, 73856093) ^ Math.imul(row | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return { x: ((h & 0xffff) / 0x10000) * PERIOD_A, y: ((h >>> 16) / 0x10000) * PERIOD_A };
}

/** Where a field's centre is drawn this frame, in the reef layer's own pixels. */
export interface FieldPlace {
  /** The field object: the same object from frame to frame while the field is in the world. */
  key: object;
  col: number;
  row: number;
  x: number;
  y: number;
}

/**
 * The reef's origin on the screen, kept frame by frame. It follows the field the player is in by
 * `REEF_PARALLAX` of that field's move on the screen, so the reef stays (nearly) put in the world.
 * When the player's field changes during a crossing, the new field's move is followed from its own
 * place in the previous frame, so the hand-over has no jump. Only a field never seen before (a new
 * run, a depth jump, a continued run) places the reef anew.
 */
export class ReefAnchor {
  private origin: Point | null = null;
  private last = new Map<object, Point>();

  /** The reef's origin for this frame. `fields` are all fields drawn now, `current` among them. */
  update(current: FieldPlace, fields: readonly FieldPlace[]): Point {
    const before = this.last.get(current.key);
    if (this.origin && before) {
      this.origin = wrapReefOrigin({
        x: this.origin.x + (current.x - before.x) * REEF_PARALLAX,
        y: this.origin.y + (current.y - before.y) * REEF_PARALLAX,
      });
    } else {
      const seed = fieldSeed(current.col, current.row);
      this.origin = wrapReefOrigin({
        x: current.x * REEF_PARALLAX + seed.x,
        y: current.y * REEF_PARALLAX + seed.y,
      });
    }
    this.last.clear();
    for (const field of fields) this.last.set(field.key, { x: field.x, y: field.y });
    if (!this.last.has(current.key)) this.last.set(current.key, { x: current.x, y: current.y });
    return this.origin;
  }

  /** Forget everything: the next frame places the reef anew. */
  reset() {
    this.origin = null;
    this.last.clear();
  }
}
