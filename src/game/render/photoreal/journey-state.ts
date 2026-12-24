// The photoreal pinch-off journey's shapes (docs/photoreal-journey-spec.md), as a pure function: no
// Pixi, no clock, no stored state. The rules already move the avatar in a straight line from
// `transit.start` to `transit.target`: over `plannedSteps` steps along `journeyProgress` (the tank's
// entry slope, ending at rest) with the `journey` option, else at the ordinary crossing's pace
// (`crossingProgress`). This module takes where the tank is drawn, where the two arenas are and how many steps have passed,
// and derives every shape from the geometry: the press of the tank into the arena film, the neck,
// the pinch off, the own bubble, the join with the next arena and the ring on. So the picture
// matches the tank at any length and has no jump at the start or the end.
//
// Units are the world layer's pixels and rule steps (50 a second); `DT` turns steps into the
// seconds the lab's springs were written in. All the lab's pixel constants (own bubble 164 px at
// depth 0) are scaled by `rb / 164`. Ported from `design/photoreal-lab/live/journeys/journeys.js`.

import { journeyProgress } from '../../simulation/journey-steps';
import { mulberry32, type JourneyVariation } from './journey-variation';

export const DT = 1 / 50;
/** The lab's own bubble radius in its pixels: its constants scale by `rb / LAB_RB`. */
export const LAB_RB = 164;
/** The own bubble's radius from the tank's: `1.18 * tankRadius + 6` (spec, "Core idea"). */
export const ownBubbleRadius = (tankRadius: number) => 1.18 * tankRadius + 6;

/** The neck lasts at least this many steps before it may break (spec, phase 2). */
export const MIN_NECK_STEPS = 12;
/** The same in an ordinary crossing, which leaves so fast that a longer neck would span the gap. */
export const ORDINARY_NECK_STEPS = 3;
/** An ordinary crossing leaves this share of the remaining way after each step (`World.tickTransit`). */
const ORDINARY_REST = 0.91;
/** An ordinary crossing ends on the step that finds the tank nearer than this to its target (px). */
const ORDINARY_NEAR = 5;
/** After the break the neck's width runs out over this many steps. */
export const NECK_DECAY_STEPS = 8;
/** The shared wall stands at least this many steps before it pops. */
export const MIN_CONTACT_STEPS = 6;
/** The own bubble merges into the next arena over at least this many steps. */
export const MIN_MERGE_STEPS = 12;
/** The next arena's film rings down over this many steps after arrival. */
export const RING_STEPS = 60;
/** Tiny bubbles are gone this many steps after arrival at the latest. */
export const TINY_TAIL_STEPS = 130;
/** The shared wall's hole opens over this many steps from the pop. */
const HOLE_STEPS = 6;
/** The neck's join and the lean ramp in over these steps from the start of the transit. */
const NECK_RAMP_STEPS = 10;
/** The waist thins over this many steps before the snap (at least 10). */
export const WAIST_STEPS = 12;
/** The brightening where the neck snapped lasts this many steps. */
export const SNAP_FLASH_STEPS = 4;
const BUMP_EASE_STEPS = 20;
/** Most tiny bubbles (the quads of one mesh) and the cap in Efficiency Mode. */
export const MAX_TINY = 64;
export const EFFICIENT_TINY = 12;

export interface JourneyVec {
  x: number;
  y: number;
}

export interface JourneyCircle extends JourneyVec {
  /** Radius in layer px. */
  r: number;
}

export interface JourneyTransit {
  /** Where the tank was when the transit began and where it ends, in layer px from arena A's centre. */
  start: JourneyVec;
  target: JourneyVec;
  /** `Transit.plannedSteps`, or `crossingSteps` of an ordinary crossing. */
  planned: number;
  /** `Transit.entrySlope`: the path curve's start slope (decision 225). */
  entrySlope: number;
  /** A crossing without the `journey` option: the tank eases in at the ordinary pace. */
  ordinary?: boolean;
  /** The tank is in its own bubble from the start (thrown on in the middle of another crossing). */
  loose?: boolean;
}

export interface JourneyInput {
  /** The arena the tank leaves (a virtual place once it is gone) and the one it enters. */
  a: JourneyCircle;
  /** Null while the tank only presses against arena A's wall (no transit yet). */
  b: JourneyCircle | null;
  /** The tank's drawn centre, so the shapes follow it exactly. */
  tank: JourneyVec;
  /** The own bubble's radius, `ownBubbleRadius(tankRadius)` in layer px. */
  rb: number;
  transit: JourneyTransit | null;
  /** Steps since the transit began, with the draw's alpha: fractional; 0 while pressing. */
  age: number;
  /** Steps since arrival, fractional; 0 before. */
  sinceArrival: number;
  /** The transit has ended: arena A is gone (its place is virtual) and the own bubble has merged. */
  arrived?: boolean;
  /**
   * The motion package's press on arena A's wall as the last frame before the transit drew it
   * (`wallPressState()`): the journey continues exactly this bulge into the neck. Absent: the
   * bulge the tank's own geometry gives. Null: the wall was drawn flat (reduced motion), so the
   * crossing starts from a flat wall. After arrival: the press on arena B's wall right now.
   */
  press?: { amount: number; angle: number; width: number } | null;
  /** A closed wave arena's edge gets no press. */
  closed: boolean;
  /** The distance in fields of the arena the tank leaves from the centre: more tiny bubbles further out. */
  depth: number;
  variation: JourneyVariation;
  efficient: boolean;
}

