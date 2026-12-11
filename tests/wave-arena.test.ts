import { expect, test } from 'bun:test';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { fieldRadius } from '../src/game/core/field-radius';
import { waveCounterText } from '../src/game/core/hud';
import { Random } from '../src/game/core/math';
import { ENEMIES } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import {
  ARENA_BADGE,
  ARENA_REWARD,
  ARENA_SCALE,
  ARENA_WAVE_COUNT,
  ARENA_WAVE_GAP,
  arenaWaveDesigns,
  rollWaveArena,
} from '../src/game/simulation/wave-arena';
import { matchesRule } from '../src/game/simulation/waves';
import { World, emptyInput } from '../src/game/simulation/world';

/** A world after the first boss, on its way into an unvisited field 31 away: the first draw is `roll`. */
function jumpIntoField(roll: number, tier = 6, col = 30) {
  const world = new World([], [], 781);
  world.bossDefeated = true;
  world.enemyFire = false;
  world.player.design = { ...world.player.design, classId: tier };
  world.mapPosition = { col, row: 0 };
  const real = world.rng.next.bind(world.rng);
  let first = true;
  world.rng.next = () => {
    if (!first) return real();
    first = false;
    return roll;
  };
  world.jump({ x: 1, y: 0 });
  return world;
}
function arenaWorld() {
  const world = jumpIntoField(0);
  while (world.transit) world.step(emptyInput());
  return world;
}
const frames = (world: World, count: number) => {
  for (let i = 0; i < count; i++) world.step(emptyInput());
};
const tiersOf = (world: World) => world.field.enemies.map((tank) => tank.design.classId).sort();
/** Moves the avatar to `x` on the x axis, as the camera would. */
function driveTo(world: World, x: number) {
  world.shiftFieldObjects({ x: x - world.player.x, y: -world.player.y });
}
/**
 * Kills the wave and steps once, so the arena sees the field empty. The tanks drop nothing: their
 * bubbles would fill the growth bar and open the upgrade menu, which stops the frames.
 */
function clearWave(world: World) {
  for (const enemy of [...world.field.enemies]) {
    enemy.reward = 0;
    world.kill(enemy);
  }
  frames(world, 1);
}

test('the arena is rolled after the first boss, from distance 25, six in a hundred', () => {
  expect(rollWaveArena(24.9, new Random(1))).toBe(false);
  const low = { next: () => 0.05 } as Random;
  const high = { next: () => 0.06 } as Random;
  expect(rollWaveArena(25, low)).toBe(true);
  expect(rollWaveArena(25, high)).toBe(false);
  // Under the minimum distance no number is drawn.
  let draws = 0;
  const counting = { next: () => (draws++, 0) } as Random;
  expect(rollWaveArena(24, counting)).toBe(false);
  expect(draws).toBe(0);

  const arena = jumpIntoField(0).transit!.next;
  expect(arena.scale).toBe(ARENA_SCALE);
  expect(arena.scale).toBe(2);
  expect(arena.boss).toBe(false);
  expect(arena.enemies).toHaveLength(0);
  expect(fieldRadius(arena)).toBe(2 * FIELD_RADIUS);
  // A roll above the chance, and a field nearer than 25, are ordinary fields.
  expect(jumpIntoField(0.5).waveArena).toBeNull();
  expect(jumpIntoField(0, 6, 20).waveArena).toBeNull();
  // Before the first boss there is no arena.
  const early = new World([], [], 781);
  early.mapPosition = { col: 30, row: 0 };
  early.rng.next = () => 0;
  early.jump({ x: 1, y: 0 });
  expect(early.waveArena).toBeNull();
});

test('a boss field is never an arena', () => {
  // A tier 7 tank rolls the boss first (0 is under its chance); the arena is not rolled after it.
  const world = jumpIntoField(0, 7);
  expect(world.transit!.next.boss).toBe(true);
  expect(world.waveArena).toBeNull();
});

