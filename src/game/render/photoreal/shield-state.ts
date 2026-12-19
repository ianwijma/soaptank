// The photoreal shield's hit reaction (docs/photoreal-test-spec.md, decision 232): what a shot that
// touches the shield circle leaves on it. Pure numbers, no Pixi and no DOM; `shield-layer.ts` draws
// them. Ages count render frames (one per drawn frame), never wall-clock time. Render only: nothing
// here reads or writes the rules; the `shield-hit` records are what the sim already emits.

import type { FxRecord } from '../../core/types';

/** The most hits kept per tank; a new hit past it drops the oldest. */
export const MAX_HITS = 8;
/** Frames the ripple takes to spread over the dome. */
export const RIPPLE_FRAMES = 26;
/** Frames the bright sheen at the hit point lasts. */
export const FLASH_FRAMES = 8;
/** The longest a droplet lives, in frames. */
export const DROPLET_MAX_FRAMES = 22;
/** A hit is forgotten at this age: the longest of its three parts. */
export const HIT_FRAMES = RIPPLE_FRAMES;
/** Droplets per hit: 3 to 5. */
export const DROPLET_MIN = 3;
export const DROPLET_MAX = 5;
/** Droplet speed drag per frame (like the pop's droplets). */
const DROPLET_DRAG = 0.94;

/** One hit on a shield. `angle` is where it is on the circle, from the centre, in radians (0 = right). */
export interface ShieldHit {
  angle: number;
  /** The circle's radius at the hit, in the tank's own units (to tell a tank's circles apart). */
  radius: number;
  /** Render frames since it was noted: 0 on the first draw. */
  age: number;
  seed: number;
}

/** A small seeded random stream: the same seed gives the same droplets. */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed * 4294967296) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where a hit is on the shield: the angle of the hit point seen from the centre, radians, 0 to the
 * right and growing clockwise on screen (y points down), like the field's own angles.
 */
export function hitAngle(point: { x: number; y: number }, centre: { x: number; y: number }) {
  return Math.atan2(point.y - centre.y, point.x - centre.x);
}

/** Where tanks are, for `ShieldHits.note`: the centre of the tank with this id, if it is there. */
export type CentreOf = (tankId: number) => { x: number; y: number } | undefined;

/** The hits of all shields, by tank id. */
export class ShieldHits {
  private readonly byTank = new Map<number, ShieldHit[]>();
  private serial = 0;

  /** Notes every `shield-hit` record of one drain; the other kinds are not for the shield. */
  note(records: readonly FxRecord[], centreOf: CentreOf): number {
    let noted = 0;
    for (const rec of records) {
      if (rec.kind !== 'shield-hit') continue;
      const centre = centreOf(rec.tankId);
      // Without the tank the hit is read from the shot: it came in along `angle`, so it is on the
      // side the shot came from.
      const angle = centre ? hitAngle(rec, centre) : rec.angle * (Math.PI / 180) + Math.PI;
      this.add(rec.tankId, angle, rec.size);
      noted++;
    }
    return noted;
  }

  add(tankId: number, angle: number, radius: number) {
    let hits = this.byTank.get(tankId);
    if (!hits) this.byTank.set(tankId, (hits = []));
    hits.push({ angle, radius, age: 0, seed: (++this.serial * 0.6180339887) % 1 });
    // The oldest go first.
    while (hits.length > MAX_HITS) hits.shift();
  }

  /** The hits of one tank, oldest first (empty when there are none). */
  of(tankId: number): readonly ShieldHit[] {
    return this.byTank.get(tankId) ?? NONE;
  }

  /** How many hits are kept in all. */
  get count() {
    let n = 0;
    for (const hits of this.byTank.values()) n += hits.length;
    return n;
  }

