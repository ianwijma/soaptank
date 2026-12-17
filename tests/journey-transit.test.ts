import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFieldFixtureLayout } from '../tools/fixtures/field-layout';
import { STARTER } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import {
  JOURNEY_STEPS,
  NEXT_FIELD_WAKE_STEPS,
  journeySteps,
  smootherstep,
} from '../src/game/simulation/journey-steps';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { World, emptyInput } from '../src/game/simulation/world';
import { decodeRecording, encodeRecording } from '../tools/recorded-runs/codec';
import { leaveToward } from '../tools/recorded-runs/drivers';
import { fingerprint } from '../tools/recorded-runs/fingerprint';
import { createWorld, type RunConfig } from '../tools/recorded-runs/recording';
import { recordRun, replayRun } from '../tools/recorded-runs/run';

const build = (journey: boolean, seed = 3) =>
  new World(
    [],
    [],
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    journey ? { journey: true } : undefined,
  );

/** A world that stands `distance` fields east of the centre and crosses one field further east. */
function crossingAt(journey: boolean, distance = 0, seed = 3) {
  const world = build(journey, seed);
  world.mapPosition = { col: distance, row: 0 };
  world.jump({ x: 1, y: 0 });
  return world;
}

/** Steps until the transit ends; the number of steps taken. */
function finish(world: World, each: (steps: number) => void = () => {}) {
  let steps = 0;
  while (world.transit && steps < 2000) {
    world.step(emptyInput());
    steps++;
    each(steps);
  }
  return steps;
}

test('the table holds 61 integers from 350 steps at the centre to 75 at 60 fields', () => {
  expect(JOURNEY_STEPS).toHaveLength(61);
  expect(JOURNEY_STEPS.every((steps) => Number.isInteger(steps))).toBe(true);
  expect([0, 20, 40, 60].map(journeySteps)).toEqual([350, 279, 146, 75]);
  // Never longer when further out, clamped outside 0..60, and the floor of a fractional distance.
  for (let d = 1; d <= 60; d++) expect(JOURNEY_STEPS[d]).toBeLessThanOrEqual(JOURNEY_STEPS[d - 1]);
  expect(journeySteps(-5)).toBe(350);
  expect(journeySteps(500)).toBe(75);
  expect(journeySteps(19.9)).toBe(JOURNEY_STEPS[19]);
  expect(NEXT_FIELD_WAKE_STEPS).toBe(55);
  expect([smootherstep(0), smootherstep(0.5), smootherstep(1)]).toEqual([0, 0.5, 1]);
});

test('a journey lasts exactly the planned steps at distance 0, 20, 40 and 60', () => {
  for (const d of [0, 20, 40, 60]) {
    const world = crossingAt(true, d);
    expect(world.transit!.plannedSteps).toBe(journeySteps(d));
    expect(finish(world)).toBe(journeySteps(d));
    expect(world.transit).toBeNull();
    expect(world.mapPosition).toEqual({ col: d + 1, row: 0 });
  }
});

test('without the option no planned length is set and the crossing is the ordinary one', () => {
  const world = crossingAt(false, 40);
  expect(world.transit!.plannedSteps).toBeUndefined();
  expect(world.transit!.start).toBeUndefined();
  expect(finish(world)).toBeLessThan(100);
});

test('the avatar goes straight to the target, keeps its heading and ends on the arrival point', () => {
  const ordinary = crossingAt(false, 20);
  finish(ordinary);
  const world = crossingAt(true, 20);
  const { start, target } = world.transit!;
  const rotation = world.player.rotation;
  expect(start).toBeDefined();
  const way = { x: target.x - start!.x, y: target.y - start!.y };
  const length = Math.hypot(way.x, way.y);
  let progress = 0;
  finish(world, () => {
    if (!world.transit) return;
    const at = { x: world.player.x - start!.x, y: world.player.y - start!.y };
    // No sideways move: the cross product with the path is zero, and it never goes backwards.
    expect(Math.abs(at.x * way.y - at.y * way.x) / length).toBeLessThan(0.01);
    const along = (at.x * way.x + at.y * way.y) / length;
    expect(along).toBeGreaterThanOrEqual(progress - 1e-6);
    progress = along;
  });
  expect(world.player.rotation).toBe(rotation);
  // On arrival it stands where an ordinary crossing leaves it (that one stops within 5 px).
  expect(
    Math.hypot(world.player.x - ordinary.player.x, world.player.y - ordinary.player.y),
  ).toBeLessThan(5);
});

test('the avatar starts slowly: the first step covers a small share of the way', () => {
  const world = crossingAt(true, 0);
  const { start, target } = world.transit!;
  const total = Math.hypot(target.x - start!.x, target.y - start!.y);
  const covered = () => Math.hypot(world.player.x - start!.x, world.player.y - start!.y) / total;
  // A tenth of the journey's time covers well under a tenth of the way, and the middle half of it.
  for (let step = 1; step <= 35; step++) world.step(emptyInput());
  expect(covered()).toBeGreaterThan(0);
  expect(covered()).toBeLessThan(0.02);
  for (let step = 36; step <= 175; step++) world.step(emptyInput());
  expect(covered()).toBeGreaterThan(0.45);
  expect(covered()).toBeLessThan(0.55);
});

