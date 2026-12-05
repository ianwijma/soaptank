/**
 * Smooth motion, drawing only. The rules step 50 times a second and the picture is drawn up to
 * 60 times a second; each draw blends the placement of every moving thing between the previous
 * rule step and the latest one. Nothing here is read by a rule or written to the world.
 */

/**
 * Where one drawn thing is, in the numbers the renderer uses (pixels, degrees). Placements are
 * reused: the history overwrites them at every frame and every draw.
 */
export interface Placement {
  x: number;
  y: number;
  /** Degrees. Blended the shortest way round. */
  angles: number[];
  /** The a, b, c and d of a 2 by 2 matrix, or empty. */
  matrix: number[];
  /** What the thing belongs to (its field). A thing that changes space is never blended. */
  space?: object;
  /** What the thing is made of (a tank's design). A thing that changes shape is never blended. */
  shape?: object;
  /** Tanks only: whether the teleport is unused. Not blended; the sampler reads it. */
  teleportReady?: boolean;
}
export const emptyPlacement = (): Placement => ({
  x: 0,
  y: 0,
  angles: [],
  matrix: [],
  space: undefined,
  shape: undefined,
  teleportReady: undefined,
});

/**
 * A moving thing that jumps further than this in one step is shown at its latest place. The
 * fastest projectile moves 65 px a step (`projectile` speeds in the data), so 100 px is more than
 * any ordinary move; a respawn is far beyond it.
 */
export const THING_SNAP_DISTANCE = 100;
/**
 * The same for the camera (the field transforms) and the player, who moves with it. A field
 * crossing slides the fields at up to about 125 px a step at its start (a tenth of the 1392 px
 * spacing, times 0.9), which must stay smooth. A teleport can be shorter than this; the sampler
 * reports it from the tank's teleport flag (`MotionHistory.cameraCut`).
 */
export const CAMERA_SNAP_DISTANCE = 200;
/**
 * A matrix is blended coefficient by coefficient, which is only a fair path between two nearby
 * matrices: across a flip or a half turn it passes through (near) zero and shows a collapsed
 * shape for a draw. Snap when the determinant changes sign, or when the difference is more than
 * this fraction of the larger matrix (both as root sum of squares). For a pure turn the fraction
 * is 2 sin(angle / 2), so 0.5 is about 29 degrees, where the half-way matrix still has 97 % of
 * its size. The pose changes meant to be smooth are far below it (the collapse shrinks by about
 * 1 % a step for most of its run).
 */
export const MATRIX_SNAP_DIFFERENCE = 0.5;

/**
 * How many frames after its owner jumps a projectile held to that owner is still shown at its
 * latest place. A healing beam moves back to its emitter only every third step
 * (`simulation/healing.ts`), so its own jump can come up to two steps after the owner's.
 */
export const CUT_FRAMES = 3;

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
/** The signed way from one angle to another that is at most half a turn. */
export function shortestAngle(from: number, to: number) {
  return wrap(to - from);
}

function matrixJumps(from: readonly number[], to: readonly number[]) {
  const [a, b, c, d] = from,
    [e, f, g, h] = to;
  if (Math.sign(a * d - b * c) !== Math.sign(e * h - f * g)) return true;
  const difference = (e - a) ** 2 + (f - b) ** 2 + (g - c) ** 2 + (h - d) ** 2,
    size = Math.max(a * a + b * b + c * c + d * d, e * e + f * f + g * g + h * h);
  return difference > size * MATRIX_SNAP_DIFFERENCE ** 2;
}

/**
 * Writes the placement to draw between `previous` and `latest` into `out`. False, with `out`
 * untouched, when there is nothing to blend and `latest` is to be drawn as it is: alpha 1 or
 * more, a different space or shape, a jump beyond `snapDistance` or a matrix that flips.
 */
