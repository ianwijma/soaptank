import { describe, expect, test } from 'bun:test';
import {
  LIBRARY_STAMPS_MAX,
  keptLibraryKeys,
  libraryOrder,
  ownKey,
  stampLibrary,
  subscribedKey,
  validLibraryChanged,
  visibleLibrary,
} from '../src/game/core/library-order';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { defaultProfile, validateProfile } from '../src/game/core/profile-validation';
import type { Subscription } from '../src/game/core/subscriptions';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';

const CODE = encodeBuildCode({
  enemy: true,
  player: false,
  parts: [{ type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 }],
});
const own = (id: string): TankDesign => ({ ...STARTER, id, name: id });
const sub = (id: string): Subscription => ({
  id,
  version: 1,
  code: CODE,
  name: id,
  handle: null,
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
});
const keys = (profile: Parameters<typeof libraryOrder>[0]) =>
  libraryOrder(profile).map((e) => e.key);

describe('the order of My tanks (decision 140)', () => {
  test('the tank last changed or added comes first, own and subscribed mixed', () => {
    const profile = {
      ...defaultProfile(),
      tanks: [own('L1'), own('L2')],
      subscriptions: [sub('s1'), sub('s2')],
      libraryChanged: { 'own:L1': 400, 'own:L2': 100, 'workshop:s1': 300, 'workshop:s2': 200 },
    };
    expect(keys(profile)).toEqual(['own:L1', 'workshop:s1', 'workshop:s2', 'own:L2']);
    const first = libraryOrder(profile)[0];
    expect(first.kind === 'own' && first.tank.id).toBe('L1');
    const second = libraryOrder(profile)[1];
    expect(second.kind === 'subscribed' && second.subscription.id).toBe('s1');
  });

  test('entries with no time count as oldest; equal times keep the later one of a list first', () => {
    const profile = {
      ...defaultProfile(),
      tanks: [own('L1'), own('L2')],
      subscriptions: [sub('s1')],
      libraryChanged: { 'own:L1': 50 },
    };
    // L1 has a time; L2 and s1 have none: the later of the lists first (s1, then L2).
    expect(keys(profile)).toEqual(['own:L1', 'workshop:s1', 'own:L2']);
    expect(keys({ ...profile, libraryChanged: {} })).toEqual(['workshop:s1', 'own:L2', 'own:L1']);
  });

  test('does not change the profile and an empty library is an empty list', () => {
    const profile = { ...defaultProfile(), tanks: [own('L1'), own('L2')] };
    const frozen = structuredClone(profile);
    libraryOrder(profile);
    expect(profile).toEqual(frozen);
    expect(libraryOrder(defaultProfile())).toEqual([]);
  });
});

describe('the times of the library', () => {
  const base = {
    ...defaultProfile(),
    tanks: [own('L1')],
    subscriptions: [sub('s1')],
    libraryChanged: { 'own:L1': 10, 'workshop:s1': 20, 'own:gone': 5, 'workshop:gone': 5 },
  };

  test('stamping one entry sets its time and drops the times of entries that are gone', () => {
    const next = stampLibrary(base, ownKey('L1'), 99);
    expect(next.libraryChanged).toEqual({ 'own:L1': 99, 'workshop:s1': 20 });
    expect(base.libraryChanged['own:L1']).toBe(10);
    // An entry that is not in the library gets no time.
    expect(stampLibrary(base, subscribedKey('nope'), 7).libraryChanged).toEqual({
      'own:L1': 10,
      'workshop:s1': 20,
    });
  });

  test('a stored record keeps finite, non-negative times only, at most the limit', () => {
    expect(
      validLibraryChanged({ a: 1, b: -1, c: NaN, d: '5', e: null, f: Infinity, g: 0 }),
    ).toEqual({
      a: 1,
      g: 0,
    });
    for (const bad of [undefined, null, [], 'x', 3]) expect(validLibraryChanged(bad)).toEqual({});
    const many = Object.fromEntries(
      Array.from({ length: LIBRARY_STAMPS_MAX + 10 }, (_, i) => [`k${i}`, i]),
    );
    expect(Object.keys(validLibraryChanged(many))).toHaveLength(LIBRARY_STAMPS_MAX);
  });

  test('a profile validates its record, and one without it has none', () => {
    expect(defaultProfile().libraryChanged).toEqual({});
    expect(validateProfile({}, 10).libraryChanged).toEqual({});
    const stored = {
      tanks: [own('L1')],
      libraryChanged: { 'own:L1': 5, 'own:deleted': 9, x: 'no' },
    };
    // The time of a tank that is gone is not kept, so deleted tanks never fill the record.
    expect(validateProfile(stored, 10).libraryChanged).toEqual({ 'own:L1': 5 });
  });
});