  /** One drawn frame has passed: every hit is a frame older and the finished ones go. */
  tick() {
    for (const [id, hits] of this.byTank) {
      for (const hit of hits) hit.age++;
      const alive = hits.filter((hit) => hit.age < HIT_FRAMES);
      if (alive.length === 0) this.byTank.delete(id);
      else if (alive.length !== hits.length) this.byTank.set(id, alive);
    }
  }

  clear() {
    this.byTank.clear();
  }
}

const NONE: readonly ShieldHit[] = [];

/** Of one tank's circles (radii in the tank's own units), the index of the one a hit is on. */
export function circleOfHit(hit: Pick<ShieldHit, 'radius'>, radii: readonly number[]): number {
  let best = -1,
    gap = Infinity;
  for (let i = 0; i < radii.length; i++) {
    const g = Math.abs(radii[i]! - hit.radius);
    if (g < gap) {
      gap = g;
      best = i;
    }
  }
  return best;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * The ripple ring's radius over the dome, in px, at `age` frames: it starts at the hit point and
 * spreads fast, then slows, to 1.5 times the dome's radius `r`.
 */
export function rippleRadius(r: number, age: number): number {
  const t = clamp01(age / RIPPLE_FRAMES);
  return 1.5 * r * (1 - (1 - t) * (1 - t));
}

/** The ripple's brightness, 0 to 1: bright at first, gone at the end. */
export function rippleAlpha(age: number): number {
  const t = clamp01(age / RIPPLE_FRAMES);
  return Math.pow(1 - t, 1.5);
}

/**
 * The part of the ripple circle (centre on the rim at the hit point, radius `rho`) that lies inside
 * a dome of radius `r`: it is the arc of angles within `half` of the direction from the hit point
 * toward the dome's centre. 0 once the ring is wider than the dome.
 */
export function rippleHalfArc(r: number, rho: number): number {
  if (r <= 0 || rho >= 2 * r) return 0;
  return Math.acos(Math.max(-1, Math.min(1, rho / (2 * r))));
}

/** How far along the rim (radians either side of the hit) the ripple has got at `age`. */
export function rimSpread(age: number): number {
  return Math.min(Math.PI, 2.4 * clamp01(age / RIPPLE_FRAMES));
}

/** The sheen at the hit point, 0 to 1: it flashes and is gone after `FLASH_FRAMES`. */
export function flashAlpha(age: number): number {
  if (age >= FLASH_FRAMES) return 0;
  return Math.pow(1 - age / FLASH_FRAMES, 1.4);
}

/** How many droplets a hit throws: 3 to 5, by its seed. */
export function dropletCount(seed: number): number {
  const span = DROPLET_MAX - DROPLET_MIN + 1;
  return DROPLET_MIN + Math.min(span - 1, Math.floor(seed * span));
}

/** One droplet of a hit at `age`: its distance from the hit point along `dir`, size and brightness. */
export interface Droplet {
  dir: number;
  distance: number;
  radius: number;
  alpha: number;
}

/**
 * The droplets of a hit flying outward from the point on the rim (outward is the hit's angle, with
 * a spread), 1 to 2 px in size at 1x scale, gone by `DROPLET_MAX_FRAMES`. Written into `out`
 * (reused), which is returned; a droplet that is over is left out.
 */
export function droplets(hit: ShieldHit, out: Droplet[] = []): Droplet[] {
  out.length = 0;
  const next = rng(hit.seed),
    n = dropletCount(hit.seed);
  for (let i = 0; i < n; i++) {
    const dir = hit.angle + (next() - 0.5) * 1.3,
      speed = 1.8 + next() * 1.8,
      life = DROPLET_MAX_FRAMES - 8 + next() * 8,
      radius = 1 + next();
    if (hit.age >= life) continue;
    out.push({
      dir,
      // The distance of a body that starts at `speed` and loses 6 % of it every frame.
      distance: (speed * (1 - Math.pow(DROPLET_DRAG, hit.age))) / (1 - DROPLET_DRAG),
      radius,
      alpha: 1 - hit.age / life,
    });
  }
  return out;
}
