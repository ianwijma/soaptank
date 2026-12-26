// The Massive Cannon's charge (decisions 298 and 302, "Boiling muzzle"): the barrel's three rings
// heat up one after the other and the water at the muzzle boils. This file turns a charging tank
// into a list of small soft shapes; `cannon-charge-layer.ts` draws them all in one instanced call.
// Drawing only: it reads the record of the pending shot (`simulation/shot-charges.ts`), which moves
// only on steps that can fire it and is marked by the shot itself. So a paused game or an open menu
// stands still and the burst comes with the shot. Nothing is kept here from one draw to the next.

import type { ShotCharge } from '../../core/types';
import { SHOT_RELEASE_STEPS } from '../../simulation/shot-charges';
import type { FilmMatrix, FilmTank } from '../tank-film-hook';
import { forEachCollar, type CollarPlace } from './collars';
import { tintOf } from './film-data';

export const CANNON_TYPE = 3008;
/**
 * How far ahead of the gun's own bubble the muzzle's boil sits, in the part's units: the shot
 * starts 34 ahead of the part's centre, and the bubble that holds the gun sits 11.6 behind it.
 */
export const BOIL_AHEAD = 45.6;
/** That bubble sits this far to the right of the barrel's line. */
export const BOIL_ASIDE = 0.5;
/** The most cannons charging in view that are drawn at once. */
export const MAX_CHARGES = 48;
const BUBBLES = 30;
/** Rings, two glows, the bubbles and the two halves of the core. */
export const MAX_SHAPES_PER_CHARGE = 3 + 2 + BUBBLES + 2;
export const MAX_SHAPES = MAX_CHARGES * MAX_SHAPES_PER_CHARGE;
/**
 * Three texels per shape:
 *   0: the boil's centre x, y (layer px), one unit along the barrel x, y (layer px)
 *   1: the shape's centre x, y and half size x, y (part units, x along the barrel)
 *   2: kind, strength, value (glow: its colour; ring: how white; bubble: radius), side
 */
export const SHAPE_FLOATS = 12;
export const KIND_GLOW = 0;
export const KIND_RING = 1;
export const KIND_BUBBLE = 2;
export const COLOUR_DEEP = 0;
export const COLOUR_PALE = 1;
export const COLOUR_WHITE = 2;

/** Whether there is anything to draw for this record. */
const shows = (record: ShotCharge | undefined): record is ShotCharge =>
  !!record && (record.shot >= 0 ? record.shot < SHOT_RELEASE_STEPS : record.frame > 0);

