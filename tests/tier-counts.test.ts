import { expect, test } from 'bun:test';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { tankLoadEligibility } from '../src/game/core/tank-eligibility';
import { ProfileClassAllowance } from '../src/game/core/profile-class';
import { upgradeClasses } from '../src/game/core/upgrade-offers';
import { Random } from '../src/game/core/math';
import { creatorEditError } from '../src/game/simulation/editor-validation';
import { validateBuild } from '../src/game/simulation/designer';
import { validateDesign } from '../src/game/services/profile';
import { World } from '../src/game/simulation/world';

// These pin the edges of the tier count (6 tiers: classes 1 to 6) and of the
// level range (levels 0 to 6: 7 levels, highest 6) as the rules stand today.

test('upgrade offers stop at the top tier and the bottom tier', () => {
  expect(upgradeClasses(1)).toEqual([1, 2]);
  expect(upgradeClasses(5)).toEqual([4, 5, 6]);
  expect(upgradeClasses(6)).toEqual([5, 6]);
  expect(upgradeClasses(7)).toEqual([6]);
  expect(upgradeClasses(8)).toEqual([]);
});

test('recording an upgrade caps the class allowance at the top tier', () => {
  const allowance = new ProfileClassAllowance();
  expect(allowance.value).toBe(1);
  allowance.recordUpgrade(4);
  expect(allowance.value).toBe(5);
  allowance.recordUpgrade(5);
  expect(allowance.value).toBe(6);
  allowance.recordUpgrade(6);
  expect(allowance.value).toBe(6);
  allowance.recordUpgrade(9);
  expect(allowance.value).toBe(6);
});

test('a saved design accepts classes 1 to 8 and rejects class 9', () => {
  expect(validateDesign({ ...STARTER, classId: 6 })).toBe(true);
  expect(validateDesign({ ...STARTER, classId: 8 })).toBe(true);
  expect(validateDesign({ ...STARTER, classId: 9 })).toBe(false);
  expect(validateDesign({ ...STARTER, classId: 0 })).toBe(false);
});

// Replace "upgrade loading asks for two cards at the first and last tier, three between" and
// "upgrade loading requests only classes 1 to 6" (plan, "Tests retired or rewritten", row H6),
// which asked the old loading state; the world's own offers are the live path now.
test('the world asks for two classes at the first and last tier, three between', () => {
  const asked = (classId: number) => {
    const design = AVATARS.find((tank) => tank.classId === classId)!;
    const world = new World([], [STARTER, design], 5);
    const before = world.rng.state;
    world.getOffers();
    // One preference roll per class asked for (the rolls keep the random stream where it was).
    const expected = new Random(before);
    for (let i = 0; i < upgradeClasses(classId).length; i++) expected.int(1, 2);
    expect(world.rng.state).toBe(expected.state);
    return upgradeClasses(classId).length;
  };
  expect(asked(1)).toBe(2);
  expect(asked(2)).toBe(3);
  expect(asked(5)).toBe(3);
  expect(asked(6)).toBe(2);
});

test('the world offers only classes 1 to 6', () => {
  // At level 6 with a class 6 tank: the classes 5 and 6 have default tanks, and nothing above.
  const top = AVATARS.find((tank) => tank.classId === 6)!;
  const world = new World([], [STARTER, ...Array(6).fill(top)], 5);
  expect(world.progression.level).toBe(6);
  expect(world.getOffers().map((tank) => tank.classId)).toEqual([5, 6]);
  expect(upgradeClasses(7)).toEqual([6]);
  expect(upgradeClasses(8)).toEqual([]);
});

test('tank load eligibility: an enemy gets the highest-level budget and every tier', () => {
  const enemy = { ...AVATARS[0], avatar: false, classId: 6 };
  const profile = { level: 0, maxClass: 1 };
  const result = tankLoadEligibility(enemy, profile);
  expect(result.classLimit).toBe(6);
  expect(result.overClass).toBe(false);
  // Same budget a level-6 avatar of the class has, times one and a half.
  const avatar = tankLoadEligibility({ ...enemy, avatar: true }, { level: 6, maxClass: 6 });
  expect(result.budget).toBe(Math.floor(avatar.budget * 1.5));
});

test('tank load eligibility: an avatar is limited to the tier after its level, never beyond 6', () => {
  const avatar = { ...AVATARS[0], avatar: true, classId: 6 };
  expect(tankLoadEligibility(avatar, { level: 4, maxClass: 6 }).classLimit).toBe(5);
  expect(tankLoadEligibility(avatar, { level: 4, maxClass: 6 }).overClass).toBe(true);
  expect(tankLoadEligibility(avatar, { level: 5, maxClass: 6 }).classLimit).toBe(6);
  expect(tankLoadEligibility(avatar, { level: 6, maxClass: 6 }).classLimit).toBe(6);
  expect(tankLoadEligibility(avatar, { level: 6, maxClass: 6 }).overClass).toBe(false);
});

test('build validation: the ring check applies below tier 6, enemies use the highest-level budget', () => {
  const far = { ...STARTER.parts[0], x: 1000, y: 0 };
  const design = { ...STARTER, parts: [far] };
  expect(validateBuild(design, 0, 5).some((e) => e.includes('ring'))).toBe(true);
  expect(validateBuild(design, 0, 6).some((e) => e.includes('ring'))).toBe(false);
  const enemy = { ...STARTER, avatar: false };
  expect(validateBuild(enemy, 0, 6)).toEqual(validateBuild(enemy, 6, 6));
});

test('creator edit errors: the class and ring gates apply below tier 6 only', () => {
  const part = {
    key: 'a',
    type: 1001,
    twin: '',
    x: 1000,
    y: 0,
    radius: 1,
    scale: 1,
    rotation: 0,
  };
  expect(creatorEditError([], 6, 5, 10)).toBe(1);
  expect(creatorEditError([], 6, 6, 10)).toBe(0);
  expect(creatorEditError([part], 5, 5, 10)).toBe(1);
  expect(creatorEditError([part], 6, 6, 10)).toBe(0);
});

test('a world built from a long history keeps 7 entries and starts at level 6', () => {
  const history = Array.from({ length: 10 }, (_, i) => ({ ...STARTER, id: `h${i}` }));
  const world = new World([], history, 1);
  expect(world.progression.level).toBe(6);
  expect(world.progression.history).toHaveLength(7);
  expect(world.progression.history.map((d) => d.id)).toEqual(history.slice(0, 7).map((d) => d.id));
  const short = new World([], history.slice(0, 3), 1);
  expect(short.progression.level).toBe(2);
  expect(short.progression.history).toHaveLength(3);
});
