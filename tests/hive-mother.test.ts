import { describe, expect, test } from 'bun:test';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { fieldRadius } from '../src/game/core/field-radius';
import { Random } from '../src/game/core/math';
import { BOSSES } from '../src/game/data/catalog';
import { moveActor } from '../src/game/simulation/actor-movement';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import {
  HIVE_BADGE,
  HIVE_ESCORT_COUNT,
  HIVE_ESCORT_TIER,
  HIVE_MOTHER_ID,
  bossFieldScale,
  bossPosition,
} from '../src/game/simulation/hive-mother';
import { fireDamageBeam } from '../src/game/simulation/beams';
import { playStats } from '../src/game/simulation/play-stats';
import { createTank } from '../src/game/simulation/tank';
import { bossPool, rollBossWave } from '../src/game/simulation/waves';
import { World, emptyInput } from '../src/game/simulation/world';

// Step 10, WP11 (decisions 37 and 47): the second boss, the Hive Mother.

const HIVE = BOSSES.find((boss) => boss.id === HIVE_MOTHER_ID)!;

/** A world after the first boss with the Hive Mother alone in the current field. */
function hiveWorld(beaten: string[] = ['B10000001'], design = HIVE) {
  const world = new World([], [], 91);
  world.enemyFire = true;
  world.bossDefeated = true;
  world.bossesBeaten = [...beaten];
  // An unvisited field, so that clearing it counts: its own wave makes way for the boss.
  world.jump({ x: 1, y: 0 });
  while (world.transit) world.step(emptyInput());
  const wave = [...world.field.enemies];
  const boss = createTank(world.nextId(), design, 'enemy', 0, 0, undefined, undefined, world, true);
  world.attachActor(boss, world.currentWrapper);
  world.currentWrapper.enemies.push(boss);
  world.currentWrapper.boss = true;
  for (const enemy of wave) {
    enemy.reward = 0;
    world.kill(enemy);
  }
  world.step(emptyInput());
  return { world, boss };
}
const frames = (world: World, count: number) => {
  for (let i = 0; i < count; i++) world.step(emptyInput());
};
const tiers = (world: World) => world.field.enemies.filter((t) => !t.boss);

describe('the design', () => {
  test('hand-set stats and weapons', () => {
    expect(BOSSES.map((boss) => boss.id)).toEqual(['B10000001', HIVE_MOTHER_ID]);
    expect(HIVE).toMatchObject({
      classId: 8,
      life: 2500,
      speed: 0.15,
      reward: 400,
      difficulty: 40,
      avatar: false,
    });
    const count = (type: number) => HIVE.parts.filter((part) => part.type === type).length;
    expect([4003, 4020, 3020, 2024].map(count)).toEqual([2, 2, 1, 2]);
    const play = playStats(HIVE, true);
    expect(play.life).toBe(2500);
    expect(play.reward).toBe(400);
    expect(play.speed).toBe(0.15);
  });

  test('the boss fires the Prism Beam and the Singularity; a regular enemy fires them too (decision 180)', () => {
    const { boss } = hiveWorld();
    expect(boss.guns.map((gun) => gun.part.type).sort()).toEqual(
      [2024, 2024, 3020, 4003, 4003, 4020, 4020].sort(),
    );
    const world = new World([], [], 5);
    const plain = createTank(world.nextId(), HIVE, 'enemy', 0, 0, undefined, undefined, world);
    // Since decision 180 an enemy that is not the boss keeps its primary and secondary parts too.
    expect(plain.guns.map((gun) => gun.part.type).sort()).toEqual(
      [2024, 2024, 3020, 4003, 4003, 4020, 4020].sort(),
    );
  });
});

describe('the field and the pool', () => {
  test('its field is twice the usual size, the first boss field is not', () => {
    expect(bossFieldScale(HIVE)).toBe(2);
    expect(bossFieldScale(BOSSES[0])).toBe(1);
    const wave = rollBossWave(new Random(1), [HIVE]);
    expect(wave.scale).toBe(2);
    expect(fieldRadius({ scale: wave.scale } as never)).toBe(2 * FIELD_RADIUS);
  });

  test('the second boss joins at distance 30 or with a tier 8 tank, never for the first encounter', () => {
    expect(bossPool(29.9, 7)).toEqual([BOSSES[0]]);
    expect(bossPool(30, 7)).toEqual([...BOSSES]);
    expect(bossPool(5, 8)).toEqual([...BOSSES]);
    expect(bossPool(5, 7)).toEqual([BOSSES[0]]);
    expect(bossPool(90, 8, true)).toEqual([BOSSES[0]]);
  });

  test('the roll of a two-boss pool picks either one, uniformly by the draw', () => {
    const low = { int: (a: number) => a } as unknown as Random;
    const high = { int: (_: number, b: number) => b } as unknown as Random;
    expect(rollBossWave(low, BOSSES).designs[0].id).toBe('B10000001');
    expect(rollBossWave(high, BOSSES).designs[0].id).toBe(HIVE_MOTHER_ID);
  });
});

