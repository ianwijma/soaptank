// Where tank bubbles press on an arena wall (package 5). The film motion (`film-motion.ts`) notes
// each contact while it shapes the tanks; the arena film (`arena-film.ts`) reads them one frame
// later and bulges its edge outward at the same spot, so both films visibly press on each other.
// Plain numbers, no Pixi, no DOM, nothing from the simulation.

/** Contacts kept at once; a stronger one replaces the weakest. */
export const MAX_PRESS = 6;

/** The wall's bulge, as a share of the bubble's radius, per share of the radius pressed in. */
export const PRESS_BULGE = 1.1;
/** The bulge reaches this many radii along the wall to either side (a gaussian's width). */
export const PRESS_WIDTH = 1.3;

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
      const r = this.radius[i]! * s;
      out[k * 4] = this.angle[i]!;
      out[k * 4 + 1] = Math.max(r * PRESS_WIDTH, 1);
      out[k * 4 + 2] = r * this.depth[i]! * PRESS_BULGE;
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
