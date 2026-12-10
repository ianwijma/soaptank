import { expect, test } from 'bun:test';
import { fieldGrowth, fieldRadius, growthAtDistance } from '../src/game/core/field-radius';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { Random } from '../src/game/core/math';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import {
  bossChance,
  bossPool,
  miniBossChance,
  postBossMix,
  rollWave,
  UnitRoster,
} from '../src/game/simulation/waves';
import { World, emptyInput } from '../src/game/simulation/world';

test('a field grows by 1 + d / 60 up to triple, d the floored distance; a deadhead stays flat', () => {
  expect(fieldGrowth(0, 0)).toBe(1);
  expect(fieldGrowth(30, 0)).toBe(1.5);
  expect(fieldGrowth(60, 0)).toBe(2);
  expect(fieldGrowth(90, 0)).toBe(2.5);
  expect(fieldGrowth(120, 0)).toBe(3);
  expect(fieldGrowth(500, 0)).toBe(3);
  expect(fieldGrowth(3, 4)).toBeCloseTo(1 + 5 / 60, 12);
  expect(fieldGrowth(30, 0, true)).toBe(1);
  expect(growthAtDistance(-1)).toBe(1);
  expect(growthAtDistance(29.9)).toBeCloseTo(1 + 29 / 60, 12);
  // The radius of a field that grew is the base radius times its stored size.
  expect(fieldRadius(fieldGrowth(30, 0))).toBe(FIELD_RADIUS * 1.5);
});

test('a wave has its size and its tank counts multiplied by the growth', () => {
  // Distances 30 and 59 offer the same options, so the same seed rolls the same option and counts.
  const mid = rollWave(30, new Random(9));
  const wide = rollWave(59, new Random(9));
  expect(wide.scale / mid.scale).toBeCloseTo(growthAtDistance(59) / growthAtDistance(30), 10);
  expect(mid.designs.length).toBeGreaterThan(0);
  expect(wide.designs.length).toBeGreaterThan(mid.designs.length);
  // Deadhead waves keep their size.
  expect(rollWave(-1, new Random(9)).scale).toBe(1);
});

test('a field at triple size is crossed into and stays inside its own wall', () => {
  const world = new World([], [], 781);
  world.enemyFire = false;
  world.mapPosition = { col: 119, row: 0 };
  world.jump({ x: 1, y: 0 });
  const next = world.transit!.next;
  expect(next.scale).toBeGreaterThanOrEqual(3);
  const radius = fieldRadius(next);
  expect(radius).toBeGreaterThanOrEqual(FIELD_RADIUS * 3);
  for (let i = 0; i < 600 && world.transit; i++) world.step(emptyInput());
  expect(world.transit).toBeNull();
  expect(world.field).toBe(next);
  expect(Math.hypot(world.player.x, world.player.y)).toBeLessThan(radius);
  // The wall of the old field is smaller than the new one's: the spacing of the transit follows.
  expect(world.field.enemies.length).toBeGreaterThan(0);
});

const tierOf = (designs: { classId: number }[]) => designs.filter((d) => d.classId >= 7).length;

function shares(distance: number, afterBoss: boolean) {
  let seven = 0,
    eight = 0;
  const rolls = 1500;
  for (let seed = 1; seed <= rolls; seed++) {
    const { designs } = rollWave(
      distance,
      // Small seeds make xorshift's first numbers tiny: spread them.
      new Random((seed * 2654435761) >>> 0),
      [],
      undefined,
      afterBoss ? {} : undefined,
    );
    if (designs.some((d) => d.classId === 7)) seven++;
    if (designs.some((d) => d.classId === 8)) eight++;
  }
  return { seven: seven / rolls, eight: eight / rolls };
}

test('the post-boss mix by distance', () => {
  expect(postBossMix(19.9)).toBeNull();
  expect(postBossMix(20)).toEqual({ far: 70, tier7: 30, tier8: 0 });
  expect(postBossMix(29.9)).toEqual({ far: 70, tier7: 30, tier8: 0 });
  expect(postBossMix(30)).toEqual({ far: 40, tier7: 40, tier8: 20 });
  expect(postBossMix(44)).toEqual({ far: 40, tier7: 40, tier8: 20 });
  expect(postBossMix(45)).toEqual({ far: 20, tier7: 40, tier8: 40 });
  expect(postBossMix(200)).toEqual({ far: 20, tier7: 40, tier8: 40 });
});

test('after the first boss tier 7 and 8 waves come in the mix; before it never', () => {
  // Tier 7/8 rule keys all have a built-in tank (tier 7 units are built-in enemies).
  expect(ENEMIES.some((t) => t.classId === 7)).toBe(true);
  for (const distance of [5, 19, 25, 35, 50]) {
    expect(shares(distance, false)).toEqual({ seven: 0, eight: 0 });
  }
  expect(shares(10, true)).toEqual({ seven: 0, eight: 0 });
  const a = shares(25, true);
  expect(a.seven).toBeGreaterThan(0.22);
  expect(a.seven).toBeLessThan(0.38);
  expect(a.eight).toBe(0);
  const b = shares(35, true);
  expect(b.seven).toBeGreaterThan(0.33);
  expect(b.seven).toBeLessThan(0.55);
  expect(b.eight).toBeGreaterThan(0.14);
  expect(b.eight).toBeLessThan(0.3);
  const c = shares(50, true);
  expect(c.eight).toBeGreaterThan(0.32);
  expect(c.eight).toBeLessThan(0.55);
}, 30_000);

