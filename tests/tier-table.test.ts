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
  PLAYER_MAX_CLASS,
  PLAYER_MAX_LEVEL,
  TIER_COUNT,
  TIERS,
  classLimitForLevel,
} from '../src/game/core/tiers';
import { upgradeClasses } from '../src/game/core/upgrade-offers';

// A frozen copy of the values the tables held before they moved into data/tiers.json.
const FROZEN = {
  maxLife: [50, 100, 170, 250, 400, 800, 2000],
  speed: [1, 0.9, 0.8, 0.45, 0.4, 0.3],
  armor: [1, 1.1, 1.2, 2, 2.5, 3],
  gunBudget: [
    [2, 3, 5, 7, 10, 13],
    [2, 4, 6, 8, 11, 14],
    [0, 5, 7, 10, 13, 16],
    [0, 0, 10, 13, 16, 20],
    [0, 0, 0, 15, 18, 22],
    [0, 0, 0, 0, 20, 25],
  ],
  pixels: [3465, 7600, 12370, 18850, 29700, Infinity],
  rings: [35, 55, 75, 100, 137.5, 175],
};

function sameNumbers(actual: readonly number[], expected: readonly number[]) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((value, i) => expect(Object.is(actual[i], value)).toBe(true));
}

describe('tier and level tables', () => {
  test('the derived constants hold exactly the old values', () => {
    // The old bar lengths are now the growth bar lengths.
    sameNumbers(GROWTH_LENGTH, FROZEN.maxLife);
    sameNumbers(CLASS_SPEED, FROZEN.speed);
    sameNumbers(CLASS_ARMOR, FROZEN.armor);
    sameNumbers(CLASS_PIXELS, FROZEN.pixels);
    sameNumbers(CLASS_RINGS, FROZEN.rings);
    expect(GUN_BUDGET.length).toBe(FROZEN.gunBudget.length);
    FROZEN.gunBudget.forEach((row, i) => sameNumbers(GUN_BUDGET[i], row));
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

  test('the counts come from the table and are 6 tiers and 7 levels today', () => {
    expect(TIER_COUNT).toBe(TIERS.length);
    expect(LEVEL_COUNT).toBe(LEVELS.length);
    expect(MAX_LEVEL).toBe(LEVELS.length - 1);
    expect(TIER_COUNT).toBe(6);
    expect(LEVEL_COUNT).toBe(7);
    expect(MAX_LEVEL).toBe(6);
  });

  test('every tier has one weapon-point entry per level above 0', () => {
    for (const tier of TIERS) expect(tier.gunPoints.length).toBe(MAX_LEVEL);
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

  test('the run caps are one rule and still 6', () => {
    expect(PLAYER_MAX_LEVEL).toBe(6);
    expect(PLAYER_MAX_CLASS).toBe(6);
    for (let level = 0; level <= 8; level++)
      expect(classLimitForLevel(level)).toBe(Math.min(PLAYER_MAX_CLASS, level + 1));
    expect(classLimitForLevel(0)).toBe(1);
    expect(classLimitForLevel(6)).toBe(6);
    expect(upgradeClasses(6)).toEqual([5, 6]);
    expect(upgradeClasses(1)).toEqual([1, 2]);
  });
});