describe('movement', () => {
  test('it circles the centre at 150 px at its speed, the first boss holds the centre', () => {
    expect(bossPosition(BOSSES[0], 0.1, 500)).toEqual({ x: 0, y: 0 });
    const { world, boss } = hiveWorld();
    const seen: { x: number; y: number }[] = [];
    for (let age = 0; age < 400; age++) {
      boss.age = age;
      moveActor(boss, world.field, world.rng, world.player);
      seen.push({ x: boss.x, y: boss.y });
    }
    for (const point of seen) expect(Math.hypot(point.x, point.y)).toBeCloseTo(150, 0);
    // 0.15 px per frame along the circle.
    const step = Math.hypot(seen[200].x - seen[199].x, seen[200].y - seen[199].y);
    expect(step).toBeCloseTo(0.15, 1);
    expect(seen[0].x).toBeCloseTo(150, 0);
    // It has moved on, in the same sense, 400 frames later.
    expect(Math.atan2(seen[399].y, seen[399].x)).toBeGreaterThan(0);
  });

  test('it faces the player', () => {
    const { world, boss } = hiveWorld();
    world.player.x = 0;
    world.player.y = 300;
    boss.rotation = 0;
    for (let age = 0; age < 120; age++) {
      boss.age = age;
      moveActor(boss, world.field, world.rng, world.player);
    }
    expect(Math.abs(boss.rotation)).toBeGreaterThan(0);
  });
});

describe('phases', () => {
  test('a ring of six tier 5 escorts at 66% and again at 33% of its life, once each', () => {
    const { world, boss } = hiveWorld();
    // The player stays out of reach and the guns stay quiet.
    world.enemyFire = false;
    frames(world, 3);
    expect(tiers(world)).toHaveLength(0);
    boss.life = boss.maxLife * 0.67;
    frames(world, 3);
    expect(tiers(world)).toHaveLength(0);
    boss.life = boss.maxLife * 0.66;
    frames(world, 1);
    expect(tiers(world)).toHaveLength(HIVE_ESCORT_COUNT);
    expect(tiers(world).every((t) => t.design.classId === HIVE_ESCORT_TIER)).toBe(true);
    frames(world, 5);
    expect(tiers(world)).toHaveLength(HIVE_ESCORT_COUNT);
    boss.life = boss.maxLife * 0.2;
    frames(world, 1);
    expect(tiers(world)).toHaveLength(2 * HIVE_ESCORT_COUNT);
    frames(world, 20);
    expect(tiers(world)).toHaveLength(2 * HIVE_ESCORT_COUNT);
    expect(boss.escortRings).toBe(2);
  });

  test('a hit that skips both thresholds calls one ring a frame, never more than two', () => {
    const { world, boss } = hiveWorld();
    world.enemyFire = false;
    boss.life = boss.maxLife * 0.1;
    frames(world, 1);
    expect(tiers(world)).toHaveLength(HIVE_ESCORT_COUNT);
    frames(world, 1);
    expect(tiers(world)).toHaveLength(2 * HIVE_ESCORT_COUNT);
    frames(world, 10);
    expect(tiers(world)).toHaveLength(2 * HIVE_ESCORT_COUNT);
  });
});

describe('saving during the fight', () => {
  function reload(world: World) {
    const saved = captureCheckpoint(world);
    if (!saved.safe) throw new Error(saved.reason);
    const result = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!result.ok) throw new Error(result.reason);
    return result.world;
  }

  test('a save on the frame the boss is destroyed keeps its win and badge', () => {
    const { world, boss } = hiveWorld();
    world.enemyFire = false;
    boss.reward = 0;
    world.damage(boss, 1e9);
    // The removal is queued, not flushed: the capture happens before the next step.
    expect(boss.dead).toBe(true);
    const back = reload(world);
    back.enemyFire = false;
    for (let i = 0; i < 300 && back.mode === 'playing'; i++) back.step(emptyInput());
    expect(back.mode).not.toBe('playing');
    expect(back.achievements.has(HIVE_BADGE)).toBe(true);
    expect(back.bossesBeaten).toEqual(['B10000001', HIVE_MOTHER_ID]);
  });

  test('the escort rings already called are not called again after Continue', () => {
    const { world, boss } = hiveWorld();
    world.enemyFire = false;
    boss.life = boss.maxLife * 0.5;
    frames(world, 1);
    expect(boss.escortRings).toBe(1);
    const back = reload(world);
    back.enemyFire = false;
    const again = back.field.enemies.find((tank) => tank.boss)!;
    expect(again.escortRings).toBe(1);
    const count = back.field.enemies.length;
    frames(back, 10);
    expect(back.field.enemies.length).toBe(count);
    again.life = again.maxLife * 0.2;
    frames(back, 1);
    expect(back.field.enemies.length).toBe(count + HIVE_ESCORT_COUNT);
  });

  test('a save between the boss and its last escort still ends in the win screen and badge', () => {
    const { world, boss } = hiveWorld();
    world.enemyFire = false;
    boss.life = boss.maxLife * 0.2;
    frames(world, 2);
    boss.reward = 0;
    world.damage(boss, 1e9);
    frames(world, 5);
    expect(world.field.enemies.some((tank) => tank.boss)).toBe(false);
    expect(world.mode).toBe('playing');
    const back = reload(world);
    back.enemyFire = false;
    for (const escort of [...back.field.enemies]) {
      escort.reward = 0;
      back.kill(escort);
    }
    for (let i = 0; i < 300 && back.mode === 'playing'; i++) back.step(emptyInput());
    expect(back.mode).not.toBe('playing');
    expect(back.achievements.has(HIVE_BADGE)).toBe(true);
    expect(back.bossesBeaten).toEqual(['B10000001', HIVE_MOTHER_ID]);
  });
});

