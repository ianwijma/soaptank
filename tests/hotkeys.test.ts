import { expect, test } from 'bun:test';
import {
  canonicalHotkey,
  hotkeyLabel,
  hotkeyMovement,
  mouseButtonBit,
  validHotkey,
} from '../src/game/core/hotkeys';
import { validateSettings } from '../src/game/services/profile';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { Settings } from '../src/game/core/types';
import type { DeviceAction } from '../src/game/services/input-device';
import { KeyboardMouseDevice } from '../src/game/services/keyboard-mouse-device';
import { installInputDom } from './support/input-dom';

test('legacy key codes preserve punctuation and left/right modifier equivalence', () => {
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
  // The device still gives duplicates a meaning, though no stored profile holds them any more.
  const doubled = { h1: 'ShiftLeft', h2: 'ShiftLeft', h3: 'ShiftLeft', h4: 'ShiftLeft' };
  expect(hotkeyMovement(new Set(['ShiftLeft']), { ...DEFAULT_SETTINGS, ...doubled })).toEqual({
    move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
    held: { x: false, y: false },
  });
});

test('a stored profile ends up with no Escape and no key on two actions', () => {
  const settings = validateSettings({
    h1: 'ShiftRight',
    h2: 'ShiftLeft',
    h5: 'Mouse0',
    h6: 'Escape',
    h7: 'Mouse0',
    h8: 'KeyM',
    h9: 'KeyM',
  });
  // The action listed first keeps a shared key; the others are not set.
  expect(settings).toMatchObject({
    h1: 'ShiftLeft',
    h2: '',
    h5: 'Mouse0',
    h6: '',
    h7: '',
    h8: 'KeyM',
    h9: '',
  });
  expect(validateSettings(settings)).toEqual(settings);
  expect(validateSettings({ h5: 'Escape' }).h5).toBe('');
  // A missing binding takes its default only while no other action holds that key.
  expect(validateSettings({ h1: 'KeyP' })).toMatchObject({ h1: 'KeyP', h5: '' });
  expect(hotkeyLabel('')).toBe('');
});

test('a key without a code does not work an action that is not set', () => {
  withDevice({ h5: '', h7: '', h9: '' }, (dom, poll, actions) => {
    dom.keydown('');
    expect(poll().fire).toBe(false);
    expect(actions).toEqual([]);
  });
});

test('mouse buttons are bindings with their own labels', () => {
  for (const code of ['Mouse0', 'Mouse1', 'Mouse2', 'Mouse3', 'Mouse4'])
    expect(validHotkey(code)).toBe(true);
  expect(validHotkey('Mouse5')).toBe(false);
  expect([hotkeyLabel('Mouse0'), hotkeyLabel('Mouse2')]).toEqual(['LEFT CLICK', 'RIGHT CLICK']);
  expect(validateSettings({ h7: 'Mouse2', h9: 'nope' })).toMatchObject({
    h7: 'Mouse2',
    h8: 'Space',
    h9: 'KeyM',
  });
  expect([0, 1, 2, 3, 4].map(mouseButtonBit)).toEqual([1, 4, 2, 8, 16]);
});

function withDevice(
  patch: Partial<Settings>,
  run: (
    dom: ReturnType<typeof installInputDom>,
    poll: () => ReturnType<KeyboardMouseDevice['poll']>,
    actions: DeviceAction[],
  ) => void,
) {
  const dom = installInputDom(),
    settings = { ...DEFAULT_SETTINGS, ...patch },
    actions: DeviceAction[] = [],
    device = new KeyboardMouseDevice(
      dom.hostElement,
      () => settings,
      (action) => actions.push(action),
    );
  try {
    run(dom, () => device.poll(settings), actions);
  } finally {
    device.dispose();
    dom.restore();
  }
}

test('fire on the right button and secondary on the left, pressed together', () => {
  withDevice({ h7: 'Mouse2', h8: 'Mouse0' }, (dom, poll, actions) => {
    dom.pointerdown({ button: 2 });
    expect(poll()).toMatchObject({ fire: true, secondary: false });
    // The second button of a chord arrives as a pointermove.
    const chord = (button: number, buttons: number) =>
      dom.host.emit('pointermove', { button, buttons, pointerId: 1, clientX: 0, clientY: 0 });
    chord(0, 3);
    expect(poll()).toMatchObject({ fire: true, secondary: true });
    chord(2, 1);
    expect(poll()).toMatchObject({ fire: false, secondary: true });
    expect(actions).toEqual(['release-fire']);
    dom.pointerup({ button: 0 });
    expect(poll()).toMatchObject({ fire: false, secondary: false });
  });
});

test('fire on a key stops when the key is let go, not when a button is', () => {
  withDevice({ h7: 'KeyJ' }, (dom, poll, actions) => {
    dom.keydown('KeyJ');
    dom.pointerdown();
    dom.pointerup();
    expect(actions).toEqual([]);
    expect(poll().fire).toBe(true);
    dom.keyup('KeyJ');
    expect(poll().fire).toBe(false);
    expect(actions).toEqual(['release-fire']);
  });
});

test('the context menu is suppressed only on the stage, while the right button is bound', () => {
  for (const bound of [true, false])
    withDevice({ h7: bound ? 'Mouse2' : 'Mouse0' }, (dom) => {
      const menu = (clientX: number, clientY: number) =>
        dom.win.emit('contextmenu', { target: dom.host, clientX, clientY });
      // The fake stage is 1100x900 at (100, 50).
      expect(menu(100, 50)).toBe(bound);
      expect(menu(1199, 949)).toBe(bound);
      for (const [x, y] of [
        [99, 500],
        [1200, 500],
        [600, 49],
        [600, 950],
      ])
        expect(menu(x, y)).toBe(false);
    });
});

test('a browser menu that opens lets go of everything held, so nothing stays on', () => {
  withDevice({ h7: 'Mouse2' }, (dom, poll, actions) => {
    const menu = (clientX: number) =>
      dom.win.emit('contextmenu', { target: dom.host, clientX, clientY: 500 });
    dom.keydown('KeyD');
    dom.pointerdown({ button: 2 });
    // On the stage no menu opens: the fire goes on.
    menu(600);
    expect(poll()).toMatchObject({ fire: true, move: { x: 1, y: 0 } });
    expect(actions).toEqual([]);
    // Beside it the menu takes the button's release.
    menu(20);
    expect(poll()).toMatchObject({ fire: false, move: { x: 0, y: 0 } });
    expect(actions).toEqual(['release-fire']);
  });
});

test('the map and pause actions work from a key or a button', () => {
  withDevice({}, (dom, _poll, actions) => {
    dom.keydown('KeyM');
    dom.keydown('KeyM', { repeat: true });
    expect(actions).toEqual(['map']);
  });
  withDevice({ h9: 'Mouse1', h5: 'Mouse2' }, (dom, _poll, actions) => {
    dom.pointerdown({ button: 1 });
    dom.pointerup();
    dom.pointerdown({ button: 2 });
    expect(actions.filter((a) => a !== 'release-fire')).toEqual(['map', 'pause']);
  });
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