describe('what the library screen shows (docs/decisions.md 179)', () => {
  const codeOf = (x: number) =>
    encodeBuildCode({
      enemy: false,
      player: true,
      parts: [{ type: 1003, x, y: 0, rotation: 0, scale: 10000, twin: -1 }],
    });
  const heldOwn = (id: string, code: string): TankDesign => ({
    ...designFromBuild(decodeBuildCode(code), code),
    id,
    name: 'First Tank',
  });
  const held = (id: string, code: string): Subscription => ({
    ...sub(id),
    code,
    name: 'First Tank',
  });

  test('a subscribed copy of an own tank is hidden, a different subscription stays', () => {
    const same = codeOf(0);
    const profile = {
      ...defaultProfile(),
      tanks: [heldOwn('L10000001', same)],
      subscriptions: [held('copy', same), held('other', codeOf(20))],
    };
    const shown = visibleLibrary(libraryOrder(profile)).map((e) => e.key);
    expect(shown).toContain('own:L10000001');
    expect(shown).toContain('workshop:other');
    expect(shown).not.toContain('workshop:copy');
    // Nothing is removed: the order itself still holds the subscription.
    expect(keys(profile)).toContain('workshop:copy');
  });

  const shownKeys = (profile: Parameters<typeof libraryOrder>[0]) =>
    visibleLibrary(libraryOrder(profile)).map((e) => e.key);

  test('two identical own copies show once: the newest one', () => {
    const code = codeOf(0);
    const profile = {
      ...defaultProfile(),
      tanks: [heldOwn('L10000001', code), heldOwn('L10000002', code)],
      libraryChanged: { 'own:L10000001': 200, 'own:L10000002': 100 },
    };
    expect(shownKeys(profile)).toEqual(['own:L10000001']);
    // Removing the shown copy shows the other one.
    expect(shownKeys({ ...profile, tanks: [profile.tanks[1]] })).toEqual(['own:L10000002']);
  });

  test('two identical subscriptions with no own copy show once', () => {
    const code = codeOf(0);
    const profile = {
      ...defaultProfile(),
      subscriptions: [held('a', code), held('b', code)],
      libraryChanged: { 'workshop:a': 100, 'workshop:b': 200 },
    };
    expect(shownKeys(profile)).toEqual(['workshop:b']);
    expect(shownKeys({ ...profile, subscriptions: [profile.subscriptions[0]] })).toEqual([
      'workshop:a',
    ]);
  });

  test('the own copy wins over a newer identical subscription, whatever the name', () => {
    const code = codeOf(0);
    const profile = {
      ...defaultProfile(),
      tanks: [{ ...heldOwn('L10000001', code), name: 'Mine' }],
      subscriptions: [held('copy', code)],
      libraryChanged: { 'own:L10000001': 100, 'workshop:copy': 900 },
    };
    expect(shownKeys(profile)).toEqual(['own:L10000001']);
  });

  test('a tank that cannot be read is always kept', () => {
    const profile = {
      ...defaultProfile(),
      subscriptions: [held('x', 'not a code'), held('y', 'not a code')],
    };
    expect(shownKeys(profile).sort()).toEqual(['workshop:x', 'workshop:y']);
  });

  test('keptLibraryKeys is the set of the shown keys', () => {
    const code = codeOf(0);
    const profile = {
      ...defaultProfile(),
      tanks: [heldOwn('L10000001', code)],
      subscriptions: [held('copy', code)],
    };
    expect([...keptLibraryKeys(profile)]).toEqual(['own:L10000001']);
  });

  test('a subscription of another role than the own tank is not hidden', () => {
    const code = codeOf(0);
    const enemyCode = encodeBuildCode({ ...decodeBuildCode(code), player: false, enemy: true });
    const profile = {
      ...defaultProfile(),
      tanks: [heldOwn('L10000001', code)],
      subscriptions: [held('foe', enemyCode)],
    };
    expect(visibleLibrary(libraryOrder(profile)).map((e) => e.key)).toContain('workshop:foe');
  });
});
