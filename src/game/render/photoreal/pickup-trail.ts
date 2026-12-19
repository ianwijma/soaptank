// The pure part of the XP trail (decision 231): from where a pickup was drawn at its last few draws,
// how long its trail is and which way it flew. Field units; render side only, nothing is written to
// the world.

/** The trail's length comes from the displacement over this many draws. */
export const TRAIL_DRAWS = 6;
/** The longest trail, in field units. */
export const TRAIL_CAP = 70;
/** A pickup that moved more than this (field units) since the last draw still gets its glow (no trail). */
export const GLOW_MIN = 0.5;
/** A pickup that moved less than this (field units) since the last draw is idle: no glow, no trail. */
export const MOVE_MIN = 1;

/** The last TRAIL_DRAWS + 1 drawn positions of one pickup, oldest first. */
export class PickupHistory {
  readonly x = new Float64Array(TRAIL_DRAWS + 1);
  readonly y = new Float64Array(TRAIL_DRAWS + 1);
  n = 0;

  push(x: number, y: number) {
    if (this.n < this.x.length) this.n++;
    else
      for (let i = 1; i < this.x.length; i++) {
        this.x[i - 1] = this.x[i]!;
        this.y[i - 1] = this.y[i]!;
      }
    this.x[this.n - 1] = x;
    this.y[this.n - 1] = y;
  }

  /** How far the last draw moved from the one before (0 with fewer than two draws). */
  get step(): number {
    if (this.n < 2) return 0;
    return Math.hypot(
      this.x[this.n - 1]! - this.x[this.n - 2]!,
      this.y[this.n - 1]! - this.y[this.n - 2]!,
    );
  }
}

export interface Trail {
  /** Field units behind the pickup, at most TRAIL_CAP (scaled by `lengthScale`). */
  length: number;
  /** The direction of flight in radians (the trail lies on the opposite side). */
  angle: number;
}

/** The trail of a history, or null when the pickup is idle (moved less than MOVE_MIN last draw). */
export function trailOf(history: PickupHistory, lengthScale = 1): Trail | null {
  if (history.n < 2 || history.step <= MOVE_MIN) return null;
  const last = history.n - 1;
  const from = Math.max(0, last - TRAIL_DRAWS);
  const dx = history.x[last]! - history.x[from]!;
  const dy = history.y[last]! - history.y[from]!;
  const length = Math.min(Math.hypot(dx, dy), TRAIL_CAP) * lengthScale;
  if (length <= 0) return null;
  return { length, angle: Math.atan2(dy, dx) };
}
