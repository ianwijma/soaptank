import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  PROFILE_FILE_MAX_CHARS,
  profileFromFile,
  profileToFile,
} from '../src/game/core/profile-file';
import { defaultProfile, validName } from '../src/game/core/profile-validation';
import type { Profile } from '../src/game/core/types';
import { PART_BY_ID } from '../src/game/data/catalog';
import { STARTER } from './fixtures/starter-new-code';
import { normalizeDesign } from '../src/game/simulation/design-stats';

// What the game stores: a design always carries the numbers calculated from its parts.
const enemy = normalizeDesign({
  ...STARTER,
  id: 'L10000001',
  name: 'Saved enemy',
  avatar: false,
});
function filled(): Profile {
  return {
    ...defaultProfile(),
    id: 'ada-id',
    name: 'Ada',
    lastPlayed: 1_700_000_000_000,
    creatorHelpSeen: true,
    progression: [STARTER, STARTER, STARTER],
    highestLevel: 2, // what a progression of three levels shows (the length minus 1)
    tanks: [enemy],
    settings: { ...DEFAULT_SETTINGS, drawSize: 1.25, h1: 'ArrowUp' },
    achievements: ['Tank Creator'],
    favoriteTanks: ['L10000001'],
    nextTankId: 10000002,
  };
}

test('the file is the stored record as 2-space indented JSON', () => {
  const text = profileToFile({ ...filled(), settings: { ...filled().settings, efficient: true } });
  expect(text).toStartWith('{\n  "version": 12,\n  "id": "ada-id",\n  "name": "Ada",');
  const record = JSON.parse(text);
  expect(record.version).toBe(12);
  expect(record.favoriteTanks).toEqual(['L10000001']);
  expect(record.settings.efficient).toBe(false);
  expect(Object.keys(record)).toContain('lastPlayed');
});

test('an id is 1 to 64 characters, anything else counts as missing', () => {
  const read = (id: unknown) => {
    const result = profileFromFile(JSON.stringify({ ...JSON.parse(profileToFile(filled())), id }));
    return result.ok ? result.profile.id : null;
  };
  expect(read('a')).toBe('a');
  expect(read('x'.repeat(64))).toBe('x'.repeat(64));
  for (const bad of ['', 'x'.repeat(65), 7, null, ['a']]) expect(read(bad)).toBe('');
  const absent = JSON.parse(profileToFile(filled()));
  delete absent.id;
  const result = profileFromFile(JSON.stringify(absent));
  expect(result.ok && result.profile.id).toBe('');
});

test('a file round trip gives an equal profile', () => {
  const read = profileFromFile(profileToFile(filled()));
  expect(read).toEqual({ ok: true, profile: filled() });
});

test('the file keeps a chosen or an unchosen draw size, and an old zoom is dropped', () => {
  for (const drawSize of [null, 0.5, 3]) {
    const profile = { ...filled(), settings: { ...filled().settings, drawSize } };
    const read = profileFromFile(profileToFile(profile));
    expect(read.ok && read.profile.settings.drawSize).toBe(drawSize);
  }
  const record = JSON.parse(profileToFile(filled()));
  delete record.settings.drawSize;
  record.settings.zoom = 0.65;
  const read = profileFromFile(JSON.stringify(record));
  expect(read).toEqual({
    ok: true,
    profile: { ...filled(), settings: { ...filled().settings, drawSize: null } },
  });
});

test('a version 3 file loads its switches as volumes; stored volumes are kept in range', () => {
  const { soundVolume: _s, musicVolume: _m, ...old } = filled().settings;
  // A version 3 record has no favorites; the upgrade gives it an empty list.
  const { favoriteTanks: _f, ...v3 } = filled();
  const noFavorites = { ...filled(), favoriteTanks: [] };
  const switched = (music: boolean) =>
    JSON.stringify({ ...v3, version: 3, settings: { ...old, sound: true, music } });
  expect(profileFromFile(switched(true))).toEqual({ ok: true, profile: noFavorites });
  expect(profileFromFile(switched(false))).toEqual({
    ok: true,
    profile: { ...noFavorites, settings: { ...filled().settings, musicVolume: 0 } },
  });
  const volumes = (soundVolume: unknown, musicVolume: unknown) => {
    const result = profileFromFile(
      JSON.stringify({ ...filled(), settings: { ...old, soundVolume, musicVolume } }),
    );
    return result.ok && [result.profile.settings.soundVolume, result.profile.settings.musicVolume];
  };
  expect(volumes(0, 0.4)).toEqual([0, 0.4]);
  expect(volumes(-1, 7)).toEqual([0, 1]);
  // A value between two steps of the sliders is rounded to one, so the thumb can show it.
  expect(volumes(0.35, 0.249)).toEqual([0.4, 0.2]);
  expect(volumes('0', null)).toEqual([1, 1]);
});

