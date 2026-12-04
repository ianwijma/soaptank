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

test('the context menu is suppressed only while the right button is bound', () => {
  for (const [h7, suppressed] of [
    ['Mouse2', true],
    ['Mouse0', false],
  ] as const)
    withDevice({ h7 }, (dom) => {
      expect(dom.win.emit('contextmenu', { target: dom.host })).toBe(suppressed);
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
  // An old profile that already used M keeps it for that action alone.
  withDevice({ h1: 'KeyM' }, (dom, _poll, actions) => {
    dom.keydown('KeyM');
    expect(actions).toEqual([]);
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
