import { expect, test } from 'bun:test';
import {
  ARENA_SPAWN_DISTANCE,
  arenaPlace,
  arenaTank,
  drivableInArena,
} from '../src/game/core/arena-setup';
import { AVATARS, ENEMIES, STARTER } from '../src/game/data/catalog';
import { PACES, SlowMotion } from '../src/game/services/slow-motion';
import { fitsInField } from '../src/game/simulation/arena';

test('the paces are off, half, quarter and tenth speed', () => {
  expect([...PACES]).toEqual([1, 2, 4, 10]);
});

test('at the normal pace every stage step moves the world and the picture blends as ever', () => {
  const slow = new SlowMotion();
  for (let i = 0; i < 5; i++) expect(slow.tick(1)).toBe(true);
  expect(slow.blend(0.4)).toBe(0.4);
});

test.each([2, 4, 10] as const)(
  'one stage step in %i moves the world, and the picture blends over them all',
  (pace) => {
    const slow = new SlowMotion();
    const moved = Array.from({ length: 3 * pace }, () => slow.tick(pace));
    expect(moved.filter(Boolean)).toHaveLength(3);
    expect(moved.indexOf(true)).toBe(pace - 1);
    // Right after a world step the picture starts again at the step before it.
    expect(slow.blend(0)).toBe(0);
    slow.tick(pace);
    expect(slow.blend(0.5)).toBeCloseTo(1.5 / pace, 10);
    // Switched off, the very next stage step moves the world.
    expect(slow.tick(1)).toBe(true);
    expect(slow.blend(0.25)).toBe(0.25);
  },
);

test('changing to a faster slow pace never leaves the picture beyond the latest step', () => {
  const slow = new SlowMotion();
  for (let i = 0; i < 8; i++) slow.tick(10);
  expect(slow.tick(2)).toBe(true);
  expect(slow.blend(0.99)).toBeLessThan(1);
});

test('what the screen places is inside the field and away from the player, wherever it is', () => {
  for (const player of [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: -30, y: 40 },
    { x: 5000, y: -9000 },
  ]) {
    const at = arenaPlace(player, ARENA_SPAWN_DISTANCE);
    expect(Math.hypot(at.x, at.y)).toBeCloseTo(ARENA_SPAWN_DISTANCE, 8);
    expect(Math.hypot(at.x - player.x, at.y - player.y)).toBeGreaterThanOrEqual(
      ARENA_SPAWN_DISTANCE - 0.001,
    );
    for (const design of ENEMIES) expect(fitsInField(design, at, 1), design.id).toBe(true);
    expect([Object.is(at.x, -0), Object.is(at.y, -0)]).toEqual([false, false]);
  }
});

test('with the player in the middle, it is placed to the left, clear of the panel', () => {
  expect(arenaPlace({ x: 0, y: 0 }, ARENA_SPAWN_DISTANCE)).toEqual({
    x: -ARENA_SPAWN_DISTANCE,
    y: 0,
  });
});

test('the arena drives the last tank of the saved progression, or the basic one', () => {
  expect(arenaTank([], STARTER)).toBe(STARTER);
  expect(arenaTank([STARTER, AVATARS[3]], STARTER)).toBe(AVATARS[3]);
});

test('a tank a caller chose is driven in place of the last one', () => {
  expect(arenaTank([STARTER, AVATARS[3]], STARTER, AVATARS[5])).toBe(AVATARS[5]);
  expect(arenaTank([], STARTER, AVATARS[5])).toBe(AVATARS[5]);
  expect(arenaTank([AVATARS[3]], STARTER, null)).toBe(AVATARS[3]);
});

test('the arena drives player tanks, not enemy ones', () => {
  expect(AVATARS.every(drivableInArena)).toBe(true);
  expect(ENEMIES.some(drivableInArena)).toBe(false);
});
