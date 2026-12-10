import { describe, expect, test } from 'bun:test';
import { distanceToNextTier, TIER_COUNT, TIERS } from '../src/game/core/tiers';
import { classFromPixelCount } from '../src/game/simulation/designer';
import { usableFromLevel, weaponPointsAllowed } from '../src/game/simulation/tank-stats';

const parts = (...types: number[]) => types.map((type) => ({ type }));

describe('weapon points allowed', () => {
  test('a player tank has its level budget, an enemy one and a half times the top level', () => {
    // [tier, level, player, enemy]
    const examples = [
      [1, 0, 2, 30],
      [1, 1, 2, 30],
      [1, 6, 13, 30],
      [1, 8, 20, 30],
      [3, 1, 0, 37],
      [3, 2, 5, 37],
      [6, 4, 0, 58],
      [6, 6, 25, 58],
      [7, 5, 0, 66],
      [7, 8, 44, 66],
      [8, 8, 48, 72],
    ];
    for (const [tier, level, player, enemy] of examples) {
      expect(weaponPointsAllowed(tier, 'player', level)).toBe(player);
      expect(weaponPointsAllowed(tier, 'enemy', level)).toBe(enemy);
    }
  });
});

describe('distance to the next tier', () => {
  test('stored examples', () => {
    const examples: [number, number | null][] = [
      [0, 3466],
      [3465, 1],
      [3466, 4135],
      [7600, 1],
      [29700, 1],
      [29701, 17100],
      [46800, 1],
      [46801, 26900],
      [73700, 1],
      [73701, null],
    ];
    for (const [size, distance] of examples) expect(distanceToNextTier(size)).toBe(distance);
  });
  test('growing by exactly the distance reaches the next tier, one less does not', () => {
    for (const { maxBodyPixels } of TIERS.slice(0, TIER_COUNT - 1)) {
      const size = maxBodyPixels! - 100,
        tier = classFromPixelCount(size),
        distance = distanceToNextTier(size)!;
      expect(classFromPixelCount(size + distance)).toBe(tier + 1);
      expect(classFromPixelCount(size + distance - 1)).toBe(tier);
    }
  });
});

describe('usable-from level', () => {
  // Types: 1001 bubble; 2001 Basic Cannon (level 0, 1 point); 2002 Heavy Cannon (level 1, 2);
  // 2009 Pierce Cannon (level 5, 3); 3001 Sticky Burst (level 2, 2).
  test('stored examples', () => {
    const examples: [number, number[], number | null][] = [
      [1, [1001, 2001], 0],
      // The weapon is locked until its level.
      [1, [1001, 2002], 1],
      [1, [1001, 3001], 2],
      [1, [1001, 2009], 5],
      // The tier is unlocked one level below its number.
      [2, [1001, 2001], 1],
      [6, [1001], 5],
      // The weapon points wait for the budget: 4 points on tier 1 fit at level 3 (5 points).
      [1, [1001, 2002, 2002], 3],
      // Tier 4 has no weapon points below level 3.
      [4, [1001, 2001], 3],
      // Over even the top level's budget of tier 1 (13).
      [1, [1001, ...Array.from({ length: 14 }, () => 2001)], null],
    ];
    for (const [tier, types, level] of examples)
      expect(usableFromLevel(tier, parts(...types))).toBe(level);
  });
  test('body parts are never locked', () => {
    expect(usableFromLevel(1, parts(1005, 1005))).toBe(0);
  });
  test('a part no run unlocks makes the tank usable at no level', () => {
    // 7001 is the allies' Auto Cannon: tier 0, but never in a run's unlock list.
    expect(usableFromLevel(1, parts(1001, 7001))).toBeNull();
  });
  test('the old teleport id counts as the part it stands for', () => {
    expect(usableFromLevel(1, parts(1001, 2013))).toBe(usableFromLevel(1, parts(1001, 5003)));
  });
});