export function blendPlacement(
  previous: Placement,
  latest: Placement,
  alpha: number,
  snapDistance: number,
  out: Placement,
) {
  if (!(alpha < 1)) return false;
  if (previous.space !== latest.space || previous.shape !== latest.shape) return false;
  if (
    previous.angles.length !== latest.angles.length ||
    previous.matrix.length !== latest.matrix.length
  )
    return false;
  if (Math.hypot(latest.x - previous.x, latest.y - previous.y) > snapDistance) return false;
  if (latest.matrix.length && matrixJumps(previous.matrix, latest.matrix)) return false;
  const t = Math.max(alpha, 0);
  out.x = previous.x + (latest.x - previous.x) * t;
  out.y = previous.y + (latest.y - previous.y) * t;
  out.angles.length = latest.angles.length;
  for (let i = 0; i < latest.angles.length; i++)
    out.angles[i] = previous.angles[i] + shortestAngle(previous.angles[i], latest.angles[i]) * t;
  out.matrix.length = latest.matrix.length;
  for (let i = 0; i < latest.matrix.length; i++)
    out.matrix[i] = previous.matrix[i] + (latest.matrix[i] - previous.matrix[i]) * t;
  out.space = latest.space;
  out.shape = latest.shape;
  return true;
}

/** The two remembered steps of one thing, and the scratch placements a draw works in. */
export interface Track {
  /** At the previous frame; meaningful only when `hasFrom`. */
  from: Placement;
  /** At the latest frame. */
  to: Placement;
  /** Filled by a draw with what the world shows now. */
  current: Placement;
  /** The blend a draw hands out. */
  out: Placement;
  stamp: number;
  hasFrom: boolean;
}

/**
 * The placements at the previous and the latest rule step. After every world step and every
 * artwork-only frame: `begin`, `record` each thing and fill `to`, `end`. Only what was recorded
 * is kept, so a thing that disappears is forgotten at the next frame.
 */
export class MotionHistory {
  private tracks = new Map<object, Track>();
  private channels = new WeakMap<object, Map<string, object>>();
  private stamp = 0;
  private allies?: object;
  private passives?: object;
  /** The frame at which each tank (by uid) last jumped. */
  private cuts = new Map<number, number>();
  /** The camera jumped in the latest step (a teleport): draw it where it is now. */
  cameraCut = false;
  /** Which HUD readout lists the world recomputed in the latest step. */
  readonly refreshed = { allies: false, passives: false };
  begin() {
    this.stamp++;
    this.cameraCut = false;
  }
  record(key: object): Track {
    let track = this.tracks.get(key);
    if (!track) {
      track = {
        from: emptyPlacement(),
        to: emptyPlacement(),
        current: emptyPlacement(),
        out: emptyPlacement(),
        stamp: -1,
        hasFrom: false,
      };
      this.tracks.set(key, track);
    }
    track.hasFrom = track.stamp === this.stamp - 1;
    track.stamp = this.stamp;
    const spare = track.from;
    track.from = track.to;
    track.to = spare;
    return track;
  }
  private forget = (track: Track, key: object) => {
    if (track.stamp !== this.stamp) this.tracks.delete(key);
  };
  private expire = (stamp: number, uid: number) => {
    if (this.stamp - stamp >= CUT_FRAMES) this.cuts.delete(uid);
  };
  end() {
    this.tracks.forEach(this.forget);
    this.cuts.forEach(this.expire);
  }
  /** The tank jumped (a teleport or a snap) in the frame being recorded. */
  cut(uid: number) {
    this.cuts.set(uid, this.stamp);
  }
  /** Whether the tank jumped in one of the latest `CUT_FRAMES` frames. */
  cutLately(uid: number) {
    const stamp = this.cuts.get(uid);
    return stamp !== undefined && this.stamp - stamp < CUT_FRAMES;
  }
  /** The world replaces a readout list when it recomputes it and keeps it while it is frozen. */
  readouts(allies: object, passives: object) {
    this.refreshed.allies = allies !== this.allies;
    this.refreshed.passives = passives !== this.passives;
    this.allies = allies;
    this.passives = passives;
  }
  /** One key for each named part of an owner that has several placements (a field's layers). */
  channel(owner: object, name: string) {
    let names = this.channels.get(owner);
    if (!names) this.channels.set(owner, (names = new Map()));
    let key = names.get(name);
    if (!key) names.set(name, (key = {}));
    return key;
  }
  /** The track of a thing that has a previous placement. */
  find(key: object) {
    const track = this.tracks.get(key);
    return track?.hasFrom ? track : undefined;
  }
  /**
   * The placement to draw for a track whose `current` has just been filled, or undefined to draw
   * the thing as the world holds it. The result is valid until the same thing is blended again.
   */
  blend(track: Track, alpha: number, snapDistance = THING_SNAP_DISTANCE) {
    return blendPlacement(track.from, track.current, alpha, snapDistance, track.out)
      ? track.out
      : undefined;
  }
  /** How many things are remembered, for tests. */
  get size() {
    return this.tracks.size;
  }
}
