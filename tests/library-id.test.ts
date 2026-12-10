import { describe, expect, test } from 'bun:test';
import type { LibraryTank } from '../src/game/core/account-api';
import { takeLibraryId } from '../src/game/core/library-id';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { Subscription } from '../src/game/core/subscriptions';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile, TankDesign } from '../src/game/core/types';
import { copyAccountTank } from '../src/game/services/account-library';
import { importTank, saveCreatedTank, submitCreatedTank } from '../src/game/services/profile';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { copySubscription } from '../src/game/services/workshop-library';
import { keepRemovedProfile } from '../src/game/services/workshop-removed';

// Decision 218: every tank that becomes the player's own gets a fresh library id from the
// library's own counter, never the id it came with. Another player's code carries ids from their
// library, which start at the same number as every player's, so a foreign id can equal the id of
// one of the player's own tanks.

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const MINE_CODE = encodeBuildCode({ enemy: false, player: true, parts: [part(1003)] });
const OTHER_CODE = encodeBuildCode({
  enemy: true,
  player: true,
  parts: [part(1003), part(2001, 500)],
});
const designOf = (code: string, id: string, name: string, author: string): TankDesign => ({
  ...designFromBuild(decodeBuildCode(code), code),
  id,
  name,
  author,
});
/** The player's own tank, with the id the foreign tanks below carry too. */
const mine = designOf(MINE_CODE, 'L10000001', 'Foam Fortress', 'Me');
/** Another player's tank, as a code or a file brings it: the same id as the own tank. */
const foreign = designOf(OTHER_CODE, 'L10000001', 'Other Builder', 'Someone');
const libraryWithMine = (over: Partial<Profile> = {}): Profile => ({
  ...defaultProfile(),
  tanks: [mine],
  nextTankId: 10000002,
  ...over,
});

describe('takeLibraryId', () => {
  test('is the profile counter, and the counter moves past it', () => {
    expect(takeLibraryId(libraryWithMine())).toEqual({ id: 'L10000002', nextTankId: 10000003 });
  });
  test('skips an id a tank of the library already has (an old import, not migrated)', () => {
    const old = { ...foreign, id: 'L10000002', name: 'Old import' };
    const profile = libraryWithMine({ tanks: [mine, old] });
    expect(takeLibraryId(profile)).toEqual({ id: 'L10000003', nextTankId: 10000004 });
  });
});

describe('a tank from a code or a file (importTank)', () => {
  test('joins under a fresh id; the own tank with the same id is untouched', () => {
    const profile = libraryWithMine();
    const joined = importTank(profile, foreign, 5000);
    expect(joined.tanks).toHaveLength(2);
    expect(joined.tanks[0]).toBe(mine);
    expect(joined.tanks[1]).toMatchObject({ id: 'L10000002', name: 'Other Builder' });
    expect(joined.tanks[1].parts).toEqual(foreign.parts);
    expect(joined.nextTankId).toBe(10000003);
    // The library's newest entry (decision 140), under its new id.
    expect(joined.libraryChanged['own:L10000002']).toBe(5000);
    expect(joined.libraryChanged['own:L10000001']).toBeUndefined();
  });
  test('the id it came with does not need to clash to be replaced', () => {
    const joined = importTank(defaultProfile(), { ...foreign, id: 'L77' }, 1);
    expect(joined.tanks[0].id).toBe('L10000001');
  });
  test('the same code twice is one tank (the library already holds that author, name and build)', () => {
    const once = importTank(libraryWithMine(), foreign, 1);
    const twice = importTank(once, foreign, 2);
    expect(twice).toBe(once);
    // ... but two tanks that only share an id are two tanks, each with its own id.
    const another = { ...foreign, name: 'Second Builder' };
    const both = importTank(once, another, 3);
    expect(both.tanks.map((tank) => tank.id)).toEqual(['L10000001', 'L10000002', 'L10000003']);
  });
  test('never gives an id a tank of the library has', () => {
    const old = { ...foreign, id: 'L10000002', name: 'Old import' };
    const joined = importTank(libraryWithMine({ tanks: [mine, old] }), foreign, 1);
    expect(joined.tanks.map((tank) => tank.id)).toEqual(['L10000001', 'L10000002', 'L10000003']);
  });
});

describe('saving a draft opened from a code or from "Open in editor"', () => {
  test('is a new tank under a fresh id; the own tank with the same id stays', () => {
    const saved = saveCreatedTank(libraryWithMine(), foreign, 7000);
    expect(saved.tank!.id).toBe('L10000002');
    expect(saved.profile.tanks).toHaveLength(2);
    expect(saved.profile.tanks[0]).toBe(mine);
    expect(saved.profile.nextTankId).toBe(10000003);
  });
  test('an arena "Try it" draft saved from the editor goes the same way', () => {
    const saved = submitCreatedTank(libraryWithMine(), { ...foreign, name: 'Tried' }, 7000);
    expect(saved.tank!.id).toBe('L10000002');
    expect(saved.profile.tanks[0]).toBe(mine);
  });
});