/** Where a charge is, from the record on its gun; null when there is nothing to draw. */
export function chargeAt(record: ShotCharge | undefined) {
  if (!shows(record)) return null;
  const { frame, total, steps, shot } = record;
  return {
    /** The clock of the boil's movement. */
    time: shot < 0 ? steps : steps + shot,
    // Full on the last step before the shot.
    charge: shot < 0 ? Math.min(1, frame / (total - 1)) : 1,
    /** 0..1 once the shot has left, -1 before. */
    release: shot < 0 ? -1 : (shot + 1) / (SHOT_RELEASE_STEPS + 1),
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (from: number, to: number, v: number) => {
  const x = clamp01((v - from) / (to - from));
  return x * x * (3 - 2 * x);
};
/**
 * The bubbles' fixed scatter, 0..1: bubble `i` sits by number `i` and is sized by number `i + 9`.
 * These are the numbers of the picture the design was chosen from, so they are written out.
 */
const SCATTER = [
  0.0723, 0.5957, 0.8242, 0.5, 0.0195, 0.1836, 0.4961, 0.4297, 0.0391, 0.3047, 0.1865, 0.0974,
  0.7383, 0.8926, 0.7441, 0.4219, 0.8984, 0.5547, 0.2656, 0.7969, 0.2695, 0.9141, 0.9785, 0.1797,
  0.0801, 0.8145, 0.0117, 0.2832, 0.0781, 0.625, 0.8125, 0.6406, 0.1328, 0.6328, 0.2266, 0.7539,
  0.4365, 0.2971, 0.5435,
];

export interface ChargeMotion {
  /** The boil moves (off with reduced motion and in Efficiency Mode). */
  boil: boolean;
  /** The bubbles are blown apart by the shot (off with reduced motion). */
  burst: boolean;
}

export class ChargeBatch {
  readonly data = new Float32Array(MAX_SHAPES * SHAPE_FLOATS);
  /** Shapes packed in this draw. */
  count = 0;
  private charges = 0;
  /** The visible area in layer px: x0, y0, x1, y1. */
  private readonly view = [-Infinity, -Infinity, Infinity, Infinity];
  private readonly head = [0, 0, 0, 0];
  private side = 0;
  private strength = 1;

  setView(rootX: number, rootY: number, width: number, height: number) {
    this.view[0] = -rootX;
    this.view[1] = -rootY;
    this.view[2] = width - rootX;
    this.view[3] = height - rootY;
  }

  begin() {
    this.count = 0;
    this.charges = 0;
  }

  /** `circles`, `count` and `base` are what the gun layer gets (`GunLive.addTank`). */
  addTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    base: Float64Array,
    motion: ChargeMotion,
  ) {
    if (tank.dead || !charging(tank)) return;
    forEachCollar(
      matrix,
      circles,
      count,
      (place) => this.addGun(tank, matrix, place, motion),
      base,
    );
  }

  private addGun(tank: FilmTank, matrix: FilmMatrix, place: CollarPlace, motion: ChargeMotion) {
    if (place.type !== CANNON_TYPE || this.charges >= MAX_CHARGES) return;
    const part = tank.design!.parts[place.part],
      guns = tank.guns!;
    let at = null;
    for (let i = 0; i < guns.length && !at; i++) {
      const gun = guns[i]!;
      if (gun.part.key === part?.key) at = chargeAt(gun.charge);
    }
    // A phased-out part has no alpha left: the charge goes with it.
    const alpha = clamp01(place.alpha);
    if (!at || alpha <= 0) return;
    const unit =
        Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) * (part!.scale || 1),
      cos = Math.cos(place.heading),
      sin = Math.sin(place.heading),
      x = place.x + (cos * BOIL_AHEAD + sin * BOIL_ASIDE) * unit,
      y = place.y + (sin * BOIL_AHEAD - cos * BOIL_ASIDE) * unit,
      reach = 100 * unit,
      [x0, y0, x1, y1] = this.view;
    if (x < x0! - reach || x > x1! + reach || y < y0! - reach || y > y1! + reach) return;
    this.charges++;
    this.head[0] = x;
    this.head[1] = y;
    this.head[2] = cos * unit;
    this.head[3] = sin * unit;
    this.side = tintOf(tank) === 1 ? 1 : 0;
    this.strength = alpha;
    this.boil(at.time, at.charge, at.release, motion);
  }

  private boil(time: number, charge: number, release: number, motion: ChargeMotion) {
    const before = release < 0,
      fade = before ? 1 : 1 - release,
      heat = before ? 0.14 + 0.86 * charge : 1,
      cool = before ? 1 : fade * fade,
      // The boil's own time: the steps of the charge, so it stands still with the game.
      t = motion.boil ? time : 0,
      spread = before || !motion.burst ? 0 : 1 - (1 - release) * (1 - release);
    // Three hot rings on the barrel, from the back to the front.
    for (let i = 0; i < 3; i++) {
      const on = smooth(i * 0.26, i * 0.26 + 0.2, heat) * cool;
      this.push(-34 + i * 11, 0, 18, 27 - i, KIND_RING, on, heat * 0.6);
    }
    // A glow along the whole barrel, and one behind the foam.
    this.glow(-22, 24, 17, heat * heat * 0.38 * cool, COLOUR_DEEP);
    const reach = 8 + 25 * charge;
    this.glow(0, reach * 0.775, reach * 0.775, heat * 0.45 * fade, COLOUR_DEEP);
    // Bubbles born at the muzzle, swelling into a foam ball.
    for (let i = 0; i < BUBBLES; i++) {
      const grow = clamp01((heat - (i / BUBBLES) * 0.85) * 3.5);
      if (grow <= 0) continue;
      const angle = i * 2.39996 + 0.35 * Math.sin(t * 0.22 + i),
        far = Math.sqrt(SCATTER[i]!) * reach * (0.85 + 0.15 * Math.sin(t * 0.5 + i * 3));
      let x = Math.cos(angle) * far,
        y = Math.sin(angle) * far,
        size = (2.6 + 5.2 * SCATTER[i + 9]! * (0.4 + 0.6 * charge)) * grow;
      if (!before) {
        // Blown apart: a lane opens for the slug.
        x = x * (1 + spread * 0.7) + spread * 8;
        y = y * (1 + spread * 0.7) + Math.sign(y + 1e-3) * spread * 14;
        size *= 0.5 + 0.5 * fade;
      }
      this.push(x, y, size + 3, size + 3, KIND_BUBBLE, Math.sqrt(fade), size);
    }
    // The hot core.
    const core = (1 + 10 * heat * heat) * (1 + 0.2 * Math.sin(t * 2.7));
    this.glow(0, core * 1.549, core * 1.549, heat * cool, COLOUR_PALE);
    this.glow(0, core * 0.775, core * 0.775, heat * cool, COLOUR_WHITE);
  }

  /** A soft oval light, `sx` by `sy` wide, `x` along the barrel. */
  private glow(x: number, sx: number, sy: number, strength: number, colour: number) {
    this.push(x, 0, sx * 2.6, sy * 2.6, KIND_GLOW, strength, colour);
  }

  private push(
    x: number,
    y: number,
    halfX: number,
    halfY: number,
    kind: number,
    strength: number,
    value: number,
  ) {
    const alpha = strength * this.strength;
    if (alpha < 0.004) return;
    const d = this.data,
      o = this.count * SHAPE_FLOATS,
      head = this.head;
    d[o] = head[0]!;
    d[o + 1] = head[1]!;
    d[o + 2] = head[2]!;
    d[o + 3] = head[3]!;
    d[o + 4] = x;
    d[o + 5] = y;
    d[o + 6] = halfX;
    d[o + 7] = halfY;
    d[o + 8] = kind;
    d[o + 9] = alpha;
    d[o + 10] = value;
    d[o + 11] = this.side;
    this.count++;
  }
}

/** Whether a cannon of this tank is charging; allocates nothing, as almost every tank is not. */
function charging(tank: FilmTank) {
  const guns = tank.guns;
  if (!guns || !tank.design) return false;
  for (let i = 0; i < guns.length; i++) {
    const gun = guns[i]!;
    if (gun.part.type === CANNON_TYPE && shows(gun.charge)) return true;
  }
  return false;
}
