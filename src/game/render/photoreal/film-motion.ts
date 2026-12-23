// The motion of the film bubbles (docs/photoreal-test-spec.md, package 5), shared by both routes:
// per tank the wobble springs (`wobble.ts`), the dents of hits and of the arena wall (`dent.ts`).
// Each frame `shape` takes a tank's circle list and gives back the circles with the wobble in them
// (centre offset and breathing radius, in the tank's own frame) and, per circle, the numbers the
// film shader needs for the rest: the oval and the dent. Render only: it reads what the renderer
// already hands over (the tank's matrix and velocity, hits, the arena circle), the render clock
// for time, and writes nothing to the rules.
//
// What each setting turns off (spec section 3), from `motionRules`:
//   Efficiency Mode  no wobble, no ripple animation (the dent stays);
//   reduced motion   no wobble, no dent, no ripple.

import {
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type FilmTank,
  type GunRings,
} from '../tank-film-hook';
import { renderTimeMs } from '../render-clock';
import { bubbleSeed } from './film-data';
import { PopSystem, popModeOf, type Popped } from './pop';
import { TankDents, wallTarget } from './dent';
import { wallPress } from './press';
import {
  BubbleSprings,
  FRAME_MS,
  MAX_FRAME_UNITS,
  type Drive,
  easeWall,
  newWobble,
  readBubble,
  stepBubble,
} from './wobble';

/** Per circle, what the shader gets besides centre and radius: oval x, oval y, dent angle, dent param. */
export const SHAPE_FLOATS = 4;

/** Which kinds of motion are on. */
export interface MotionRules {
  wobble: boolean;
  dent: boolean;
  ripple: boolean;
}

/** The effect of Efficiency Mode and of reduced motion on the film's motion. */
export function motionRules(efficient: boolean, reduced: boolean): MotionRules {
  return { wobble: !efficient && !reduced, dent: !reduced, ripple: !efficient && !reduced };
}

/** An arena wall in the film layer: its centre and radius in layer units. */
export interface Arena {
  x: number;
  y: number;
  r: number;
}

/** What `shape` gives back. `shapes` is null when no circle has an oval or a dent. */
export interface Shaped {
  circles: Float64Array;
  shapes: Float32Array | null;
}

class TankMotion {
  readonly springs = new BubbleSprings();
  readonly dents = new TankDents();
  seen = 0;
  lastNow = NaN;
  vx = NaN;
  vy = NaN;
  rotation = NaN;
}

const TAU = Math.PI * 2;

export class FilmMotion {
  rules: MotionRules = motionRules(false, false);
  private readonly tanks = new Map<number, TankMotion>();
  private arenas: Arena[] = [];
  private arenaCount = 0;
  private arenaIndex = 0;
  private frame = 0;
  private moved = new Float64Array(16 * FILM_STRIDE);
  private shapes = new Float32Array(16 * SHAPE_FLOATS);
  private readonly wobble = newWobble();
  private readonly angle = { angle: 0 };
  private readonly drive: Drive = { ax: 0, ay: 0, turn: 0 };
  /** The popping of bubbles and what a pop throws (package 6). */
  readonly pops = new PopSystem();

  setRules(rules: MotionRules) {
    if (!rules.wobble && this.rules.wobble)
      for (const tm of this.tanks.values()) tm.springs.reset();
    if (!rules.dent && this.rules.dent) for (const tm of this.tanks.values()) tm.dents.clear();
    this.rules = rules;
  }

