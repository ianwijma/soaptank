import { expect, test } from 'bun:test';
import { MAX_LEVEL } from '../src/game/core/tiers';
import {
  defaultProfile,
  levelOfProgression,
  recordLevelReached,
  recordProgression,
  typedProfileName,
  validHighestLevel,
  validateDesign,
  validateProfile,
} from '../src/game/core/profile-validation';
import { canonicalBuild, marksOfDesign } from '../src/game/core/tank-build';
import { MAX_CODE_LENGTH, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { ENEMIES, STARTER } from '../src/game/data/catalog';

const history = (levels: number) => Array.from({ length: levels + 1 }, () => STARTER);

test('a stored design may hold the new code or an old one (older design file), nothing else', () => {
  const code = encodeBuildCode(canonicalBuild(STARTER.parts, marksOfDesign(true)));
  const design = (sourceCode: unknown) => ({ ...STARTER, sourceCode });
  expect(validateDesign(design(code))).toBe(true);
  expect(validateDesign(design(undefined))).toBe(true);
  expect(validateDesign(design('abc' + 'd'.repeat(32) + 'abc'))).toBe(true);
  expect(validateDesign(design(`${code}!`))).toBe(false);
  expect(validateDesign(design('ST3.AAAA'))).toBe(false);
  expect(validateDesign(design(`ST2.${'A'.repeat(MAX_CODE_LENGTH)}`))).toBe(false);
  expect(validateDesign(design(12))).toBe(false);
  expect(validateDesign(design('plain text'))).toBe(false);
});

test('a typed profile name is trimmed, 1 to 40 characters, and refused otherwise (decision 171)', () => {
  expect(typedProfileName('Ada')).toBe('Ada');
  expect(typedProfileName('  Ada Lovelace  ')).toBe('Ada Lovelace');
  expect(typedProfileName('x'.repeat(40))).toBe('x'.repeat(40));
  expect(typedProfileName(' ' + 'x'.repeat(40) + ' ')).toBe('x'.repeat(40));
  expect(typedProfileName('x'.repeat(41))).toBeNull();
  expect(typedProfileName('')).toBeNull();
  expect(typedProfileName(' \t\n ')).toBeNull();
});

test('a stored highest level is kept, raised to what the progression shows, and bounded', () => {
  expect(MAX_LEVEL).toBeGreaterThanOrEqual(6);
  const read = (highestLevel: unknown, progression = history(0)) =>
    validateProfile({ highestLevel, progression }, 2).highestLevel;
  expect(read(4)).toBe(4);
  expect(read(0)).toBe(0);
  expect(read(MAX_LEVEL)).toBe(MAX_LEVEL);
  // Never below what the stored progression shows.
  expect(read(1, history(3))).toBe(3);
  // Not an integer from 0 to MAX_LEVEL: derived from the progression.
  for (const bad of [-1, MAX_LEVEL + 1, 2.5, NaN, Infinity, '3', null, undefined, [], {}, true])
    expect(read(bad, history(2))).toBe(2);
});

test('a record without a highest level (written before it existed) derives it from the progression', () => {
  const read = (progression: unknown) => validateProfile({ progression }, 2).highestLevel;
  expect(read(undefined)).toBe(0);
  expect(read([])).toBe(0);
  expect(read(history(0))).toBe(0);
  expect(read(history(4))).toBe(4);
  // A progression longer than the levels is cut by the validation, so the level is at most MAX_LEVEL.
  expect(levelOfProgression(history(MAX_LEVEL + 5))).toBe(MAX_LEVEL);
  expect(read(history(MAX_LEVEL + 5))).toBe(MAX_LEVEL);
  expect(defaultProfile().highestLevel).toBe(0);
  expect(validHighestLevel(undefined, [])).toBe(0);
});

test('the highest level never goes down: a fresh run replaces the progression and keeps it', () => {
  // Reach level 4 ...
  let profile = defaultProfile();
  for (let level = 1; level <= 4; level++) profile = recordProgression(profile, history(level));
  expect(profile.highestLevel).toBe(4);
  expect(profile.progression).toHaveLength(5);
  // ... then a fresh run: the stored progression is replaced by a new, shorter history.
  profile = recordProgression(profile, history(0));
  expect(profile.progression).toHaveLength(1);
  expect(profile.highestLevel).toBe(4);
  profile = recordProgression(profile, history(2));
  expect(profile.highestLevel).toBe(4);
  // A higher level raises it, and it stays within the levels that exist.
  profile = recordProgression(profile, history(5));
  expect(profile.highestLevel).toBe(5);
  expect(recordProgression(profile, history(MAX_LEVEL + 3)).highestLevel).toBe(MAX_LEVEL);
});

test('a fresh run keeps the stored highest level, not the length of the progression', () => {
  // (This was the selector summary's test: it showed "Level 4". The number is what matters.)
  const afterFreshRun = recordProgression(
    recordProgression(defaultProfile(), history(4)),
    history(0),
  );
  expect(afterFreshRun.progression).toHaveLength(1);
  expect(afterFreshRun.highestLevel).toBe(4);
});

test('a stored tank that computes to tier 7 or 8 is kept, whatever the profile has beaten (decision 54)', () => {
  for (const tier of [7, 8]) {
    const base = ENEMIES.find((tank) => tank.classId === tier)!;
    const saved = { ...base, id: `own-${tier}`, avatar: true };
    const profile = validateProfile({ progression: [saved], tanks: [saved], highestLevel: 1 }, 12);
    expect(profile.progression.map((tank) => tank.classId)).toEqual([tier]);
    expect(profile.tanks.map((tank) => tank.classId)).toEqual([tier]);
    expect(profile.highestLevel).toBe(1);
  }
});

test('reaching a level raises the highest level at once, never lowers it, and changes nothing else', () => {
  // Level 1 is reached while the upgrade choices are still open: the history has no tank for it yet.
  const reached = recordLevelReached(recordProgression(defaultProfile(), history(0)), 1);
  expect(reached.highestLevel).toBe(1);
  expect(reached.progression).toHaveLength(1);
  expect(recordLevelReached(reached, 0).highestLevel).toBe(1);
  expect(recordLevelReached(reached, 1)).toBe(reached);
  expect(recordLevelReached(reached, 3)).toEqual({ ...reached, highestLevel: 3 });
  expect(recordLevelReached(reached, MAX_LEVEL + 5).highestLevel).toBe(MAX_LEVEL);
  expect(recordLevelReached(reached, -2).highestLevel).toBe(1);
});
