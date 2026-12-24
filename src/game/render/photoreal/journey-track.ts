// Turns the world into the input of `journey-state.ts` once per draw (docs/photoreal-journey-spec.md).
// It only reads the world. What it keeps is what the rules do not: the crossing's variation, the
// own bubble's size, and the frame the tank arrived on, so the next arena's film can ring on after
// the transit is gone. No wall clock: steps come from `transit.age` and `world.stats.frames`, and
// the draw's `alpha` blends within a step.
//
// Every crossing gets the journey. With the `journey` option the rules plan it and say where it
// starts; an ordinary crossing (every player's run) has neither, so its start and length are worked
// out here from the pace the rules move the tank at. The rules themselves are never changed.

import { fieldBaseRadius } from '../../core/field-radius';
import type { Field, Tank } from '../../core/types';
import type { Transit } from '../../simulation/world';
import {
  crossingProgress,
  crossingSteps,
  journeyShapes,
  ownBubbleRadius,
  plainShapes,
  TINY_TAIL_STEPS,
  type JourneyCircle,
  type JourneyShapes,
  type JourneyTransit,
  type JourneyVec,
} from './journey-state';
import { variationFor, type JourneyVariation } from './journey-variation';
import { wallPressState } from './press';

/** What the tracker reads of the world (a `World` fits; a test can fake it). */
export interface JourneyWorld {
  readonly mode: string;
  readonly player: Pick<Tank, 'radius' | 'dead'>;
  readonly transit: Pick<
    Transit,
    'next' | 'age' | 'plannedSteps' | 'start' | 'target' | 'entrySlope'
  > | null;
  readonly stats: { readonly frames: number };
  readonly currentWrapper: Field;
  waveArenaClosed(field: Field): boolean;
}

/** A field as the renderer places it, in the world layer's pixels. */
export interface JourneyPlacement {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

export interface JourneyDraw {
  shapes: JourneyShapes;
  a: JourneyCircle;
  b: JourneyCircle | null;
  rb: number;
  /** The fields' scales (their film bands scale with them) and the alpha of arena A. */
  scaleA: number;
  scaleB: number;
  alpha: number;
  /** The fields the journey draws itself: the arena film leaves them out. */
  hidden: Field[];
  /** The fields that `a` and `b` are the walls of (their light: `ArenaLight`). */
  fieldA: Field;
  fieldB: Field | null;
  /** Steps since the transit began (fractional), for the readout and the capture. */
  age: number;
  planned: number;
}

interface Run {
  transit: NonNullable<JourneyWorld['transit']>;
  a: Field;
  b: Field;
  variation: JourneyVariation;
  rb: number;
  depth: number;
  /** The way of the tank, fixed at the crossing's first draw. */
  way: JourneyTransit;
  /** The frame the crossing began on. */
  jumpFrame: number;
  /** Arena B's centre from arena A's, in layer px, as of the last transit draw. */
  toB: JourneyVec;
  scaleA: number;
  scaleB: number;
  alpha: number;
  rA: number;
  rB: number;
  /** The frame the transit was seen to end on. */
  arrivedFrame: number | null;
  /** The motion package's press at the jump, which the neck continues. */
  press: JourneyPress | null;
  /** The neck to arena A has broken: the tank is in its own bubble. */
  loose: boolean;
}

const circle = (place: JourneyPlacement): JourneyCircle => ({
  x: place.transform.x,
  y: place.transform.y,
  r: fieldBaseRadius(place.field) * place.transform.scale,
});

/** The motion package's press on the player's wall (read only), or null: nothing touches it. */
function readPress(): JourneyPress | null {
  const state = wallPressState();
  return state && state.amount > 0
    ? { amount: state.amount, angle: state.angle, width: state.width }
    : null;
}

interface JourneyPress {
  amount: number;
  angle: number;
  width: number;
}

/**
 * The tank's way of this crossing. An ordinary crossing keeps no start: it is where the tank must
 * have been for the share of the way it has covered by now (`at`, from arena A's centre, `age` steps in).
 */
function wayOf(
  transit: NonNullable<JourneyWorld['transit']>,
  at: JourneyVec,
  age: number,
): JourneyTransit {
  const { start, target, plannedSteps, entrySlope } = transit;
  if (plannedSteps !== undefined && start)
    return { start, target, planned: plannedSteps, entrySlope: entrySlope ?? 0 };
  const rest = 1 - crossingProgress(age);
  const x = (target.x - at.x) / rest,
    y = (target.y - at.y) / rest;
  return {
    start: { x: target.x - x, y: target.y - y },
    target,
    planned: crossingSteps(Math.hypot(x, y)),
    entrySlope: 0,
    ordinary: true,
  };
}

export class JourneyTrack {
  private run: Run | null = null;
  /** The press of the last draw before the jump: the journey starts from it. */
  private press: JourneyPress | null = null;

  reset() {
    this.run = null;
  }

  /** True while a crossing's journey (or its ring on) is being kept. */
  get running() {
    return this.run !== null;
  }

