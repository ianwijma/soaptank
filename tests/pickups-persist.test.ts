import { expect, test } from 'bun:test';
import { importPickupFixtures } from './fixtures/pickup-attachments';
import type { Pickup } from '../src/game/core/types';
import { collectPickups } from '../src/game/simulation/pickups';
import { WaveArena } from '../src/game/simulation/wave-arena';
import { World, emptyInput } from '../src/game/simulation/world';

function cross(world: World, x: number) {
  world.jump({ x, y: 0 });
  for (let frame = 0; frame < 400 && world.transit; frame++) world.step(emptyInput());
  expect(world.transit).toBeNull();
}

function lie(world: World, x: number, y: number, options: Partial<Pickup> = {}): Pickup {
  const value: Pickup = {
    uid: world.nextId(),
    x,
    y,
    value: 5,
    vx: 0,
    vy: 0,
    rotation: 0,
    scattering: false,
    collected: false,
    forced: false,
    dead: false,
    ...options,
  };
  world.pickups.push(value);
  importPickupFixtures(world);
  return value;
}

function setup() {
  const world = new World([], [], 5);
  world.invulnerable = true;
  world.hitTest = () => false;
  cross(world, 1);
  return world;
}

test('XP lying in an uncleared field is still there, at the same place, when the player returns', () => {
  const world = setup();
  const a = lie(world, 120, -80);
  const b = lie(world, -60, 40, { value: 1 });
  cross(world, -1);
  expect(world.pickups).toEqual([]);
  expect([...world.pickupDisplays.owned(world.fields.get('1,0')!)]).toEqual([]);
  cross(world, 1);
  expect(world.pickups).toEqual([a, b]);
  expect(world.pickups.map((p) => [p.x, p.y, p.value])).toEqual([
    [120, -80, 5],
    [-60, 40, 1],
  ]);
  expect([...world.pickupDisplays.owned(world.currentWrapper)]).toEqual([a, b]);
  // And it is collectable.
  world.hitTest = (_, x) => x === 120;
  const before = world.stats.collected;
  collectPickups(world);
  expect(world.stats.collected).toBe(before + 1);
  expect(world.pickups).toEqual([b]);
});

test('XP lying in a completed field stays too', () => {
  const world = setup();
  world.field.enemies = [];
  for (let frame = 0; frame < 5 && !world.fieldVisit.completed; frame++) world.step(emptyInput());
  expect(world.fieldVisit.completed).toBe(true);
  // Out of the pull's reach (100 pixels) of the player, and not forced.
  const a = lie(world, world.player.x - 250, world.player.y);
  cross(world, -1);
  expect(world.pickups).toEqual([]);
  const collected = world.stats.collected;
  // The cleared field pulls its XP in again on the return (the visit completes at once), so the
  // bubble is restored, flies to the player and is collected.
  world.jump({ x: 1, y: 0 });
  expect(world.runtimeFor(world.transit!.next).pickups).toEqual([a]);
  for (let frame = 0; frame < 400 && world.transit; frame++) world.step(emptyInput());
  expect(a.dead).toBe(true);
  expect(world.stats.collected).toBe(collected + 1);
});

test('a collected bubble is not stored, and a second trip does not duplicate XP', () => {
  const world = setup();
  const a = lie(world, 10, 10);
  const gone = lie(world, 20, 20);
  gone.dead = true;
  cross(world, -1);
  cross(world, 1);
  expect(world.pickups).toEqual([a]);
  cross(world, -1);
  cross(world, 1);
  expect(world.pickups).toEqual([a]);
});

test('a wave arena that is left unfinished starts over and loses its XP', () => {
  const world = setup();
  world.waveArena = new WaveArena(world.currentWrapper);
  lie(world, 10, 10);
  cross(world, -1);
  expect(world.pickups).toEqual([]);
  expect(world.cache.get(1, 0)).toBeUndefined();
});
