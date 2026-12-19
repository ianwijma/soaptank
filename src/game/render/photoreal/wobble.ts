// Render-only wobble of the film bubbles (docs/photoreal-test-spec.md, package 5): one small
// damped spring system per bubble. It gives the bubble a centre offset (the jelly lags behind a
// push), a two-lobed oval (the bubble is stretched along the push) and a breathing radius. Nothing
// here reads or writes the simulation: the numbers come from what the renderer draws (a tank's
// acceleration and turn, a hit, a pop next door), and the clock is the render clock, so the
// springs may follow the wall-clock time. Units are tank-local pixels and 60 Hz frame units.
//
// Pure numbers, no Pixi and no DOM, so a test can run all of it. Hard limits, whatever is fed in:
// the offset is at most `MAX_OFFSET` px and the shape change (oval plus breath) at most
// `MAX_SHAPE` of the radius.

/** The largest centre offset, in tank-local pixels (layer units at scale 1). */
export const MAX_OFFSET = 3;
/** The largest shape change (oval amplitude plus breath) as a share of the radius. */
export const MAX_SHAPE = 0.18;
/** A render frame counts at most this many 60 Hz frames: a hitch cannot make a spring jump. */
export const MAX_FRAME_UNITS = 1.5;
export const FRAME_MS = 1000 / 60;
/**
 * Below these a bubble is at rest (decision 235): its springs snap to zero so a bubble nobody
 * touches stands perfectly still. The shape and offset are far under a pixel at these sizes.
 */
export const REST_SHAPE = 0.0004;
export const REST_OFFSET = 0.004;
/** What counts as a push: smaller accelerations and turns are the float noise of a standing tank. */
export const DRIVE_DEADBAND = 0.002;
export const TURN_DEADBAND = 0.0002;

/** Floats per bubble in a spring state. */
export const SPRING_FLOATS = 12;
const OX = 0,
  OY = 1,
  OVX = 2,
  OVY = 3,
  EX = 4,
  EY = 5,
  EVX = 6,
  EVY = 7,
  B = 8,
  BV = 9,
  WALL = 10,
  WALLV = 11;

/** What drives a bubble in one frame, in the tank's own frame. */
export interface Drive {
  /** Acceleration in px per 60 Hz frame squared. */
  ax: number;
  ay: number;
  /** Turn in radians per 60 Hz frame. */
  turn: number;
}

/** The shape of a bubble this frame: all already inside the limits. */
export interface Wobble {
  /** Centre offset, tank-local px. */
  ox: number;
  oy: number;
  /** The oval as a vector: amplitude `hypot(ex, ey)`, long axis at half the vector's angle. */
  ex: number;
  ey: number;
  /** The radius factor minus one. */
  breath: number;
}

export const newWobble = (): Wobble => ({ ox: 0, oy: 0, ex: 0, ey: 0, breath: 0 });

const finite = (x: number): number => (Number.isFinite(x) ? x : 0);
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** The spring's own rate in rad per frame: small bubbles ring faster (the lab's `wN`, n = 2). */
export function springRate(radius: number, seed: number): number {
  const r = Math.max(radius, 3);
  return Math.min(0.9, 15.8 * Math.sqrt(8 / (r * r * r))) * (0.92 + 0.16 * seed);
}

/** Pulls a 2D vector back to length `max` when it is longer. */
function limit2(s: Float32Array, x: number, y: number, max: number) {
  const l = Math.hypot(s[x]!, s[y]!);
  if (l > max) {
    s[x] = (s[x]! * max) / l;
    s[y] = (s[y]! * max) / l;
  }
}

/** Keeps one bubble's state finite and inside its limits: offset, oval and breath, and their speeds. */
function bound(s: Float32Array, o: number) {
  for (let k = 0; k < 10; k++) if (!Number.isFinite(s[o + k]!)) s[o + k] = 0;
  limit2(s, o + OX, o + OY, MAX_OFFSET);
  limit2(s, o + OVX, o + OVY, 1.5);
  // The oval and the breath share the shape budget.
  const room = MAX_SHAPE;
  limit2(s, o + EX, o + EY, room);
  limit2(s, o + EVX, o + EVY, 0.12);
  const left = room - Math.hypot(s[o + EX]!, s[o + EY]!);
  s[o + B] = clamp(s[o + B]!, -left, left);
  s[o + BV] = clamp(s[o + BV]!, -0.08, 0.08);
}

