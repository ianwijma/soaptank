import { expect, test } from 'bun:test';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { growthAtDistance } from '../src/game/core/field-radius';
import { journeyProgress, journeySteps } from '../src/game/simulation/journey-steps';
import {
  EFFICIENT_TINY,
  MAX_TINY,
  MIN_CONTACT_STEPS,
  MIN_MERGE_STEPS,
  MIN_NECK_STEPS,
  RING_STEPS,
  SNAP_FLASH_STEPS,
  TINY_TAIL_STEPS,
  journeyEvents,
  journeyShapes,
  ownBubbleRadius,
  pathAt,
  plainShapes,
  type JourneyInput,
  type JourneyShapes,
} from '../src/game/render/photoreal/journey-state';
import { variationFor } from '../src/game/render/photoreal/journey-variation';

/** A crossing to the right from a field `depth` fields from the centre, in layer px from arena A's centre. */
function scene(depth: number, planned = journeySteps(depth), tankRadius = 22.5 + depth) {
  const s = growthAtDistance(depth + 1);
  const sA = growthAtDistance(depth);
  const R = FIELD_RADIUS * sA,
    RB = FIELD_RADIUS * s;
  const spacing = 1391.9 * s + Math.trunc((1391.9 * (sA - s)) / 2) - 4;
  const rb = ownBubbleRadius(tankRadius);
  return {
    a: { x: 0, y: 0, r: R },
    b: { x: spacing, y: 0, r: RB },
    rb,
    planned,
    depth,
    transit: {
      start: { x: R + 4, y: 0 },
      target: { x: spacing - 317 * s, y: 0 },
      planned,
      entrySlope: 1,
    },
  };
}

function input(
  world: ReturnType<typeof scene>,
  seed: number,
  age: number,
  extra: Partial<JourneyInput> = {},
): JourneyInput {
  const tank = pathAt(world.transit, Math.min(age, world.planned));
  return {
    a: world.a,
    b: world.b,
    tank,
    rb: world.rb,
    transit: world.transit,
    age,
    sinceArrival: 0,
    closed: false,
    depth: world.depth,
    variation: variationFor({
      fromCol: seed,
      fromRow: 0,
      toCol: seed + 1,
      toRow: 0,
      jumpFrame: seed * 31,
    }),
    efficient: false,
    ...extra,
  };
}

const blobsEqual = (x: JourneyShapes['a'], y: JourneyShapes['a']) => {
  expect(x.on).toBe(y.on);
  expect(x.x).toBe(y.x);
  expect(x.y).toBe(y.y);
  expect(x.r).toBe(y.r);
  expect(x.modes).toEqual(y.modes);
  expect(x.bump).toEqual(y.bump);
  expect(x.ripple[2]).toBe(y.ripple[2]);
};

test('at the transit start the shapes are the press shapes of the same position (no jump)', () => {
  for (const depth of [0, 20, 40, 60]) {
    const world = scene(depth);
    for (let seed = 1; seed <= 6; seed++) {
      const start = journeyShapes(input(world, seed, 0));
      const press = journeyShapes({
        ...input(world, seed, 0),
        b: null,
        transit: null,
        tank: world.transit.start,
      });
      expect(press.active).toBe(true);
      expect(press.phase).toBe('press');
      expect(start.phase).toBe('neck');
      blobsEqual(press.a, start.a);
      // The own bubble grows out of the tank's own bubble: at the start it is as large as that.
      expect(start.t.r).toBeCloseTo((world.rb - 6) / 1.18, 6);
      expect(start.neckK).toBe(0);
      expect(press.neckK).toBe(0);
      expect(start.wall[0]).toBe(0);
      expect(start.joinK).toBe(0);
      // The press bulge is the tank's front past the wall: about one own-bubble radius at the start.
      expect(start.a.bump[2]).toBeGreaterThan(0.9 * world.rb);
      expect(start.a.bump[2]).toBeLessThan(1.3 * world.rb);
    }
  }
});

test('the journey starts from the motion package press exactly', () => {
  const world = scene(0);
  const press = { amount: 17.5, angle: 0.4, width: 41 };
  const at = (age: number) => journeyShapes({ ...input(world, 3, age), press });
  const start = at(0);
  expect(start.a.bump[2]).toBe(17.5);
  expect(start.a.bump[0]).toBeCloseTo(0.4, 9);
  expect(start.a.bump[1]).toBeCloseTo(41 / world.a.r, 9);
  // It then eases into the neck without a step between two steps.
  let last = at(0).a.bump[2];
  for (let age = 1; age <= 30; age++) {
    const now = at(age).a.bump[2];
    expect(Math.abs(now - last)).toBeLessThan(0.5 * world.rb);
    last = now;
  }
});

