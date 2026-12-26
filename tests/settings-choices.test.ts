import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  SETTING_ROWS,
  HOTKEYS,
  bindHotkey,
  bindPadButton,
  changeSetting,
  heardVolumes,
  padSetting,
  refusedBinding,
  unsetKeysNotice,
} from '../src/game/core/settings-screen';
import { validateSettings } from '../src/game/core/profile-validation';

test('the pointer names the actions that have no key, and is empty with none', () => {
  expect(unsetKeysNotice(DEFAULT_SETTINGS)).toBe('');
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h8: '' })).toBe(
    'NO KEY SET FOR SECONDARY FIRE: SEE SETTINGS, CONTROLS',
  );
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h7: '', h8: '', h9: '' })).toBe(
    'NO KEY SET FOR FIRE, SECONDARY FIRE AND MAP: SEE SETTINGS, CONTROLS',
  );
});

test('every action takes a free key or mouse button', () => {
  for (const [action] of HOTKEYS)
    for (const code of ['KeyJ', 'Mouse2']) {
      const result = bindHotkey(DEFAULT_SETTINGS, action, code);
      expect(result).toEqual({ settings: { ...DEFAULT_SETTINGS, [action]: code }, holder: null });
    }
  // Its own binding again is no conflict.
  expect(bindHotkey(DEFAULT_SETTINGS, 'h8', 'Space').holder).toBeNull();
});

test('a conflicting binding is refused and the old action keeps it', () => {
  for (const [action, code, holder] of [
    ['h9', 'Space', 'h8'],
    ['h8', 'Mouse0', 'h7'],
    ['h1', 'KeyM', 'h9'],
    ['h2', 'KeyQ', 'h6'],
  ] as const) {
    const result = bindHotkey(DEFAULT_SETTINGS, action, code);
    expect(result.holder).toBe(holder);
    expect(result.settings).toBe(DEFAULT_SETTINGS);
  }
  // Left and right modifiers are one key.
  const shifted = { ...DEFAULT_SETTINGS, h1: 'ShiftLeft' };
  expect(bindHotkey(shifted, 'h2', 'ShiftRight').holder).toBe('h1');
  expect(refusedBinding('Space', 'h8', 'h9')).toBe(
    'SPACE stays with Secondary fire. Pick another for Map.',
  );
});

test('Escape is bound to no action, Pause included', () => {
  for (const [action] of HOTKEYS)
    expect(bindHotkey(DEFAULT_SETTINGS, action, 'Escape')).toEqual({
      settings: DEFAULT_SETTINGS,
      holder: null,
    });
});

test('every action takes a free pad button, and a held one is refused to another', () => {
  for (const [action] of HOTKEYS)
    expect(bindPadButton(DEFAULT_SETTINGS, action, 'Pad0')).toEqual({
      settings: { ...DEFAULT_SETTINGS, [padSetting(action)]: 'Pad0' },
      holder: null,
    });
  // Its own button again is no conflict.
  expect(bindPadButton(DEFAULT_SETTINGS, 'h7', 'Pad7').holder).toBeNull();
  const refused = bindPadButton(DEFAULT_SETTINGS, 'h9', 'Pad7');
  expect(refused.holder).toBe('h7');
  expect(refused.settings).toBe(DEFAULT_SETTINGS);
  expect(refusedBinding('Pad7', 'h7', 'h9')).toBe('RT stays with Fire. Pick another for Map.');
});

test('a stored profile keeps only pad buttons that exist, each on one action', () => {
  expect(
    validateSettings({ g1: 'Pad12', g2: 'Pad99', g7: 'KeyW', g8: 'Pad7', g9: '' }),
  ).toMatchObject({ g1: 'Pad12', g2: '', g7: 'Pad7', g8: '', g9: '' });
  // A button the player has on a direction wins over a default that is listed after it.
  expect(validateSettings({ g1: 'Pad9' })).toMatchObject({ g1: 'Pad9', g5: '' });
  // The keys are another set: the same action may hold both.
  expect(validateSettings({ h7: 'Mouse0', g7: 'Pad0' })).toMatchObject({
    h7: 'Mouse0',
    g7: 'Pad0',
  });
  // The pointer is about keys: a pad button not set is not named.
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, g5: '', g7: '' })).toBe('');
});

test('the efficiency toggle resets its coupled settings', () => {
  const efficient = changeSetting(DEFAULT_SETTINGS, 'efficient', true);
  expect(efficient).toEqual({ ...DEFAULT_SETTINGS, efficient: true, shake: false });
  expect(changeSetting({ ...efficient, drawSize: 0.75 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    drawSize: 0.75,
  });
});

test("efficiency mutes without touching the volumes, and its Off gives the player's back", () => {
  const chosen = { ...DEFAULT_SETTINGS, musicVolume: 0.4, soundVolume: 0.7 };
  expect(heardVolumes(chosen)).toEqual({ music: 0.4, sound: 0.7 });
  const on = changeSetting(chosen, 'efficient', true);
  expect([on.musicVolume, on.soundVolume]).toEqual([0.4, 0.7]);
  expect(heardVolumes(on)).toEqual({ music: 0, sound: 0 });
  const off = changeSetting(on, 'efficient', false);
  expect(heardVolumes(off)).toEqual({ music: 0.4, sound: 0.7 });
  // Off pressed again, while already off, keeps them too.
  expect(changeSetting(off, 'efficient', false)).toEqual(off);
  // A channel the player had turned off stays off.
  const silent = changeSetting({ ...chosen, soundVolume: 0 }, 'efficient', true);
  expect(heardVolumes(changeSetting(silent, 'efficient', false))).toEqual({ music: 0.4, sound: 0 });
});

test('a choice keeps the draw size, chosen or not', () => {
  for (const drawSize of [null, 2.5]) {
    const before = { ...DEFAULT_SETTINGS, drawSize };
    for (const key of ['shake', 'efficient'] as const)
      expect(changeSetting(before, key, false).drawSize).toBe(drawSize);
  }
});

test('Look and Reduced motion are the two rows after Efficiency, with their choices (169-172)', () => {
  const keys = SETTING_ROWS.map((row) => row.key);
  expect(keys.slice(keys.indexOf('efficient') + 1)).toEqual(['look', 'reducedMotion']);
  const [look, motion] = SETTING_ROWS.slice(-2);
  expect([look.label, motion.label]).toEqual(['Look', 'Reduced motion']);
  expect(look.labels).toEqual(['Classic', 'New']);
  expect(look.values).toEqual(['classic', 'new']);
  expect(motion.labels).toEqual(['Device', 'Off', 'On']);
  expect(motion.values).toEqual([null, false, true]);
});

test('choosing a look or a reduced motion writes only that setting', () => {
  const before = { ...DEFAULT_SETTINGS, look: 'new' as const, reducedMotion: null };
  expect(changeSetting(before, 'look', 'classic')).toEqual({ ...before, look: 'classic' });
  for (const value of [true, false, null])
    expect(changeSetting(before, 'reducedMotion', value)).toEqual({
      ...before,
      reducedMotion: value,
    });
  // Device is what a stored null shows as chosen: the row's first value.
  const [, motion] = SETTING_ROWS.slice(-2);
  expect(motion.values.findIndex((value) => value === before.reducedMotion)).toBe(0);
});
