import { expect, test } from 'bun:test';
import { fieldRadius } from '../src/game/core/field-radius';
import {
  crossingProgress,
  crossingSteps,
  journeyShapes,
  ownBubbleRadius,
  pathAt,
} from '../src/game/render/photoreal/journey-state';
import { variationFor } from '../src/game/render/photoreal/journey-variation';
import { JourneyTrack, type JourneyDraw } from '../src/game/render/photoreal/journey-track';
import { wallPress } from '../src/game/render/photoreal/press';
import { World, emptyInput } from '../src/game/simulation/world';
import { leaveToward } from '../tools/recorded-runs/drivers';

/** A player's run (no `journey` option) that leaves a field `depth` fields out, from its right edge. */
/** With `track` it is drawn on the way, the tank pressing on the wall as it does with motion on. */
function crossing(depth: number, journey = false, track?: JourneyTrack) {
  const world = new World(
    [],
    [],
    3,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    journey ? { journey: true } : undefined,
  );
  world.invulnerable = true;
  world.mapPosition = { col: depth, row: 0 };
  for (let i = 0; i < 2000 && !world.transit; i++) {
    if (track) {
      wallPress.player = { amount: 20, angle: 0, width: 40, squash: 0.2 };
      draw(track, world);
      wallPress.player = null;
    }
    world.step(leaveToward(world, 'right'));
  }
  expect(world.transit).not.toBeNull();
  return world;
}

/** The fields as the renderer places them: the player's tank at the layer's origin. */
function draw(track: JourneyTrack, world: World, alpha = 1): JourneyDraw | null {
  const { x, y } = world.player;
  const places = [{ field: world.currentWrapper, transform: { x: -x, y: -y, scale: 1 } }];
  if (world.transit) {
    const { next, offset } = world.transit;
    places.push({ field: next, transform: { x: offset.x - x, y: offset.y - y, scale: 1 } });
  }
  return track.update(world, places, { x: 0, y: 0, scale: 1 }, alpha, false);
}

test('a player’s ordinary crossing has the tank in its own bubble all the way between the arenas', () => {
  for (const depth of [0, 20, 60]) {
    const track = new JourneyTrack();
    const world = crossing(depth, false, track);
    expect(world.journey).toBe(false);
    expect(world.transit!.plannedSteps).toBeUndefined();
    const phases: string[] = [];
    const rb = ownBubbleRadius(world.player.radius);
    let between = 0,
      full = 0;
    for (let i = 0; i < 300; i++) {
      const drawn = draw(track, world);
      if (!drawn) break;
      const { shapes } = drawn;
      if (phases.at(-1) !== shapes.phase) phases.push(shapes.phase);
      if (world.transit) {
        const { next, offset } = world.transit;
        const fromA = Math.hypot(world.player.x, world.player.y) - rb,
          fromB = Math.hypot(offset.x - world.player.x, offset.y - world.player.y) - rb;
        // Wholly outside both arenas: the bubble is there, and round the whole tank.
        if (fromA > fieldRadius(world.currentWrapper) && fromB > fieldRadius(next)) {
          between++;
          expect(shapes.t.on).toBe(true);
          expect(shapes.t.r).toBeGreaterThanOrEqual(world.player.radius);
          expect([shapes.t.x, shapes.t.y]).toEqual([0, 0]);
          if (shapes.t.r === rb) full++;
        }
        // The neck stands from the first step until it breaks: the bubble never leaves twice.
        if (shapes.phase === 'neck' && drawn.age >= 1) expect(shapes.waist).toBeGreaterThan(0);
        if (shapes.phase === 'neck' && drawn.age >= 1)
          expect(shapes.neckK).toBeGreaterThan(2 * (fromA - fieldRadius(world.currentWrapper)));
        // The arena film leaves both arenas to the journey.
        expect(drawn.hidden).toEqual([world.currentWrapper, next]);
      }
      world.step(emptyInput());
    }
    expect(phases).toEqual(['neck', 'travel', 'join', 'ring']);
    expect(between).toBeGreaterThan(5);
    expect(full).toBeGreaterThan(3);
    expect(world.transit).toBeNull();
    expect(world.currentWrapper.col).toBe(depth + 1);
  }
});

