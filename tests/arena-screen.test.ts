import { expect, test } from 'bun:test';
import { ARENA_SPAWN_DISTANCE, arenaPlace, arenaTank } from '../src/game/core/arena-setup';
import { AVATARS, ENEMIES, STARTER } from '../src/game/data/catalog';
import { SLOW_MOTION_FACTOR, SlowMotion } from '../src/game/services/slow-motion';
import { fitsInField } from '../src/game/simulation/arena';

test('at the normal pace every stage step moves the world and the picture blends as ever', () => {
  const pace = new SlowMotion();
  for (let i = 0; i < 5; i++) expect(pace.tick(false)).toBe(true);
  expect(pace.blend(0.4)).toBe(0.4);
});

test('slow motion moves the world once in several stage steps, and blends over them all', () => {
  const pace = new SlowMotion();
  const moved = Array.from({ length: 3 * SLOW_MOTION_FACTOR }, () => pace.tick(true));
  expect(moved.filter(Boolean)).toHaveLength(3);
  expect(moved.indexOf(true)).toBe(SLOW_MOTION_FACTOR - 1);
  // Right after a world step the picture starts again at the step before it.
  expect(pace.blend(0)).toBe(0);
  pace.tick(true);
  expect(pace.blend(0.5)).toBeCloseTo(1.5 / SLOW_MOTION_FACTOR, 10);
  // Switched off, the very next stage step moves the world.
  expect(pace.tick(false)).toBe(true);
  expect(pace.blend(0.25)).toBe(0.25);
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

test('the arena drives the last tank of the saved progression, or the basic one', () => {
  expect(arenaTank([], STARTER)).toBe(STARTER);
  expect(arenaTank([STARTER, AVATARS[3]], STARTER)).toBe(AVATARS[3]);
});
