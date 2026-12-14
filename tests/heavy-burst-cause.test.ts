import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import type { Projectile } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { tickBullet } from '../src/game/simulation/projectiles';
import { fixtureEnemy } from './fixtures/fixture-enemy';
import { World, emptyInput } from '../src/game/simulation/world';

function setup(struckPart: boolean) {
  const world = new World([], [], 10);
  world.fxEnabled = true;
  const target = fixtureEnemy(world.nextId(), { ...STARTER, avatar: false, life: 100 });
  world.field.enemies = [target];
  importActorFixtures(world);
  world.hitTest = (tank) => tank === target;
  // A shield or forcefield contact touches no single part (decision 156).
  world.hitPart = () => struckPart;
  return { world, target };
}
function heavy(world: World, options: Partial<Projectile> = {}) {
  const bullet = createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    damage: 10,
    radius: 6,
    ...options,
  });
  world.runtimeFor(world.field).bullets.push(bullet);
  return bullet;
}
const bursts = (world: World) => world.drainFx().filter((r) => r.kind === 'burst');

test('a heavy shot that hits an unshielded tank ends with one burst, cause hit', () => {
  const { world } = setup(true);
  const bullet = heavy(world);
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('hit');
  expect(found[0].size).toBe(6);
});

test('a heavy shot stopped by a shield ends with one burst, cause neutralised', () => {
  const { world } = setup(false);
  const bullet = heavy(world);
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('neutralised');
});

test('a heavy shot that flies out of bounds ends with one burst, cause leave', () => {
  const { world } = setup(true);
  world.hitTest = () => false;
  const bullet = heavy(world, { x: 100000, y: 100000 });
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('leave');
});

test('a heavy shot whose life runs out leaves, and a removal with no cause is neutralised', () => {
  const { world } = setup(true);
  const spent = heavy(world, { life: 1 });
  tickBullet(world, spent, emptyInput());
  world.removeBullet(spent);
  const plain = heavy(world);
  world.removeBullet(plain);
  expect(bursts(world).map((r) => r.cause)).toEqual(['leave', 'neutralised']);
});

test('a light shot emits no burst', () => {
  const { world } = setup(true);
  const bullet = heavy(world, { radius: 3 });
  world.removeBullet(bullet);
  expect(bursts(world)).toEqual([]);
});
