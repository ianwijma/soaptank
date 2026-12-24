import { expect, test } from 'bun:test';
import { fieldRadius } from '../src/game/core/field-radius';
import {
  crossingProgress,
  crossingSteps,
  ownBubbleRadius,
} from '../src/game/render/photoreal/journey-state';
import { JourneyTrack, type JourneyDraw } from '../src/game/render/photoreal/journey-track';
import { wallPress } from '../src/game/render/photoreal/press';
import { World, emptyInput } from '../src/game/simulation/world';
import { leaveToward } from '../tools/recorded-runs/drivers';

/** A player's run (no `journey` option) that leaves a field `depth` fields out, from its right edge. */
function crossing(depth: number, journey = false) {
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
  for (let i = 0; i < 2000 && !world.transit; i++) world.step(leaveToward(world, 'right'));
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
    const world = crossing(depth);
    expect(world.journey).toBe(false);
    expect(world.transit!.plannedSteps).toBeUndefined();
    const track = new JourneyTrack();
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

test('a crossing that replaces another halfway pulls no neck over the open reef', () => {
  const world = crossing(0);
  const track = new JourneyTrack();
  for (let i = 0; i < 10; i++) {
    draw(track, world);
    world.step(emptyInput());
  }
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 6; i++) {
    const { shapes } = draw(track, world)!;
    expect(shapes.neckK).toBe(0);
    expect(shapes.t.on).toBe(true);
    world.step(emptyInput());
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
