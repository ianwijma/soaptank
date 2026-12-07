import { describe, expect, test } from 'bun:test';
import {
  FALLBACK_USERNAME,
  LOGIN_NAME_KEY,
  NEW_ACCOUNT_WINDOW_MS,
  importOffer,
  isNewAccount,
  loginReturnPath,
  placeholderName,
  takeLoginName,
} from '../src/game/core/account-login';
import { BUILTIN_TANK_IDS, OWN_NAME_MAX } from '../src/game/core/profile-validation';
import type { TankDesign } from '../src/game/core/types';

const tank = (id: string): TankDesign =>
  ({ id, name: `Tank ${id}`, avatar: true, parts: [] }) as unknown as TankDesign;

describe('where a login returns to', () => {
  test('the area the player is in, without a query or a trailing slash', () => {
    expect(loginReturnPath('/')).toBe('/');
    expect(loginReturnPath('/library')).toBe('/library');
    expect(loginReturnPath('/editor/')).toBe('/editor');
    expect(loginReturnPath('/editor?tank=local:L1')).toBe('/editor');
    expect(loginReturnPath('/workshop/tank/abc_DEF-123')).toBe('/workshop/tank/abc_DEF-123');
    expect(loginReturnPath('/workshop/packs/2026-12-11')).toBe('/workshop/packs/2026-12-11');
  });

  test('a path the server does not know as an area falls back to the menu', () => {
    for (const path of ['/terms', '/privacy', '/nowhere', '//evil.example', '/editor/a b', ''])
      expect(loginReturnPath(path)).toBe('/');
    expect(loginReturnPath(`/workshop/${'a'.repeat(300)}`)).toBe('/');
  });
});

describe('the name the login brings back', () => {
  test('it is taken out of the fragment and the rest of the fragment is kept', () => {
    expect(takeLoginName(`#${LOGIN_NAME_KEY}=Ada%20Lovelace`)).toEqual({
      name: 'Ada Lovelace',
      rest: '',
    });
    expect(takeLoginName(`#x=1&${LOGIN_NAME_KEY}=Ada&y=2`)).toEqual({
      name: 'Ada',
      rest: '#x=1&y=2',
    });
  });

  test('no name leaves the address as it was', () => {
    expect(takeLoginName('')).toEqual({ name: null, rest: '' });
    expect(takeLoginName('#section')).toEqual({ name: null, rest: '#section' });
  });

  test('a name is plain text: no control or direction characters, cut to 64, never empty', () => {
    const long = 'é'.repeat(100);
    const name = takeLoginName(`#${LOGIN_NAME_KEY}=${encodeURIComponent(`\u0000a‮b ${long}`)}`);
    expect(name.name!.startsWith('ab é')).toBe(true);
    expect(Array.from(name.name!)).toHaveLength(64);
    // A name that is nothing after cleaning is no name, and its key is still taken off the address.
    expect(takeLoginName(`#${LOGIN_NAME_KEY}=${encodeURIComponent('\u0000 ‮')}`)).toEqual({
      name: null,
      rest: '',
    });
    expect(takeLoginName(`#${LOGIN_NAME_KEY}=`)).toEqual({ name: null, rest: '' });
  });
});

describe('a login that made the account', () => {
  test('an account made within the window counts, an older one or a future one does not', () => {
    const now = 1_000_000_000;
    expect(isNewAccount({ createdAt: now - 1000 }, now)).toBe(true);
    expect(isNewAccount({ createdAt: now - NEW_ACCOUNT_WINDOW_MS }, now)).toBe(true);
    expect(isNewAccount({ createdAt: now - NEW_ACCOUNT_WINDOW_MS - 1 }, now)).toBe(false);
    expect(isNewAccount({ createdAt: now + 5 }, now)).toBe(false);
  });
});

describe('the guest library offered at account creation (decision 14)', () => {
  const slots = [
    { slot: 1, name: 'Ann', tanks: [tank('L1'), tank('L2')] },
    { slot: 2, name: 'Empty', tanks: [] },
    { slot: 3, name: 'Bob', tanks: [tank('L1')] },
  ];

  test('every own tank of every slot, named "<username> tank n" in slot order', () => {
    const offer = importOffer(slots, 'Ada');
    expect(offer.map((item) => item.name)).toEqual(['Ada tank 1', 'Ada tank 2', 'Ada tank 3']);
    expect(offer.map((item) => item.key)).toEqual(['1:L1', '1:L2', '3:L1']);
    // The same id in two slots is two tanks: the slot is part of the key.
    expect(new Set(offer.map((item) => item.key)).size).toBe(3);
  });

  test('built-in tanks are never offered', () => {
    const builtInId = [...BUILTIN_TANK_IDS][0]!;
    const offer = importOffer(
      [{ slot: 1, name: 'Ann', tanks: [tank(builtInId), tank('L1')] }],
      'Ada',
    );
    expect(offer.map((item) => item.tank.id)).toEqual(['L1']);
    expect(offer[0]!.name).toBe('Ada tank 1');
  });

  test('no name from Discord: the fallback start', () => {
    expect(importOffer(slots, null)[0]!.name).toBe(`${FALLBACK_USERNAME} tank 1`);
    expect(importOffer(slots, '   ')[0]!.name).toBe(`${FALLBACK_USERNAME} tank 1`);
  });

  test('a limit cuts the offer; a long name is cut so the whole name stays in range', () => {
    expect(importOffer(slots, 'Ada', 2)).toHaveLength(2);
    const long = placeholderName('x'.repeat(500), 12);
    expect(long).toHaveLength(OWN_NAME_MAX);
    expect(long.endsWith(' tank 12')).toBe(true);
  });

  test('the game counts a name in UTF-16 units: a name of emoji is cut by those, never split', () => {
    const emoji = placeholderName('🙂'.repeat(64), 12);
    expect(emoji.length).toBeLessThanOrEqual(OWN_NAME_MAX);
    expect(emoji.endsWith(' tank 12')).toBe(true);
    // No half of a pair is left at the cut.
    expect(emoji.replace(' tank 12', '')).toBe('🙂'.repeat((emoji.length - 8) / 2));
  });

  test('nothing local means nothing to offer', () => {
    expect(importOffer([{ slot: 1, name: 'A', tanks: [] }], 'Ada')).toEqual([]);
  });
});
