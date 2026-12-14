import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { profileFromFile } from '../src/game/core/profile-file';
import {
  defaultProfile,
  FAVORITE_TANKS_MAX,
  setFavorite,
  validateProfile,
} from '../src/game/core/profile-validation';
import { unsetKeysNotice } from '../src/game/core/settings-screen';
import { canonicalBuild, marksOfDesign } from '../src/game/core/tank-build';
import { encodeBuildCode, isBuildCode } from '../src/game/core/tank-code-v2';
import { STARTER } from '../src/game/data/catalog';
import { encryptedTankCode } from '../src/game/services/tank-code-encrypted';
import {
  PROFILE_UPGRADES,
  PROFILE_VERSION,
  upgradeProfile,
  type ProfileUpgradeStep,
} from '../src/game/core/profile-upgrade';

function chain(log: string[]): ProfileUpgradeStep[] {
  return [
    (s) => {
      log.push('1->2');
      return { ...s, a: true };
    },
    (s) => {
      log.push('2->3');
      return { ...s, b: s.a === true };
    },
  ];
}

test('the real chain has one step per version below the current one', () => {
  expect(PROFILE_VERSION).toBe(13);
  expect(PROFILE_UPGRADES).toHaveLength(PROFILE_VERSION - 1);
});

test('step 7 -> 8 gives an older profile an empty favorites list and keeps the rest', () => {
  const stored = { version: 7, name: 'Ada', tanks: [], settings: { aimAssist: false } };
  expect(upgradeProfile(stored, PROFILE_UPGRADES, 8)).toEqual({
    ok: true,
    value: { ...stored, version: 8, favoriteTanks: [] },
  });
  expect(upgradeProfile(stored)).toEqual({
    ok: true,
    value: {
      ...stored,
      version: PROFILE_VERSION,
      favoriteTanks: [],
      subscriptions: [],
      libraryChanged: {},
    },
  });
  // The whole chain from version 1 ends with the list too, and the input is untouched.
  const old = { version: 1 };
  const all = upgradeProfile(old);
  expect(all.ok && all.value.favoriteTanks).toEqual([]);
  expect(old).toEqual({ version: 1 });
});

test('step 8 -> 9 gives a tank that holds an old code the new code of its own parts', async () => {
  const build = canonicalBuild(STARTER.parts, marksOfDesign(true));
  const newCode = encodeBuildCode(build);
  const old = await encryptedTankCode.encode(STARTER);
  expect(isBuildCode(old)).toBe(false);
  const { sourceCode: _none, ...plain } = { ...STARTER, id: 'L1' };
  // Two parts that name each other's twin wrongly: no build, so no code.
  const broken = {
    ...STARTER,
    id: 'L2',
    sourceCode: old,
    parts: STARTER.parts.map((part) => ({ ...part, twin: 'missing' })),
  };
  const kept = { ...STARTER, id: 'L3', sourceCode: newCode };
  const stored = {
    version: 8,
    tanks: [{ ...STARTER, id: 'L0', sourceCode: old }, plain, broken, kept],
    progression: [{ ...STARTER, sourceCode: old }, 'not a design'],
    favoriteTanks: ['L0'],
  };
  const frozen = structuredClone(stored);
  const result = upgradeProfile(stored, PROFILE_UPGRADES, 9);
  if (!result.ok) throw new Error('upgrade failed');
  const value = result.value as { tanks: Record<string, unknown>[]; progression: unknown[] };
  expect(value.tanks[0].sourceCode).toBe(newCode);
  // The parts and every other field are as stored; only the code changed.
  const first: unknown = stored.tanks[0];
  expect({ ...value.tanks[0], sourceCode: old } as unknown).toEqual(first);
  expect('sourceCode' in value.tanks[1]).toBe(false);
  expect('sourceCode' in value.tanks[2]).toBe(false);
  expect(value.tanks[3]).toEqual(kept);
  expect((value.progression[0] as { sourceCode: string }).sourceCode).toBe(newCode);
  expect(value.progression[1]).toBe('not a design');
  expect(stored).toEqual(frozen);
  // A profile without tank lists is left alone.
  expect(upgradeProfile({ version: 8 }, PROFILE_UPGRADES, 9)).toEqual({
    ok: true,
    value: { version: 9 },
  });
});

