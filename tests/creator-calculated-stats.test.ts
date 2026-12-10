import { expect, test } from 'bun:test';
import { CLASS_SPEED } from '../src/game/core/constants';
import { AVATARS, BOSSES, ENEMIES } from '../src/game/data/catalog';
import { defaultProfile, submitCreatedTank } from '../src/game/services/profile';
import {
  EMPTY_ENEMY_FIELDS,
  calculatedFields,
  withCalculatedFields,
} from '../src/game/simulation/design-stats';
import { tankStats } from '../src/game/simulation/tank-stats';

// Today's creator takes the tier and an enemy tank's life, reward and speed from `tankStats`
// (numeric size), not from drawn pixels and not from typed-in numbers.
const TANKS = [...AVATARS, ...ENEMIES, ...BOSSES];
const byId = (id: string) => TANKS.find((t) => t.id === id)!;

test('the creator’s tier of every built-in tank is its stored tier', () => {
  expect(TANKS).toHaveLength(75);
  // The boss keeps its hand-set class 6 (decision 49); its build now calculates to tier 8.
  const wrong = TANKS.filter(
    (t) =>
      !BOSSES.includes(t) &&
      withCalculatedFields(t, tankStats({ parts: t.parts, role: t.avatar ? 'player' : 'enemy' }))
        .classId !== t.classId,
  );
  expect(wrong.map((t) => t.name)).toEqual([]);
});

// The stored examples of tests/tank-stats.test.ts, enemy role: id -> [life, reward, speed].
const PANEL_EXAMPLES: [string, string, [number, number, number]][] = [
  ['Whispy', 'E10000034', [2, 1, 2.8]],
  ['Pillbug', 'L10000067', [8, 2, 0.9]],
  ['Loki', 'E10000047', [99, 57, 0.9]],
  ['Cruiser', 'E10000051', [110, 44, 0.5]],
  ['Biomass', 'E10000042', [260, 93, 0.2]],
  ['Ajax', 'E10000052', [361, 146, 0.2]],
];
test('the panel’s life, reward and speed are the calculated ones', () => {
  for (const [name, id, [life, reward, speed]] of PANEL_EXAMPLES) {
    const stats = tankStats({ parts: byId(id).parts, role: 'enemy' });
    expect([name, stats.health, stats.reward, stats.speed]).toEqual([name, life, reward, speed]);
  }
});

test('an enemy design takes the calculated tier, life, reward, speed and difficulty', () => {
  const loki = byId('E10000047'),
    stats = tankStats({ parts: loki.parts, role: 'enemy' });
  expect(calculatedFields(stats)).toEqual({
    classId: 2,
    life: 99,
    reward: 57,
    speed: 0.9,
    difficulty: 9,
  });
  expect(withCalculatedFields(loki, stats)).toEqual({ ...loki, ...calculatedFields(stats) });
});

test('a design saved with absurd typed-in values shows and saves the calculated ones', () => {
  const loki = byId('E10000047'),
    typed = { ...loki, id: 'L10000099', life: 999999, reward: -5, speed: 40, difficulty: 77 },
    stats = tankStats({ parts: typed.parts, role: 'enemy' });
  // What the editor shows and hands to the save.
  const shown = withCalculatedFields({ ...typed, classId: 6 }, stats);
  expect(shown).toMatchObject({ classId: 2, life: 99, reward: 57, speed: 0.9, difficulty: 9 });
  // What the profile then stores: the same numbers, and the difficulty formula agrees.
  const saved = submitCreatedTank(
    { ...defaultProfile(), tanks: [] },
    { ...shown, name: 'Absurd', author: 'Tester' },
  ).tank!;
  expect(saved).toMatchObject({ classId: 2, life: 99, reward: 57, speed: 0.9, difficulty: 9 });
  expect(saved.difficulty).toBe(stats.difficulty);
});

test('every built-in enemy saves with its calculated difficulty', () => {
  for (const tank of ENEMIES) {
    const stats = tankStats({ parts: tank.parts, role: 'enemy' });
    const saved = submitCreatedTank(
      { ...defaultProfile(), tanks: [] },
      { ...withCalculatedFields(tank, stats), name: tank.name, author: 'Tester' },
    ).tank!;
    // `+ 0`: the stored formula can round to -0, which reads and stores as 0.
    expect([tank.name, saved.difficulty + 0]).toEqual([tank.name, stats.difficulty]);
  }
});

test('a player design takes only its tier and the tier’s speed', () => {
  const basic = byId('A10000063'),
    stats = tankStats({ parts: basic.parts, role: 'player' });
  const odd = { ...basic, life: 7, reward: 3, speed: 9, difficulty: 4, classId: 5 };
  expect(withCalculatedFields(odd, stats)).toEqual({ ...odd, classId: 1, speed: CLASS_SPEED[0] });
});

test('a new enemy tank starts from the calculated numbers of an empty build', () => {
  const empty = tankStats({ parts: [], role: 'enemy' });
  expect(EMPTY_ENEMY_FIELDS).toEqual(calculatedFields(empty));
  expect(EMPTY_ENEMY_FIELDS).toMatchObject({ classId: 1, life: 1, reward: 1, speed: 2.8 });
});