test('the waist thins steadily over the last 10 steps before the snap, at 70 and 105 steps', () => {
  for (const [depth, planned] of [
    [60, 70],
    [0, 105],
  ] as const) {
    const world = scene(depth, planned);
    for (let seed = 1; seed <= 8; seed++) {
      const events = journeyShapes(input(world, seed, 0)).events!;
      const waist = (age: number) => journeyShapes(input(world, seed, age)).waist;
      let last = waist(events.pinch - 10);
      for (let age = events.pinch - 9; age < events.pinch; age++) {
        const now = waist(age);
        expect(now).toBeLessThanOrEqual(last + 1e-9);
        last = now;
      }
      expect(waist(events.pinch - 10)).toBeGreaterThan(waist(events.pinch - 1) + 0.02);
      expect(waist(events.pinch)).toBe(0);
    }
  }
});

test('the snap flashes for a few steps and then not', () => {
  const world = scene(0);
  const events = journeyShapes(input(world, 2, 0)).events!;
  const flash = (age: number) => journeyShapes(input(world, 2, age)).snap[2];
  expect(flash(events.pinch - 1)).toBe(0);
  expect(flash(events.pinch)).toBe(1);
  expect(flash(events.pinch + 2)).toBeGreaterThan(0);
  expect(flash(events.pinch + SNAP_FLASH_STEPS)).toBe(0);
});

test('the neck film stretches towards the pinch and lets go with the snap', () => {
  const world = scene(0);
  const events = journeyShapes(input(world, 3, 0)).events!;
  const at = (age: number) => journeyShapes(input(world, 3, age)).stretch;
  expect(at(0)).toBe(0);
  expect(at(events.pinch - 2)).toBeGreaterThan(at(events.pinch * 0.4));
  expect(at(events.pinch + 12)).toBe(0);
});

test('the press needs the front near the wall and an edge the player can cross', () => {
  const world = scene(0);
  const far = journeyShapes({
    ...input(world, 1, 0),
    b: null,
    transit: null,
    tank: { x: world.a.r - 3 * world.rb, y: 0 },
  });
  expect(far.active).toBe(false);
  const near = journeyShapes({
    ...input(world, 1, 0),
    b: null,
    transit: null,
    tank: { x: world.a.r - 1.5 * world.rb + 1, y: 0 },
  });
  expect(near.active).toBe(true);
  expect(near.a.bump[2]).toBe(0);
  const pressing = journeyShapes({
    ...input(world, 1, 0),
    b: null,
    transit: null,
    tank: { x: world.a.r - 0.5 * world.rb, y: 0 },
  });
  expect(pressing.a.bump[2]).toBeCloseTo(0.5 * world.rb, 6);
  const closed = journeyShapes({
    ...input(world, 1, 0),
    b: null,
    transit: null,
    tank: { x: world.a.r - 0.5 * world.rb, y: 0 },
    closed: true,
  });
  expect(closed.active).toBe(false);
  expect(closed.a.bump[2]).toBe(0);
});

test('60 steps after arrival every film is a plain circle again', () => {
  for (const depth of [0, 40, 60]) {
    const world = scene(depth);
    for (let seed = 1; seed <= 8; seed++) {
      const at = (sinceArrival: number) =>
        journeyShapes(
          input(world, seed, world.planned + sinceArrival, {
            sinceArrival,
            arrived: true,
            tank: world.transit.target,
          }),
        );
      const settled = at(RING_STEPS);
      expect(settled.deform).toBe(0);
      expect(settled.tail).toBe(true);
      expect(settled.a.on).toBe(false);
      expect(settled.t.on).toBe(false);
      expect(settled.b.on).toBe(true);
      expect(settled.b.r).toBe(world.b.r);
      expect(settled.b.modes.every((m) => m === 0 || Math.abs(m) < 1e-12)).toBe(true);
      expect(Math.abs(settled.b.bump[2])).toBeLessThan(1e-9);
      expect(settled.b.ripple[2]).toBeLessThan(1e-9);
      // Just after arrival B still rings.
      expect(at(1).phase).toBe('ring');
      expect(at(1).tail).toBe(false);
    }
  }
});

test('the neck and the merge keep every phase visible at 70, 79 and 105 steps', () => {
  const cases = [
    { depth: 60, planned: 70 },
    { depth: 40, planned: 79 },
    { depth: 0, planned: 105 },
  ];
  for (const { depth, planned } of cases) {
    const world = scene(depth, planned);
    for (let seed = 1; seed <= 60; seed++) {
      const v = input(world, seed, 0).variation;
      const e = journeyEvents(world.transit, world.a, world.b, world.rb, v);
      expect(e.pinch).toBeGreaterThanOrEqual(MIN_NECK_STEPS);
      expect(e.mergeSteps).toBeGreaterThanOrEqual(MIN_MERGE_STEPS);
      expect(e.touch).toBeGreaterThan(e.pinch);
      expect(e.pop - e.touch).toBeGreaterThanOrEqual(MIN_CONTACT_STEPS);
      expect(e.mergeEnd).toBeLessThanOrEqual(planned);
      // The neck is shown for at least 12 steps, with its width up, before it breaks.
      for (let age = 0; age < e.pinch; age++) {
        const shapes = journeyShapes(input(world, seed, age));
        expect(shapes.phase).toBe('neck');
        if (age >= 10) expect(shapes.neckK).toBeGreaterThan(0);
      }
      expect(journeyShapes(input(world, seed, e.pinch + 1)).phase).toBe('travel');
      // The own bubble is there, shrinking into the arena, for at least 12 steps.
      let merging = 0;
      for (let age = e.pop; age < planned; age++) {
        const shapes = journeyShapes(input(world, seed, age));
        if (shapes.t.on && shapes.t.r > 0) merging++;
        expect(shapes.phase).toBe('join');
      }
      expect(merging).toBeGreaterThanOrEqual(MIN_MERGE_STEPS);
      const gone = journeyShapes(input(world, seed, e.mergeEnd));
      expect(gone.t.on).toBe(false);
    }
  }
});