test('the six waves: their order and counts', () => {
  const rng = new Random(7);
  const kinds = (wave: number) => {
    const designs = arenaWaveDesigns(wave, rng);
    const tiers = designs.map((tank) => tank.classId);
    return { count: designs.length, tiers: [...new Set(tiers)].sort(), designs };
  };
  expect(ARENA_WAVE_COUNT).toBe(6);
  expect(kinds(1)).toMatchObject({ count: 6, tiers: [5] });
  // No built-in tier 6 enemy exists: the nearest tier (5) stands in, plus one mini boss.
  const two = kinds(2);
  expect(two.count).toBe(5);
  // The stand-in is itself a mini boss by the rule, so all five match; the key is the wave's.
  expect(two.designs.some((tank) => matchesRule(tank, rules.OpenMiniBoss))).toBe(true);
  expect(kinds(3)).toMatchObject({ count: 3, tiers: [7] });
  expect(kinds(4)).toMatchObject({ count: 4 });
  expect(kinds(4).designs.filter((tank) => tank.classId === 7)).toHaveLength(2);
  expect(kinds(5)).toMatchObject({ count: 2, tiers: [8] });
  const six = kinds(6);
  expect(six.count).toBe(4);
  expect(six.designs.filter((tank) => matchesRule(tank, rules.Tier8Unit))).toHaveLength(1);
  expect(six.designs.filter((tank) => matchesRule(tank, rules.Tier7MiniBoss))).toHaveLength(2);
  expect(six.designs.filter((tank) => matchesRule(tank, rules.Tier8MiniBoss))).toHaveLength(1);
  for (const wave of [1, 2, 3, 4, 5, 6])
    for (const design of kinds(wave).designs) expect(ENEMIES).toContain(design);
});

test('waves start in order, each 150 frames after the one before is cleared', () => {
  const world = arenaWorld();
  const arena = world.waveArena!;
  expect(arena.wave).toBe(0);
  frames(world, 1);
  expect(arena.wave).toBe(1);
  expect(world.field.enemies).toHaveLength(6);
  expect(tiersOf(world)).toEqual([5, 5, 5, 5, 5, 5]);
  expect(world.waveArenaReadout()).toEqual({ wave: 1, waves: 6, countdown: 0 });
  // Nothing new while the wave is up, however long.
  frames(world, 200);
  expect(arena.wave).toBe(1);
  clearWave(world);
  expect(arena.timer).toBe(ARENA_WAVE_GAP);
  frames(world, ARENA_WAVE_GAP - 1);
  expect(arena.wave).toBe(1);
  expect(world.field.enemies).toHaveLength(0);
  frames(world, 1);
  expect(arena.wave).toBe(2);
  expect(world.field.enemies).toHaveLength(5);
  // Wave 3 is three tier 7 tanks.
  clearWave(world);
  frames(world, ARENA_WAVE_GAP);
  expect(arena.wave).toBe(3);
  expect(tiersOf(world)).toEqual([7, 7, 7]);
  // The field is not completed between waves, and no edit slider opened for it.
  clearWave(world);
  frames(world, 20);
  expect(world.field.cleared).toBe(false);
  expect(world.stats.completed).toBe(0);
});

test('the exits stay closed until the sixth wave is cleared', () => {
  const world = arenaWorld();
  const radius = fieldRadius(world.field);
  frames(world, 1);
  expect(world.waveArenaClosed(world.field)).toBe(true);
  // Driven far past the wall: held at it, no crossing starts.
  driveTo(world, radius + 120);
  expect(Math.hypot(world.player.x, world.player.y)).toBeGreaterThan(radius);
  frames(world, 1);
  expect(world.transit).toBeNull();
  expect(Math.hypot(world.player.x, world.player.y)).toBeLessThanOrEqual(radius + 1e-6);
  expect(Math.hypot(world.player.x, world.player.y)).toBeGreaterThan(radius - 5);
  for (let wave = 1; wave <= 5; wave++) {
    clearWave(world);
    frames(world, ARENA_WAVE_GAP);
  }
  expect(world.waveArena!.wave).toBe(6);
  expect(world.waveArenaClosed(world.field)).toBe(true);
  clearWave(world);
  // Open: the sixth is cleared.
  expect(world.waveArenaClosed(world.field)).toBe(false);
  expect(world.waveArenaReadout()).toBeNull();
  driveTo(world, radius + 120);
  frames(world, 1);
  expect(world.transit).not.toBeNull();
});

test('clearing the sixth wave drops the bubbles, awards the badge and clears the field', () => {
  const world = arenaWorld();
  frames(world, 1);
  for (let wave = 1; wave <= 5; wave++) {
    clearWave(world);
    frames(world, ARENA_WAVE_GAP);
  }
  expect(world.achievements.has(ARENA_BADGE)).toBe(false);
  const before = world.stats.completed;
  expect(world.pickups.length).toBe(0);
  clearWave(world);
  expect(world.achievements.has(ARENA_BADGE)).toBe(true);
  expect(ARENA_BADGE).toBe('Arena Badge');
  const dropped = world.pickups.reduce((sum, pickup) => sum + pickup.value, 0);
  expect(dropped).toBeGreaterThanOrEqual(ARENA_REWARD * 0.9);
  expect(world.field.cleared).toBe(true);
  expect(world.stats.completed).toBe(before + 1);
});

