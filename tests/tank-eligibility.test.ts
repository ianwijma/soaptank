import { expect, test } from 'bun:test';
import { STARTER, AVATARS } from '../src/game/data/catalog';
import type { TankDesign } from '../src/game/core/types';
import { tankLoadEligibility } from '../src/game/core/tank-eligibility';
const profile = { level: 2, maxClass: 3 };
/** Whether a profile may not use the tank at all: over a budget, or short of a part. */
const refused = (tank: TankDesign, limits: Parameters<typeof tankLoadEligibility>[1]) => {
  const e = tankLoadEligibility(tank, limits);
  return e.overGunPoints || e.overClass || e.missingParts;
};
const tank = (types: number[], change: Partial<TankDesign> = {}): TankDesign => ({
  ...STARTER,
  classId: 1,
  parts: types.map((type, i) => ({ ...STARTER.parts[0], key: String(i), type })),
  ...change,
});

test('loading uses the candidate class budget rather than the preceding editor draft budget', () => {
  const tripod = AVATARS.find((t) => t.name === 'Tripod')!;
  expect(tankLoadEligibility(tripod, profile)).toMatchObject({
    budget: 4,
    overGunPoints: false,
    missingParts: false,
  });
  expect(refused(tripod, profile)).toBe(false);
  // The budget comes from the tank's own class and the level, not from the points on the draft.
  expect(tankLoadEligibility(tripod, { ...profile, level: 1 })).toMatchObject({
    missingParts: true,
    overGunPoints: true,
    capacityLabel: 'Gun Points',
  });
  // A class 2 tank at level 2 has 4 gun points to spend.
  expect(
    tankLoadEligibility(tank(Array(4).fill(2001), { classId: 2 }), profile).overGunPoints,
  ).toBe(false);
});
test('selection reports capacity labels independently of missing parts and ignores body-point totals', () => {
  const bodies = Array.from({ length: 101 }, (_, i) => ({
    ...STARTER.parts[0],
    type: 1001,
    key: String(i),
  }));
  expect(refused({ ...STARTER, parts: bodies }, profile)).toBe(false);
  const classOnly = { ...STARTER, classId: 4, parts: [STARTER.parts[0]] };
  expect(tankLoadEligibility(classOnly, profile)).toMatchObject({
    overClass: true,
    overGunPoints: false,
    capacityLabel: 'Class',
  });
  const superNimble = AVATARS.find((t) => t.name === 'Super Nimble')!;
  expect(tankLoadEligibility(superNimble, profile)).toMatchObject({
    overGunPoints: true,
    overClass: false,
    capacityLabel: 'Gun Points',
  });
  expect(tankLoadEligibility({ ...superNimble, classId: 4 }, profile).capacityLabel).toBe(
    'Gun Points, Class',
  );
});
test('the gun and class reasons keep their order, and a tank over neither is not refused', () => {
  const limits = { level: 0, maxClass: 1 };
  expect(tankLoadEligibility(tank(Array(3).fill(2001)), limits)).toMatchObject({
    overGunPoints: true,
    overClass: false,
    capacityLabel: 'Gun Points',
  });
  expect(tankLoadEligibility(tank([1001], { classId: 2 }), limits)).toMatchObject({
    overGunPoints: false,
    overClass: true,
    capacityLabel: 'Class',
  });
  expect(tankLoadEligibility(tank(Array(3).fill(2001), { classId: 2 }), limits).capacityLabel).toBe(
    'Gun Points, Class',
  );
  expect(refused(tank(Array(2).fill(2001)), { level: 1, maxClass: 1 })).toBe(false);
});
test('missing parts are separate from budget failures, and an unknown part is missing', () => {
  const limits = { level: 0, maxClass: 1 };
  expect(tankLoadEligibility(tank([2002]), limits)).toMatchObject({
    missingParts: true,
    overGunPoints: false,
  });
  expect(tankLoadEligibility(tank(Array(3).fill(2002)), limits)).toMatchObject({
    missingParts: true,
    overGunPoints: true,
  });
  expect(tankLoadEligibility(tank([9999]), limits).missingParts).toBe(true);
});
test('authoritative profile unlock lists override the level fallback and never lock decorative bodies', () => {
  const radar = {
    ...STARTER,
    parts: [
      { ...STARTER.parts[0], type: 1600 },
      { ...STARTER.parts[1], type: 5001 },
    ],
  };
  expect(tankLoadEligibility(radar, profile).missingParts).toBe(true);
  expect(tankLoadEligibility(radar, { ...profile, unlockedParts: [5001] }).missingParts).toBe(
    false,
  );
  expect(
    tankLoadEligibility(STARTER, { ...profile, level: 6, unlockedParts: [] }).missingParts,
  ).toBe(true);
  expect(
    tankLoadEligibility({ ...radar, parts: [radar.parts[0]] }, { ...profile, unlockedParts: [] })
      .missingParts,
  ).toBe(false);
  const limits = { level: 0, maxClass: 1, unlockedParts: [2002] };
  expect(refused(tank([2002, 1600]), limits)).toBe(false);
  expect(tankLoadEligibility(tank([2001]), limits).missingParts).toBe(true);
});
test('the gates use the current level while the class label keeps the stored profile class', () => {
  const design = tank([1001], { classId: 2 });
  expect(refused(design, { level: 1, maxClass: 1 })).toBe(false);
  expect(tankLoadEligibility(design, { level: 0, maxClass: 1, profileMaxClass: 3 })).toMatchObject({
    overClass: true,
    capacityLabel: '',
  });
});
test('enemy designs use the level-eight budgets, a 1.5 multiplier floored, and their own parts', () => {
  const limits = { level: 0, maxClass: 1 };
  expect(refused(tank([4001], { avatar: false, classId: 6 }), limits)).toBe(false);
  expect(tankLoadEligibility(tank([3001], { avatar: false }), limits).missingParts).toBe(true);
  expect(refused(tank(Array(19).fill(4001), { avatar: false }), limits)).toBe(false);
  const enemy = {
    ...STARTER,
    avatar: false,
    parts: Array.from({ length: 31 }, (_, i) => ({ ...STARTER.parts[1], key: String(i) })),
  };
  expect(tankLoadEligibility(enemy, { ...profile, level: 0, maxClass: 1 })).toMatchObject({
    budget: 30,
    overGunPoints: true,
    overClass: false,
    missingParts: false,
  });
  expect(
    tankLoadEligibility(
      { ...enemy, parts: enemy.parts.slice(0, 19) },
      { ...profile, level: 0, maxClass: 1 },
    ).overGunPoints,
  ).toBe(false);
});
