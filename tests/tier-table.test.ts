import { describe, expect, test } from 'bun:test';
import {
  CLASS_ARMOR,
  CLASS_PIXELS,
  CLASS_RINGS,
  CLASS_SPEED,
  GUN_BUDGET,
  GROWTH_LENGTH,
  MAX_RING,
} from '../src/game/core/constants';
import type { TankPart } from '../src/game/core/types';
import { canPlacePart } from '../src/game/simulation/designer';
import { validPlacement } from '../src/game/simulation/editor-placement';
import {
  LEVEL_COUNT,
  LEVELS,
  MAX_LEVEL,
  FIRST_BOSS_LEVEL,
  PLAYER_MAX_CLASS,
  PLAYER_MAX_LEVEL,
  firstBossBeatenForLevel,
  TIER_COUNT,
  TIERS,
  classLimitForLevel,
  buildPointsCap,
  repulsorPush,
  spikePush,
} from '../src/game/core/tiers';
import { upgradeClasses } from '../src/game/core/upgrade-offers';

// A frozen copy of the table (decisions 25, 26, 40 to 42, 49 to 53): eight tiers, eight gun levels.
const FROZEN = {
  maxLife: [50, 100, 170, 250, 400, 800, 2000, 5000, 12500],
  speed: [1, 0.9, 0.8, 0.45, 0.4, 0.3, 0.225, 0.17],
  armor: [1, 1.1, 1.2, 2, 2.5, 3, 3.6, 4.3],
  gunBudget: [
    [2, 3, 5, 7, 10, 13, 16, 20],
    [2, 4, 6, 8, 11, 14, 18, 23],
    [0, 5, 7, 10, 13, 16, 20, 25],
    [0, 0, 10, 13, 16, 20, 25, 31],
    [0, 0, 0, 15, 18, 22, 28, 35],
    [0, 0, 0, 0, 20, 25, 31, 39],
    [0, 0, 0, 0, 0, 28, 35, 44],
    [0, 0, 0, 0, 0, 0, 38, 48],
  ],
  pixels: [3465, 7600, 12370, 18850, 29700, 46800, 73700, Infinity],
  rings: [35, 55, 75, 100, 137.5, 175, 222.5, 283.5],
  buildPoints: [100, 100, 100, 100, 100, 100, 150, 200],
};

function sameNumbers(actual: readonly number[], expected: readonly number[]) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((value, i) => expect(Object.is(actual[i], value)).toBe(true));
}

describe('tier and level tables', () => {
  test('the derived constants hold exactly the table values', () => {
    // The old bar lengths are now the growth bar lengths.
    sameNumbers(GROWTH_LENGTH, FROZEN.maxLife);
    sameNumbers(CLASS_SPEED, FROZEN.speed);
    sameNumbers(CLASS_ARMOR, FROZEN.armor);
    sameNumbers(CLASS_PIXELS, FROZEN.pixels);
    sameNumbers(CLASS_RINGS, FROZEN.rings);
    expect(GUN_BUDGET.length).toBe(FROZEN.gunBudget.length);
    FROZEN.gunBudget.forEach((row, i) => sameNumbers(GUN_BUDGET[i], row));
  });

  test('the build point cap is per tier: 100 up to tier 6, then 150 and 200', () => {
    sameNumbers(
      TIERS.map((t) => t.buildPoints),
      FROZEN.buildPoints,
    );
    FROZEN.buildPoints.forEach((cap, i) => expect(buildPointsCap(i + 1)).toBe(cap));
    // Outside the table the nearest row answers.
    expect(buildPointsCap(0)).toBe(100);
    expect(buildPointsCap(9)).toBe(200);
  });

  test('tier 7 and 8 pushes come from a table, tiers 1 to 6 keep their formulas', () => {
    for (let tier = 1; tier <= 6; tier++) {
      expect(spikePush(tier)).toBe(8 - tier);
      expect(repulsorPush(tier)).toBe(15 - 2 * tier);
    }
    expect([spikePush(7), spikePush(8)]).toEqual([1.5, 1.1]);
    expect([repulsorPush(7), repulsorPush(8)]).toEqual([2.1, 1.5]);
  });

  test("the editor's largest extent is the last ring of the table", () => {
    const last = TIERS[TIERS.length - 1].ring;
    expect(MAX_RING).toBe(last);
    const at = (x: number) => ({ x, y: 0, radius: 1, scale: 1, type: 1 }) as unknown as TankPart;
    expect(canPlacePart(at(last), TIER_COUNT, TIER_COUNT)).toBe(true);
    expect(canPlacePart(at(last + 1), TIER_COUNT, TIER_COUNT)).toBe(false);
    expect(validPlacement(at(last), TIER_COUNT, TIER_COUNT)).toBe(true);
    expect(validPlacement(at(last + 1), TIER_COUNT, TIER_COUNT)).toBe(false);
  });

  test('the counts come from the table: 8 tiers, 9 levels (0 to 8)', () => {
    expect(TIER_COUNT).toBe(TIERS.length);
    expect(LEVEL_COUNT).toBe(LEVELS.length);
    expect(MAX_LEVEL).toBe(LEVELS.length - 1);
    expect(TIER_COUNT).toBe(8);
    expect(LEVEL_COUNT).toBe(9);
    expect(MAX_LEVEL).toBe(8);
  });

  test('every tier lists a gun-point entry for each of the 8 levels above 0', () => {
    for (const tier of TIERS) expect(tier.gunPoints.length).toBe(8);
  });

  test('the body size limit rises by tier and only the last tier has none', () => {
    TIERS.forEach((tier, i) => {
      if (i === TIER_COUNT - 1) {
        expect(tier.maxBodyPixels).toBeUndefined();
      } else {
        expect(tier.maxBodyPixels).toBeDefined();
        if (i > 0)
          expect(tier.maxBodyPixels as number).toBeGreaterThan(
            TIERS[i - 1].maxBodyPixels as number,
          );
      }
    });
    expect(CLASS_PIXELS[CLASS_PIXELS.length - 1]).toBe(Infinity);
  });

  test('the run caps are 8 levels and 8 classes; the first boss gates levels 7 and 8', () => {
    expect(PLAYER_MAX_LEVEL).toBe(8);
    expect(PLAYER_MAX_CLASS).toBe(8);
    expect(FIRST_BOSS_LEVEL).toBe(6);
    for (let level = 0; level <= 8; level++) {
      expect(classLimitForLevel(level, false)).toBe(Math.min(6, level + 1));
      expect(classLimitForLevel(level, true)).toBe(Math.min(PLAYER_MAX_CLASS, level + 1));
    }
    expect(classLimitForLevel(0, false)).toBe(1);
    expect(classLimitForLevel(6, false)).toBe(6);
    expect(classLimitForLevel(6, true)).toBe(7);
    expect(classLimitForLevel(7, true)).toBe(8);
    expect(classLimitForLevel(8, true)).toBe(8);
    expect(upgradeClasses(1)).toEqual([1, 2]);
  });

  test('outside a run, level 7 or higher counts as the first boss beaten', () => {
    expect(firstBossBeatenForLevel(6)).toBe(false);
    expect(firstBossBeatenForLevel(7)).toBe(true);
    expect(firstBossBeatenForLevel(8)).toBe(true);
  });
});
