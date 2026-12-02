import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  PROFILE_FILE_MAX_CHARS,
  profileFromFile,
  profileToFile,
} from '../src/game/core/profile-file';
import { defaultProfile, validName } from '../src/game/core/profile-validation';
import type { Profile } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';

const enemy = { ...STARTER, id: 'L10000001', name: 'Saved enemy', avatar: false };
function filled(): Profile {
  return {
    ...defaultProfile(),
    name: 'Ada',
    lastPlayed: 1_700_000_000_000,
    creatorHelpSeen: true,
    progression: [STARTER, STARTER, STARTER],
    tanks: [enemy],
    settings: { ...DEFAULT_SETTINGS, zoom: 0.65, h1: 'ArrowUp' },
    achievements: ['Tank Creator'],
    nextTankId: 10000002,
  };
}

test('the file is the stored record as 2-space indented JSON', () => {
  const text = profileToFile({ ...filled(), settings: { ...filled().settings, efficient: true } });
  expect(text).toStartWith('{\n  "version": 2,\n  "name": "Ada",');
  const record = JSON.parse(text);
  expect(record.version).toBe(2);
  expect(record.settings.efficient).toBe(false);
  expect(Object.keys(record)).toContain('lastPlayed');
});

test('a file round trip gives an equal profile', () => {
  const read = profileFromFile(profileToFile(filled()));
  expect(read).toEqual({ ok: true, profile: filled() });
});

test('a version 1 file upgrades to the default name and no last-played time', () => {
  const { name: _name, lastPlayed: _lastPlayed, ...v1 } = { ...filled(), version: 1 };
  const read = profileFromFile(JSON.stringify(v1, null, 2));
  expect(read).toEqual({
    ok: true,
    profile: { ...filled(), name: 'Player', lastPlayed: null },
  });
});

test('a hand-edited file is validated like a stored record', () => {
  const edited = { ...filled(), name: '   ', lastPlayed: 'yesterday', tanks: [{ id: 'x' }, enemy] };
  const read = profileFromFile(JSON.stringify(edited));
  expect(read.ok && read.profile.name).toBe('Player');
  expect(read.ok && read.profile.lastPlayed).toBeNull();
  expect(read.ok && read.profile.tanks).toEqual([enemy]);
});

test('names are trimmed, 1 to 40 characters, else the default', () => {
  expect(validName('  Ada  ')).toBe('Ada');
  expect(validName('x'.repeat(40))).toBe('x'.repeat(40));
  expect(validName('x'.repeat(41))).toBe('Player');
  expect([validName(''), validName('  '), validName(7), validName(undefined)]).toEqual(
    Array(4).fill('Player'),
  );
});

test('last-played is a finite number or null', () => {
  const read = (lastPlayed: unknown) => {
    const result = profileFromFile(JSON.stringify({ ...filled(), lastPlayed }));
    return result.ok ? result.profile.lastPlayed : 'refused';
  };
  expect([read(5), read(0), read(null), read('5'), read(undefined), read(true)]).toEqual([
    5,
    0,
    null,
    null,
    null,
    null,
  ]);
  // JSON has no Infinity; a huge exponent parses to one and is not finite.
  expect(profileFromFile('{"version":2,"lastPlayed":1e999}')).toMatchObject({
    ok: true,
    profile: { lastPlayed: null },
  });
});

test('each bad input gives its reason', () => {
  const reason = (text: string) => {
    const read = profileFromFile(text);
    return read.ok ? 'accepted' : read.reason;
  };
  expect(reason('{not json')).toContain('not valid JSON');
  expect(reason('')).toContain('not valid JSON');
  for (const text of ['null', '42', '[]', '"x"', '{}', '{"version":"2"}', '{"version":0}'])
    expect(reason(text)).toBe('This file is not a profile.');
  expect(reason(JSON.stringify({ ...filled(), version: 3 }))).toContain('newer version');
});

test('a step that fails gives the failed-upgrade reason', () => {
  const read = profileFromFile(JSON.stringify({ version: 1 }), [
    () => {
      throw new Error('boom');
    },
  ]);
  expect(read).toEqual({
    ok: false,
    reason: 'This profile is from an older version and could not be upgraded.',
  });
});

test('text above 5 MB is refused before it is parsed, 5 MB itself is not', () => {
  expect(PROFILE_FILE_MAX_CHARS).toBe(5 * 1024 * 1024);
  const base = JSON.stringify({ ...filled(), pad: '' });
  const padded = (size: number) =>
    base.replace('"pad":""', `"pad":"${'x'.repeat(size - base.length + 0)}"`);
  const atLimit = padded(PROFILE_FILE_MAX_CHARS);
  expect(atLimit.length).toBe(PROFILE_FILE_MAX_CHARS);
  expect(profileFromFile(atLimit).ok).toBe(true);
  const over = profileFromFile(atLimit + ' ');
  expect(over).toEqual({
    ok: false,
    reason: 'This file is too big to be a profile (the limit is 5 MB).',
  });
});