test('step 9 -> 10 gives an older profile no subscriptions and no library times, and keeps the rest', () => {
  const stored = { version: 9, name: 'Ada', tanks: [], favoriteTanks: ['L1'] };
  const frozen = structuredClone(stored);
  expect(upgradeProfile(stored, PROFILE_UPGRADES, 10)).toEqual({
    ok: true,
    value: { ...stored, version: 10, subscriptions: [], libraryChanged: {} },
  });
  expect(stored).toEqual(frozen);
  const all = upgradeProfile({ version: 1 });
  expect(all.ok && all.value.subscriptions).toEqual([]);
});

test('favorites: a stored list is cleaned, a bad one is empty, marking and unmarking work', () => {
  const read = (favoriteTanks: unknown) => validateProfile({ favoriteTanks }, 8).favoriteTanks;
  expect(read(['a', 'b', 'a', 3, '', null, 'c'])).toEqual(['a', 'b', 'c']);
  // A tank id has no length limit, so a long one can still be marked and survives a reload.
  const long = 'x'.repeat(65);
  expect(read([long])).toEqual([long]);
  expect(setFavorite(defaultProfile(), long, true).favoriteTanks).toEqual([long]);
  expect(read('a')).toEqual([]);
  expect(read(undefined)).toEqual([]);
  expect(read(Array.from({ length: 400 }, (_, i) => `t${i}`))).toHaveLength(FAVORITE_TANKS_MAX);
  const profile = defaultProfile();
  const marked = setFavorite(setFavorite(profile, 'avatar-2', true), 'L1', true);
  expect(marked.favoriteTanks).toEqual(['avatar-2', 'L1']);
  expect(setFavorite(marked, 'L1', true)).toBe(marked);
  expect(setFavorite(marked, 'avatar-2', false).favoriteTanks).toEqual(['L1']);
  expect(setFavorite(marked, 'nope', false)).toBe(marked);
  expect(setFavorite(profile, '', true)).toBe(profile);
  const full = { ...profile, favoriteTanks: read(Array.from({ length: 300 }, (_, i) => `t${i}`)) };
  expect(setFavorite(full, 'one-more', true)).toBe(full);
  expect(profile.favoriteTanks).toEqual([]);
});

test('step 6 -> 7 turns aim assist on and keeps every other setting', () => {
  const settings = { swapSticks: true, g7: 'Pad0' };
  expect(upgradeProfile({ version: 6, name: 'Ada', settings }, PROFILE_UPGRADES, 7)).toEqual({
    ok: true,
    value: { version: 7, name: 'Ada', settings: { ...settings, aimAssist: true } },
  });
  expect(settings).toEqual({ swapSticks: true, g7: 'Pad0' });
  expect(DEFAULT_SETTINGS.aimAssist).toBe(true);
  // A stored switch that is off stays off.
  expect(validateProfile({ settings: { aimAssist: false } }, 7).settings.aimAssist).toBe(false);
});

test('step 5 -> 6 gives an older profile sticks that are not swapped, and keeps the rest', () => {
  const settings = { h1: 'ArrowUp', g7: 'Pad0' };
  expect(upgradeProfile({ version: 5, name: 'Ada', settings }, PROFILE_UPGRADES, 6)).toEqual({
    ok: true,
    value: { version: 6, name: 'Ada', settings: { ...settings, swapSticks: false } },
  });
  expect(settings).toEqual({ h1: 'ArrowUp', g7: 'Pad0' });
  expect(DEFAULT_SETTINGS.swapSticks).toBe(false);
  // A choice made with this version stays; anything but true or false is the default.
  const kept = (swapSticks: unknown) =>
    validateProfile({ settings: { swapSticks } }, 3).settings.swapSticks;
  expect([kept(true), kept(false), kept('yes')]).toEqual([true, false, false]);
});

test("step 4 -> 5 adds the pad's buttons, in the layout it had, and keeps every key", () => {
  const settings = { h1: 'ArrowUp', h5: 'Mouse1', h9: '' };
  const result = upgradeProfile({ version: 4, name: 'Ada', settings }, PROFILE_UPGRADES, 5);
  const pad = {
    g1: '',
    g2: '',
    g3: '',
    g4: '',
    g5: 'Pad9',
    g6: 'Pad5',
    g7: 'Pad7',
    g8: 'Pad6',
    g9: 'Pad8',
  };
  expect(result).toEqual({
    ok: true,
    value: { version: 5, name: 'Ada', settings: { ...settings, ...pad } },
  });
  expect(settings).toEqual({ h1: 'ArrowUp', h5: 'Mouse1', h9: '' });
  // The step's values are the game's defaults.
  expect(DEFAULT_SETTINGS).toMatchObject(pad);
});