test('the own bubble and the neck follow the given tank position exactly', () => {
  const world = scene(0);
  const seed = 3;
  const e = journeyEvents(
    world.transit,
    world.a,
    world.b,
    world.rb,
    input(world, seed, 0).variation,
  );
  for (const age of [0, 5, e.pinch, e.pinch + 20, (e.pinch + e.touch) >> 1, e.pop]) {
    const sideways = { x: pathAt(world.transit, age).x, y: 7.5 };
    const shapes = journeyShapes({ ...input(world, seed, age), tank: sideways });
    expect(shapes.t.x).toBe(sideways.x);
    expect(shapes.t.y).toBe(7.5);
    expect(shapes.t.r).toBeLessThanOrEqual(world.rb);
  }
  // The shapes never move the arenas themselves.
  const shapes = journeyShapes(input(world, seed, 100));
  expect([shapes.a.x, shapes.a.y, shapes.b.x, shapes.b.y]).toEqual([0, 0, world.b.x, 0]);
});

test('the same crossing gives the same journey, another jump frame another one', () => {
  const world = scene(0);
  const make = (jumpFrame: number) =>
    variationFor({ fromCol: 0, fromRow: 0, toCol: 1, toRow: 0, jumpFrame });
  const again = journeyShapes({ ...input(world, 1, 90), variation: make(468) });
  const same = journeyShapes({ ...input(world, 1, 90), variation: make(468) });
  expect(again).toEqual(same);
  const other = journeyShapes({ ...input(world, 1, 90), variation: make(469) });
  expect(other).not.toEqual(again);
});

test('the tiny bubbles stay in the quad budget, fewer in Efficiency Mode, and may outlive the transit', () => {
  const world = scene(60);
  let most = 0,
    after = 0;
  for (let seed = 1; seed <= 30; seed++) {
    for (let age = 0; age <= world.planned; age += 5) {
      const full = journeyShapes(input(world, seed, age));
      const lean = journeyShapes(input(world, seed, age, { efficient: true }));
      most = Math.max(most, full.tiny.length);
      expect(full.tiny.length).toBeLessThanOrEqual(MAX_TINY);
      expect(lean.tiny.length).toBeLessThanOrEqual(EFFICIENT_TINY);
      for (const bubble of full.tiny) {
        expect(bubble.r).toBeGreaterThan(0);
        expect(bubble.alpha).toBeGreaterThan(0);
        expect(bubble.alpha).toBeLessThanOrEqual(1);
      }
    }
    const late = journeyShapes(
      input(world, seed, world.planned + 10, {
        sinceArrival: 10,
        arrived: true,
        tank: world.transit.target,
      }),
    );
    after += late.tiny.length;
  }
  expect(most).toBeGreaterThan(8);
  expect(after).toBeGreaterThan(0);
  // Nothing is left to draw TINY_TAIL_STEPS after arrival.
  const gone = journeyShapes(
    input(world, 1, world.planned + TINY_TAIL_STEPS, {
      sinceArrival: TINY_TAIL_STEPS,
      arrived: true,
    }),
  );
  expect(gone.active).toBe(false);
});

test('the plain shapes bend nothing and carry no own bubble', () => {
  const world = scene(0);
  const plain = plainShapes(world.a, world.b, { x: 0, y: 0 }, world.rb);
  expect(plain.deform).toBe(0);
  expect(plain.t.on).toBe(false);
  expect(plain.a.modes.every((m) => m === 0)).toBe(true);
  expect(plain.neckK + plain.joinK + plain.wall[0]).toBe(0);
});

test('the drawn path is the rules curve: pathAt uses journeyProgress with the entry slope', () => {
  const world = scene(0, 105);
  for (const entrySlope of [0, 1.2, 3]) {
    const transit = { ...world.transit, entrySlope };
    const way = transit.target.x - transit.start.x;
    for (let age = 0; age <= 105; age += 7) {
      const expected = transit.start.x + way * journeyProgress(age / 105, entrySlope);
      expect(pathAt(transit, age).x).toBeCloseTo(expected, 9);
    }
    expect(pathAt(transit, 0).x).toBeCloseTo(transit.start.x, 9);
    expect(pathAt(transit, 105).x).toBeCloseTo(transit.target.x, 9);
  }
});
