import { expect, test } from 'bun:test';
import { movementFrom, type Directions } from '../src/game/core/movement';
import type { InputFrame } from '../src/game/core/types';
import { World, emptyInput } from '../src/game/simulation/world';

// Characterization of today's handling (plan section 6, workstream B). Units are per step.
function avatar(classId: number) {
  const world = new World([], [], 1);
  world.player.design = { ...world.player.design, classId };
  return world;
}
function steps(world: World, n: number, change: Partial<InputFrame> & Partial<Directions> = {}) {
  for (let i = 0; i < n; i++) world.step({ ...emptyInput(), ...movementFrom(change), ...change });
}
// Per-tier speed factor: 1, 0.9, 0.8, 0.45, 0.4, 0.3.
const tiers = [
  { classId: 1, accel: 0.6, max: 6, stopSteps: 62 },
  { classId: 2, accel: 0.54, max: 5.4, stopSteps: 55 },
  { classId: 3, accel: 0.48, max: 4.8, stopSteps: 48 },
  { classId: 4, accel: 0.27, max: 2.7, stopSteps: 25 },
  { classId: 5, accel: 0.24, max: 2.4, stopSteps: 22 },
  { classId: 6, accel: 0.18, max: 1.8, stopSteps: 15 },
];

test.each(tiers)(
  'tier $classId accelerates $accel per step to $max and coasts 0.09 per step to rest in $stopSteps steps',
  ({ classId, accel, max, stopSteps }) => {
    const world = avatar(classId);
    steps(world, 1, { right: true });
    expect(world.player.velocity.x).toBeCloseTo(accel, 10);
    steps(world, 8, { right: true });
    // One step before the cap it is still climbing: 9 steps of accel, below the cap.
    expect(world.player.velocity.x).toBeCloseTo(9 * accel, 10);
    expect(world.player.velocity.x).toBeLessThan(max - 1e-9);
    steps(world, 1, { right: true });
    expect(world.player.velocity.x).toBeCloseTo(max, 10);
    steps(world, 1);
    expect(world.player.velocity.x).toBeCloseTo(max - 0.09, 10);
    // The coast-down is the same 0.09 for every tier; below 0.5 the axis snaps to 0.
    steps(world, stopSteps - 2);
    expect(world.player.velocity.x).toBeGreaterThanOrEqual(0.5);
    steps(world, 1);
    expect(world.player.velocity.x).toBe(0);
  },
);

const speed = (world: World) => Math.hypot(world.player.velocity.x, world.player.velocity.y);

test.each(tiers)(
  'tier $classId has the same speed-up, top speed and stop time on a diagonal',
  ({ classId, accel, max, stopSteps }) => {
    const world = avatar(classId);
    for (let step = 1; step <= 14; step++) {
      steps(world, 1, { up: true, left: true });
      expect(speed(world)).toBeCloseTo(Math.min(step * accel, max), 10);
      expect(world.player.velocity.x).toBeCloseTo(world.player.velocity.y, 10);
      expect(world.player.velocity.x).toBeLessThan(0);
    }
    steps(world, stopSteps - 1);
    expect(speed(world)).toBeCloseTo(max - (stopSteps - 1) * 0.09, 10);
    steps(world, 1);
    expect(world.player.velocity).toEqual({ x: 0, y: 0 });
  },
);

test.each(tiers)(
  'tier $classId moves in a straight line exactly as before, to the last bit',
  ({ classId, accel, max, stopSteps }) => {
    for (const [key, axis, other, sign] of [
      ['right', 'x', 'y', 1],
      ['left', 'x', 'y', -1],
      ['down', 'y', 'x', 1],
      ['up', 'y', 'x', -1],
    ] as const) {
      const world = avatar(classId);
      const factor = accel / 0.6;
      let expected = 0;
      for (let step = 0; step < 14; step++) {
        steps(world, 1, { [key]: true });
        expected = Math.max(-6 * factor, Math.min(6 * factor, expected + sign * 0.6 * factor));
        expect(world.player.velocity[axis]).toBe(expected);
        expect(world.player.velocity[other]).toBe(0);
      }
      expect(Math.abs(expected)).toBeCloseTo(max, 10);
      for (let step = 0; step < stopSteps; step++) {
        steps(world, 1);
        expected -= Math.sign(expected) * 0.09;
        if (Math.abs(expected) < 0.5) expected = 0;
        expect(world.player.velocity[axis]).toBe(expected);
      }
      expect(expected).toBe(0);
    }
  },
);