test('step 1 -> 2 adds the default name, no last-played time and an empty id, and keeps the rest', () => {
  const stored = { version: 1, creatorHelpSeen: true, tanks: [], nextTankId: 10000005 };
  const result = upgradeProfile(stored, PROFILE_UPGRADES, 2);
  expect(result).toEqual({
    ok: true,
    value: {
      version: 2,
      name: 'Player',
      lastPlayed: null,
      // Pure code has no random source: the profile service assigns the id.
      id: '',
      creatorHelpSeen: true,
      tanks: [],
      nextTankId: 10000005,
    },
  });
  expect(stored).toEqual({ version: 1, creatorHelpSeen: true, tanks: [], nextTankId: 10000005 });
});

test('step 3 -> 4 turns a switch that was off into volume 0 and one that was on into full', () => {
  const kept = { shake: false, h1: 'ArrowUp', h9: 'KeyM' };
  for (const [sound, music, soundVolume, musicVolume] of [
    [true, true, 1, 1],
    [false, true, 0, 1],
    [true, false, 1, 0],
    [false, false, 0, 0],
  ] as const) {
    const stored = { version: 3, name: 'Ada', settings: { ...kept, sound, music } };
    expect(upgradeProfile(stored, PROFILE_UPGRADES, 4)).toEqual({
      ok: true,
      value: { version: 4, name: 'Ada', settings: { ...kept, soundVolume, musicVolume } },
    });
    expect(stored.settings).toEqual({ ...kept, sound, music });
  }
  // A record without settings still upgrades; validation fills in the rest.
  expect(upgradeProfile({ version: 3 }, PROFILE_UPGRADES, 4)).toMatchObject({
    ok: true,
    value: { settings: { soundVolume: 1, musicVolume: 1 } },
  });
  // Off in a profile from before the bindings stays off through the whole chain.
  const old = upgradeProfile({ version: 1, settings: { music: false } });
  const settings = old.ok ? validateProfile(old.value, 4).settings : null;
  expect(settings).toEqual({ ...DEFAULT_SETTINGS, musicVolume: 0 });
});

test("an old profile gets today's fire, secondary and map bindings and keeps its own", () => {
  const settings = { sound: false, h1: 'ArrowUp', h6: 'KeyE' };
  for (const version of [1, 2]) {
    const result = upgradeProfile({ version, settings }, PROFILE_UPGRADES, 3);
    expect(result.ok && result.value.version).toBe(3);
    expect(result.ok && result.value.settings).toEqual({
      ...settings,
      h7: 'Mouse0',
      h8: 'Space',
      h9: 'KeyM',
    });
  }
  expect(settings).toEqual({ sound: false, h1: 'ArrowUp', h6: 'KeyE' });
  const bare = upgradeProfile({ version: 2 });
  expect(bare.ok && validateProfile(bare.value, 3).settings).toEqual({ ...DEFAULT_SETTINGS });
});

test('a dismissed pointer holds only while an action has no key, and a file never brings it', () => {
  const record = (settings: object) => ({ unsetKeysNoticeDismissed: true, settings });
  expect(validateProfile(record({ h8: '' }), 3).unsetKeysNoticeDismissed).toBe(true);
  expect(validateProfile(record({}), 3).unsetKeysNoticeDismissed).toBe(false);
  const file = profileFromFile(JSON.stringify({ ...record({ h8: '' }), version: 3 }));
  expect(file.ok && file.profile.unsetKeysNoticeDismissed).toBe(false);
});

test('the pointer names actions an imported profile lost to a duplicate or Escape binding', () => {
  const file = profileFromFile(
    JSON.stringify({ version: 3, settings: { h5: 'Escape', h7: 'KeyW' } }),
  );
  expect(file.ok && unsetKeysNotice(file.profile.settings)).toBe(
    'NO KEY SET FOR PAUSE AND FIRE: SEE SETTINGS, HOTKEY OPTIONS',
  );
});

/** The settings an older profile ends up with, as the game loads them. */
function upgraded(settings: Record<string, string>) {
  const result = upgradeProfile({ version: 2, settings });
  return result.ok ? validateProfile(result.value, 3).settings : null;
}

