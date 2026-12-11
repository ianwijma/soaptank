import { describe, expect, test } from 'bun:test';
import { classLimitForLevel, MAX_LEVEL, TIER_COUNT } from '../src/game/core/tiers';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { RunPartUnlocks } from '../src/game/core/part-unlocks';
import { AVATARS, ENEMIES, PARTS } from '../src/game/data/catalog';
import { weaponPointsAllowed } from '../src/game/simulation/tank-stats';
import { usability, usableTanks } from '../src/game/simulation/usable-tanks';

const base = AVATARS[0];
const bubble = base.parts.find((p) => Math.floor(p.type / 1000) === 1)!;
const part = (type: number, key: string): TankPart => ({ ...bubble, key, type, twin: '' });
/** A library tank: one body of the starter and the given weapons. */
function library(id: string, weapons: number[], over: Partial<TankDesign> = {}): TankDesign {
  return {
    ...base,
    id,
    parts: [bubble, ...weapons.map((type, i) => part(type, `w${i}`))],
    ...over,
  };
}
const ids = (level: number, tanks: readonly TankDesign[]) =>
  usableTanks(tanks, level).map((u) => u.tank.id);

describe('usable tanks: with a run’s unlocked parts', () => {
  test('the unlocks of a normal run at the level give the level-only answer', () => {
    for (let level = 0; level <= MAX_LEVEL; level++) {
      const run = new RunPartUnlocks();
      run.unlockThrough(level);
      expect(usableTanks(AVATARS, level, run.parts), `level ${level}`).toEqual(
        usableTanks(AVATARS, level),
      );
    }
  });

  test('a part the run kept from a higher level lets in tanks that need it, never above the level', () => {
    const everything = PARTS.map((p) => p.id);
    for (let level = 0; level < MAX_LEVEL; level++) {
      const kept = usableTanks(AVATARS, level, everything);
      expect(kept.map((u) => u.tank.id)).toEqual(
        expect.arrayContaining(usableTanks(AVATARS, level).map((u) => u.tank.id)),
      );
      for (const u of kept)
        expect(u.tier).toBeLessThanOrEqual(classLimitForLevel(level, level > 6));
    }
    // No unlock at all lists nothing: every tank has at least one part.
    expect(usableTanks(AVATARS, MAX_LEVEL, [])).toEqual([]);
  });
});

describe('usable tanks: the built-in tanks', () => {
  test('stored counts per level', () => {
    // [level, built-in player tanks usable at it]
    const examples = [
      [0, 1],
      [1, 4],
      [2, 9],
      [3, 14],
      [4, 19],
      [5, 25],
      [6, 31],
    ];
    for (const [level, count] of examples) expect(usableTanks(AVATARS, level)).toHaveLength(count);
  });
  test('stored first levels and tiers', () => {
    // [id, tier, first level]
    const examples: [string, number, number][] = [
      ['A10000063', 1, 0],
      ['A10000057', 1, 6],
      ['A10000052', 1, 1],
      ['A10000066', 2, 6],
      ['A10000037', 2, 2],
      ['A10000048', 3, 3],
      ['A10000043', 4, 3],
      ['A10000045', 5, 4],
      ['A10000046', 6, 5],
    ];
    for (const [id, tier, fromLevel] of examples) {
      const tank = AVATARS.find((t) => t.id === id)!;
      expect(usability(tank)).toEqual({ tank, tier, fromLevel });
    }
  });
  test('a usable tank stays usable at every higher level', () => {
    for (let level = 0; level < MAX_LEVEL; level++) {
      const later = ids(level + 1, AVATARS);
      for (const id of ids(level, AVATARS)) expect(later).toContain(id);
    }
  });
  test('the weapon points grow with the level for every tier', () => {
    for (let tier = 1; tier <= TIER_COUNT; tier++)
      for (let level = 0; level < MAX_LEVEL; level++)
        expect(weaponPointsAllowed(tier, 'player', level + 1)).toBeGreaterThanOrEqual(
          weaponPointsAllowed(tier, 'player', level),
        );
  });
  test('no enemy tank is usable by the player', () => {
    expect(usableTanks(ENEMIES, MAX_LEVEL)).toEqual([]);
  });
});