test('turning a corner: the old way coasts down while the new one speeds up, within the top speed', () => {
  const world = avatar(1);
  steps(world, 2, { right: true });
  steps(world, 1, { down: true });
  expect(world.player.velocity.x).toBeCloseTo(1.2 - 0.09, 10);
  expect(world.player.velocity.y).toBeCloseTo(0.6, 10);
  steps(world, 12, { right: true });
  steps(world, 1, { down: true });
  // 5.91 across and 0.6 along would be 5.94: still under the top speed of 6.
  expect(world.player.velocity.x).toBeCloseTo(5.91, 10);
  expect(world.player.velocity.y).toBeCloseTo(0.6, 10);
  for (let step = 0; step < 80; step++) {
    steps(world, 1, { down: true });
    expect(speed(world)).toBeLessThanOrEqual(6 + 1e-10);
  }
  expect(world.player.velocity).toEqual({ x: 0, y: 6 });
});

test('adding a second key turns toward the diagonal without ever passing the top speed', () => {
  const world = avatar(1);
  steps(world, 12, { right: true });
  for (let step = 0; step < 80; step++) {
    steps(world, 1, { right: true, down: true });
    expect(speed(world)).toBeLessThanOrEqual(6 + 1e-10);
  }
  expect(world.player.velocity.x).toBeCloseTo(6 * Math.SQRT1_2, 10);
  expect(world.player.velocity.y).toBeCloseTo(6 * Math.SQRT1_2, 10);
});

test('opposite keys together hold the current velocity, and reversing brakes at the acceleration rate', () => {
  const world = avatar(1);
  steps(world, 4, { right: true });
  expect(world.player.velocity.x).toBeCloseTo(2.4, 10);
  // Both pressed: the input counts as held, so neither acceleration nor coast-down applies.
  steps(world, 4, { right: true, left: true });
  expect(world.player.velocity.x).toBeCloseTo(2.4, 10);
  steps(world, 1, { left: true });
  expect(world.player.velocity.x).toBeCloseTo(1.8, 10);
});

test('an axis held against itself keeps its speed while the other is driven, within the top speed', () => {
  const world = avatar(1);
  steps(world, 4, { right: true });
  steps(world, 2, { right: true, left: true, down: true });
  expect(world.player.velocity.x).toBeCloseTo(2.4, 10);
  expect(world.player.velocity.y).toBeCloseTo(1.2, 10);
  steps(world, 20, { right: true, left: true, down: true });
  expect(speed(world)).toBeCloseTo(6, 10);
});

test('sticky caps speed at 0.3 of the normal top speed, in every direction', () => {
  const world = avatar(1);
  world.player.status.sticky = 100;
  steps(world, 12, { right: true });
  expect(world.player.velocity.x).toBeCloseTo(1.8, 10);
  const diagonal = avatar(1);
  diagonal.player.status.sticky = 100;
  steps(diagonal, 12, { right: true, down: true });
  expect(speed(diagonal)).toBeCloseTo(1.8, 10);
});

test('tiers 1 to 3 face the aim point around the stage center every step, whatever they do', () => {
  for (const classId of [1, 2, 3]) {
    const world = avatar(classId);
    world.player.velocity = { x: 5, y: 0 };
    steps(world, 1, { aim: { x: 375, y: 325 } });
    expect(world.player.rotation).toBe(45);
    steps(world, 1, { aim: { x: 275, y: 125 }, left: true });
    expect(world.player.rotation).toBe(-90);
  }
});

test('tiers 4 to 6 ignore the aim point and turn by velocity length / 4 degrees per step', () => {
  for (const [classId, max] of [
    [4, 2.7],
    [5, 2.4],
    [6, 1.8],
  ]) {
    const world = avatar(classId);
    world.player.rotation = 0;
    world.player.velocity = { x: 0, y: max };
    steps(world, 1, { down: true, aim: { x: 0, y: 0 } });
    expect(world.player.rotation).toBeCloseTo(max / 4, 10);
  }
  // At top speed on a diagonal the velocity is no longer, so the hull turns no faster.
  const diagonal = avatar(4);
  steps(diagonal, 12, { up: true, left: true });
  diagonal.player.rotation = 0;
  steps(diagonal, 1, { up: true, left: true });
  expect(diagonal.player.rotation).toBeCloseTo(-2.7 / 4, 10);
});

test('a stationary heavy tank does not turn, and its rotation wraps at 180 degrees', () => {
  const still = avatar(5);
  still.player.rotation = 30;
  steps(still, 5, { aim: { x: 0, y: 0 } });
  expect(still.player.rotation).toBe(30);
  const wrap = avatar(4);
  wrap.player.rotation = 179.8;
  wrap.player.velocity = { x: -2.7, y: -0.05 };
  steps(wrap, 1, { left: true });
  expect(wrap.player.rotation).toBeCloseTo(-179.52488426918046, 10);
});
