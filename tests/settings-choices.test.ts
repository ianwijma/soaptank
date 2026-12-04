import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  HOTKEYS,
  bindHotkey,
  changeSetting,
  refusedBinding,
} from '../src/game/core/settings-screen';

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
    // Escape always pauses, whatever Pause itself is bound to.
    ['h9', 'Escape', 'h5'],
  ] as const) {
    const result = bindHotkey(DEFAULT_SETTINGS, action, code);
    expect(result.holder).toBe(holder);
    expect(result.settings).toBe(DEFAULT_SETTINGS);
  }
  // Left and right modifiers are one key.
  const shifted = { ...DEFAULT_SETTINGS, h1: 'ShiftLeft' };
  expect(bindHotkey(shifted, 'h2', 'ShiftRight').holder).toBe('h1');
  expect(bindHotkey(DEFAULT_SETTINGS, 'h5', 'Escape').holder).toBeNull();
  expect(refusedBinding('Space', 'h8')).toBe('SPACE stays with Secondary fire. Pick another.');
});

test('the efficiency toggle resets its coupled settings', () => {
  const efficient = changeSetting(DEFAULT_SETTINGS, 'efficient', true);
  expect(efficient).toEqual({
    ...DEFAULT_SETTINGS,
    efficient: true,
    music: false,
    sound: false,
    shake: false,
  });
  expect(changeSetting({ ...efficient, drawSize: 0.75 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    drawSize: 0.75,
  });
});

test('a choice keeps the draw size, chosen or not', () => {
  for (const drawSize of [null, 2.5]) {
    const before = { ...DEFAULT_SETTINGS, drawSize };
    for (const key of ['music', 'sound', 'shake', 'efficient'] as const)
      expect(changeSetting(before, key, false).drawSize).toBe(drawSize);
  }
});