test('the neck holds between two steps too, until it snaps once', () => {
  for (const depth of [0, 40]) {
    const track = new JourneyTrack();
    const world = crossing(depth, false, track);
    const wall = fieldRadius(world.currentWrapper);
    for (;;) {
      const before = { x: world.player.x, y: world.player.y };
      world.step(emptyInput());
      const { x, y } = world.player;
      for (let alpha = 0.05; alpha < 1; alpha += 0.05) {
        // As the renderer blends the last two steps.
        world.player.x = before.x + (x - before.x) * alpha;
        world.player.y = before.y + (y - before.y) * alpha;
        const { shapes } = draw(track, world, alpha)!;
        if (shapes.phase !== 'neck') break;
        const gap = Math.hypot(world.player.x, world.player.y) - shapes.t.r - wall;
        expect(shapes.neckK).toBeGreaterThan(2 * gap);
      }
      world.player.x = x;
      world.player.y = y;
      if (draw(track, world)!.shapes.phase !== 'neck') break;
    }
  }
});

test('the worked-out pace is the rules’ own: every step of an ordinary crossing, and its length', () => {
  for (const depth of [0, 20, 60]) {
    const world = crossing(depth);
    const { target } = world.transit!;
    const start = world.player.x,
      way = target.x - start;
    let steps = 0;
    for (let i = 0; i < 200 && world.transit; i++) {
      const { age } = world.transit;
      // The rules round to twentieths of a pixel on every step.
      expect(Math.abs(world.player.x - (start + way * crossingProgress(age)))).toBeLessThan(2);
      world.step(emptyInput());
      steps++;
    }
    expect(Math.abs(steps - crossingSteps(way))).toBeLessThanOrEqual(2);
  }
  // Between two steps it blends in a straight line, as the picture does.
  expect(crossingProgress(0)).toBe(0);
  expect(crossingProgress(3.5)).toBeCloseTo((crossingProgress(3) + crossingProgress(4)) / 2, 12);
});

test('a picture repaired in the middle of a crossing goes on with the same journey', () => {
  const world = crossing(0);
  const first = new JourneyTrack();
  for (let i = 0; i < 9; i++) {
    draw(first, world);
    world.step(emptyInput());
  }
  // The layer was made again: its tracker never saw the start.
  const kept = draw(first, world)!,
    repaired = draw(new JourneyTrack(), world)!;
  expect(repaired.shapes.phase).toBe(kept.shapes.phase);
  expect(repaired.shapes.t.r).toBeCloseTo(kept.shapes.t.r, 6);
  expect(Math.abs(repaired.shapes.events!.touch - kept.shapes.events!.touch)).toBeLessThanOrEqual(
    1,
  );
  expect(repaired.shapes.tiny.length).toBe(kept.shapes.tiny.length);
});

test('turning back while the film rings bulges it, and the way back starts from that press', () => {
  const world = crossing(0);
  const track = new JourneyTrack();
  for (let i = 0; i < 200 && world.transit; i++) {
    draw(track, world);
    world.step(emptyInput());
  }
  draw(track, world);
  try {
    wallPress.player = { amount: 21, angle: 2.5, width: 40, squash: 0.2 };
    for (let i = 0; i < 20; i++) world.step(emptyInput());
    const ringing = draw(track, world)!;
    expect(ringing.shapes.phase).toBe('ring');
    expect(ringing.shapes.b.bump[0]).toBe(2.5);
    expect(ringing.shapes.b.bump[2]).toBe(21);
    world.jump({ x: -1, y: 0 });
    const back = draw(track, world, 0)!;
    expect(back.shapes.phase).toBe('neck');
    expect(back.shapes.a.bump[0]).toBeCloseTo(2.5, 9);
    expect(back.shapes.a.bump[2]).toBe(21);
  } finally {
    wallPress.player = null;
  }
});

