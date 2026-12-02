import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { FieldVisit } from '../src/game/core/field-visit';
import type { TankDesign } from '../src/game/core/types';
import { BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { actorSpeed, enemyStats, playStats } from '../src/game/simulation/play-stats';
import { createTank } from '../src/game/simulation/tank';
import { tankStats } from '../src/game/simulation/tank-stats';
import { World } from '../src/game/simulation/world';

// `playStats` is the one answer to "what are this design's stats in play as an enemy": stored
// for the game's own bosses, calculated from the parts (`tankStats`, role 'enemy') for every
// other design. Nobody's typed-in or stored number is used for an enemy.

const byName = (name: string) => ENEMIES.find((tank) => tank.name === name)!;
const boss = BOSSES[0];

test('a boss keeps its hand-set stored stats, and a copy of the boss is still the boss', () => {
  expect(playStats(boss)).toEqual({
    life: 1000,
    speed: 0.1,
    turnRate: 0.1 * 1.5,
    reward: 200,
    difficulty: 20,
    tier: 6,
    weaponPoints: expect.any(Number),
  });
  // The world copies designs it is given (World.command, the field cache); a copy is the boss.
  expect(playStats(structuredClone(boss)).life).toBe(1000);
  expect(playStats({ ...boss }).reward).toBe(200);
});

test('a design that only borrows the boss id is not a boss', () => {
  const imposter: TankDesign = {
    ...STARTER,
    id: boss.id,
    avatar: false,
    life: 1000,
    reward: 500,
    speed: 0.1,
  };
  expect(playStats(imposter)).toMatchObject({ life: 1, reward: 1, speed: 2.8 });
});

test('a built-in enemy gets the stats its parts calculate, not the stored ones', () => {
  // Loki: stored life 200, reward 45, speed 0.9, difficulty 10 (tests/tank-stats.test.ts pins the
  // calculated examples).
  const loki = byName('Loki');
  expect(loki.life).toBe(200);
  expect(playStats(loki)).toMatchObject({
    life: 99,
    reward: 57,
    speed: 0.9,
    turnRate: 1.35,
    difficulty: 9,
    tier: 2,
    weaponPoints: 13,
  });
  for (const tank of ENEMIES) {
    const s = tankStats({ parts: tank.parts, role: 'enemy' });
    expect(playStats(tank)).toEqual({
      life: s.health,
      speed: s.speed,
      turnRate: s.turnRate,
      reward: s.reward,
      difficulty: s.difficulty,
      tier: s.tier,
      weaponPoints: s.weaponPoints,
    });
  }
});

test('the stats of a design are calculated once, and again only for other parts', () => {
  const design: TankDesign = { ...byName('Loki') };
  const first = playStats(design);
  expect(playStats(design)).toBe(first);
  design.parts = byName('Whispy').parts;
  expect(playStats(design)).not.toBe(first);
  expect(playStats(design).life).toBe(2);
});

test('an enemy made by a player plays with the calculated stats, whatever was typed in', () => {
  const absurd: TankDesign = {
    ...byName('Whispy'),
    id: 'L10000099',
    name: 'Typed In',
    sourceCode: undefined,
    life: 100000,
    reward: 10000,
    speed: 4,
    difficulty: 99,
  };
  const calculated = playStats(absurd);
  expect(calculated).toMatchObject({ life: 2, reward: 1, speed: 2.8, difficulty: 0 });

  const world = new World([], [], 4);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  world.field.enemies = [];
  const tank = world.spawnEnemy(absurd, { x: 200, y: 0 });
  importActorFixtures(world);
  expect([tank.maxLife, tank.life, tank.reward]).toEqual([2, 2, 1]);
  expect(actorSpeed(tank)).toBe(2.8);
  // Destroyed, it drops the bubbles its build calculates.
  world.damage(tank, 1000);
  expect(world.pickups.reduce((sum, pickup) => sum + pickup.value, 0)).toBe(calculated.reward);
});

test('a field collapse divides the reward the build calculates by 3', () => {
  const world = new World([], [], 4);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  const tank = createTank(
    world.nextId(),
    byName('Cruiser'),
    'enemy',
    100,
    0,
    undefined,
    undefined,
    world,
  );
  expect(tank.reward).toBe(44);
  world.field.enemies = [tank];
  importActorFixtures(world);
  const drops: number[] = [];
  const drop = world.dropBubbles.bind(world);
  world.dropBubbles = (pos, amount) => {
    drops.push(amount);
    drop(pos, amount);
  };
  world.beginCollapse(0);
  (world as unknown as { finishCollapse(): void }).finishCollapse();
  expect(tank.reward).toBe(14);
  expect(drops).toEqual([14]);
});

test('the player and an ally keep their stored numbers', () => {
  const design: TankDesign = { ...byName('Loki'), life: 77, reward: 8, speed: 1.25 };
  const ally = createTank(1, design, 'ally', 0, 0, 15);
  expect(enemyStats(ally)).toBeNull();
  expect([ally.maxLife, ally.reward, actorSpeed(ally)]).toEqual([15, 8, 1.25]);
  const player = createTank(2, { ...design, avatar: true }, 'player');
  expect(enemyStats(player)).toBeNull();
  expect([player.maxLife, player.reward, actorSpeed(player)]).toEqual([77, 8, 1.25]);
  const enemy = createTank(3, design, 'enemy');
  expect(enemyStats(enemy)).toEqual(playStats(design));
  expect([enemy.maxLife, enemy.reward, actorSpeed(enemy)]).toEqual([99, 57, 0.9]);
});

test('the viewer shows the calculated numbers of an enemy design', async () => {
  // The detail fields of `TankViewer` read `playStats`; this pins that Loki's shown health is
  // the calculated 99 and not the stored 200, without rendering React.
  const source = await Bun.file(`${import.meta.dir}/../src/components/tank-viewer.tsx`).text();
  expect(source).toContain('playStats(design)');
  expect(source).not.toMatch(/selected\.(life|reward|speed|difficulty)/);
});