test('a version 1 file upgrades to the default name and no last-played time', () => {
  // A real version 1 file has no name, no last-played time and no id.
  const {
    name: _n,
    lastPlayed: _l,
    id: _i,
    favoriteTanks: _f,
    ...v1
  } = { ...filled(), version: 1 };
  const read = profileFromFile(JSON.stringify(v1, null, 2));
  expect(read).toEqual({
    ok: true,
    profile: { ...filled(), name: 'Player', lastPlayed: null, id: '', favoriteTanks: [] },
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
  expect(reason(JSON.stringify({ ...filled(), version: 13 }))).toContain('newer version');
});

test('version 12: a version 11 file upgrades unchanged, and levels 7 and 8 are kept', () => {
  const eleven = { ...JSON.parse(profileToFile(filled())), version: 11 };
  const read = profileFromFile(JSON.stringify(eleven));
  expect(read.ok && read.profile).toEqual({ ...filled(), version: 12 });
  const high = JSON.parse(
    profileToFile({
      ...filled(),
      progression: Array.from({ length: 9 }, () => STARTER),
      highestLevel: 8,
    }),
  );
  const kept = profileFromFile(JSON.stringify(high));
  expect(kept.ok && [kept.profile.highestLevel, kept.profile.progression.length]).toEqual([8, 9]);
  // A level above 8 is not a level: the stored number falls back to what the history shows.
  const past = profileFromFile(JSON.stringify({ ...high, highestLevel: 9, progression: [] }));
  expect(past.ok && past.profile.highestLevel).toBe(0);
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

test('a maximal valid profile exported with indentation fits the import limit and reads back', () => {
  const part = {
    key: 'k'.repeat(16),
    type: PART_BY_ID.keys().next().value!,
    twin: '',
    x: -1999.9999999999998,
    y: -1999.9999999999998,
    rotation: -1.2345678901234567e-7,
    scale: 2.9999999999999996,
    radius: 199.99999999999997,
  };
  // The longest source code the validation accepts: 3 + 32 x 6249 + 3 = 199,998 hex characters.
  const sourceCode = 'abc' + 'd'.repeat(32 * 6249) + 'abc';
  const design = {
    ...STARTER,
    sourceCode,
    name: 'n'.repeat(100),
    author: 'a'.repeat(100),
    parts: Array.from({ length: 400 }, () => part),
  };
  const maximal: Profile = {
    ...filled(),
    name: 'x'.repeat(40),
    tanks: Array.from({ length: 200 }, (_, i) => ({ ...design, id: `L${10000001 + i}` })),
    progression: Array.from({ length: 9 }, (_, i) => ({ ...design, id: `P${i}` })),
    highestLevel: 8,
    achievements: Array.from({ length: 30 }, (_, i) => `medal number ${i}`),
  };
  const text = profileToFile(maximal);
  expect(text.length).toBeLessThanOrEqual(PROFILE_FILE_MAX_CHARS);
  const read = profileFromFile(text);
  expect(read.ok).toBe(true);
  expect(read.ok && read.profile.tanks).toHaveLength(200);
  expect(read.ok && read.profile.progression).toHaveLength(9);
  expect(read).toEqual({ ok: true, profile: maximal });
}, 60000);

test('deeply nested JSON is a plain refusal, not an exception', () => {
  const depth = 200_000;
  const text = `{"version":2,"extra":${'['.repeat(depth)}${']'.repeat(depth)}}`;
  const read = profileFromFile(text);
  expect(read.ok).toBe(false);
  expect(!read.ok && typeof read.reason).toBe('string');
});

test('text above the one import limit is refused before it is parsed, the limit itself is not', () => {
  expect(PROFILE_FILE_MAX_CHARS).toBe(80_000_000);
  const base = JSON.stringify({ ...filled(), pad: '' });
  const padded = (size: number) =>
    base.replace('"pad":""', `"pad":"${'x'.repeat(size - base.length + 0)}"`);
  const atLimit = padded(PROFILE_FILE_MAX_CHARS);
  expect(atLimit.length).toBe(PROFILE_FILE_MAX_CHARS);
  expect(profileFromFile(atLimit).ok).toBe(true);
  const over = profileFromFile(atLimit + ' ');
  expect(over).toEqual({
    ok: false,
    reason: 'This file is too big to be a profile (the limit is 80 MB).',
  });
});