test('a crossing that replaces another halfway has no neck, so nothing snaps', () => {
  // 4 steps in the bubble has only just come loose; 10 is open reef. `fresh`: the picture was
  // repaired, so its tracker never saw the first crossing.
  for (const [steps, fresh] of [
    [4, false],
    [10, false],
    [10, true],
  ] as const) {
    const world = crossing(0);
    let track = new JourneyTrack();
    for (let i = 0; i < steps; i++) {
      draw(track, world);
      world.step(emptyInput());
    }
    const loose = draw(track, world)!;
    expect(loose.shapes.phase).toBe('travel');
    world.jump({ x: 1, y: 0 });
    if (fresh) track = new JourneyTrack();
    const { touch, pop } = draw(track, world, 0)!.shapes.events!;
    expect(touch).toBeGreaterThan(0);
    for (let age = 0; age < pop; age++) {
      const { shapes } = draw(track, world)!;
      expect(shapes.neckK).toBe(0);
      expect(shapes.stretch).toBe(0);
      expect(shapes.snap[2]).toBe(0);
      expect(shapes.tiny).toEqual([]);
      // Arena A's wall stands still.
      expect(shapes.a.bump[2]).toBe(0);
      expect(shapes.a.ripple[2]).toBe(0);
      expect(shapes.a.modes.every((m) => m === 0)).toBe(true);
      // The bubble is there at once, in its full size, and is not kicked again.
      expect(shapes.t.on).toBe(true);
      expect(shapes.t.r).toBe(ownBubbleRadius(world.player.radius));
      if (age < Math.min(20, touch)) expect(shapes.t.modes.every((m) => m === 0)).toBe(true);
      world.step(emptyInput());
    }
  }
});

test('with reduced motion the wall is flat before a crossing: it starts flat and follows the tank', () => {
  // Reduced motion notes no press, so the tracker has none; the same with the planned journey.
  for (const planned of [false, true])
    for (const depth of [0, 60]) {
      const world = crossing(depth, planned);
      const track = new JourneyTrack();
      const rA = fieldRadius(world.currentWrapper);
      const { variation, transit, rb } = {
        variation: variationFor({ fromCol: 1, fromRow: 0, toCol: 2, toRow: 0, jumpFrame: 9 }),
        transit: world.transit!,
        rb: ownBubbleRadius(world.player.radius),
      };
      const start = world.player.x;
      const drawn = draw(track, world, 0)!;
      const way = {
        start: { x: start, y: world.player.y },
        target: transit.target,
        planned: drawn.planned,
        entrySlope: transit.entrySlope ?? 0,
        ordinary: !planned,
      };
      /** How far the joined film reaches past the flat wall, along the tank's way. */
      const reach = (age: number) => {
        const tank = pathAt(way, age);
        const { a, t, neckK } = journeyShapes({
          a: { x: 0, y: 0, r: rA },
          b: { x: transit.offset.x, y: transit.offset.y, r: fieldRadius(transit.next) },
          tank,
          rb,
          transit: way,
          press: null,
          age,
          sinceArrival: 0,
          closed: false,
          depth,
          variation,
          efficient: false,
        });
        const at = Math.hypot(tank.x, tank.y);
        let far = 0;
        for (let d = 0; d < at + rb - rA + 5; d += 0.25) {
          const dA = d - Math.max(0, a.bump[2]),
            dT = Math.abs(rA + d - at) - t.r;
          const h = neckK > 0 ? Math.max(neckK - Math.abs(dA - dT), 0) / neckK : 0;
          if (Math.min(dA, dT) - (h * h * neckK) / 4 > 0) break;
          far = d;
        }
        return { far, tank: at - rA };
      };
      // The tracker's own first draw is that flat wall.
      expect(drawn.shapes.a.bump[2]).toBe(0);
      expect(drawn.shapes.t.r).toBeLessThanOrEqual(1);
      // It reaches to the tank's centre and no further than the tank has got there itself.
      const first = reach(0);
      expect(first.far).toBeLessThanOrEqual(first.tank + 1.5);
      let last = first;
      for (let age = 0.05; age <= 3; age += 0.05) {
        const now = reach(age);
        expect(now.far).toBeGreaterThanOrEqual(now.tank - 0.5);
        // Never faster than the tank and the bubble that grows round it.
        expect(now.far - last.far).toBeLessThan(now.tank - last.tank + 0.04 * rb + 0.5);
        last = now;
      }
    }
});

test('a planned journey keeps the way the rules give it', () => {
  const world = crossing(0, true);
  const { plannedSteps, start } = world.transit!;
  const drawn = draw(new JourneyTrack(), world)!;
  expect(start).toBeDefined();
  expect(drawn.planned).toBe(plannedSteps!);
  expect(drawn.shapes.events!.pinch).toBeGreaterThanOrEqual(12);
});