describe('weapons', () => {
  test('its Prism Beam hurts the player, its Singularity flies', () => {
    const { world, boss } = hiveWorld();
    world.player.x = 0;
    world.player.y = 0;
    boss.age = 0;
    // A tough player: the beam would end this run in about 80 frames.
    world.player.maxLife = world.player.life = 100000;
    const before = world.player.life;
    let beam = false,
      orb = false;
    for (let i = 0; i < 600; i++) {
      world.step(emptyInput());
      for (const bullet of world.bullets) {
        if (bullet.kind === 'beam' && bullet.enemy) beam = true;
        if (bullet.partType === 3020) orb = true;
      }
    }
    expect(beam).toBe(true);
    expect(orb).toBe(true);
    expect(world.player.life).toBeLessThan(before);
  });
});

describe('a declined beam', () => {
  test('a Prism Beam the world declines is not kept: the next trigger makes it', () => {
    const { world, boss } = hiveWorld();
    const gun = boss.guns.find((g) => g.part.type === 2024)!;
    // The same gate as a crossing: no enemy shot is made.
    world.enemyFire = false;
    fireDamageBeam(world, boss, gun);
    expect(gun.beamRefs).toBeUndefined();
    world.enemyFire = true;
    fireDamageBeam(world, boss, gun);
    expect(gun.beamRefs?.length).toBe(3);
    for (const beam of gun.beamRefs!) expect(world.bullets).toContain(beam);
  });
});

describe('leaving and returning', () => {
  test('the Hive Mother fires her Prism Beam again in the field she returns to', () => {
    const { world, boss } = hiveWorld();
    const gun = boss.guns.find((g) => g.part.type === 2024)!;
    world.player.maxLife = world.player.life = 100000;
    frames(world, 30);
    expect(gun.beamRefs?.length).toBe(3);
    const before = gun.beamRefs!;
    world.jump({ x: -1, y: 0 });
    while (world.transit) world.step(emptyInput());
    world.jump({ x: 1, y: 0 });
    while (world.transit) world.step(emptyInput());
    expect(world.field.enemies).toContain(boss);
    frames(world, 30);
    expect(gun.beamRefs?.length).toBe(3);
    for (const beam of gun.beamRefs!) expect(world.bullets).toContain(beam);
    expect(gun.beamRefs).not.toEqual(before);
  });
});

describe('the first win', () => {
  test('the first win over the Hive Mother opens the win screen and gives the Hive Badge', () => {
    const { world, boss } = hiveWorld();
    world.enemyFire = false;
    // Its bubbles would fill the growth bar and open the upgrade menu.
    boss.reward = 0;
    world.damage(boss, 1e9);
    for (let i = 0; i < 300 && world.mode === 'playing'; i++) world.step(emptyInput());
    expect(world.mode).not.toBe('playing');
    expect(world.achievements.has(HIVE_BADGE)).toBe(true);
    expect(world.bossesBeaten).toEqual(['B10000001', HIVE_MOTHER_ID]);
    expect(world.drainEvents().some((e) => e.type === 'win')).toBe(true);
  });

  test('a repeat win over the same boss is a normal clear', () => {
    const { world, boss } = hiveWorld(['B10000001', HIVE_MOTHER_ID]);
    world.enemyFire = false;
    boss.reward = 0;
    world.damage(boss, 1e9);
    frames(world, 300);
    expect(world.mode).toBe('playing');
    expect(world.achievements.has(HIVE_BADGE)).toBe(false);
    expect(world.drainEvents().some((e) => e.type === 'win')).toBe(false);
    expect(world.field.cleared).toBe(true);
    expect(world.bossesBeaten).toEqual(['B10000001', HIVE_MOTHER_ID]);
  });

  test('the first boss, back in a field later, is a repeat win too', () => {
    const { world, boss } = hiveWorld(['B10000001'], BOSSES[0]);
    world.enemyFire = false;
    boss.reward = 0;
    world.damage(boss, 1e9);
    frames(world, 300);
    expect(world.mode).toBe('playing');
    expect(world.achievements.has('Boss Badge')).toBe(false);
    expect(world.field.cleared).toBe(true);
  });
});