/** A film shape: a circle with wobble modes 2 to 5, a bump or dent, and a travelling ripple. */
export interface JourneyBlob {
  on: boolean;
  x: number;
  y: number;
  r: number;
  /** `cos2, sin2, cos3, sin3, cos4, sin4, cos5, sin5`, each a fraction of `r`. */
  modes: number[];
  /** Angle, half width (rad), amplitude in layer px (negative = dent). */
  bump: [number, number, number];
  /** Angle, age (seconds), amplitude in layer px, speed (rad/s). */
  ripple: [number, number, number, number];
  /** Ripple wave number: the giant films ripple finely, the own bubble coarsely. */
  rippleK: number;
}

export interface TinyBubble {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

export type JourneyPhase = 'off' | 'press' | 'neck' | 'travel' | 'join' | 'ring';

/** The steps (since the transit began) at which the journey's events happen. */
export interface JourneyEvents {
  /** A neck joins arena A and the own bubble until `pinch`; without one nothing snaps. */
  neck: boolean;
  pinch: number;
  touch: number;
  pop: number;
  mergeEnd: number;
  mergeSteps: number;
}

export interface JourneyShapes {
  active: boolean;
  phase: JourneyPhase;
  a: JourneyBlob;
  t: JourneyBlob;
  b: JourneyBlob;
  /** The smooth-min width joining arena A and the own bubble (the neck), in layer px. */
  neckK: number;
  /** The smooth-min width joining the own bubble and arena B. */
  joinK: number;
  /** The shared wall between the own bubble and arena B: amount 0..1, hole 0..1.x, where it lets go. */
  wall: [number, number, number];
  /** The own bubble's colour bands have turned this far (rad). */
  spin: number;
  /**
   * How far the film is stretched by the tank pushing in, 0..1: it rises to the pinch and lets go
   * with the snap. The film thins along the stretch, so its colour bands slide and it shimmers.
   */
  stretch: number;
  /** How thick the neck still is, 1 (full) to 0 (snapped): it falls over the steps before the snap. */
  waist: number;
  /** Where the neck snapped (layer px) and how bright the snap still is, 1 to 0 over a few steps. */
  snap: [number, number, number];
  /** The largest bend of any film from its circle, in layer px: 0 when everything is a circle. */
  deform: number;
  events: JourneyEvents | null;
  tiny: TinyBubble[];
  /** Only tiny bubbles are left: the films are plain circles again and the arena film draws them. */
  tail: boolean;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** From angle `a` to angle `b` by the short way. */
const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

function blob(x: number, y: number, r: number, on: boolean): JourneyBlob {
  return {
    on,
    x,
    y,
    r,
    modes: [0, 0, 0, 0, 0, 0, 0, 0],
    bump: [0, 0.1, 0],
    ripple: [0, 99, 0, 0.5],
    rippleK: 30,
  };
}

/**
 * The share of the way an ordinary crossing has covered after `steps` steps. Between two steps the
 * picture blends their places in a straight line, and so does this.
 */
export function crossingProgress(steps: number): number {
  const whole = Math.floor(Math.max(0, steps));
  const part = Math.max(0, steps) - whole;
  return 1 - Math.pow(ORDINARY_REST, whole) * (1 - (1 - ORDINARY_REST) * part);
}

/** The steps an ordinary crossing of `distance` px takes (the rules round, so give or take one). */
export function crossingSteps(distance: number): number {
  if (distance <= ORDINARY_NEAR) return 1;
  return 1 + Math.ceil(Math.log(ORDINARY_NEAR / distance) / Math.log(ORDINARY_REST));
}

/** How far `age` steps along a transit's way the tank is: the rules' straight line. */
export function pathAt(transit: JourneyTransit, steps: number): JourneyVec {
  const p = transit.ordinary
    ? crossingProgress(steps)
    : journeyProgress(steps / transit.planned, transit.entrySlope);
  return {
    x: transit.start.x + (transit.target.x - transit.start.x) * p,
    y: transit.start.y + (transit.target.y - transit.start.y) * p,
  };
}

/** The closing film's weight while it rings down after arrival: 1 until then, 0 at `RING_STEPS`. */
export function ringFade(sinceArrival: number): number {
  const u = 1 - sstep(0, RING_STEPS, sinceArrival);
  return u * u;
}

/**
 * Where the journey's events fall, from the geometry of the straight line alone (so the same at any
 * length). Neck: breaks when the gap between the own bubble and arena A's wall exceeds `k / 2`, never
 * before 12 steps (3 in an ordinary crossing). Join: touch when the own bubble meets arena B's film; the shared wall pops after at
 * least 6 steps of contact and once the films have pressed `dentDepth` in; the merge then takes at
 * least 12 steps and always ends by arrival.
 */
export function journeyEvents(
  transit: JourneyTransit,
  a: JourneyCircle,
  b: JourneyCircle,
  rb: number,
  variation: JourneyVariation,
): JourneyEvents {
  const planned = transit.planned;
  const sc = rb / LAB_RB;
  const kNeck = variation.k * sc;
  const toB = { x: b.x - a.x, y: b.y - a.y };
  const distA = (step: number) => {
    const p = pathAt(transit, step);
    return Math.hypot(p.x, p.y);
  };
  const distB = (step: number) => {
    const p = pathAt(transit, step);
    return Math.hypot(p.x - toB.x, p.y - toB.y);
  };
  const mergeSteps = clamp(Math.round(planned * 0.15), MIN_MERGE_STEPS, 40);
  // Latest the pop may be so that the merge ends by arrival.
  const latestPop = Math.max(0, planned - mergeSteps);
  const minNeck = transit.ordinary ? ORDINARY_NECK_STEPS : MIN_NECK_STEPS;
  // A crossing that replaces another halfway starts on open reef: no neck to arena A any more.
  const neck = !(transit.loose || (transit.ordinary && distA(0) - 2 * rb > a.r));
  let pinch = neck ? -1 : 0;
  for (let step = minNeck; pinch < 0 && step <= planned; step++)
    if (distA(step) - rb - a.r > kNeck * 0.5) {
      pinch = step;
      break;
    }
  const latestPinch = Math.max(minNeck, latestPop - MIN_CONTACT_STEPS - 1);
  pinch = pinch < 0 ? latestPinch : Math.min(pinch, latestPinch);
  let touch = -1;
  for (let step = pinch + 1; step <= planned; step++)
    if (distB(step) - b.r - rb < 2 * sc) {
      touch = step;
      break;
    }
  if (touch < 0) touch = Math.max(pinch + 1, latestPop - MIN_CONTACT_STEPS);
  const depth = dentDepth(rb, variation);
  let pop = -1;
  for (let step = touch + MIN_CONTACT_STEPS; step <= planned; step++)
    if (b.r + rb - distB(step) >= depth) {
      pop = step;
      break;
    }
  if (pop < 0) pop = touch + MIN_CONTACT_STEPS;
  // The merge must end by arrival: a late touch gets a shorter contact, never a longer journey.
  pop = Math.min(pop, latestPop);
  touch = Math.min(touch, pop - 1);
  return { neck, pinch, touch, pop, mergeEnd: pop + mergeSteps, mergeSteps };
}

const eventCache = new Map<string, JourneyEvents>();
/** `journeyEvents`, kept for the draws of one crossing (the inputs do not change within it). */
function cachedEvents(
  transit: JourneyTransit,
  a: JourneyCircle,
  b: JourneyCircle,
  rb: number,
  variation: JourneyVariation,
): JourneyEvents {
  const key = [
    variation.seed,
    transit.planned,
    transit.entrySlope,
    transit.ordinary === true,
    transit.loose === true,
    transit.start.x,
    transit.start.y,
    transit.target.x,
    transit.target.y,
    b.x - a.x,
    b.y - a.y,
    rb,
    a.r,
    b.r,
  ].join(',');
  let events = eventCache.get(key);
  if (!events) {
    if (eventCache.size > 8) eventCache.clear();
    events = journeyEvents(transit, a, b, rb, variation);
    eventCache.set(key, events);
  }
  return events;
}

/**
 * How far the two films press in before the shared wall lets go: the lab's own-bubble margin around
 * the tank (the tank must never poke through a wall), scaled by this crossing's dent.
 */
export function dentDepth(rb: number, variation: JourneyVariation): number {
  const tankRadius = (rb - 6) / 1.18;
  const margin = rb - tankRadius - 3 * (rb / LAB_RB);
  return Math.max(2, margin / 0.95) * lerp(0.3, 1, clamp((variation.dent - 40) / 80, 0, 1));
}

/** A kick: at `step`, towards angle `angle`, with the lab's strength and mode mix. */
interface Kick {
  step: number;
  angle: number;
  amount: number;
  mix: readonly number[];
}

/**
 * The wobble modes 2 to 5 as the lab's springs would have them: each kick is a velocity impulse into
 * the damped oscillator of every mode, so the displacement is a closed form of the steps since it.
 * `period` seconds is the base wobble period, `zeta` its damping, `limit` the lab's clamp.
 */
function wobbleModes(
  kicks: readonly Kick[],
  now: number,
  period: number,
  zeta: number,
  limit: number,
): number[] {
  const modes = [0, 0, 0, 0, 0, 0, 0, 0];
  const base = (2 * Math.PI) / period;
  for (const kick of kicks) {
    const u = (now - kick.step) * DT;
    if (u < 0) continue;
    for (let j = 0; j < 4; j++) {
      const n = j + 2;
      const w = base * Math.sqrt((n * (n - 1) * (n + 2)) / 8);
      const wd = w * Math.sqrt(1 - zeta * zeta);
      const response = (Math.exp(-zeta * w * u) * Math.sin(wd * u)) / wd;
      const velocity = (kick.amount * kick.mix[j]!) / (j + 1);
      modes[2 * j] = modes[2 * j]! + velocity * Math.cos(n * kick.angle) * response;
      modes[2 * j + 1] = modes[2 * j + 1]! + velocity * Math.sin(n * kick.angle) * response;
    }
  }
  return modes.map((m) => clamp(m, -limit, limit));
}

/** A spring let go from `from` at rest: the lab's bump spring (period `period` s, damping `zeta`). */
function springRelease(from: number, steps: number, period: number, zeta: number): number {
  if (steps <= 0) return from;
  const w = (2 * Math.PI) / period;
  const wd = w * Math.sqrt(1 - zeta * zeta);
  const u = steps * DT;
  return from * Math.exp(-zeta * w * u) * (Math.cos(wd * u) + ((zeta * w) / wd) * Math.sin(wd * u));
}

const ONES = [1, 1, 1, 1] as const;

/** The strength of the own bubble's kick at the pinch, the lab's `0.3 + 0.5 * lively`. */
const pinchKickOwn = (v: JourneyVariation) => 0.3 + 0.5 * v.lively;

/** The angle (rad) of a vector. */
const angleOf = (x: number, y: number) => Math.atan2(y, x);

/** The steps (since the transit began) of the own bubble's travel kicks: every 25 from the pinch to the pop. */
function travelKickSteps(events: JourneyEvents): number[] {
  const steps: number[] = [];
  for (let step = Math.ceil((events.pinch + 1) / 25) * 25; step < events.pop; step += 25)
    steps.push(step);
  return steps;
}

/** All tiny bubbles of one journey (chain, swarm, leftovers): fixed by the variation and the events. */
interface TinyBirth {
  born: number;
  /** Position relative to arena A's centre, speed in px per second. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** Lifetime in steps (60..120): they stay behind and drift and rise. */
  life: number;
  grow: number;
  drift: [number, number];
  swayA: number;
  swayF: number;
  swayPh: number;
  swayAng: number;
  pop: boolean;
  mergeInto: number;
  mergeAt: number;
}

const lifeSteps = (seconds: number) =>
  Math.round(60 + 60 * clamp((seconds - 0.25) / (3.2 - 0.25), 0, 1));

/** The tiny bubbles: the neck's droplet chain and the swarm at the pinch, the leftovers at the pop. */
export function tinyBirths(
  transit: JourneyTransit,
  a: JourneyCircle,
  b: JourneyCircle,
  rb: number,
  variation: JourneyVariation,
  events: JourneyEvents,
  depth: number,
): TinyBirth[] {
  const V = variation;
  const sc = rb / LAB_RB;
  const sq = Math.sqrt(sc);
  const rr = mulberry32(V.seedTiny);
  const births: TinyBirth[] = [];
  const spawn = (
    born: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    r: number,
    seconds: number,
    grow: number,
    pop: boolean,
  ): TinyBirth => {
    const birth: TinyBirth = {
      born,
      x,
      y,
      vx,
      vy,
      r,
      life: lifeSteps(seconds),
      grow,
      drift: V.tinyDrift,
      swayA: V.sway * (0.5 + rr()),
      swayF: 0.6 + 1.2 * rr(),
      swayPh: rr() * 6.28,
      swayAng: rr() * 3.14,
      pop,
      mergeInto: -1,
      mergeAt: 0,
    };
    births.push(birth);
    return birth;
  };
  const tank = pathAt(transit, events.pinch);
  const ang0 = angleOf(tank.x, tank.y);
  const d = { x: Math.cos(ang0), y: Math.sin(ang0) };
  const pp = { x: -d.y, y: d.x };
  const gap = Math.hypot(tank.x, tank.y) - rb - a.r;
  const a0 = { x: d.x * a.r, y: d.y * a.r };
  const P = { x: a0.x + (d.x * gap) / 2, y: a0.y + (d.y * gap) / 2 };
  const kNeck = V.k * sc;
  // The tank's speed at the pinch (px per second), for the droplet nearest the own bubble.
  const before = pathAt(transit, events.pinch - 1);
  const tv = { x: (tank.x - before.x) / DT, y: (tank.y - before.y) / DT };
  // 1. The neck breaks into a short chain of droplets, big and small in turn (Rayleigh-Plateau).
  const neckW = kNeck * (0.1 - 0.04 * V.neck);
  const chain: TinyBirth[] = [];
  // (Without a neck nothing breaks: no chain and no swarm.)
  for (let i = 0; events.neck && i < V.nChain; i++) {
    const fr = (i + 0.5) / V.nChain,
      main = i % 2 === 0;
    const r0 = neckW * (main ? 0.55 + 0.25 * rr() : 0.22 + 0.12 * rr());
    const x = a0.x + d.x * gap * fr + pp.x * (rr() - 0.5) * 3,
      y = a0.y + d.y * gap * fr + pp.y * (rr() - 0.5) * 3;
    const end = fr < 0.22 ? -1 : fr > 0.78 ? 1 : 0;
    const vb = end * (40 + 30 * rr()) * sq;
    const seconds = end !== 0 ? 0.25 + 0.2 * rr() : 1.4 + 1.4 * rr();
    chain.push(
      spawn(
        events.pinch,
        x,
        y,
        d.x * vb + tv.x * 0.5 * (end > 0 ? 1 : 0),
        d.y * vb + tv.y * 0.5 * (end > 0 ? 1 : 0),
        r0,
        seconds,
        V.rise * 0.6,
        end === 0 && rr() < V.pPop,
      ),
    );
  }
  for (let i = 1; i < chain.length; i++)
    if (i % 2 === 1 && rr() < 0.35 + V.pMerge && !chain[i]!.pop) {
      chain[i]!.mergeInto = births.indexOf(chain[i - 1]!);
      chain[i]!.mergeAt = Math.round((0.15 + 0.4 * rr()) / DT);
    }
  // 2. The swarm of tiny bubbles: one of four patterns, more of them further out (short journeys).
  const nTiny = events.neck ? Math.round(V.nTiny * (1 + (0.5 * depth) / 60)) : 0;
  const made: TinyBirth[] = [];
  const rSz = () => sq * lerp(V.rMin, V.rMax, rr() * rr());
  for (let i = 0; i < nTiny; i++) {
    let x: number, y: number, vx: number, vy: number, r0: number;
    let seconds = 1.8 + 1.6 * rr();
    if (V.pattern === 'string') {
      r0 = sq * lerp(V.rMax, V.rMin, i / Math.max(1, nTiny - 1)) * (0.8 + 0.4 * rr());
      const s = -14 * sq - i * (r0 * 2.3 + 5 * sq),
        w = Math.sin(i * 0.7 + V.lean * 3) * 10 * sq;
      x = P.x + d.x * s + pp.x * w;
      y = P.y + d.y * s + pp.y * w;
      vx = -d.x * 12 * rr();
      vy = -d.y * 12 * rr();
    } else if (V.pattern === 'cluster') {
      const g = () => (rr() + rr() + rr() - 1.5) * 30 * sq;
      r0 = rSz();
      x = P.x + g() + pp.x * 25 * sq;
      y = P.y + g() + pp.y * 25 * sq;
      const ang = rr() * 6.283,
        sp = 10 + 25 * rr();
      vx = Math.cos(ang) * sp;
      vy = Math.sin(ang) * sp;
    } else if (V.pattern === 'spray') {
      const side = rr() < 0.5 ? -1 : 1,
        ang = (rr() - 0.5) * 0.9,
        sp = (70 + 110 * rr()) * sq;
      r0 = sq * lerp(V.rMin, V.rMax * 0.75, rr());
      x = P.x + (rr() - 0.5) * 20 * sq;
      y = P.y + (rr() - 0.5) * 20 * sq;
      vx = (pp.x * side * Math.cos(ang) + d.x * Math.sin(ang)) * sp;
      vy = (pp.y * side * Math.cos(ang) + d.y * Math.sin(ang)) * sp;
      seconds = 0.9 + 1.4 * rr();
    } else if (i === 0) {
      r0 = sq * V.rMax * 1.7;
      x = P.x - d.x * 20 * sq;
      y = P.y - d.y * 20 * sq;
      vx = -d.x * 10;
      vy = -d.y * 10;
      seconds = 3.2;
    } else {
      const ang = rr() * 6.283,
        rad = sq * V.rMax * (2.2 + 1.8 * rr());
      r0 = sq * lerp(V.rMin, V.rMin * 2, rr());
      x = P.x - d.x * 20 * sq + Math.cos(ang) * rad;
      y = P.y - d.y * 20 * sq + Math.sin(ang) * rad;
      vx = Math.cos(ang) * 8;
      vy = Math.sin(ang) * 8;
    }
    const pop =
      (V.pattern === 'spray' ? 2 : 1) * rr() < V.pPop * 1.6 &&
      !(V.pattern === 'big + satellites' && i === 0);
    made.push(
      spawn(
        events.pinch,
        x,
        y,
        vx,
        vy,
        r0,
        pop ? 0.5 + 0.9 * rr() : seconds,
        V.rise * (0.6 + 0.8 * rr()),
        pop,
      ),
    );
  }
  const big = V.pattern === 'big + satellites' ? made[0] : undefined;
  for (let i = 0; i < made.length; i++) {
    const me = made[i]!;
    if (me === big || me.pop || !(rr() < V.pMerge + (big ? 0.25 : 0))) continue;
    let best = big;
    if (!best) {
      let bd = 1e9;
      for (let j = 0; j < made.length; j++) {
        const other = made[j]!;
        if (j === i || other.mergeInto >= 0 || other.pop) continue;
        const dd = Math.hypot(other.x - me.x, other.y - me.y);
        if (dd < bd) {
          bd = dd;
          best = other;
        }
      }
    }
    if (best && best !== me) {
      me.mergeInto = births.indexOf(best);
      me.mergeAt = Math.round((0.3 + 1.0 * rr()) / DT);
    }
  }
  // 3. Tiny bubbles left where the shared wall lets go, spread along the wall.
  const at = pathAt(transit, events.pop);
  const toB = { x: b.x - a.x, y: b.y - a.y };
  const dist = Math.hypot(toB.x - at.x, toB.y - at.y) || 1;
  const dir = { x: (toB.x - at.x) / dist, y: (toB.y - at.y) / dist };
  const perp = { x: -dir.y, y: dir.x };
  const ownR = rb;
  const x0 = (dist * dist + ownR * ownR - b.r * b.r) / (2 * dist);
  const hc = Math.sqrt(Math.max(1, ownR * ownR - x0 * x0));
  const m = { x: at.x + dir.x * x0, y: at.y + dir.y * x0 };
  for (let i = 0; i < V.leftN; i++) {
    const al = clamp(V.popAt + (rr() - 0.5) * 1.2, -0.95, 0.95);
    spawn(
      events.pop,
      m.x + perp.x * al * hc + dir.x * (rr() - 0.5) * 12,
      m.y + perp.y * al * hc + dir.y * (rr() - 0.5) * 12,
      (rr() - 0.5) * 40,
      (rr() - 0.5) * 40,
      lerp(4, 12, rr()) * sq,
      2.0 + 1.6 * rr(),
      V.rise,
      rr() < V.pPop,
    );
  }
  return births.slice(0, MAX_TINY);
}

/** One tiny bubble's place at `steps` since the transit began (or null before its birth and after its life). */
function tinyAt(
  births: readonly TinyBirth[],
  index: number,
  steps: number,
  origin: JourneyVec,
): TinyBubble | null {
  const birth = births[index]!;
  const n = steps - birth.born;
  if (n < 0 || n > birth.life) return null;
  const age = n * DT;
  const state = (self: TinyBirth, count: number) => {
    // Closed form of the lab's per-step rise: velocity damps by 0.95 a step, the drift is constant
    // and the sway integrates a cosine.
    const damp = (1 - Math.pow(0.95, count)) / 0.05;
    const w = self.swayF * 2 * Math.PI;
    const sway =
      (self.swayA / w) * (Math.sin(w * count * DT + self.swayPh) - Math.sin(self.swayPh));
    return {
      x: self.x + self.vx * DT * damp + self.drift[0] * count * DT - Math.sin(self.swayAng) * sway,
      y: self.y + self.vy * DT * damp + self.drift[1] * count * DT + Math.cos(self.swayAng) * sway,
      r: self.r * Math.pow(1 + self.grow * DT, count),
    };
  };
  const me = state(birth, n);
  let { x, y, r } = me;
  let alpha =
    sstep(0, 0.12, age) * (birth.pop ? 1 : 1 - sstep(birth.life * DT * 0.6, birth.life * DT, age));
  if (birth.mergeInto >= 0 && n > birth.mergeAt) {
    // The droplet is drawn into its neighbour: it slides there and gives it its volume.
    const target = births[birth.mergeInto];
    if (!target) return null;
    const other = state(target, Math.min(n, target.life));
    const u = clamp((n - birth.mergeAt) / 12, 0, 1);
    x = lerp(x, other.x, u);
    y = lerp(y, other.y, u);
    alpha *= 1 - sstep(0.6, 1, u);
  }
  const mergers = births.reduce(
    (cube, other, j) =>
      other.mergeInto === index && steps - other.born > other.mergeAt + 12 && j !== index
        ? cube + Math.pow(other.r, 3)
        : cube,
    0,
  );
  if (mergers > 0) r = Math.cbrt(r * r * r + mergers);
  if (birth.pop) {
    const popStep = birth.life - 5;
    if (n > popStep) {
      alpha *= 1 - (n - popStep) / 5;
      r *= Math.pow(0.86, n - popStep);
    }
  }
  if (alpha <= 0.002 || r <= 0.2) return null;
  return { x: origin.x + x, y: origin.y + y, r, alpha };
}

/** The journey at one moment, from geometry and step counters only. */
export function journeyShapes(input: JourneyInput): JourneyShapes {
  const { a, b, tank, rb, transit, variation: V } = input;
  const sc = rb / LAB_RB;
  const off = (): JourneyShapes => ({
    active: false,
    phase: 'off',
    a: blob(a.x, a.y, a.r, true),
    t: blob(tank.x, tank.y, rb, false),
    b: blob(b?.x ?? 0, b?.y ?? 0, b?.r ?? 0, b !== null),
    neckK: 0,
    joinK: 0,
    wall: [0, 0, 0],
    spin: 0,
    stretch: 0,
    waist: 1,
    snap: [0, 0, 0],
    deform: 0,
    events: null,
    tiny: [],
    tail: false,
  });

  // Press: before the transit, only against an edge the player can cross.
  if (!transit || !b) {
    if (input.closed) return off();
    const dx = tank.x - a.x,
      dy = tank.y - a.y;
    const front = Math.hypot(dx, dy) + rb;
    if (front <= a.r - 0.5 * rb) return off();
    const A = blob(a.x, a.y, a.r, true);
    const amp = Math.max(0, front - a.r);
    A.bump = [angleOf(dx, dy), (1.3 * rb) / a.r, amp];
    const T = blob(tank.x, tank.y, rb, true);
    const shapes = off();
    return {
      ...shapes,
      active: true,
      phase: 'press',
      a: A,
      t: T,
      deform: amp,
    };
  }

  const events = cachedEvents(transit, a, b, rb, V);
  const origin = { x: a.x, y: a.y };
  const toB = { x: b.x - a.x, y: b.y - a.y };
  const age = Math.max(0, input.age);
  const sinceArrival = Math.max(0, input.sinceArrival);
  if (sinceArrival >= TINY_TAIL_STEPS) return off();
  const afterArrival = input.arrived || sinceArrival > 0;
  const fade = ringFade(sinceArrival);
  const kNeckFull = V.k * sc;

  // The tank's place when the neck broke, and the angle the neck leaves arena A at.
  const atPinch = pathAt(transit, events.pinch);
  const pinchAngle = angleOf(atPinch.x, atPinch.y);
  const atPop = pathAt(transit, events.pop);
  const popAngle = angleOf(atPop.x - toB.x, atPop.y - toB.y);
  const rel = { x: tank.x - a.x, y: tank.y - a.y };
  const dist = Math.hypot(rel.x, rel.y);
  const tankAngle = angleOf(rel.x, rel.y);
  const broken = age >= events.pinch;
  /** The neck snapped: only then are there a flash, a rebound of the wall and a kick. */
  const snapped = broken && events.neck;
  const sincePinch = age - events.pinch;
  const sincePop = age - events.pop;
  const merging = Math.max(0, Math.min(1, sincePop / events.mergeSteps));
  const merged = sincePop >= events.mergeSteps;

  // --- Arena A: the press bulge eases into the neck's lean, then is let go as a dent and ripple.
  const A = blob(a.x, a.y, a.r, !afterArrival);
  const start = transit.start;
  const pressed0 = input.press ?? null;
  /** The wall was drawn flat up to now: the crossing grows out of nothing, following the tank. */
  const flat = input.press === null;
  const bump0 = pressed0
    ? pressed0.amount
    : flat
      ? 0
      : Math.max(0, Math.hypot(start.x, start.y) + rb - a.r);
  const stretch = clamp((dist - (a.r - 160 * sc)) / (360 * sc), 0, 1);
  const leanTarget = 70 * sc * Math.abs(V.lean) * stretch;
  const ease = sstep(0, BUMP_EASE_STEPS, age);
  const width1 = (1.3 * rb) / a.r;
  const width0 = pressed0 ? Math.max(pressed0.width, 1) / a.r : width1;
  const width = lerp(width0, width1, ease);
  // The bulge leaves the angle the motion package had it at and follows the tank as it eases.
  const angle0 = pressed0 ? pressed0.angle : tankAngle;
  const lean = V.lean * 0.11 * ease;
  if (!broken) {
    A.bump = [lerpAngle(angle0, tankAngle, ease) + lean, width, lerp(bump0, leanTarget, ease)];
  } else if (snapped) {
    const easeAt = sstep(0, BUMP_EASE_STEPS, events.pinch);
    const dPinch = Math.hypot(atPinch.x, atPinch.y);
    const stretchAt = clamp((dPinch - (a.r - 160 * sc)) / (360 * sc), 0, 1);
    const lastAmp = lerp(bump0, 70 * sc * Math.abs(V.lean) * stretchAt, easeAt);
    A.bump = [
      pinchAngle + V.lean * 0.11 * easeAt,
      width,
      springRelease(lastAmp, sincePinch, 0.45, 0.12),
    ];
  }
  A.modes = wobbleModes(
    snapped ? [{ step: events.pinch, angle: pinchAngle, amount: V.aKick, mix: V.aMix }] : [],
    age,
    1.5,
    V.aZeta,
    0.2,
  );
  if (snapped) A.ripple = [pinchAngle, sincePinch * DT, V.aRip * sc, V.aRipSp];

  // --- The own bubble: wobble kicks at the pinch, every 25 steps in flight, and at the touch.
  const T = blob(tank.x, tank.y, rb, !merged && !afterArrival);
  const kicks: Kick[] = [];
  if (broken) {
    if (snapped)
      kicks.push({
        step: events.pinch,
        angle: pinchAngle + Math.PI,
        amount: pinchKickOwn(V),
        mix: V.aMix,
      });
    travelKickSteps(events).forEach((step, i) =>
      kicks.push({
        step,
        angle: mulberry32(V.seedTiny + 7919 * (i + 1))() * 6.28,
        amount: V.tWob,
        mix: ONES,
      }),
    );
    const atTouch = pathAt(transit, events.touch);
    kicks.push({
      step: events.touch,
      angle: angleOf(toB.x - atTouch.x, toB.y - atTouch.y),
      amount: 0.5,
      mix: ONES,
    });
  }
  T.modes = wobbleModes(kicks, age, 0.55, 0.08, 0.1);
  T.rippleK = 8;
  // The own bubble grows out of the tank's own bubble over the first steps of the transit, and is
  // there soon after the neck breaks. From a flat wall it grows from nothing, unseen under the
  // tank at first; a tank that is loose already has it.
  const smallest = flat ? 1 : (rb - 6) / 1.18;
  const grown = Math.min(12, events.pinch + 2);
  const ownRadius = (step: number) =>
    events.neck ? lerp(smallest, rb, sstep(0, grown, step)) : rb;
  T.r = ownRadius(age) * (1 - sstep(0, 1, merging));

  // --- Arena B: kicked and rippled when the wall gives way; its dent comes from the press.
  const B = blob(b.x, b.y, b.r, true);
  const popped = age >= events.pop;
  if (popped) {
    B.modes = wobbleModes(
      [{ step: events.pop, angle: popAngle, amount: V.bKick, mix: V.bMix }],
      age,
      1.5,
      V.bZeta,
      0.2,
    ).map((m) => m * fade);
    B.ripple = [popAngle, sincePop * DT, V.bRip * sc * fade, 0.5];
  }
  const depthDent = dentDepth(rb, V);
  const toTank = { x: tank.x - b.x, y: tank.y - b.y };
  const pressed = clamp(b.r + rb - Math.hypot(toTank.x, toTank.y), 0, depthDent);
  const pressedAtPop = clamp(b.r + rb - Math.hypot(atPop.x - toB.x, atPop.y - toB.y), 0, depthDent);
  const entryAngle = popped ? popAngle : angleOf(toTank.x, toTank.y);
  const dent = popped ? springRelease(-pressedAtPop, sincePop, 0.45, 0.12) * fade : -pressed;
  B.bump = [entryAngle, (1.3 * rb) / b.r, dent];
  // Turning back while the film still rings: it bulges under the tank as the arena film would.
  if (afterArrival && pressed0 && pressed0.amount > Math.abs(dent))
    B.bump = [pressed0.angle, Math.max(pressed0.width, 1) / b.r, pressed0.amount];
  B.r = b.r + 6 * sc * merging * (popped ? fade : 1);

  // --- The neck and the join.
  // The waist thins over the WAIST_STEPS before the snap: the neck's width shrinks towards the
  // break, but never below what keeps a bridge (twice the gap), so it holds until the pinch.
  const neckAt = (step: number) => {
    const p = pathAt(transit, step);
    const shrink = sstep(events.pinch - WAIST_STEPS, events.pinch, step);
    const gap = Math.max(0, Math.hypot(p.x, p.y) - ownRadius(step) - a.r);
    // An ordinary crossing is past the rim after its first step: the neck is full by then. From a
    // flat wall it takes its time, just wide enough at each moment to reach the growing bubble.
    const ramp = transit.ordinary && !flat ? 1 : NECK_RAMP_STEPS;
    const full = kNeckFull * (1 - 0.55 * shrink) * sstep(0, ramp, step);
    const k = Math.max(full, 2.05 * gap);
    return { k, waist: k > 0 ? 1 - clamp((2 * gap) / k, 0, 1) : 1 };
  };
  let neckK = 0;
  let waist = 1;
  if (!broken) {
    const neck = neckAt(age);
    neckK = neck.k;
    waist = neck.waist;
  } else {
    waist = 0;
    neckK = snapped ? neckAt(events.pinch).k * Math.max(0, 1 - sincePinch / NECK_DECAY_STEPS) : 0;
  }
  // A brief brightening where the neck snapped: midway between arena A's edge and the bubble.
  const dPinch = Math.hypot(atPinch.x, atPinch.y);
  const snapAt = (a.r + dPinch - rb) / 2;
  const snapFlash =
    snapped && sincePinch < SNAP_FLASH_STEPS ? 1 - sincePinch / SNAP_FLASH_STEPS : 0;
  const snap: [number, number, number] = [
    a.x + Math.cos(pinchAngle) * snapAt,
    a.y + Math.sin(pinchAngle) * snapAt,
    snapFlash,
  ];
  const touched = age >= events.touch;
  const holeEnd = 1.05 + Math.abs(V.popAt);
  const hole = popped ? Math.min(holeEnd, (sincePop / HOLE_STEPS) * holeEnd) : 0;
  // The wall stands from the touch and runs out once its hole has reached both borders.
  const wallAmount = !touched || hole >= holeEnd ? 0 : clamp((age - events.touch) * DT * 6, 0, 1);
  // The join runs while the own bubble is still there; once it has merged there is nothing to join.
  const joinK = popped && T.on ? 320 * sc * Math.min(1, merging * 3) : 0;
  const spin = broken
    ? V.spin * Math.min(sincePinch, events.pop - events.pinch + events.mergeSteps) * DT
    : 0;

  // A film that is not drawn bends nothing.
  for (const gone of [A, T]) {
    if (gone.on) continue;
    gone.modes = [0, 0, 0, 0, 0, 0, 0, 0];
    gone.bump = [0, 0.1, 0];
    gone.ripple = [0, 99, 0, 0.5];
  }
  const deform = Math.max(
    ...[A, T, B].map((shape) =>
      Math.max(
        Math.abs(shape.bump[2]),
        shape.ripple[2],
        shape.modes.reduce((sum, m) => sum + Math.abs(m), 0) * shape.r,
      ),
    ),
    neckK,
    joinK,
  );

  const phase: JourneyPhase = afterArrival ? 'ring' : popped ? 'join' : broken ? 'travel' : 'neck';
  const tiny: TinyBubble[] = [];
  if (events.pinch >= 0) {
    const births = cachedBirths(transit, a, b, rb, V, events, input.depth);
    const now = age;
    const cap = input.efficient ? EFFICIENT_TINY : MAX_TINY;
    for (let i = 0; i < births.length && tiny.length < cap; i++) {
      const bubble = tinyAt(births, i, now, origin);
      if (bubble) tiny.push(bubble);
    }
  }
  return {
    active: true,
    phase,
    a: A,
    t: T,
    b: B,
    neckK,
    joinK,
    wall: [wallAmount, hole, V.popAt],
    spin,
    stretch: events.neck
      ? sstep(0, events.pinch, age) * (1 - sstep(events.pinch, events.pinch + 12, age))
      : 0,
    waist,
    snap,
    deform,
    events,
    tiny,
    tail: sinceArrival >= RING_STEPS,
  };
}

let birthKey = '';
let birthList: TinyBirth[] = [];
/** `tinyBirths`, kept for the draws of one crossing. */
function cachedBirths(
  transit: JourneyTransit,
  a: JourneyCircle,
  b: JourneyCircle,
  rb: number,
  variation: JourneyVariation,
  events: JourneyEvents,
  depth: number,
): TinyBirth[] {
  const key = [
    variation.seed,
    transit.planned,
    transit.entrySlope,
    transit.ordinary === true,
    transit.loose === true,
    transit.start.x,
    transit.start.y,
    transit.target.x,
    transit.target.y,
    b.x - a.x,
    b.y - a.y,
    rb,
    a.r,
    b.r,
    depth,
  ].join(',');
  if (key !== birthKey) {
    birthKey = key;
    birthList = tinyBirths(transit, a, b, rb, variation, events, depth);
  }
  return birthList;
}

/**
 * Both arenas as plain circles, nothing bent and no own bubble: what the journey draws with every
 * deformation at 0. It must look like `ArenaFilm` (the seam test forces it on).
 */
export function plainShapes(
  a: JourneyCircle,
  b: JourneyCircle | null,
  tank: JourneyVec,
  rb: number,
): JourneyShapes {
  return {
    active: true,
    phase: 'press',
    a: blob(a.x, a.y, a.r, true),
    t: blob(tank.x, tank.y, rb, false),
    b: blob(b?.x ?? 0, b?.y ?? 0, b?.r ?? 0, b !== null),
    neckK: 0,
    joinK: 0,
    wall: [0, 0, 0],
    spin: 0,
    stretch: 0,
    waist: 1,
    snap: [0, 0, 0],
    deform: 0,
    events: null,
    tiny: [],
    tail: false,
  };
}
