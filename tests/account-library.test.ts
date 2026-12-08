import { describe, expect, test } from 'bun:test';
import type { LibraryTank } from '../src/game/core/account-api';
import { defaultProfile, OWN_TANKS_MAX, validateDesign } from '../src/game/core/profile-validation';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { AccountError, type AccountClient } from '../src/game/services/account-client';
import {
  accountTankDesign,
  copyAccountTank,
  uploadTanks,
} from '../src/game/services/account-library';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { decodeBuildCode } from '../src/game/core/tank-code-v2';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const design = (id: string, name: string): TankDesign => ({
  ...designFromBuild(decodeBuildCode(CODE), CODE),
  id,
  name,
});
const held = (over: Partial<LibraryTank> = {}): LibraryTank => ({
  id: 'abc_1',
  name: 'Pops',
  code: CODE,
  createdAt: 1,
  ...over,
});

/** A library that records what it was given; `refuse` makes the call at that index fail. */
function fakeLibrary(refuse: Record<number, AccountError> = {}) {
  const added: { name: string; code: string }[] = [];
  let calls = 0;
  const client: Pick<AccountClient, 'library'> = {
    library: {
      list: async () => [],
      remove: async () => {},
      replace: async () => {
        throw new Error('not used here');
      },
      add: async (tank) => {
        const refusal = refuse[calls++];
        if (refusal) throw refusal;
        added.push(tank);
        return { id: `id${added.length}`, createdAt: 1, ...tank };
      },
    },
  };
  return { client, added };
}

