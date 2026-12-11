import { expect, test } from 'bun:test';
import { BOSSES } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';

// Review 2, P1: a boss field met again from the cache is still a boss field.

test('leaving a boss field alive and returning keeps it a boss field, and its win counts', () => {
  const world = new World([], [], 91);
  world.enemyFire = true;
  world.jump({ x: 1, y: 0 });
  while (world.transit) world.step(emptyInput());
  const wave = [...world.field.enemies];
  const boss = createTank(
    world.nextId(),
    BOSSES[0],
    'enemy',
    0,
    0,
    undefined,
    undefined,
    world,
    true,
  );
  world.attachActor(boss, world.currentWrapper);
  world.currentWrapper.enemies.push(boss);
  world.currentWrapper.boss = true;
  for (const enemy of wave) {
    enemy.reward = 0;
    world.kill(enemy);
  }
  world.step(emptyInput());
  expect(world.bossDefeated).toBe(false);
  // Out and back in again, with the boss alive.
  world.jump({ x: -1, y: 0 });
  while (world.transit) world.step(emptyInput());
  world.jump({ x: 1, y: 0 });
  while (world.transit) world.step(emptyInput());
  expect(world.currentWrapper.boss).toBe(true);
  expect(world.field.enemies).toContain(boss);
  boss.reward = 0;
  world.kill(boss);
  for (let i = 0; i < 5; i++) world.step(emptyInput());
  expect(world.bossDefeated).toBe(true);
  expect(world.bossesBeaten).toContain(BOSSES[0].id);
});