describe('usable tanks: the four checks', () => {
  // Types: 2001 Basic Cannon (level 0, 1 point); 2002 Heavy Cannon (level 1, 2 points);
  // 3001 Sticky Burst (level 2, 2 points); 7001 the allies' Auto Cannon, which no run unlocks.
  test('the tank must be marked for the player', () => {
    const enemy = library('L1', [2001], { avatar: false });
    expect(usability(enemy)).toBeNull();
    expect(ids(MAX_LEVEL, [enemy])).toEqual([]);
    expect(ids(0, [library('L2', [2001])])).toEqual(['L2']);
  });
  test('the tier must be unlocked', () => {
    // A tier 2 hull (the body parts of a built-in tier 2 tank) with one Basic Cannon: the weapon
    // is unlocked and its point fits the budget at level 0, but tier 2 opens at level 1.
    const hull = AVATARS.find((t) => t.id === 'A10000037')!.parts.filter(
      (p) => Math.floor(p.type / 1000) === 1,
    );
    const tank = { ...library('L1', []), parts: [...hull, part(2001, 'w0')] };
    expect(weaponPointsAllowed(2, 'player', 0)).toBeGreaterThanOrEqual(1);
    expect(usability(tank)).toEqual({ tank, tier: 2, fromLevel: 1 });
    expect(ids(0, [tank])).toEqual([]);
    expect(ids(1, [tank])).toEqual(['L1']);
  });
  test('the weapons must be unlocked', () => {
    const tanks = [library('L1', [2001]), library('L2', [2002]), library('L3', [3001])];
    expect(ids(0, tanks)).toEqual(['L1']);
    expect(ids(1, tanks)).toEqual(['L1', 'L2']);
    expect(ids(2, tanks)).toEqual(['L1', 'L2', 'L3']);
  });
  test('a weapon no run unlocks makes the tank usable at no level', () => {
    const tank = library('L1', [2001, 7001]);
    expect(usability(tank)).toBeNull();
    expect(ids(MAX_LEVEL, [tank])).toEqual([]);
  });
  test('the weapon points must fit the level budget', () => {
    // Tier 1 holds 2 points at levels 0 and 1, 3 at level 2 and 5 at level 3: five Basic Cannons
    // (5 points) wait for level 3.
    const tank = library('L1', [2001, 2001, 2001, 2001, 2001]);
    const first = usability(tank)!.fromLevel;
    expect(first).toBe(3);
    expect(weaponPointsAllowed(1, 'player', first)).toBeGreaterThanOrEqual(5);
    expect(weaponPointsAllowed(1, 'player', first - 1)).toBeLessThan(5);
    expect(ids(first - 1, [tank])).toEqual([]);
    expect(ids(first, [tank])).toEqual(['L1']);
  });
  test('more points than the tier ever holds are usable at no level', () => {
    const tank = library(
      'L1',
      Array.from({ length: 21 }, () => 2001),
    );
    expect(usability(tank)).toBeNull();
  });
  test('the tier is calculated from the build, not read from the stored class', () => {
    const tank = library('L1', [2001], { classId: 6 });
    expect(usability(tank)).toEqual({ tank, tier: 1, fromLevel: 0 });
  });
});

describe('usable tanks: built-in and library together', () => {
  test('the order given is kept and both kinds are listed', () => {
    const own = library('L1', [2001]);
    expect(ids(0, [own, ...AVATARS])).toEqual(['L1', 'A10000063']);
    expect(ids(0, [...AVATARS, own])).toEqual(['A10000063', 'L1']);
  });
  test('no tanks, no usable tanks', () => {
    expect(usableTanks([], MAX_LEVEL)).toEqual([]);
  });
});