test("an older profile's own binding wins over every new default, and the new action is not set", () => {
  for (const [added, code] of [
    ['h7', 'Mouse0'],
    ['h8', 'Space'],
    ['h9', 'KeyM'],
  ])
    for (const old of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
      expect(upgraded({ [old]: code })).toEqual({ ...DEFAULT_SETTINGS, [old]: code, [added]: '' });
  expect(upgraded({ h3: 'Space', h6: 'KeyM' })).toEqual({
    ...DEFAULT_SETTINGS,
    h3: 'Space',
    h6: 'KeyM',
    h8: '',
    h9: '',
  });
});

test('steps run in order, each once, and the version follows', () => {
  const log: string[] = [];
  const stored = { version: 1, keep: 'x' };
  const result = upgradeProfile(stored, chain(log), 3);
  expect(log).toEqual(['1->2', '2->3']);
  expect(result).toEqual({ ok: true, value: { version: 3, keep: 'x', a: true, b: true } });
  expect(stored).toEqual({ version: 1, keep: 'x' });
});

test('a profile in the middle runs only the steps after it', () => {
  const log: string[] = [];
  upgradeProfile({ version: 2 }, chain(log), 3);
  expect(log).toEqual(['2->3']);
});

test('a profile at the current version runs no step', () => {
  const log: string[] = [];
  const stored = { version: 3 };
  expect(upgradeProfile(stored, chain(log), 3)).toEqual({ ok: true, value: stored });
  expect(log).toEqual([]);
});

test('a step that throws reports the error and returns no data; the input is untouched', () => {
  const boom = new Error('boom');
  const stored = { version: 1, keep: 'x' };
  const result = upgradeProfile(
    stored,
    [
      (s) => ({ ...s, a: true }),
      () => {
        throw boom;
      },
    ],
    3,
  );
  expect(result).toEqual({ ok: false, reason: 'failed', error: boom });
  expect(stored).toEqual({ version: 1, keep: 'x' });
});

test('a step that changes its argument and then throws does not reach the input', () => {
  const stored = { version: 1, tanks: [{ id: 'L1' }] };
  const result = upgradeProfile(
    stored,
    [
      (s) => {
        (s.tanks as unknown[]).length = 0;
        s.tanks = [];
        throw new Error('boom');
      },
    ],
    2,
  );
  expect(result.ok).toBe(false);
  expect(stored).toEqual({ version: 1, tanks: [{ id: 'L1' }] });
});

test('step 12 -> 13 moves a stored classic look to the new one, once (decision 171)', () => {
  const profile = (version: number, look?: string) => ({
    version,
    name: 'Ada',
    settings: look ? { look, shake: false } : { shake: false },
  });
  // A version 12 profile with classic: the move.
  expect(upgradeProfile(profile(12, 'classic'))).toEqual({
    ok: true,
    value: { ...profile(13, 'new') },
  });
  // A version 12 profile with the new look stays, and so does one with no look at all.
  expect(upgradeProfile(profile(12, 'new'))).toEqual({ ok: true, value: profile(13, 'new') });
  expect(upgradeProfile(profile(12))).toEqual({ ok: true, value: profile(13) });
  // A classic chosen later is saved at version 13: no step runs, and it is kept.
  expect(upgradeProfile(profile(13, 'classic'))).toEqual({
    ok: true,
    value: profile(13, 'classic'),
  });
  // An old classic goes through the whole chain to the new look; the input is untouched.
  const old = profile(1, 'classic');
  const all = upgradeProfile(old);
  expect(all.ok && (all.value.settings as { look: string }).look).toBe('new');
  expect(old.settings.look).toBe('classic');
  // Nothing but the look changes, and a profile without settings passes.
  expect(upgradeProfile({ version: 12, tanks: [] })).toEqual({
    ok: true,
    value: { version: 13, tanks: [] },
  });
});

test('a step that returns no object, or a missing step, counts as failed', () => {
  expect(upgradeProfile({ version: 1 }, [() => null as never], 2).ok).toBe(false);
  expect(upgradeProfile({ version: 1 }, [], 2)).toMatchObject({ ok: false, reason: 'failed' });
});

test('input that cannot be copied is unreadable, not an exception', () => {
  // 200,000 nested arrays make structuredClone throw a RangeError.
  const deep = [] as unknown[];
  let inner = deep;
  for (let i = 0; i < 200_000; i++) {
    const next: unknown[] = [];
    inner.push(next);
    inner = next;
  }
  expect(upgradeProfile({ version: 1, extra: deep }, [], 1)).toEqual({
    ok: false,
    reason: 'unreadable',
  });
});

test('newer, unreadable and invalid versions are refused without running steps', () => {
  const log: string[] = [];
  expect(upgradeProfile({ version: 4 }, chain(log), 3)).toEqual({ ok: false, reason: 'newer' });
  for (const value of [null, 42, 'x', [], {}, { version: 0 }, { version: 1.5 }, { version: '1' }])
    expect(upgradeProfile(value, chain(log), 3)).toEqual({ ok: false, reason: 'unreadable' });
  expect(log).toEqual([]);
});
