import { describe, expect, test } from 'bun:test';
import type { TankDesign } from '../src/game/core/types';
import { ENEMIES } from '../src/game/data/catalog';
import { CHECKPOINT_VERSION, captureCheckpoint } from '../src/game/simulation/checkpoint';
import { STAT_FORMULA_VERSION } from '../src/game/simulation/tank-stats';
import { World, emptyInput } from '../src/game/simulation/world';

const custom: TankDesign = { ...ENEMIES[0], id: 'custom-enemy', name: 'Custom enemy' };

function cross(world: World, col: number) {
  world.jump({ x: col, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
}

/** A run two fields from the start, at level 1, firing in a field with enemies. */
function played() {
  const world = new World([custom], [], 17);
  cross(world, 1);
  cross(world, 1);
  world.growth = world.growthLength;
  world.step(emptyInput());
  expect(world.mode).toBe('upgrade');
  world.selectUpgrade(world.offers[0]);
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  for (let i = 0; i < 60; i++) world.step({ ...emptyInput(), fire: true });
  world.growth = 7;
  world.player.life -= 3;
  return world;
}

describe('captureCheckpoint', () => {
  test('is plain JSON', () => {
    const checkpoint = captureCheckpoint(played());
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
  });

  test('holds the player, the run, the map, the random state and the versions', () => {
    const world = played();
    const checkpoint = captureCheckpoint(world);
    expect(checkpoint.version).toBe(CHECKPOINT_VERSION);
    expect(checkpoint.statFormulaVersion).toBe(STAT_FORMULA_VERSION);
    expect(checkpoint.rng).toBe(world.rng.state);
    expect(checkpoint.level).toBe(1);
    expect(checkpoint.history).toEqual(world.progression.history);
    expect(checkpoint.tank).toEqual({ design: world.player.design, life: world.player.life });
    expect(checkpoint.growth).toBe(7);
    expect(checkpoint.unlockedParts).toEqual([...world.unlockedParts]);
    expect(checkpoint.stats).toEqual(world.stats);
    expect(checkpoint.map.position).toEqual({ col: 2, row: 0 });
    expect(checkpoint.map.cameFrom).toEqual({ col: 1, row: 0 });
    expect(checkpoint.map.fields.map(({ col, row }) => [col, row])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(checkpoint.map.fields[0]).toEqual({
      col: 0,
      row: 0,
      scale: 1,
      cleared: true,
      boss: false,
      tutorial: 1,
      destroyed: false,
    });
    expect(checkpoint.map.connections).toEqual([...world.connections.values()]);
    expect(checkpoint.enemySources.localTanks).toEqual(world.localTanks);
    const { roster } = checkpoint.enemySources;
    expect(new Map(roster.units.map(({ key, tanks }) => [key, tanks]))).toEqual(world.roster.units);
    expect(roster.units.length).toBeGreaterThan(0);
    expect([roster.stage, roster.traversed, roster.tenLoaded]).toEqual([1, 2, false]);
  });

  test('holds no shots, pickups or effects', () => {
    const world = played();
    world.dropBubbles({ x: 0, y: 0 }, 5);
    world.addEffect({ x: 0, y: 0 }, 'burst', 10, 0xffffff, 10);
    expect(world.bullets.length).toBeGreaterThan(0);
    expect(world.pickups.length).toBeGreaterThan(0);
    const busy = captureCheckpoint(world);
    world.bullets = [];
    world.pickups = [];
    world.effectEngine.clear();
    expect(captureCheckpoint(world)).toStrictEqual(busy);
  });

  test('changes nothing and shares nothing with the run', () => {
    const world = played();
    const rng = world.rng.state;
    const checkpoint = captureCheckpoint(world);
    expect(world.rng.state).toBe(rng);
    const copy = structuredClone(checkpoint);
    world.stats.kills += 5;
    // Parts can be the built-in tanks' own objects, so they are compared and never written.
    expect(checkpoint.history[1].parts[0]).not.toBe(world.progression.history[1].parts[0]);
    world.progression.history[1].name = 'changed';
    world.localTanks[0].name = 'changed';
    world.roster.units.values().next().value!.push(custom);
    world.mapPosition.col = 9;
    expect(checkpoint).toStrictEqual(copy);
  });

  test('leaves out the draws of an open edit menu', () => {
    const world = played();
    world.command({ type: 'pause' });
    const before = captureCheckpoint(world);
    world.command({ type: 'open-edit-offers' });
    expect(world.rng.state).not.toBe(before.rng);
    expect(captureCheckpoint(world)).toStrictEqual(before);
  });
});
