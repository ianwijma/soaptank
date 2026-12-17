// Dents of the film bubbles (docs/photoreal-test-spec.md, package 5): a bubble struck by a shot is
// pushed in on the side the shot came from, and a bubble that reaches the arena wall is flattened
// against it for as long as it touches. The edge of the dented bubble is
//   R(theta) = R * (1 - depth * bump(theta - hit))      (a hit)
//   R(theta) = R * min(1, k / cos(theta - wall))         (the wall: a straight cut at k R)
// and the film shader evaluates it for the bubble and for every neighbour in the same way, so the
// shared wall between two bubbles follows the dented shape.
//
// A hit's depth eases in over `DENT_IN_MS` and out over `DENT_OUT_MS` (render time, not simulation
// time), with a smooth step, so the dent stays near its deepest for the first part of the way out
// and is easy to see at 60 fps. Pure numbers, no Pixi and no DOM.

import { smoothstep } from '../fx/hit-sequence';

/** The deepest dent, as a share of the bubble's radius. */
export const DENT_MAX = 0.18;
/** Ease in and ease out of a hit's dent, in render milliseconds. */
export const DENT_IN_MS = 60;
export const DENT_OUT_MS = 400;
/** The dent stays at its deepest this long, so it reads over a few frames. */
export const DENT_HOLD_MS = 60;
export const DENT_MS = DENT_IN_MS + DENT_HOLD_MS + DENT_OUT_MS;
/** A bubble's wall contact starts this share of a radius before it touches. */
export const WALL_REACH = 0.05;
/** How many dents one tank keeps at once (a part struck again starts over). */
export const DENT_SLOTS = 6;

/** A hit's dent as a share (0..1) of `DENT_MAX`, `ageMs` after the hit. */
export function dentAt(ageMs: number): number {
  if (!(ageMs >= 0) || ageMs >= DENT_MS) return 0;
  if (ageMs < DENT_IN_MS) return smoothstep(ageMs / DENT_IN_MS);
  if (ageMs < DENT_IN_MS + DENT_HOLD_MS) return 1;
  return 1 - smoothstep((ageMs - DENT_IN_MS - DENT_HOLD_MS) / DENT_OUT_MS);
}

/** How far a bubble of radius `r` reaches into the wall: the cut depth target (0..DENT_MAX). */
export function wallTarget(centreToWall: number, r: number): number {
  if (!(r > 0)) return 0;
  const t = 1 + WALL_REACH - centreToWall / r;
  return t <= 0 ? 0 : Math.min(DENT_MAX, t);
}

/**
 * The dents of one tank, by part. `angle` is the way the shot travelled in the tank's own frame
 * (radians): the dent is on the side it came from, so `angle + pi` from the centre.
 */
export class TankDents {
  private readonly part = new Int32Array(DENT_SLOTS).fill(-1);
  private readonly t0 = new Float64Array(DENT_SLOTS);
  private readonly angle = new Float64Array(DENT_SLOTS);

  note(part: number, angle: number, now: number) {
    let slot = -1,
      oldest = 0;
    for (let s = 0; s < DENT_SLOTS; s++) {
      if (this.part[s] === part) {
        slot = s;
        break;
      }
      if (this.part[s]! < 0) {
        if (slot < 0) slot = s;
      } else if (this.t0[s]! < this.t0[oldest]!) oldest = s;
    }
    if (slot < 0) slot = oldest;
    this.part[slot] = part;
    this.t0[slot] = now;
    this.angle[slot] = angle + Math.PI;
  }

  /** True while some part may still have a dent (a slot is cleared when its dent is read as over). */
  get any(): boolean {
    for (let s = 0; s < DENT_SLOTS; s++) if (this.part[s]! >= 0) return true;
    return false;
  }

  /**
   * The dent of part `part` now: its depth (0..DENT_MAX) and the angle of its centre in the tank's
   * frame. Depth 0 when the part has none. `into` receives the angle.
   */
  depthOf(part: number, now: number, into: { angle: number }): number {
    for (let s = 0; s < DENT_SLOTS; s++) {
      if (this.part[s] !== part) continue;
      const age = now - this.t0[s]!;
      if (age >= DENT_MS) {
        this.part[s] = -1;
        return 0;
      }
      into.angle = this.angle[s]!;
      return DENT_MAX * dentAt(age);
    }
    return 0;
  }

  clear() {
    this.part.fill(-1);
  }
}

/**
 * The edge of a bubble in the direction (`ux`, `uy` a unit vector) seen from its centre: the same
 * numbers as the shader's `edgeR` (`film-shader-source.ts`), kept here so a test can check the
 * shape and the ownership without a GPU. `sh` is the shape texel: oval x, oval y, dent angle, dent
 * param (see `film-data.ts`).
 */
export function edgeRadius(
  radius: number,
  ux: number,
  uy: number,
  ovalX: number,
  ovalY: number,
  dentAngle: number,
  dentParam: number,
): number {
  let r = radius * (1 + ovalX * (ux * ux - uy * uy) + ovalY * 2 * ux * uy);
  if (dentParam !== 0) {
    const c = ux * Math.cos(dentAngle) + uy * Math.sin(dentAngle);
    if (dentParam > 0) r *= 1 - dentParam * smoothstep((c - 0.25) / (0.95 - 0.25));
    else r *= Math.min(1, -dentParam / Math.max(c, -dentParam));
  }
  return r;
}

/**
 * The 2x2 map that deforms a baked sprite like the shader deforms the bubble (route A): the oval
 * and the dent as stretches along their axes. `ovalX, ovalY` is the oval vector, `dentAngle` the
 * dent's direction in the layer, `dentParam` as in the film data (positive a hit dent's depth,
 * negative the wall cut's k). Writes the matrix into `out` (a b / c d with a = d00, b = d10 ...).
 */
export function spriteLinear(
  ovalX: number,
  ovalY: number,
  dentAngle: number,
  dentParam: number,
  out: { a: number; b: number; c: number; d: number },
) {
  // Oval: with the vector (x, y) = m (cos 2 phi, sin 2 phi) the map is [[1 + x, y], [y, 1 - x]].
  const ox = ovalX,
    oy = ovalY;
  if (dentParam === 0) {
    out.a = 1 + ox;
    out.b = oy;
    out.c = oy;
    out.d = 1 - ox;
    return out;
  }
  // Dent: pressed in along the dent axis, a little wider across it (a symmetric map K).
  const depth = dentParam > 0 ? dentParam : 1 + dentParam,
    along = 1 - depth,
    across = 1 + depth * 0.4,
    c = Math.cos(dentAngle),
    s = Math.sin(dentAngle),
    k00 = across + (along - across) * c * c,
    k01 = (along - across) * c * s,
    k11 = across + (along - across) * s * s,
    // M = K O: a = M00, c = M01, b = M10, d = M11.
    o00 = 1 + ox,
    o01 = oy,
    o11 = 1 - ox;
  out.a = k00 * o00 + k01 * o01;
  out.c = k00 * o01 + k01 * o11;
  out.b = k01 * o00 + k11 * o01;
  out.d = k01 * o01 + k11 * o11;
  return out;
}
