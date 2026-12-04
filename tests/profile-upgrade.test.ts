import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { validateProfile } from '../src/game/core/profile-validation';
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
  expect(PROFILE_VERSION).toBe(4);
  expect(PROFILE_UPGRADES).toHaveLength(PROFILE_VERSION - 1);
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
    expect(upgradeProfile(stored)).toEqual({
      ok: true,
      value: { version: 4, name: 'Ada', settings: { ...kept, soundVolume, musicVolume } },
    });
    expect(stored.settings).toEqual({ ...kept, sound, music });
  }
  // A record without settings still upgrades; validation fills in the rest.
  expect(upgradeProfile({ version: 3 })).toMatchObject({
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

test('Map takes M from an older profile, and the action that had it is not set', () => {
  for (const action of ['h1', 'h5', 'h6']) {
    const result = upgradeProfile({ version: 2, settings: { [action]: 'KeyM' } });
    const settings = result.ok ? validateProfile(result.value, 3).settings : null;
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, [action]: '' });
  }
});

test('an older profile using Space for movement keeps it, and secondary fire is not set', () => {
  const result = upgradeProfile({ version: 2, settings: { h1: 'Space' } });
  expect(result.ok && validateProfile(result.value, 3).settings).toEqual({
    ...DEFAULT_SETTINGS,
    h1: 'Space',
    h8: '',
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
