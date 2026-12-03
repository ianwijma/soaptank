import { expect, test } from 'bun:test';
import {
  canonicalHotkey,
  hotkeyLabel,
  hotkeyMovement,
  validHotkey,
} from '../src/game/core/hotkeys';
import { validateSettings } from '../src/game/services/profile';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';

test('legacy key codes preserve punctuation, duplicate bindings and left/right modifier equivalence', () => {
  for (const code of [
    'ShiftLeft',
    'ShiftRight',
    'ControlRight',
    'Space',
    'Tab',
    'Escape',
    'Semicolon',
    'Numpad3',
    'F1',
  ])
    expect(validHotkey(code)).toBe(true);
  for (const code of ['', 'KeyZZ', 'unidentified', 'constructor'])
    expect(validHotkey(code)).toBe(false);
  expect(canonicalHotkey('ShiftRight')).toBe('ShiftLeft');
  expect(hotkeyLabel('ShiftRight')).toBe('SHIFT');
  expect(hotkeyLabel('Semicolon')).toBe(';');
  expect(hotkeyLabel('Numpad3')).toBe('NUMPAD 3');
  expect(hotkeyLabel('F1')).toBe('p'); // Intentional: F1 is key code 112, whose label is that character code as text.
  const settings = validateSettings({
    ...DEFAULT_SETTINGS,
    h1: 'ShiftRight',
    h2: 'ShiftLeft',
    h5: 'Escape',
  });
  expect([settings.h1, settings.h2, settings.h5]).toEqual(['ShiftLeft', 'ShiftLeft', 'Escape']);
  expect(
    hotkeyMovement(new Set(['ShiftLeft']), { ...settings, h3: 'ShiftLeft', h4: 'ShiftLeft' }),
  ).toEqual({ move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 }, held: { x: false, y: false } });
});

test('the direction keys map onto one movement vector of length at most 1', () => {
  const press = (...keys: string[]) => hotkeyMovement(new Set(keys), DEFAULT_SETTINGS);
  const free = { x: false, y: false };
  const d = Math.SQRT1_2;
  expect(press()).toEqual({ move: { x: 0, y: 0 }, held: free });
  expect(press('KeyW')).toEqual({ move: { x: 0, y: -1 }, held: free });
  expect(press('KeyS')).toEqual({ move: { x: 0, y: 1 }, held: free });
  expect(press('KeyA')).toEqual({ move: { x: -1, y: 0 }, held: free });
  expect(press('KeyD')).toEqual({ move: { x: 1, y: 0 }, held: free });
  expect(press('KeyS', 'KeyA')).toEqual({ move: { x: -d, y: d }, held: free });
  // Opposite keys cancel in the vector and mark their axis as held.
  expect(press('KeyA', 'KeyD')).toEqual({ move: { x: 0, y: 0 }, held: { x: true, y: false } });
  expect(press('KeyW', 'KeyS', 'KeyD')).toEqual({
    move: { x: 1, y: 0 },
    held: { x: false, y: true },
  });
  for (const keys of [['KeyW', 'KeyD'], ['KeyS', 'KeyA'], ['KeyW']]) {
    const { move } = press(...keys);
    expect(Math.sqrt(move.x * move.x + move.y * move.y)).toBeLessThanOrEqual(1);
  }
});