describe('sending tanks to the account library', () => {
  test('goes one by one in order, under the names given, and reports its progress', async () => {
    const { client, added } = fakeLibrary();
    const progress: [number, number][] = [];
    const result = await uploadTanks(
      client,
      [
        { name: '  Ann tank 1 ', tank: design('L1', 'One') },
        { name: 'Ann tank 2', tank: design('L2', 'Two') },
      ],
      (sent, total) => progress.push([sent, total]),
    );
    expect(result).toEqual({ done: 2, failed: [], stopped: false });
    expect(added.map((tank) => tank.name)).toEqual(['Ann tank 1', 'Ann tank 2']);
    expect(added[0].code.startsWith('ST2.')).toBe(true);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  test('an empty name falls back to the name the tank has', async () => {
    const { client, added } = fakeLibrary();
    await uploadTanks(client, [{ name: '   ', tank: design('L1', 'Own name') }]);
    expect(added[0].name).toBe('Own name');
  });

  test('a tank the server refuses is listed with the reason, and the rest go on', async () => {
    const { client, added } = fakeLibrary({
      0: new AccountError('refused', 'That name is not allowed.', 400, 'bad_name'),
    });
    const result = await uploadTanks(client, [
      { name: 'bad', tank: design('L1', 'One') },
      { name: 'good', tank: design('L2', 'Two') },
    ]);
    expect(result.done).toBe(1);
    expect(result.stopped).toBe(false);
    expect(result.failed).toEqual([
      { name: 'bad', message: 'That name is not allowed.', index: 0 },
    ]);
    expect(added.map((tank) => tank.name)).toEqual(['good']);
  });

  test('a full account library stops the call and lists everything not sent', async () => {
    const { client, added } = fakeLibrary({
      1: new AccountError('refused', 'full', 409, 'library_full'),
    });
    const result = await uploadTanks(client, [
      { name: 'a', tank: design('L1', 'One') },
      { name: 'b', tank: design('L2', 'Two') },
      { name: 'c', tank: design('L3', 'Three') },
    ]);
    expect(result.done).toBe(1);
    expect(result.stopped).toBe(true);
    expect(result.failed.map((f) => f.name)).toEqual(['b', 'c']);
    // Where each stands in the list sent, so that a second try can send just those.
    expect(result.failed.map((f) => f.index)).toEqual([1, 2]);
    expect(result.failed[0].message).toBe('Your account library is full.');
    expect(added).toHaveLength(1);
  });

  test('a workshop that cannot be reached stops the call with one plain message', async () => {
    const { client } = fakeLibrary({ 0: new AccountError('unreachable', 'offline') });
    const result = await uploadTanks(client, [
      { name: 'a', tank: design('L1', 'One') },
      { name: 'b', tank: design('L2', 'Two') },
    ]);
    expect(result).toMatchObject({ done: 0, stopped: true });
    expect(result.failed.map((f) => f.message)).toEqual([
      'The workshop cannot be reached right now.',
      'The workshop cannot be reached right now.',
    ]);
  });

  test('a limit on how fast tanks may be sent stops the call, instead of 200 turned-away requests', async () => {
    const { client, added } = fakeLibrary({
      0: new AccountError('refused', 'Slow down.', 429, 'rate_limited'),
    });
    const result = await uploadTanks(client, [
      { name: 'a', tank: design('L1', 'One') },
      { name: 'b', tank: design('L2', 'Two') },
    ]);
    expect(result.stopped).toBe(true);
    expect(result.failed.map((f) => f.index)).toEqual([0, 1]);
    expect(added).toHaveLength(0);
  });

  test('an ended login stops the call and says so', async () => {
    const { client } = fakeLibrary({ 0: new AccountError('not-logged-in', 'gone', 401) });
    const result = await uploadTanks(client, [{ name: 'a', tank: design('L1', 'One') }]);
    expect(result.failed[0].message).toBe('You are not logged in any more.');
  });
});

describe('copying an account tank to this device', () => {
  const now = 5000;

  test('makes an own tank with a new id, the profile as author, and the code kept', () => {
    const profile = { ...defaultProfile(), name: 'Ann', nextTankId: 7 };
    const result = copyAccountTank(profile, held(), now);
    if (result.status !== 'copied') throw new Error('expected a copy');
    expect(result.tank).toMatchObject({ id: 'L7', name: 'Pops', author: 'Ann', sourceCode: CODE });
    expect(validateDesign(result.tank)).toBe(true);
    expect(result.profile.tanks.at(-1)).toBe(result.tank);
    expect(result.profile.nextTankId).toBe(8);
    expect(result.profile.libraryChanged).not.toEqual(profile.libraryChanged);
  });

  test('each press makes one more copy; the first stays', () => {
    const first = copyAccountTank(defaultProfile(), held(), now);
    if (first.status !== 'copied') throw new Error('expected a copy');
    const second = copyAccountTank(first.profile, held(), now + 1);
    if (second.status !== 'copied') throw new Error('expected a copy');
    expect(second.profile.tanks.map((t) => t.id)).toEqual([first.tank.id, second.tank.id]);
    expect(first.tank.id).not.toBe(second.tank.id);
  });

  test('a long name is cut to the limit without splitting a character in two', () => {
    // 99 units, then an emoji of two: the cut at 100 would leave half of it.
    const name = `${'a'.repeat(99)}😀tail`;
    const result = copyAccountTank(defaultProfile(), held({ name }), now);
    if (result.status !== 'copied') throw new Error('expected a copy');
    expect(result.tank.name).toBe('a'.repeat(99));
    expect(validateDesign(result.tank)).toBe(true);
  });

  test('a library that is full is left as it was', () => {
    const base = defaultProfile();
    const profile = {
      ...base,
      tanks: Array.from({ length: OWN_TANKS_MAX }, (_, i) => design(`L${i}`, `T${i}`)),
    };
    const result = copyAccountTank(profile, held(), now);
    expect(result.status).toBe('full');
    expect(result.profile).toBe(profile);
  });

  test('a code this game cannot read gives "unreadable" and changes nothing', () => {
    const profile = defaultProfile();
    const result = copyAccountTank(profile, held({ code: 'ST2.AAAA' }), now);
    expect(result.status).toBe('unreadable');
    expect(result.profile).toBe(profile);
    expect(accountTankDesign(held({ code: 'ST2.AAAA' }))).toBeNull();
  });

  test('the design drawn in the list has an id of its own and the account name', () => {
    expect(accountTankDesign(held())).toMatchObject({ id: 'account-abc_1', name: 'Pops' });
  });
});