  /**
   * Popping (package 6, `pop.ts`): the tank's list of this draw with the bubbles that pop, regrow or
   * are popped by the player's life taken in. Call before the neighbours and `shape`; the first
   * `shown` circles of the result are what the gun layers get. Pushes the neighbours of a pop.
   */
  popTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    now: number,
    rings?: GunRings,
  ): Popped {
    const tm = this.tankOf(tank.uid),
      hit = this.angle,
      mode = popModeOf(this.rules.wobble, this.rules.dent),
      popped = this.pops.apply(
        tank,
        matrix,
        circles,
        count,
        now,
        mode,
        (part) => (tm.dents.depthOf(part, now, hit) > 0 ? hit.angle : NaN),
        rings,
      );
    for (let k = 0; k < this.pops.pushCount; k++) {
      const p = this.pops.pushes[k]!;
      this.impulse(p.uid, p.part, p.dx, p.dy, p.swell);
    }
    return popped;
  }

  private transit = false;

  /** True while the rules' transit between two fields runs: the wall squash is released. */
  setTransit(on: boolean) {
    this.transit = on;
  }

  /** The arena walls of this frame, in layer units (the tank's wall dent reads them). */
  setArenas(list: readonly Arena[]) {
    this.arenaCount = list.length;
    for (let i = 0; i < list.length; i++) {
      const a = (this.arenas[i] ??= { x: 0, y: 0, r: 0 });
      a.x = list[i]!.x;
      a.y = list[i]!.y;
      a.r = list[i]!.r;
    }
  }

  /** Once per draw, before the tanks: forgets tanks that were not drawn for a while. */
  beginFrame() {
    this.frame++;
    this.pops.beginFrame(renderTimeMs());
    wallPress.reset();
    if (this.frame % 240 === 0)
      for (const [uid, tm] of this.tanks) if (tm.seen < this.frame - 240) this.tanks.delete(uid);
  }

  /**
   * Forgets what is kept for the tank `uid` (springs, dents, pop state): its parts were added,
   * removed or moved by hand, and the new build must not inherit the old one's motion or pops.
   */
  forget(uid: number) {
    this.tanks.delete(uid);
    this.pops.forget(uid);
  }

  private tankOf(uid: number): TankMotion {
    let tm = this.tanks.get(uid);
    if (!tm) this.tanks.set(uid, (tm = new TankMotion()));
    return tm;
  }

  /** A shot struck part `part` of the tank; `angle` is the way it travelled in the tank's frame. */
  noteHit(tank: FilmTank, part: number, angle: number, now: number) {
    if (!this.rules.dent && !this.rules.wobble) return;
    const tm = this.tankOf(tank.uid);
    if (this.rules.dent) tm.dents.note(part, angle, now);
    if (this.rules.wobble) tm.springs.impulse(part, Math.cos(angle), Math.sin(angle), 0.3);
  }

  /** A push on the bubbles of a part (-1: all) in the tank's frame; see `TankFilmHook.impulse`. */
  impulse(uid: number, part: number, dx: number, dy: number, swell = 0) {
    if (!this.rules.wobble) return;
    this.tankOf(uid).springs.impulse(part, dx, dy, swell);
  }

  /** How many tanks have a motion state (for tests and the readout). */
  get tankCount(): number {
    return this.tanks.size;
  }

  /** The arena whose wall the point is inside of, deepest first; null when it is in none. */
  private arenaAt(x: number, y: number): Arena | null {
    let best: Arena | null = null,
      bestRatio = 1.15;
    for (let i = 0; i < this.arenaCount; i++) {
      const a = this.arenas[i]!,
        ratio = Math.hypot(x - a.x, y - a.y) / a.r;
      if (ratio < bestRatio) {
        best = a;
        bestRatio = ratio;
        this.arenaIndex = i;
      }
    }
    return best;
  }

  /**
   * The tank's bubbles of this frame. `circles` is the view's list (`FILM_STRIDE` numbers each);
   * the result holds the same circles moved by the wobble (the input is not changed) and the
   * per-circle shape numbers, or `circles` itself and no shapes when nothing is on.
   */
  shape(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    now: number,
  ): Shaped {
    const { wobble, dent } = this.rules;
    if (!wobble && !dent) return { circles, shapes: null };
    const tm = this.tankOf(tank.uid);
    tm.seen = this.frame;
    const rotation = Math.atan2(matrix.b, matrix.a),
      scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)),
      cos = Math.cos(rotation),
      sin = Math.sin(rotation);
    // The frame's length in 60 Hz frames: clamped, so a hitch does not make a spring jump.
    const u = Number.isNaN(tm.lastNow)
      ? 0
      : Math.min(Math.max((now - tm.lastNow) / FRAME_MS, 0), MAX_FRAME_UNITS);
    // The tank's acceleration (change of its velocity, in the tank's frame) and its turn.
    let ax = 0,
      ay = 0,
      turn = 0;
    if (u > 0) {
      const v = tank.velocity;
      if (v && !Number.isNaN(tm.vx)) {
        const dx = v.x - tm.vx,
          dy = v.y - tm.vy;
        ax = dx * cos + dy * sin;
        ay = -dx * sin + dy * cos;
      }
      if (!Number.isNaN(tm.rotation)) {
        let d = rotation - tm.rotation;
        d -= TAU * Math.round(d / TAU);
        turn = d / u;
      }
    }
    if (u > 0 || Number.isNaN(tm.lastNow)) {
      tm.lastNow = now;
      tm.vx = tank.velocity?.x ?? NaN;
      tm.vy = tank.velocity?.y ?? NaN;
      tm.rotation = rotation;
    }
    const drive = this.drive;
    drive.ax = ax;
    drive.ay = ay;
    drive.turn = turn;

    const total = count * FILM_STRIDE;
    if (total > this.moved.length)
      this.moved = new Float64Array(Math.max(total, this.moved.length * 2));
    if (count * SHAPE_FLOATS > this.shapes.length)
      this.shapes = new Float32Array(Math.max(count * SHAPE_FLOATS, this.shapes.length * 2));
    const moved = this.moved,
      shapes = this.shapes,
      seconds = now / 1000,
      arena = dent ? this.arenaAt(matrix.tx, matrix.ty) : null,
      w = this.wobble,
      hit = this.angle;
    for (let k = 0; k < total; k++) moved[k] = circles[k]!;
    let any = false,
      lastPart = -1,
      ordinal = 0;
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        part = circles[o + FILM_PART]!;
      ordinal = part === lastPart ? ordinal + 1 : 0;
      lastPart = part;
      const o4 = i * SHAPE_FLOATS,
        slot = tm.springs.slot(part * 16 + Math.min(ordinal, 15)),
        state = tm.springs.data,
        r = circles[o + FILM_R]!;
      let ex = 0,
        ey = 0;
      if (wobble) {
        const seed = bubbleSeed(tank.uid, part * 16 + Math.min(ordinal, 15));
        if (u > 0) stepBubble(state, slot, r, seed, u, drive);
        readBubble(state, slot, seed, seconds, w);
        moved[o + FILM_X] = circles[o + FILM_X]! + w.ox;
        moved[o + FILM_Y] = circles[o + FILM_Y]! + w.oy;
        moved[o + FILM_R] = r * (1 + w.breath);
        ex = w.ex;
        ey = w.ey;
      }
      let param = 0,
        angle = 0;
      if (dent) {
        // A hit's dent, in the layer's frame.
        const depth = tm.dents.depthOf(part, now, hit);
        if (depth > 0) {
          param = depth;
          angle = hit.angle + rotation;
        }
        // The arena wall: the bubble is squashed against it (shorter along the wall's normal, wider
        // along the wall, the same area), by a spring that gives in fast and springs back on release.
        let target = 0,
          cx = 0,
          cy = 0;
        if (arena) {
          const x = moved[o + FILM_X]!,
            y = moved[o + FILM_Y]!;
          cx = matrix.a * x + matrix.c * y + matrix.tx;
          cy = matrix.b * x + matrix.d * y + matrix.ty;
          // During the rules' transit the tank keeps "touching" the wall: the press is let go, the
          // spring eases the squash out (the wall press still reports the value it had at the start).
          target = this.transit
            ? 0
            : wallTarget(
                arena.r - Math.hypot(cx - arena.x, cy - arena.y),
                moved[o + FILM_R]! * scale,
              );
        }
        const wall = easeWall(state, slot, target, u);
        if (arena && wall !== 0) {
          const normal = Math.atan2(cy - arena.y, cx - arena.x);
          ex -= wall * Math.cos(2 * normal);
          ey -= wall * Math.sin(2 * normal);
          wallPress.add(
            this.arenaIndex,
            normal,
            moved[o + FILM_R]! * scale,
            wall,
            tank.side === 'player',
          );
        }
      }
      shapes[o4] = ex;
      shapes[o4 + 1] = ey;
      shapes[o4 + 2] = angle;
      shapes[o4 + 3] = param;
      if (ex !== 0 || ey !== 0 || param !== 0) any = true;
    }
    return { circles: moved, shapes: any ? shapes : null };
  }
}