test('the next field ticks only in the last 55 steps', () => {
  const world = crossingAt(true, 40);
  const planned = world.transit!.plannedSteps!;
  const hidden = world as unknown as { tickField: (...args: unknown[]) => void };
  const original = hidden.tickField.bind(world);
  let calls = 0;
  hidden.tickField = (...args) => {
    calls++;
    original(...args);
  };
  const perStep: number[] = [];
  finish(world, () => {
    perStep.push(calls);
    calls = 0;
  });
  expect(perStep).toHaveLength(planned);
  const both = perStep.map((count, index) => (count === 2 ? index + 1 : 0)).filter(Boolean);
  expect(both).toHaveLength(NEXT_FIELD_WAKE_STEPS);
  expect(both[0]).toBe(planned - NEXT_FIELD_WAKE_STEPS + 1);
  expect(both.at(-1)).toBe(planned);
  expect(perStep.filter((count) => count === 1)).toHaveLength(planned - NEXT_FIELD_WAKE_STEPS);
});

test('the next field ticks on every step of an ordinary crossing', () => {
  const world = crossingAt(false, 0);
  const hidden = world as unknown as { tickField: (...args: unknown[]) => void };
  const original = hidden.tickField.bind(world);
  let calls = 0;
  hidden.tickField = (...args) => {
    calls++;
    original(...args);
  };
  const steps = finish(world);
  expect(calls).toBe(steps * 2);
});

test('sticky and the secondary cooldown are frozen during a journey, not in an ordinary crossing', () => {
  for (const journey of [true, false]) {
    const world = crossingAt(journey, 0);
    world.player.status.sticky = 1000;
    world.secondaryCounter = 500;
    let steps = 0;
    while (world.transit && steps < 40) {
      world.step(emptyInput());
      steps++;
    }
    if (journey) {
      expect(world.player.status.sticky).toBe(1000);
      expect(world.secondaryCounter).toBe(500);
    } else {
      expect(world.player.status.sticky).toBeLessThan(1000);
      expect(world.secondaryCounter).toBeLessThan(500);
    }
  }
});

test('an enemy bullet already in flight still hits the player during a journey', () => {
  const world = build(true);
  // As the crossing tests do: the avatar stands near the edge, and the layout follows it.
  world.player.x = 400;
  setFieldFixtureLayout(world);
  // The contact test needs a live enemy in the field the shot is in (a still one, far away).
  const enemy = createTank(
    world.nextId(),
    { ...STARTER, avatar: false, speed: 0, parts: [STARTER.parts[0]] },
    'enemy',
    -300,
    0,
    100,
    100,
  );
  world.currentWrapper.enemies = [enemy];
  world.jump({ x: 1, y: 0 });
  const runtime = world.runtimeFor(world.currentWrapper);
  const before = world.player.life;
  const shot = createProjectile(world.nextId(), {
    owner: -1,
    enemy: true,
    kind: 'shell',
    symbol: 1717,
    x: world.player.x,
    y: world.player.y,
    angle: 0,
    speed: 0,
    damage: 2,
  });
  runtime.bullets.push(shot);
  world.hitTest = (tank) => tank === world.player;
  world.step(emptyInput());
  expect(shot.dead).toBe(true);
  expect(world.player.life).toBeLessThan(before);
});

const config: RunConfig = { seed: 11, localTanks: [], history: [], secondaryHelpSeen: false };
const east = (world: World) => leaveToward(world, 'right');

test('two runs with the option give the same fingerprint, and the replay agrees', () => {
  const journeyConfig: RunConfig = { ...config, journey: true };
  const a = recordRun(journeyConfig, east, { maxFrames: 700 });
  const b = recordRun(journeyConfig, east, { maxFrames: 700 });
  expect(a.fingerprints).toEqual(b.fingerprints);
  expect(encodeRecording(a)).toBe(encodeRecording(b));
  expect(replayRun(decodeRecording(encodeRecording(a)))).toEqual({ ok: true, frames: 700 });
  const world = createWorld(journeyConfig);
  expect(world.journey).toBe(true);
  // The run does cross: the recording is of a journey, not of a field that was never left.
  const replayed = createWorld(journeyConfig);
  for (let i = 0; i < 700; i++) replayed.step(east(replayed));
  expect(replayed.mapPosition.col).toBeGreaterThan(0);
  expect(fingerprint(replayed)).toBe(a.fingerprints.at(-1)!.value);
  // The option changes the run: the same seed without it is another fingerprint.
  const plain = recordRun(config, east, { maxFrames: 700 });
  expect(plain.fingerprints.at(-1)!.value).not.toBe(a.fingerprints.at(-1)!.value);
});

test('the header carries journey only when it is set and reads back', () => {
  const plain = recordRun(config, east, { maxFrames: 10 });
  const header = (text: string) => text.split('\n')[1];
  expect(header(encodeRecording(plain))).not.toContain('journey');
  const journey = recordRun({ ...config, journey: true }, east, { maxFrames: 10 });
  expect(header(encodeRecording(journey))).toContain('"journey":true');
  expect(decodeRecording(encodeRecording(journey)).config.journey).toBe(true);
  expect(decodeRecording(encodeRecording(plain)).config.journey).toBeUndefined();
  const bad = encodeRecording(journey).replace('"journey":true', '"journey":false');
  expect(() => decodeRecording(bad)).toThrow('config.journey');
});

test('every stored recording is written back byte for byte, so its header is unchanged', () => {
  const dir = join(import.meta.dir, '..', 'recordings');
  const files = readdirSync(dir).filter((name) => name.endsWith('.run.txt'));
  expect(files.length).toBeGreaterThan(5);
  for (const name of files) {
    const text = readFileSync(join(dir, name), 'utf8');
    expect(encodeRecording(decodeRecording(text))).toBe(text);
    expect(text.split('\n')[1]).not.toContain('journey');
  }
});