  /**
   * The journey of this draw, or null when there is none: no press, no transit, no ring on. `avatar` is
   * where the player's tank is drawn (layer px) and its scale; `force` makes a plain journey layer with
   * nothing bent (the seam test's way to see the layer itself).
   */
  update(
    world: JourneyWorld,
    places: readonly JourneyPlacement[],
    avatar: { x: number; y: number; scale: number },
    alpha: number,
    efficient: boolean,
    force = false,
  ): JourneyDraw | null {
    const place = (field: Field) => places.find((p) => p.field === field);
    const transit = world.transit;
    const tankRadius = world.player.radius * avatar.scale;
    if (transit) {
      const pa = place(world.currentWrapper),
        pb = place(transit.next);
      if (!pa || !pb) {
        this.run = null;
        return null;
      }
      const a = circle(pa),
        b = circle(pb);
      const age = Math.max(0, transit.age - 1 + alpha);
      if (!this.run || this.run.transit !== transit) {
        const jumpFrame = world.stats.frames - transit.age;
        // A crossing thrown into another one on the way: the tank is loose already.
        const loose = this.run?.loose === true && this.run.arrivedFrame === null;
        this.run = {
          transit,
          a: pa.field,
          b: pb.field,
          variation: variationFor({
            fromCol: pa.field.col,
            fromRow: pa.field.row,
            toCol: pb.field.col,
            toRow: pb.field.row,
            jumpFrame,
          }),
          rb: ownBubbleRadius(tankRadius),
          depth: Math.floor(Math.hypot(pa.field.col, pa.field.row)),
          way: { ...wayOf(transit, { x: avatar.x - a.x, y: avatar.y - a.y }, age), loose },
          jumpFrame,
          toB: { x: b.x - a.x, y: b.y - a.y },
          scaleA: pa.transform.scale,
          scaleB: pb.transform.scale,
          alpha: pa.transform.alpha ?? 1,
          rA: a.r,
          rB: b.r,
          arrivedFrame: null,
          press: this.press,
          loose,
        };
      }
      const run = this.run;
      run.toB = { x: b.x - a.x, y: b.y - a.y };
      run.scaleA = pa.transform.scale;
      run.scaleB = pb.transform.scale;
      run.alpha = pa.transform.alpha ?? 1;
      run.rA = a.r;
      run.rB = b.r;
      const shapes = journeyShapes({
        a,
        b,
        tank: avatar,
        rb: run.rb,
        transit: run.way,
        press: run.press,
        age,
        sinceArrival: 0,
        closed: false,
        depth: run.depth,
        variation: run.variation,
        efficient,
      });
      run.loose ||= shapes.events !== null && age >= shapes.events.pinch;
      return {
        shapes,
        a,
        b,
        rb: run.rb,
        scaleA: run.scaleA,
        scaleB: run.scaleB,
        alpha: run.alpha,
        hidden: [pa.field, pb.field],
        fieldA: pa.field,
        fieldB: pb.field,
        age,
        planned: run.way.planned,
      };
    }
    // The transit is over: the next arena's film rings on, in its own coordinates, with arena A as a
    // virtual place where it would be.
    const run = this.run;
    if (run) {
      const pb = place(run.b);
      if (!pb || world.currentWrapper !== run.b) {
        this.run = null;
      } else {
        run.arrivedFrame ??= world.stats.frames;
        // An ordinary crossing may arrive a step beside its worked-out length: its age runs on.
        const arrived = run.way.ordinary ? run.arrivedFrame - run.jumpFrame : run.way.planned;
        const age = arrived - 1 + (world.stats.frames - run.arrivedFrame) + alpha;
        const sinceArrival = Math.max(0, age - arrived);
        if (sinceArrival >= TINY_TAIL_STEPS) {
          this.run = null;
          return null;
        }
        const b = circle(pb);
        const a: JourneyCircle = { x: b.x - run.toB.x, y: b.y - run.toB.y, r: run.rA };
        // The tank may turn back at once: the next crossing starts from this press, not an old one.
        this.press = readPress();
        const shapes = journeyShapes({
          a,
          b,
          tank: avatar,
          rb: run.rb,
          transit: run.way,
          press: this.press,
          age,
          sinceArrival,
          arrived: true,
          closed: false,
          depth: run.depth,
          variation: run.variation,
          efficient,
        });
        // From 60 steps on the film is plain again: the arena film draws it, the tiny bubbles stay.
        return {
          shapes,
          a,
          b,
          rb: run.rb,
          scaleA: run.scaleA,
          scaleB: pb.transform.scale,
          alpha: pb.transform.alpha ?? 1,
          hidden: shapes.tail ? [] : [pb.field],
          fieldA: run.a,
          fieldB: pb.field,
          age,
          planned: run.way.planned,
        };
      }
    }
    // Press: before the transit, on the edge of the arena the player is in, where it can be crossed.
    const pa = place(world.currentWrapper);
    if (!pa) return null;
    const a = circle(pa);
    const rb = ownBubbleRadius(tankRadius);
    if (force) {
      const other = places.find((p) => p.field !== pa.field);
      return {
        shapes: plainShapes(a, other ? circle(other) : null, avatar, rb),
        a,
        b: other ? circle(other) : null,
        rb,
        scaleA: pa.transform.scale,
        scaleB: other?.transform.scale ?? 1,
        alpha: pa.transform.alpha ?? 1,
        hidden: other ? [pa.field, other.field] : [pa.field],
        fieldA: pa.field,
        fieldB: other?.field ?? null,
        age: 0,
        planned: 0,
      };
    }
    // Before the rules start the jump the journey layer is off: the arena film draws the motion
    // package's squash and bulge. The last of that press is kept for the takeover.
    this.press = readPress();
    return null;
  }
}