/**
 * One frame of one bubble's springs. `u` is the frame length in 60 Hz frames (already clamped by
 * the caller to at most `MAX_FRAME_UNITS`), `radius` the bubble's tank-local radius, `seed` its
 * stable number in 0..1. Allocates nothing.
 */
export function stepBubble(
  s: Float32Array,
  o: number,
  radius: number,
  seed: number,
  u: number,
  drive: Drive,
) {
  // A standing tank has no push: the tiny accelerations and turns of float noise (a velocity
  // dying away, a matrix rounded) are not pushes, so they cannot keep a bubble moving.
  let ax = finite(drive.ax),
    ay = finite(drive.ay),
    turn = finite(drive.turn);
  if (Math.hypot(ax, ay) < DRIVE_DEADBAND) ax = ay = 0;
  if (Math.abs(turn) < TURN_DEADBAND) turn = 0;
  const a = Math.hypot(ax, ay),
    w = springRate(radius, seed),
    w2 = w * w;
  // The offset: a spring that wants to sit against the push (the jelly lags), like the lab's.
  const tx = clamp(-ax * 6, -MAX_OFFSET, MAX_OFFSET),
    ty = clamp(-ay * 6, -MAX_OFFSET, MAX_OFFSET);
  s[o + OVX] = s[o + OVX]! + (0.1 * (tx - s[o + OX]!) - 0.22 * s[o + OVX]!) * u;
  s[o + OVY] = s[o + OVY]! + (0.1 * (ty - s[o + OY]!) - 0.22 * s[o + OVY]!) * u;
  s[o + OX] = s[o + OX]! + s[o + OVX]! * u;
  s[o + OY] = s[o + OY]! + s[o + OVY]! * u;
  // The oval (mode two): pushed along the acceleration axis, and a little along a seeded axis by a turn.
  let fx = 0,
    fy = 0;
  if (a > 1e-6) {
    // Amplitude min(a, 0.6) at the double angle of the push: (ax^2 - ay^2, 2 ax ay) / a^2 is the unit vector.
    const k = Math.min(a, 0.6) / (a * a);
    fx = (ax * ax - ay * ay) * k * 0.012;
    fy = 2 * ax * ay * k * 0.012;
  }
  const turned = clamp(turn, -0.3, 0.3),
    axis = seed * 6.2831853;
  fx += turned * 0.05 * Math.cos(axis);
  fy += turned * 0.05 * Math.sin(axis);
  s[o + EVX] = s[o + EVX]! + (fx - w2 * s[o + EX]! - 0.06 * s[o + EVX]!) * u;
  s[o + EVY] = s[o + EVY]! + (fy - w2 * s[o + EY]! - 0.06 * s[o + EVY]!) * u;
  s[o + EX] = s[o + EX]! + s[o + EVX]! * u;
  s[o + EY] = s[o + EY]! + s[o + EVY]! * u;
  // The breath: a swell spring, kicked by turning and by pushes.
  const kick = Math.abs(turned) * 0.03 + Math.min(a, 0.6) * 0.012;
  s[o + BV] = s[o + BV]! + (kick - 0.15 * s[o + B]! - 0.2 * s[o + BV]!) * u;
  s[o + B] = s[o + B]! + s[o + BV]! * u;
  bound(s, o);
  // At rest: nothing pushes and what is left is too small to see, so the springs stop.
  if (
    a === 0 &&
    turn === 0 &&
    Math.hypot(s[o + OX]!, s[o + OY]!, s[o + OVX]!, s[o + OVY]!) < REST_OFFSET &&
    Math.hypot(s[o + EX]!, s[o + EY]!, s[o + EVX]!, s[o + EVY]!, s[o + B]!, s[o + BV]!) < REST_SHAPE
  )
    for (let k = 0; k < 10; k++) s[o + k] = 0;
}

/**
 * A push on one bubble: `ix, iy` is a direction and a strength (about 1 for a hit, any size is
 * tolerated), `shape` is how much the bubble swells (negative: shrinks). Package 6 calls this
 * (through the film) for the neighbours of a bubble that pops.
 */
