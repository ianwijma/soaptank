import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { STARTER, difficulty } from '../src/game/data/catalog';
import { validateProfile } from '../src/game/core/profile-validation';
import { builtInRemixDraft } from '../src/game/core/remix-mark';
import {
  defaultProfile,
  importDesign,
  importTank,
  loadProfile,
  saveProfile as saveBoundProfile,
  saveCreatedTank,
  submitCreatedTank,
  validateDesign,
  validateSettings,
} from '../src/game/services/profile';
import { endSession, getSessionId } from '../src/game/services/profile-slots';
import type { Profile } from '../src/game/core/types';
// The profile here is made without an id and means "the game's profile": it gets the bound game's id.
const saveProfile = (p: Profile) => saveBoundProfile({ ...p, id: p.id || (getSessionId() ?? '') });
import { canPlacePart, classFromPixelCount, validateBuild } from '../src/game/simulation/designer';
test('secondary help migrates unseen and persists only a real Boolean', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    },
  });
  try {
    expect(loadProfile().secondaryHelpSeen).toBe(false);
    expect(loadProfile().tankViewerHelpSeen).toBe(false);
    stored = JSON.stringify({ version: 1, secondaryHelpSeen: 'true' });
    expect(loadProfile().secondaryHelpSeen).toBe(false);
    expect(saveProfile({ ...defaultProfile(), secondaryHelpSeen: true })).toBe(true);
    expect(loadProfile().secondaryHelpSeen).toBe(true);
    stored = JSON.stringify({ version: 1, tankViewerHelpSeen: 'true' });
    expect(loadProfile().tankViewerHelpSeen).toBe(false);
    expect(saveProfile({ ...defaultProfile(), tankViewerHelpSeen: true })).toBe(true);
    expect(loadProfile().tankViewerHelpSeen).toBe(true);
  } finally {
    endSession();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
test('saved designs reject corrupt coordinates, unknown parts and oversized arrays', () => {
  expect(validateDesign(STARTER)).toBe(true);
  expect(validateDesign({ ...STARTER, parts: [{ ...STARTER.parts[0], x: NaN }] })).toBe(false);
  expect(validateDesign({ ...STARTER, parts: [{ ...STARTER.parts[0], type: 9999 }] })).toBe(false);
  expect(validateDesign({ ...STARTER, parts: Array(401).fill(STARTER.parts[0]) })).toBe(false);
  expect(() => importDesign('{"name":"bad"}')).toThrow();
});
test('settings migrate safely without accepting unknown fields or arbitrary hotkeys', () => {
  expect(validateSettings({ fps: 10000, h1: 'eval()', soundVolume: 0 })).toMatchObject({
    h1: 'KeyW',
    soundVolume: 0,
  });
  expect(validateSettings({ fps: 10000 })).not.toHaveProperty('fps');
  expect(validateSettings({ h1: 'ArrowUp' }).h1).toBe('ArrowUp');
});
test('the look is only classic or new, and anything else is the default (new)', () => {
  expect(validateSettings({}).look).toBe('new');
  expect(validateSettings({ look: 'new' }).look).toBe('new');
  expect(validateSettings({ look: 'classic' }).look).toBe('classic');
  for (const bad of ['Classic', 'neon', '', 1, null, true, {}])
    expect(validateSettings({ look: bad }).look).toBe('new');
});
test('reduced motion is a boolean or null (follow the device)', () => {
  expect(validateSettings({}).reducedMotion).toBeNull();
  expect(validateSettings({ reducedMotion: true }).reducedMotion).toBe(true);
  expect(validateSettings({ reducedMotion: false }).reducedMotion).toBe(false);
  expect(validateSettings({ reducedMotion: null }).reducedMotion).toBeNull();
  for (const bad of ['true', 1, 0, {}, undefined])
    expect(validateSettings({ reducedMotion: bad }).reducedMotion).toBeNull();
});
test('the draw size is a valid step or not chosen, and an old zoom value is dropped', () => {
  const read = (stored: unknown) => validateSettings(stored).drawSize;
  expect(read({})).toBe(null);
  expect(read({ drawSize: null })).toBe(null);
  for (const size of [0.5, 1, 1.75, 3]) expect(read({ drawSize: size })).toBe(size);
  // Off a step and out of range are clamped; a wrong type is not a choice.
  expect(read({ drawSize: 1.6 })).toBe(1.5);
  expect(read({ drawSize: 20 })).toBe(3);
  expect(read({ drawSize: 0 })).toBe(0.25);
  for (const bad of ['2', true, NaN, Infinity, [2], {}]) expect(read({ drawSize: bad })).toBe(null);
  const old = validateSettings({ zoom: 0.65, soundVolume: 0 });
  expect(old).not.toHaveProperty('zoom');
  expect(old).toEqual({ ...DEFAULT_SETTINGS, soundVolume: 0 });
});
test('class is a pixel area measurement with inclusive thresholds', () => {
  expect(classFromPixelCount(3465)).toBe(1);
  expect(classFromPixelCount(3466)).toBe(2);
  expect(classFromPixelCount(29701)).toBe(6);
});
test('creator enforces budgets, required bodies and unlock tiers', () => {
  expect(validateBuild(STARTER, 1, 2)).toEqual([]);
  const invalid = { ...STARTER, parts: [{ ...STARTER.parts[1], type: 3017 }] };
  const errors = validateBuild(invalid, 1, 2);
  expect(errors).toContain('You must have at least 1 bubble to save a tank');
  expect(errors.some((e) => e.includes('Gun Points'))).toBe(true);
  expect(errors.some((e) => e.includes('unlocks'))).toBe(true);
});
test('creator uses authored rings, weapon centers, and the large-class selection rectangle', () => {
  const body = { ...STARTER.parts[0], x: 35, y: 0, radius: 20, scale: 1 };
  expect(canPlacePart(body, 2, 2)).toBe(true);
  expect(canPlacePart({ ...body, x: 35.1 }, 2, 2)).toBe(false);
  const weapon = { ...body, type: 2001, x: 55 };
  expect(canPlacePart(weapon, 2, 2)).toBe(true);
  expect(canPlacePart({ ...weapon, x: 55.1 }, 2, 2)).toBe(false);
  // The large-class rectangle is the last tier row's ring (tier 8: 283.5).
  expect(canPlacePart({ ...body, x: 283, y: 283 }, 5, 6)).toBe(true);
  expect(canPlacePart({ ...body, x: 284 }, 5, 6)).toBe(false);
  expect(
    validateBuild({ ...STARTER, parts: [{ ...body, x: 36 }, STARTER.parts[1]] }, 1, 2),
  ).toContain('Place every part inside the Tier 2 ring.');
});

test('creator saves fresh IDs, preserves previous designs, and awards after three retained custom tanks', () => {
  const original = { ...STARTER, id: 'imported-one', name: 'Imported avatar' };
  const enemy = { ...STARTER, id: 'imported-two', name: 'Imported enemy', avatar: false };
  let profile = { ...defaultProfile(), tanks: [original, enemy] };
  const saved = saveCreatedTank(profile, { ...original, name: 'Edited copy' });
  expect(saved.tank.id).toBe('L10000001');
  expect(saved.tank.sourceCode).toBeUndefined();
  expect(saved.profile.tanks.map((tank) => tank.id)).toEqual([
    'imported-one',
    'imported-two',
    'L10000001',
  ]);
  expect(saved.profile.tanks[0]).toBe(original);
  expect(saved.profile.achievements).toEqual(['Tank Creator']);
  profile = saved.profile;
  const again = saveCreatedTank(profile, saved.tank);
  expect(again.tank.id).toBe('L10000002');
  expect(again.profile.tanks).toHaveLength(4);
  expect(again.profile.achievements).toEqual(['Tank Creator']);
});

test('a saved tank is the library newest entry when the save is given the time (decision 140)', () => {
  const profile = { ...defaultProfile(), tanks: [{ ...STARTER, id: 'imported-one' }] };
  const saved = saveCreatedTank(profile, STARTER, 7000);
  expect(saved.profile.libraryChanged).toEqual({ 'own:L10000001': 7000 });
  // With no time nothing is stamped (the same as before the stamps).
  expect(saveCreatedTank(profile, STARTER).profile.libraryChanged).toEqual({});
  // A refused submission stamps nothing and still reserves its id.
  const refused = submitCreatedTank(profile, { ...STARTER, name: '' }, 9);
  expect(refused.tank).toBeNull();
  expect(refused.profile.libraryChanged).toEqual({});
});

test('creator medal counts retained custom designs and excludes builtin library duplicates', () => {
  const profile = { ...defaultProfile(), tanks: [STARTER, { ...STARTER, id: 'imported-one' }] };
  const saved = saveCreatedTank(profile, STARTER);
  expect(saved.profile.achievements).toEqual([]);
  const third = saveCreatedTank(saved.profile, STARTER);
  expect(third.profile.achievements).toEqual(['Tank Creator']);
});

test('optional tank-code identity metadata rejects nonstrings and oversized or malformed input', () => {
  expect(validateDesign({ ...STARTER, sourceCode: 1 })).toBe(false);
  expect(validateDesign({ ...STARTER, sourceCode: 'wrong' })).toBe(false);
  expect(validateDesign({ ...STARTER, sourceCode: 'a'.repeat(200006) })).toBe(false);
  expect(validateDesign(STARTER)).toBe(true);
});

test('a bad remix mark never drops the tank; a good one stays', () => {
  const own = { ...STARTER, id: 'L10000001', name: 'Mine' };
  const mark = { kind: 'workshop', id: 'abc', version: 2, name: 'Original' };
  const loaded = validateProfile(
    {
      tanks: [
        { ...own, remixOf: { kind: 'builtin', id: 'nope' } },
        { ...own, id: 'L10000002', remixOf: mark },
        { ...own, id: 'L10000003', remixOf: 'junk' },
        { ...own, id: 'L10000004' },
      ],
      progression: [{ ...own, remixOf: { kind: 'workshop', id: 'abc' } }],
    },
    12,
  );
  expect(loaded.tanks.map((tank) => tank.id)).toEqual([
    'L10000001',
    'L10000002',
    'L10000003',
    'L10000004',
  ]);
  const marks: unknown[] = loaded.tanks.map((tank) => tank.remixOf);
  expect(marks).toEqual([undefined, mark, undefined, undefined]);
  expect(loaded.progression).toHaveLength(1);
  expect(loaded.progression[0].remixOf).toBeUndefined();
});

test('importing a tank drops the remix mark it came with', () => {
  const arriving = {
    ...STARTER,
    id: 'L77',
    name: 'Arrival',
    remixOf: { kind: 'builtin' as const, id: STARTER.id },
  };
  const joined = importTank(defaultProfile(), arriving, 1);
  expect(joined.tanks).toHaveLength(1);
  expect(joined.tanks[0].name).toBe('Arrival');
  expect(joined.tanks[0].remixOf).toBeUndefined();
});

test('saving a remix keeps its mark on the new tank', () => {
  const draft = builtInRemixDraft(STARTER);
  const saved = saveCreatedTank(defaultProfile(), draft);
  expect(saved.tank.id).not.toBe('new');
  expect(saved.tank.remixOf).toEqual({ kind: 'builtin', id: STARTER.id });
});

test('creator saves preserve submitted names and refresh difficulty instead of stale imported data', () => {
  const profile = defaultProfile();
  const design = { ...STARTER, name: '  A Tank  ', author: "Alice O'Brien", difficulty: -12345 };
  const saved = saveCreatedTank(profile, design);
  expect(saved.tank.author).toBe(design.author);
  expect(saved.tank.name).toBe(design.name);
  expect(saved.tank.difficulty).toBe(difficulty(design));
  expect(saved.tank.sourceCode).toBeUndefined();
  expect(design.difficulty).toBe(-12345);
  expect(profile.tanks).toHaveLength(0);
  expect(profile.nextTankId).toBe(10000001);
});