test('a mini boss wave brings a mini boss of the tank tier', () => {
  const seven = rollWave(30, new Random(5), [], undefined, { miniBossTier: 7 });
  expect(seven.designs.some((d) => d.classId === 7)).toBe(true);
  const eight = rollWave(30, new Random(5), [], undefined, { miniBossTier: 8 });
  expect(eight.designs.some((d) => d.classId === 8)).toBe(true);
  expect(tierOf(eight.designs)).toBeGreaterThan(0);
});

test('boss and mini boss chances by distance and tier', () => {
  // None with a tier 6 tank or lower.
  expect(bossChance(40, 6)).toBe(0);
  expect(miniBossChance(40, 6)).toBe(0);
  expect(bossChance(0, 7)).toBeCloseTo(0.02, 12);
  expect(bossChance(10, 7)).toBeCloseTo(0.02, 12);
  expect(bossChance(30, 7)).toBeCloseTo(0.02 + 0.004 * 20, 12);
  expect(bossChance(30, 8)).toBeCloseTo((0.02 + 0.004 * 20) * 1.5, 12);
  expect(bossChance(200, 7)).toBe(0.25);
  expect(bossChance(200, 8)).toBe(0.25);
  expect(miniBossChance(0, 7)).toBeCloseTo(0.08, 12);
  expect(miniBossChance(20, 7)).toBeCloseTo(0.08 + 0.006 * 20, 12);
  expect(miniBossChance(20, 8)).toBeCloseTo((0.08 + 0.006 * 20) * 1.5, 12);
  expect(miniBossChance(200, 7)).toBe(0.4);
  expect(miniBossChance(200, 8)).toBe(0.4);
  // The boss pool holds the second boss only far out or for tier 8 (see tests/hive-mother.test.ts).
  expect(bossPool(50, 8).length).toBe(2);
  expect(bossPool(20, 7).length).toBe(1);
});

test('the roster loads tier 7 and 8 keys only after the first boss', () => {
  const before = new UnitRoster(new Random(4));
  for (let i = 0; i < 45; i++) before.update(35);
  expect(before.units.has('Tier7Unit')).toBe(false);
  const after = new UnitRoster(new Random(4));
  for (let i = 0; i < 3; i++) after.update(35, true);
  for (const key of ['Tier7Unit', 'Tier7MiniBoss', 'Tier8Unit', 'Tier8MiniBoss'])
    expect(after.units.has(key)).toBe(true);
});

function jumpWith(bossDefeated: boolean, tier: number, nextValue: number) {
  const world = new World([], [], 781);
  world.bossDefeated = bossDefeated;
  world.player.design = { ...world.player.design, classId: tier };
  let draws = 0;
  // The first two draws of a new field are the boss and the mini boss rolls (when they happen);
  // the rest are the world's own, so the wave rolls still end.
  const real = world.rng.next.bind(world.rng);
  world.rng.next = () => {
    draws++;
    const value = real();
    return draws <= 2 ? nextValue : value;
  };
  world.jump({ x: 1, y: 0 });
  return { world, draws, next: world.transit!.next };
}

test('a run continued at level 7 counts as past the first boss for every later roll', () => {
  const world = new World([], Array(8).fill(STARTER), 17);
  expect(world.progression.level).toBe(7);
  expect(world.bossDefeated).toBe(false);
  world.player.design = { ...world.player.design, classId: 7 };
  const real = world.rng.next.bind(world.rng);
  let first = true;
  world.rng.next = () => {
    if (!first) return real();
    first = false;
    return 0;
  };
  world.jump({ x: 1, y: 0 });
  expect(world.transit!.next.boss).toBe(true);
  expect(world.roster.units.has('Tier7Unit')).toBe(true);
});

test('a new field rolls a later boss only after the first boss and with a tier 7 or 8 tank', () => {
  // Before the first boss nothing is rolled, whatever the tier: the same draws as a tier 6 tank.
  const plain = jumpWith(false, 7, 0);
  expect(plain.next.boss).toBe(false);
  expect(plain.draws).toBe(jumpWith(false, 6, 0).draws);
  // After it, a tier 6 tank does not roll either (the roster still gains its tier 7/8 keys).
  const lowTier = jumpWith(true, 6, 0);
  expect(lowTier.next.boss).toBe(false);
  // A roll under the chance (0 < 0.02 at distance 1) makes a boss field of normal size.
  const boss = jumpWith(true, 7, 0);
  expect(boss.next.boss).toBe(true);
  expect(boss.next.scale).toBe(1);
  expect(boss.next.enemies.length).toBe(1);
  // A roll above both chances is a normal field, with the two rolls drawn first.
  const none = jumpWith(true, 7, 0.99);
  expect(none.next.boss).toBe(false);
  expect(none.draws).toBeGreaterThanOrEqual(2);
});
