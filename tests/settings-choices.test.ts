import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  HOTKEYS,
  bindHotkey,
  changeSetting,
  leaveBindings,
  refusedBinding,
  unsetKeysNotice,
} from '../src/game/core/settings-screen';

test('the pointer names the actions that have no key, and is empty with none', () => {
  expect(unsetKeysNotice(DEFAULT_SETTINGS)).toBe('');
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h8: '' })).toBe(
    'NO KEY SET FOR SECONDARY FIRE: SEE SETTINGS, HOTKEY OPTIONS',
  );
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h7: '', h8: '', h9: '' })).toBe(
    'NO KEY SET FOR FIRE, SECONDARY FIRE AND MAP: SEE SETTINGS, HOTKEY OPTIONS',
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

test('leaving the hot keys without saving discards every binding change', () => {
  const draft = { ...DEFAULT_SETTINGS, h1: 'ArrowUp', h7: 'Mouse2', h9: '' };
  expect(leaveBindings(DEFAULT_SETTINGS, draft, false)).toBe(DEFAULT_SETTINGS);
  // Saving takes the bindings and nothing else from the draft.
  const saved = { ...DEFAULT_SETTINGS, drawSize: 1.5, musicVolume: 0 };
  expect(leaveBindings(saved, draft, true)).toEqual({
    ...saved,
    h1: 'ArrowUp',
    h7: 'Mouse2',
    h9: '',
  });
});

test('the efficiency toggle resets its coupled settings', () => {
  const efficient = changeSetting(DEFAULT_SETTINGS, 'efficient', true);
  expect(efficient).toEqual({
    ...DEFAULT_SETTINGS,
    efficient: true,
    musicVolume: 0,
    soundVolume: 0,
    shake: false,
  });
  // Its Off turns them on again: full volume, whatever the sliders showed before it.
  expect(changeSetting({ ...efficient, drawSize: 0.75 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    drawSize: 0.75,
  });
});

test('a choice keeps the draw size, chosen or not', () => {
  for (const drawSize of [null, 2.5]) {
    const before = { ...DEFAULT_SETTINGS, drawSize };
    for (const key of ['shake', 'efficient'] as const)
      expect(changeSetting(before, key, false).drawSize).toBe(drawSize);
  }
});