test('dying inside throws the tank out and the arena starts over when met again', () => {
  const world = arenaWorld();
  frames(world, 1);
  const key = '31,0';
  expect(world.waveArena!.wave).toBe(1);
  world.player.life = 0;
  frames(world, 1);
  // The normal death rule ran (a tank at level 0 is thrown to a field) and a crossing began.
  expect(world.transit).not.toBeNull();
  while (world.transit) frames(world, 1);
  expect(world.waveArena).toBeNull();
  expect(world.arenaSites.has(key)).toBe(true);
  expect(world.cache.get(31, 0)).toBeUndefined();
  // Met again: an arena at wave 0, with no roll needed.
  world.mapPosition = { col: 30, row: 0 };
  world.jump({ x: 1, y: 0 });
  while (world.transit) frames(world, 1);
  expect(world.waveArena).not.toBeNull();
  expect(world.waveArena!.wave).toBe(0);
  expect(world.field.enemies).toHaveLength(0);
  frames(world, 1);
  expect(world.field.enemies).toHaveLength(6);
});

test('a reload after a death in the arena keeps the arena: it starts over when met again (decision 46)', () => {
  const world = arenaWorld();
  frames(world, 1);
  world.player.life = 0;
  frames(world, 1);
  while (world.transit) frames(world, 1);
  expect(world.arenaSites.has('31,0')).toBe(true);
  const saved = captureCheckpoint(world);
  if (!saved.safe) throw new Error(saved.reason);
  const result = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
  if (!result.ok) throw new Error(result.reason);
  const back = result.world;
  expect(back.arenaSites.has('31,0')).toBe(true);
  back.enemyFire = false;
  // Met again, the cell is an arena at wave 0, not a normal wave or a boss.
  back.mapPosition = { col: 30, row: 0 };
  back.jump({ x: 1, y: 0 });
  while (back.transit) frames(back, 1);
  expect(back.waveArena).not.toBeNull();
  expect(back.waveArena!.wave).toBe(0);
});

test('a death above level 0 downgrades the tank and still throws it out', () => {
  const world = arenaWorld();
  frames(world, 1);
  world.progression.level = 1;
  world.player.life = 0;
  frames(world, 1);
  expect(world.progression.level).toBe(0);
  expect(world.transit).not.toBeNull();
  while (world.transit) frames(world, 1);
  expect(world.waveArena).toBeNull();
  expect(world.arenaSites.has('31,0')).toBe(true);
});

test('the counter text and the closed-exit flag are frame data for the renderer', () => {
  const world = arenaWorld();
  frames(world, 1);
  const readout = world.waveArenaReadout()!;
  expect(waveCounterText(readout)).toBe('Wave 1 of 6');
  expect(world.waveArenaClosed(world.field)).toBe(true);
  expect(world.waveArenaClosed(world.fields.get('0,0')!)).toBe(false);
});

test('nothing is saved inside the arena', () => {
  const world = arenaWorld();
  frames(world, 1);
  expect(world.insideWaveArena).toBe(true);
  expect(captureCheckpoint(world)).toEqual({ safe: false, reason: 'wave-arena' });
  world.pause();
  expect(captureCheckpoint(world)).toEqual({ safe: false, reason: 'wave-arena' });
  world.resume();
  for (let wave = 1; wave <= 5; wave++) {
    clearWave(world);
    frames(world, ARENA_WAVE_GAP);
  }
  clearWave(world);
  expect(captureCheckpoint(world).safe).toBe(true);
});

test('an unfinished arena met again is never a boss field, even when the boss roll comes up', () => {
  const world = new World([], [], 781);
  world.bossDefeated = true;
  world.enemyFire = false;
  world.player.design = { ...world.player.design, classId: 7 };
  world.mapPosition = { col: 30, row: 0 };
  world.arenaSites.add('31,0');
  const real = world.rng.next.bind(world.rng);
  let first = true;
  world.rng.next = () => {
    if (!first) return real();
    first = false;
    return 0;
  };
  world.jump({ x: 1, y: 0 });
  expect(world.waveArena).not.toBeNull();
  expect(world.transit!.next.boss).toBe(false);
  expect(world.field.enemies.some((tank) => tank.boss)).toBe(false);
});