export function impulseBubble(s: Float32Array, o: number, ix: number, iy: number, shape = 0) {
  const x = finite(ix),
    y = finite(iy),
    l = Math.hypot(x, y);
  if (l > 1e-9) {
    const k = Math.min(l, 2) / l;
    s[o + OVX] = s[o + OVX]! + x * k * 0.8;
    s[o + OVY] = s[o + OVY]! + y * k * 0.8;
    // The oval is kicked along the push: the double-angle vector of the direction.
    s[o + EVX] = s[o + EVX]! + ((x * x - y * y) / (l * l)) * Math.min(l, 2) * 0.04;
    s[o + EVY] = s[o + EVY]! + ((2 * x * y) / (l * l)) * Math.min(l, 2) * 0.04;
  }
  s[o + BV] = s[o + BV]! + clamp(finite(shape), -1, 1) * 0.05;
  bound(s, o);
}

/**
 * Reads the bubble's shape out of its state: the springs, scaled down when together they would
 * pass `MAX_SHAPE`. A bubble at rest reads exactly zero (decision 235: no idle shimmer, a bubble
 * nobody touches stands still). `seed` and `seconds` are kept in the signature for the callers.
 * Writes into `out`.
 */
export function readBubble(
  s: Float32Array,
  o: number,
  _seed: number,
  _seconds: number,
  out: Wobble,
): Wobble {
  out.ox = s[o + OX]!;
  out.oy = s[o + OY]!;
  out.ex = s[o + EX]!;
  out.ey = s[o + EY]!;
  out.breath = s[o + B]!;
  const total = Math.hypot(out.ex, out.ey) + Math.abs(out.breath);
  if (total > MAX_SHAPE) {
    const k = MAX_SHAPE / total;
    out.ex *= k;
    out.ey *= k;
    out.breath *= k;
  }
  const off = Math.hypot(out.ox, out.oy);
  if (off > MAX_OFFSET) {
    out.ox = (out.ox * MAX_OFFSET) / off;
    out.oy = (out.oy * MAX_OFFSET) / off;
  }
  return out;
}

/** The wall spring: stiffness and damping per 60 Hz frame (about 0.35 damped, so it overshoots a little). */
const WALL_K = 0.3;
const WALL_C = 0.38;
/** The squash never stretches the bubble past this share of its radius (the spring back). */
export const WALL_STRETCH = 0.1;

/**
 * The squash of a bubble against the arena wall (see `dent.ts`): a damped spring towards `target`
 * (0..0.18, the share of the radius pressed in). It gives in quickly, and on release it springs
 * back past rest (a negative value stretches the bubble along the wall's normal) and settles.
 */
export function easeWall(s: Float32Array, o: number, target: number, u: number): number {
  let x = s[o + WALL]!,
    v = s[o + WALLV]!;
  // Substeps of at most half a frame keep the spring stable on a long frame.
  const steps = Math.max(1, Math.ceil(u / 0.5)),
    dt = u / steps;
  for (let i = 0; i < steps; i++) {
    v += (WALL_K * (target - x) - WALL_C * v) * dt;
    x += v * dt;
  }
  if (Math.abs(x - target) < 1e-4 && Math.abs(v) < 1e-4) {
    x = target;
    v = 0;
  }
  x = Math.max(-WALL_STRETCH, Math.min(0.24, x));
  s[o + WALL] = x;
  s[o + WALLV] = v;
  return x;
}

/** All bubbles of one tank: states in a flat array, found by key (part index and place in the part). */
export class BubbleSprings {
  private state = new Float32Array(16 * SPRING_FLOATS);
  private readonly slots = new Map<number, number>();
  private used = 0;

  /** The offset of the bubble `key` in `data`; a new bubble starts at rest. */
  slot(key: number): number {
    let slot = this.slots.get(key);
    if (slot === undefined) {
      slot = this.used++;
      if ((slot + 1) * SPRING_FLOATS > this.state.length) {
        const grown = new Float32Array(this.state.length * 2);
        grown.set(this.state);
        this.state = grown;
      }
      this.slots.set(key, slot);
    }
    return slot * SPRING_FLOATS;
  }

  get data(): Float32Array {
    return this.state;
  }

  /** Pushes every bubble of part `part` (all bubbles when `part` is -1). */
  impulse(part: number, ix: number, iy: number, shape = 0) {
    for (const [key, slot] of this.slots)
      if (part < 0 || key >> 4 === part)
        impulseBubble(this.state, slot * SPRING_FLOATS, ix, iy, shape);
  }

  /** Forgets every bubble: they start at rest again. */
  reset() {
    this.slots.clear();
    this.used = 0;
    this.state.fill(0);
  }

  /** How many bubbles have a state. */
  get size(): number {
    return this.slots.size;
  }
}
