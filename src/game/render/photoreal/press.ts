// Where tank bubbles press on an arena wall (package 5). The film motion (`film-motion.ts`) notes
// each contact while it shapes the tanks; the arena film (`arena-film.ts`) reads them one frame
// later and bulges its edge outward at the same spot, so both films visibly press on each other.
// Decision 236: the edge also bulges around the tank's body. The spring above only reaches 0.24 of a
// bubble's radius, so a body half over the rim hardly moved it; `noteBody` adds, per bubble, a
// contact whose height is how far the bubble's outer edge is past the rim, from the first touch on.
// Plain numbers, no Pixi, no DOM, nothing from the simulation.

import { FILM_R, FILM_STRIDE, FILM_X, FILM_Y, type FilmMatrix } from '../tank-film-hook';

/** Contacts kept at once; a stronger one replaces the weakest. */
export const MAX_PRESS = 6;
/** The highest bulge, in field units (the arena film's quad reaches this far past the wall). */
export const MAX_BULGE = 192;
/** A tank's centre must be within this many wall radii of an arena for its body to press on it. */
const REACH = 1.15;

/** The wall's bulge, as a share of the bubble's radius, per share of the radius pressed in. */
export const PRESS_BULGE = 1.1;
/** The bulge reaches this many radii along the wall to either side (a gaussian's width). */
export const PRESS_WIDTH = 1.3;
/** The half width of a bump is at least this many times its height (the dome stays round). */
export const DOME_WIDTH = 1.8;

/**
 * How the player's tank presses on an arena wall: `amount` the bulge depth and `width` the contact's
 * half width, both in layer px; `angle` the wall normal in radians in layer (world) space; `squash`
 * the share of the bubble's radius pressed in (0..0.3).
 */
export interface WallPressState {
  amount: number;
  angle: number;
  width: number;
  squash: number;
}

export class WallPress {
  /** How many contacts are noted. */
  n = 0;
  private readonly arena = new Int16Array(MAX_PRESS);
  private readonly angle = new Float32Array(MAX_PRESS);
  private readonly radius = new Float32Array(MAX_PRESS);
  private readonly depth = new Float32Array(MAX_PRESS);

  /** The walls drawn this frame (layer units), in the film's placed order; set by the arena film. */
  private walls: { x: number; y: number; r: number }[] = [];
  private wallCount = 0;

  setWalls(list: readonly { x: number; y: number; r: number }[]) {
    this.wallCount = list.length;
    for (let i = 0; i < list.length; i++) {
      const w = (this.walls[i] ??= { x: 0, y: 0, r: 0 });
      w.x = list[i]!.x;
      w.y = list[i]!.y;
      w.r = list[i]!.r;
    }
  }

  /**
   * The tank's body against the wall it is in (decision 236): every bubble of `circles` (as drawn,
   * `FILM_STRIDE` numbers each, in the tank's frame under `matrix`) whose outer edge is past the rim
   * adds a contact at its direction from the wall's centre, as high as it is over. No bubble over,
   * no contact. Call after the tank's motion; `on` is false when the dent motion is off.
   */
  noteBody(matrix: FilmMatrix, circles: Float64Array, count: number, player: boolean, on = true) {
    if (!on) return;
    let arena = -1,
      best = REACH;
    for (let i = 0; i < this.wallCount; i++) {
      const w = this.walls[i]!,
        ratio = Math.hypot(matrix.tx - w.x, matrix.ty - w.y) / w.r;
      if (ratio < best) {
        best = ratio;
        arena = i;
      }
    }
    if (arena < 0) return;
    const w = this.walls[arena]!,
      scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!,
        r = circles[o + FILM_R]! * scale;
      if (!(r > 0)) continue;
      const dx = matrix.a * x + matrix.c * y + matrix.tx - w.x,
        dy = matrix.b * x + matrix.d * y + matrix.ty - w.y,
        over = Math.hypot(dx, dy) + r - w.r;
      if (over > 0) this.add(arena, Math.atan2(dy, dx), r, over / (r * PRESS_BULGE), player);
    }
  }

  /** A new frame: the contacts of the last one are forgotten. */
  reset() {
    this.n = 0;
    this.player = null;
  }

  /** The strongest press of the player's tank this frame (see `wallPressState`), or null. */
  player: WallPressState | null = null;

  /**
   * A bubble of radius `radius` (layer units) presses `depth` (share of its radius) on wall
   * `arena` (the index in the film's placed list) at `angle` (the bubble's direction from the
   * arena's centre).
   */
  add(arena: number, angle: number, radius: number, depth: number, player = false) {
    if (
      player &&
      depth > 0 &&
      (!this.player || radius * depth * PRESS_BULGE > this.player.amount)
    ) {
      this.player = {
        amount: radius * depth * PRESS_BULGE,
        angle,
        width: radius * PRESS_WIDTH,
        squash: Math.min(depth, 0.3),
      };
    }
    let at = this.n;
    if (at >= MAX_PRESS) {
      at = 0;
      for (let i = 1; i < MAX_PRESS; i++)
        if (
          Math.abs(this.depth[i]! * this.radius[i]!) < Math.abs(this.depth[at]! * this.radius[at]!)
        )
          at = i;
      if (Math.abs(depth * radius) <= Math.abs(this.depth[at]! * this.radius[at]!)) return;
    } else this.n++;
    this.arena[at] = arena;
    this.angle[at] = angle;
    this.radius[at] = radius;
    this.depth[at] = depth;
  }

  /**
   * Writes the contacts on wall `arena` into `out` as (angle, half width along the wall, height
   * outward, 0), the lengths in field units (`scale` is the field's scale in the layer). Returns
   * how many.
   */
  fill(arena: number, scale: number, out: Float32Array): number {
    let k = 0;
    const s = scale > 0 ? 1 / scale : 1;
    for (let i = 0; i < this.n && k < MAX_PRESS; i++) {
      if (this.arena[i] !== arena) continue;
      const r = this.radius[i]! * s,
        height = Math.min(r * this.depth[i]! * PRESS_BULGE, MAX_BULGE);
      out[k * 4] = this.angle[i]!;
      // A bump is never narrower than it is tall (DOME_WIDTH): a small bubble far past the others
      // would otherwise make a thin spike, where a soap film forms a rounded dome.
      out[k * 4 + 1] = Math.max(r * PRESS_WIDTH, height * DOME_WIDTH, 1);
      out[k * 4 + 2] = height;
      out[k * 4 + 3] = 0;
      k++;
    }
    return k;
  }
}

/** The one set of the page: written by the film motion, read by the arena film. */
export const wallPress = new WallPress();

/**
 * Read only, for the journey: how the player's tank presses on an arena wall in the last drawn
 * frame, or null when it does not touch one (or the motion is off).
 */
export function wallPressState(): WallPressState | null {
  return wallPress.player;
}
