// Ripples on the arena film where shots die at the wall (docs/photoreal-test-spec.md, package 5).
// There is no new FX kind: the renderer watches the shots it already draws, and a shot that is gone
// (or dead) at the end of a frame and was last seen within `WALL_NEAR` of the wall at `415 s` makes a
// short ring wave on the arena film at that angle. The film draws up to `MAX_RIPPLES` at once from
// one small uniform array. Render only; pure numbers, no Pixi, no simulation import.

import { BULLET_RADIUS } from '../../core/constants';

/** The most ripples one arena film draws at once (a vec4 each in a uniform array). */
export const MAX_RIPPLES = 8;
/** How long one ripple lives, in render milliseconds. */
export const RIPPLE_MS = 900;
/** A shot that ends this close to the wall (field pixels at field scale 1) makes a ripple. */
export const WALL_NEAR = 12;

/** The part of a projectile the watch reads (the renderer's own, already exposed to render). */
export interface ShotLike {
  uid: number;
  x: number;
  y: number;
  dead: boolean;
  kind: string;
  speed: number;
  endCause?: string;
}

/** Shots that do not fly to the wall: no ripple for them. */
const STATIONARY = new Set([
  'beam',
  'healBeam',
  'turret',
  'mine',
  'seekerMine',
  'orbital',
  'builder',
]);

/** The ripples of one arena, at most `MAX_RIPPLES`; a new one takes the oldest place when full. */
export class RippleSet {
  private readonly angle = new Float32Array(MAX_RIPPLES);
  private readonly t0 = new Float64Array(MAX_RIPPLES).fill(-1e12);
  private readonly amp = new Float32Array(MAX_RIPPLES);

  add(angle: number, now: number, amp = 1) {
    let at = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      if (now - this.t0[i]! >= RIPPLE_MS) {
        at = i;
        break;
      }
      if (this.t0[i]! < this.t0[at]!) at = i;
    }
    this.angle[at] = angle;
    this.t0[at] = now;
    this.amp[at] = amp;
  }

  /** How many ripples run at `now`. */
  active(now: number): number {
    let n = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) if (now - this.t0[i]! < RIPPLE_MS) n++;
    return n;
  }

  /**
   * Writes the running ripples into `out` as (angle, age 0..1, amplitude, 0) vec4s, first the
   * running ones. Returns how many; the rest of `out` is left alone.
   */
  fill(now: number, out: Float32Array): number {
    let n = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const age = now - this.t0[i]!;
      if (!(age >= 0) || age >= RIPPLE_MS) continue;
      out[n * 4] = this.angle[i]!;
      out[n * 4 + 1] = age / RIPPLE_MS;
      out[n * 4 + 2] = this.amp[i]!;
      out[n * 4 + 3] = 0;
      n++;
    }
    return n;
  }

  clear() {
    this.t0.fill(-1e12);
  }
}

interface Seen {
  x: number;
  y: number;
  speed: number;
  stamp: number;
}

/**
 * Watches one field's shots frame by frame. A shot counts as ended when it is flagged dead or is no
 * longer in the list; if it ended near the wall `emit` gets the angle (field coordinates).
 */
export class ShotWatch {
  private readonly seen = new Map<number, Seen>();
  private readonly free: Seen[] = [];
  private stamp = 0;

  update(shots: ArrayLike<ShotLike>, fieldScale: number, emit: (angle: number) => void) {
    const stamp = ++this.stamp,
      edge = (BULLET_RADIUS - WALL_NEAR) * fieldScale;
    for (let i = 0; i < shots.length; i++) {
      const b = shots[i]!;
      if (STATIONARY.has(b.kind)) continue;
      let entry = this.seen.get(b.uid);
      if (b.dead) {
        // Dead this frame: it ended where the last frame left it (or here when it is new).
        if (entry) {
          this.seen.delete(b.uid);
          this.finish(entry, b.endCause, edge, emit);
          this.free.push(entry);
        } else this.finish({ x: b.x, y: b.y, speed: b.speed, stamp }, b.endCause, edge, emit);
        continue;
      }
      if (!entry) {
        entry = this.free.pop() ?? { x: 0, y: 0, speed: 0, stamp: 0 };
        this.seen.set(b.uid, entry);
      }
      entry.x = b.x;
      entry.y = b.y;
      entry.speed = b.speed;
      entry.stamp = stamp;
    }
    // Shots that were there last frame and are gone now.
    for (const [uid, entry] of this.seen)
      if (entry.stamp !== stamp) {
        this.seen.delete(uid);
        this.finish(entry, undefined, edge, emit);
        this.free.push(entry);
      }
  }

  private finish(at: Seen, cause: string | undefined, edge: number, emit: (angle: number) => void) {
    if (cause === 'hit' || cause === 'neutralised') return;
    // Last seen within WALL_NEAR of the wall, or one step short of it (a fast shot leaves in a step).
    if (Math.hypot(at.x, at.y) + at.speed >= edge) emit(Math.atan2(at.y, at.x));
  }

  clear() {
    for (const entry of this.seen.values()) this.free.push(entry);
    this.seen.clear();
  }
}
