/**
 * Smooth motion, drawing only. The rules step 50 times a second and the picture is drawn up to
 * 60 times a second; each draw blends the placement of every moving thing between the previous
 * rule step and the latest one. Nothing here is read by a rule or written to the world.
 */

/** Where one drawn thing is, in the numbers the renderer uses (pixels, degrees). */
export interface Placement {
  x: number;
  y: number;
  /** Degrees. Blended the shortest way round. */
  angles: readonly number[];
  /** Other numbers (matrix coefficients) that blend linearly. */
  scalars: readonly number[];
  /** What the thing belongs to (its field). A thing that changes space is never blended. */
  space?: object;
}

/**
 * A moving thing that jumps further than this in one step is shown at its latest place. The
 * fastest projectile moves 65 px a step (`projectile` speeds in the data), so 100 px is more than
 * any ordinary move; a teleport or a respawn is far beyond it.
 */
export const THING_SNAP_DISTANCE = 100;
/**
 * The same for the camera (the field transforms). A field crossing slides the fields at up to
 * about 125 px a step at its start (a tenth of the 1392 px spacing, times 0.9), which must stay
 * smooth; a teleport moves the whole field by up to the field radius (424 px), which must not.
 */
export const CAMERA_SNAP_DISTANCE = 200;

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
/** The signed way from one angle to another that is at most half a turn. */
export function shortestAngle(from: number, to: number) {
  return wrap(to - from);
}

/**
 * The placement to draw between `previous` and `latest`. Returns `latest` itself (the same
 * object, so the result is bit-identical) when there is nothing to blend: alpha 1 or more, no
 * previous placement, a different space, a different shape or a jump beyond `snapDistance`.
 */
export function blendPlacement(
  previous: Placement | undefined,
  latest: Placement,
  alpha: number,
  snapDistance: number,
): Placement {
  if (!previous || !(alpha < 1)) return latest;
  if (previous.space !== latest.space) return latest;
  if (
    previous.angles.length !== latest.angles.length ||
    previous.scalars.length !== latest.scalars.length
  )
    return latest;
  if (Math.hypot(latest.x - previous.x, latest.y - previous.y) > snapDistance) return latest;
  const t = Math.max(alpha, 0);
  const mix = (from: number, to: number) => from + (to - from) * t;
  return {
    x: mix(previous.x, latest.x),
    y: mix(previous.y, latest.y),
    angles: latest.angles.map(
      (angle, i) => previous.angles[i] + shortestAngle(previous.angles[i], angle) * t,
    ),
    scalars: latest.scalars.map((value, i) => mix(previous.scalars[i], value)),
    space: latest.space,
  };
}

export type MotionSample = readonly [key: object, name: string, placement: Placement];

/**
 * The placements at the previous and the latest rule step. `frame` is called once after every
 * world step and every artwork-only frame; only the things named in the samples are kept, so a
 * thing that disappears is forgotten at the second frame after it.
 */
export class MotionHistory {
  private previous = new Map<object, Map<string, Placement>>();
  private latest = new Map<object, Map<string, Placement>>();
  /** A frame happened: the latest placements become the previous ones. */
  frame(samples: Iterable<MotionSample>) {
    this.previous = this.latest;
    const next = new Map<object, Map<string, Placement>>();
    for (const [key, name, placement] of samples) {
      let names = next.get(key);
      if (!names) next.set(key, (names = new Map()));
      names.set(name, placement);
    }
    this.latest = next;
  }
  /** The placement to draw: `current` is what the world shows now. */
  blend(
    key: object,
    name: string,
    current: Placement,
    alpha: number,
    snapDistance = THING_SNAP_DISTANCE,
  ) {
    return blendPlacement(this.previous.get(key)?.get(name), current, alpha, snapDistance);
  }
  /** How many things are remembered, for tests. */
  get size() {
    return this.previous.size + this.latest.size;
  }
}