describe('a copy of a tank of the workshop or of the account', () => {
  const subscription: Subscription = {
    id: 'abc_DEF-123',
    version: 1,
    code: OTHER_CODE,
    name: 'Pops',
    handle: 'ann',
    latestVersion: 1,
    seenVersion: 1,
    uses: 1,
  };
  test('"Copy to library" on a workshop tank: a fresh id, the library counter', () => {
    const result = copySubscription(libraryWithMine(), subscription, 9);
    expect(result.status).toBe('copied');
    if (result.status !== 'copied') return;
    expect(result.tank.id).toBe('L10000002');
    expect(result.profile.tanks[0]).toBe(mine);
    expect(result.profile.nextTankId).toBe(10000003);
    // The workshop id stays on the subscription, not on the tank.
    expect(subscription.id).toBe('abc_DEF-123');
  });
  test('"Copy to this device" of an account tank: a fresh id', () => {
    const held: LibraryTank = { id: 'acct_1', name: 'Pops', code: OTHER_CODE, createdAt: 1 };
    const result = copyAccountTank(libraryWithMine(), held, 9);
    expect(result.status).toBe('copied');
    if (result.status !== 'copied') return;
    expect(result.tank.id).toBe('L10000002');
    expect(result.profile.tanks[0]).toBe(mine);
  });
  test('a copy never takes an id the library holds', () => {
    const old = { ...foreign, id: 'L10000002', name: 'Old import' };
    const result = copySubscription(libraryWithMine({ tanks: [mine, old] }), subscription, 9);
    expect(result.status === 'copied' && result.tank.id).toBe('L10000003');
  });
});

describe('a removed workshop tank kept as an own tank', () => {
  test('is an own tank under a fresh id, and the own tank with that id stays', () => {
    const subscription: Subscription = {
      id: 'gone_1',
      version: 1,
      code: OTHER_CODE,
      name: 'Pops',
      handle: 'ann',
      latestVersion: 1,
      seenVersion: 1,
      uses: 1,
    };
    const profile = libraryWithMine({ subscriptions: [subscription] });
    const result = keepRemovedProfile(profile, [{ id: 'gone_1' }]);
    expect(result.kept).toHaveLength(1);
    expect(result.kept[0].id).toBe('L10000002');
    expect(result.profile.tanks[0]).toBe(mine);
    expect(result.profile.subscriptions).toHaveLength(0);
  });
});

// Decision 224: a tank's name is stored without spaces at its start and end, however the tank
// comes into the library. Spaces inside stay; tanks already stored are not migrated.
describe('a name is trimmed on every way into the library', () => {
  const padded = '  Spaced  Out ';
  const subscription: Subscription = {
    id: 'abc_DEF-123',
    version: 1,
    code: OTHER_CODE,
    name: padded,
    handle: 'ann',
    latestVersion: 1,
    seenVersion: 1,
    uses: 1,
  };
  test('a file or a code (importTank)', () => {
    const joined = importTank(libraryWithMine(), { ...foreign, name: padded }, 1);
    expect(joined.tanks[1].name).toBe('Spaced  Out');
  });
  test('a tank that is there under the trimmed name is found, not copied again', () => {
    const once = importTank(libraryWithMine(), foreign, 1);
    const again = importTank(once, { ...foreign, name: ` ${foreign.name} ` }, 2);
    expect(again).toBe(once);
  });
  test('a name of spaces only is an empty name, as an empty one is stored today', () => {
    expect(importTank(libraryWithMine(), { ...foreign, name: '   ' }, 1).tanks[1].name).toBe('');
    expect(importTank(libraryWithMine(), { ...foreign, name: '' }, 1).tanks[1].name).toBe('');
  });
  test('"Copy to library" of a workshop tank', () => {
    const result = copySubscription(libraryWithMine(), subscription, 9);
    expect(result.status === 'copied' && result.tank.name).toBe('Spaced  Out');
  });
  test('"Copy to this device" of an account tank', () => {
    const held: LibraryTank = { id: 'acct_1', name: padded, code: OTHER_CODE, createdAt: 1 };
    const result = copyAccountTank(libraryWithMine(), held, 9);
    expect(result.status === 'copied' && result.tank.name).toBe('Spaced  Out');
  });
  test('a removed workshop tank kept as an own tank', () => {
    const profile = libraryWithMine({ subscriptions: [{ ...subscription, id: 'gone_1' }] });
    const result = keepRemovedProfile(profile, [{ id: 'gone_1' }]);
    expect(result.kept[0].name).toBe('Spaced  Out');
  });
  test('a workshop name cut to 100 characters is trimmed after the cut, as an account name is', () => {
    const name = `${'a'.repeat(99)} b`;
    const result = copySubscription(libraryWithMine(), { ...subscription, name }, 9);
    expect(result.status === 'copied' && result.tank.name).toBe('a'.repeat(99));
  });
  test('a removed tank still matches the own tank stored with spaces around its name (no second copy)', () => {
    const copied = copySubscription(libraryWithMine(), subscription, 9);
    if (copied.status !== 'copied') throw new Error('expected a copy');
    // The tank as an older game stored it: the same build, its name with spaces around it.
    const stored = copied.profile.tanks.map((tank) =>
      tank.id === copied.tank.id ? { ...tank, name: ` ${tank.name} ` } : tank,
    );
    const profile = {
      ...copied.profile,
      tanks: stored,
      subscriptions: [{ ...subscription, id: 'gone_1' }],
    };
    const result = keepRemovedProfile(profile, [{ id: 'gone_1' }]);
    expect(result.kept).toHaveLength(0);
    expect(result.profile.tanks).toHaveLength(profile.tanks.length);
    expect(result.profile.subscriptions).toHaveLength(0);
  });
  test('a cut that leaves a space at the end is trimmed again', () => {
    const name = `${'a'.repeat(99)} b`;
    const held: LibraryTank = { id: 'acct_1', name, code: OTHER_CODE, createdAt: 1 };
    const result = copyAccountTank(libraryWithMine(), held, 9);
    expect(result.status === 'copied' && result.tank.name).toBe('a'.repeat(99));
  });
});
