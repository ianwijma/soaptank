import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import type { Projectile } from '../src/game/core/types';
import { censusOf } from '../src/game/simulation/entity-census';
import { World } from '../src/game/simulation/world';

const bullet = (world: World, kind: Projectile['kind'] = 'shell'): Projectile => ({
  uid: world.nextId(),
  owner: -1,
  enemy: true,
  x: 0,
  y: 0,
  angle: 0,
  heading: 0,
  speed: 0,
  damage: 1,
  radius: 2,
  kind,
  age: 0,
  life: 100,
  explode: 0,
  hit: new Set(),
  targetId: null,
  dead: false,
  symbol: 0,
  orbit: 0,
});

test('a new world holds only the player', () => {
  const census = censusOf(new World([], [], 1));
  expect(census.tanks).toBe(1);
  expect(census['tanks.player']).toBe(1);
  expect(census['tanks.enemies']).toBeUndefined();
  expect(census.bullets).toBeUndefined();
  expect(census.bubbles).toBeUndefined();
});

test('counts enemies by design, shots by kind and bubbles, without changing the world', () => {
  const world = new World([], [], 1);
  const enemyDesign = { ...STARTER, avatar: false, id: 'census-enemy' };
  world.spawnEnemy(enemyDesign, { x: 100, y: 100 });
  world.spawnEnemy(enemyDesign, { x: 150, y: 100 });
  world.bullets.push(bullet(world), bullet(world), bullet(world, 'seeker'));
  world.pickups.push(
    {
      uid: world.nextId(),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      value: 1,
      rotation: 0,
      scattering: false,
      collected: false,
      forced: false,
      dead: false,
    },
    {
      uid: world.nextId(),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      value: 1,
      rotation: 0,
      scattering: false,
      collected: true,
      forced: false,
      dead: false,
    },
  );
  const before = JSON.stringify([world.field.enemies.length, world.bullets.length]);
  const census = censusOf(world);
  expect(census['tanks.enemies']).toBe(2);
  expect(census.tanks).toBe(3);
  expect(census['enemy:census-enemy']).toBe(2);
  expect(census.bullets).toBe(3);
  expect(census['bullet:shell']).toBe(2);
  expect(census['bullet:seeker']).toBe(1);
  expect(census.bubbles).toBe(1);
  expect(JSON.stringify([world.field.enemies.length, world.bullets.length])).toBe(before);
});

test('sampling a field that has no runtime yet does not make one', () => {
  const world = new World([], [], 1);
  world.jump({ x: 1, y: 0 });
  const next = world.transit?.next;
  expect(next).toBeDefined();
  const had = world.peekRuntime(next!) !== undefined;
  censusOf(world);
  expect(world.peekRuntime(next!) !== undefined).toBe(had);
});

test('only the five most numerous enemy designs get their own count', () => {
  const world = new World([], [], 1);
  for (let design = 0; design < 7; design++)
    for (let n = 0; n <= design; n++)
      world.spawnEnemy({ ...STARTER, avatar: false, id: `d${design}` }, { x: 100, y: 100 });
  const census = censusOf(world);
  const keys = Object.keys(census).filter((key) => key.startsWith('enemy:'));
  expect(keys.sort()).toEqual(['enemy:d2', 'enemy:d3', 'enemy:d4', 'enemy:d5', 'enemy:d6']);
  expect(census['tanks.enemies']).toBe(28);
});
