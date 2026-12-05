import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { GameInput } from '../src/game/services/game-input';
import type { Settings } from '../src/game/core/types';

// Characterization of today's keyboard and mouse input. GameInput listens on the host,
// the window and the document; these fakes stand in for them without a browser.
type Listener = (event: never) => void;
class FakeTarget {
  listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
    options?.signal?.addEventListener('abort', () => set.delete(listener));
  }
  emit(type: string, fields: object = {}) {
    let prevented = false;
    const event = { preventDefault: () => (prevented = true), ...fields };
    for (const listener of this.listeners.get(type) ?? []) listener(event as never);
    return prevented;
  }
}
const plain = { closest: () => null };
const formField = { closest: (selector: string) => (selector.includes('input') ? {} : null) };
// An enclosing element the host finds with closest(); the game checks it for dialogs and focus.
class FakeStage {
  dialog = false;
  nodes = new Set<unknown>();
  querySelector = () => (this.dialog ? {} : null);
  contains = (node: unknown) => this.nodes.has(node);
}
class FakeHost extends FakeTarget {
  dialog = false;
  focused: unknown[] = [];
  captured: number[] = [];
  descendants = new Set<unknown>();
  enclosing: Record<string, FakeStage> = {};
  closest = (selector: string) => this.enclosing[selector] ?? null;
  querySelector = () => (this.dialog ? {} : null);
  contains = (node: unknown) => node === this || this.descendants.has(node);
  focus = (options: unknown) => void this.focused.push(options);
  setPointerCapture = (id: number) => void this.captured.push(id);
  // The stage is drawn at twice its 550x450 size, offset by (100, 50).
  getBoundingClientRect = () => ({ left: 100, top: 50, width: 1100, height: 900 });
}

let host: FakeHost, win: FakeTarget, doc: FakeTarget & { activeElement: unknown; hidden: boolean };
let settings: Settings, calls: { pause: number; lock: number; stopFire: number }, game: GameInput;
// The game's input, with the movement of each record read back as the four directions: the signs
// of the vector, and both of an axis that is held against itself.
const input = {
  frame: () => {
    const { move, held, ...rest } = game.frame();
    return {
      ...rest,
      up: move.y < 0 || held.y,
      down: move.y > 0 || held.y,
      left: move.x < 0 || held.x,
      right: move.x > 0 || held.x,
    };
  },
  clear: (stopFire?: boolean) => game.clear(stopFire),
  dispose: () => game.dispose(),
};
const saved = ['window', 'document'].map((name) => [
  name,
  Object.getOwnPropertyDescriptor(globalThis, name),
]);
beforeEach(() => {
  host = new FakeHost();
  win = new FakeTarget();
  const body = {};
  doc = Object.assign(new FakeTarget(), { body, activeElement: body as unknown, hidden: false });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  settings = { ...DEFAULT_SETTINGS };
  calls = { pause: 0, lock: 0, stopFire: 0 };
  game = new GameInput(
    host as unknown as HTMLElement,
    () => settings,
    () => calls.pause++,
    () => calls.lock++,
    () => calls.stopFire++,
  );
});
afterEach(() => {
  input.dispose();
  for (const [name, descriptor] of saved) {
    if (descriptor)
      Object.defineProperty(globalThis, name as string, descriptor as PropertyDescriptor);
    else Reflect.deleteProperty(globalThis, name as string);
  }
});
const down = (code: string, fields: object = {}) =>
  win.emit('keydown', { code, repeat: false, target: plain, ...fields });
const up = (code: string) => win.emit('keyup', { code });
const idle = { up: false, down: false, left: false, right: false, fire: false, secondary: false };

test('before any event the record is idle and aims 100 pixels right of the stage center', () => {
  expect(game.frame()).toEqual({
    move: { x: 0, y: 0 },
    held: { x: false, y: false },
    fire: false,
    secondary: false,
    aim: { x: 375, y: 225 },
  });
});

test('the held keys give one movement vector, no longer than 1 on a diagonal', () => {
  down('KeyW');
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  down('KeyD');
  expect(game.frame().move).toEqual({ x: Math.SQRT1_2, y: -Math.SQRT1_2 });
  down('KeyA');
  expect(game.frame()).toMatchObject({ move: { x: 0, y: -1 }, held: { x: true, y: false } });
});

test('the default WASD bindings drive the four directions until each key is released', () => {
  for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) expect(down(code)).toBe(true);
  expect(input.frame()).toMatchObject({ up: true, down: true, left: true, right: true });
  up('KeyW');
  up('KeyD');
  expect(input.frame()).toMatchObject({ up: false, down: true, left: true, right: false });
  // Arrow keys are not bound by default: their scrolling is suppressed but they do not move.
  expect(down('ArrowUp')).toBe(true);
  expect(down('KeyX')).toBe(false);
  expect(input.frame()).toMatchObject({ up: false });
});

test('rebound keys apply on the next frame and right-hand modifiers count as left-hand', () => {
  down('ArrowUp');
  expect(input.frame().up).toBe(false);
  settings = { ...settings, h1: 'ArrowUp', h4: 'ShiftLeft' };
  expect(input.frame().up).toBe(true);
  down('ShiftRight');
  expect(input.frame().right).toBe(true);
  up('ShiftRight');
  expect(input.frame().right).toBe(false);
});

test('Space is the secondary fire only while held, and not when Space is bound to left or right', () => {
  expect(down('Space')).toBe(true);
  expect(input.frame().secondary).toBe(true);
  up('Space');
  expect(input.frame().secondary).toBe(false);
  settings = { ...settings, h4: 'Space' };
  down('Space');
  expect(input.frame()).toMatchObject({ secondary: false, right: true });
});

test('the left mouse button fires on the stage only, and release stops the fire', () => {
  host.emit('pointerdown', { button: 2, target: plain, pointerId: 1 });
  host.emit('pointerdown', { button: 0, target: formField, pointerId: 1 });
  expect(input.frame().fire).toBe(false);
  host.emit('pointerdown', { button: 0, target: plain, pointerId: 7 });
  expect(input.frame().fire).toBe(true);
  expect([host.focused, host.captured]).toEqual([[{ preventScroll: true }], [7]]);
  host.emit('pointerup');
  expect(input.frame().fire).toBe(false);
  expect(calls.stopFire).toBe(1);
});

test('the pointer position maps from the drawn stage into 550x450, whatever the draw size', () => {
  host.emit('pointermove', { clientX: 100 + 2 * 400, clientY: 50 + 2 * 125 });
  expect(input.frame().aim).toEqual({ x: 400, y: 125 });
  settings = { ...settings, drawSize: 0.5 };
  expect(input.frame().aim).toEqual({ x: 400, y: 125 });
});

test('pause fires on a fresh press of the pause key or Escape, never on key repeat', () => {
  expect(down('KeyP')).toBe(true);
  down('KeyP', { repeat: true });
  down('Escape');
  expect(calls.pause).toBe(2);
});

test('the lock key fires once per press, on the frame that first sees it held', () => {
  down('KeyQ');
  expect(calls.lock).toBe(0);
  input.frame();
  input.frame();
  expect(calls.lock).toBe(1);
  up('KeyQ');
  input.frame();
  down('KeyQ');
  input.frame();
  expect(calls.lock).toBe(2);
});

test('blur, a hidden page and pointer cancel release everything; blur and hiding also pause', () => {
  const holdAll = () => {
    down('KeyW');
    down('Space');
    host.emit('pointerdown', { button: 0, target: plain, pointerId: 1 });
  };
  holdAll();
  win.emit('blur');
  expect(input.frame()).toMatchObject(idle);
  holdAll();
  doc.emit('visibilitychange');
  expect(input.frame()).toMatchObject({ up: true, fire: true });
  doc.hidden = true;
  doc.emit('visibilitychange');
  expect(input.frame()).toMatchObject(idle);
  doc.hidden = false;
  holdAll();
  host.emit('pointercancel');
  expect(input.frame()).toMatchObject(idle);
  expect([calls.pause, calls.stopFire]).toEqual([2, 3]);
});

test('keys are ignored in form fields, under a dialog and while focus is outside the stage', () => {
  down('KeyW', { target: formField });
  host.dialog = true;
  down('KeyA');
  host.dialog = false;
  doc.activeElement = {};
  down('KeyS');
  expect(input.frame()).toMatchObject({ up: false, left: false, down: false });
  doc.activeElement = host;
  down('KeyD');
  expect(input.frame().right).toBe(true);
});

test('keys work while focus is on a descendant of the host', () => {
  const child = {};
  host.descendants.add(child);
  doc.activeElement = child;
  down('KeyW');
  expect(input.frame().up).toBe(true);
});

test('the enclosing .site-shell, else .stage-space, is the stage that is checked for dialogs and focus', () => {
  const shell = new FakeStage();
  const space = new FakeStage();
  const inside = {};
  for (const stage of [shell, space]) [host, inside].forEach((node) => stage.nodes.add(node));
  host.enclosing['.stage-space'] = space;
  space.dialog = true;
  down('KeyA');
  expect(input.frame().left).toBe(false);
  space.dialog = false;
  // Focus anywhere inside the enclosing stage counts, even outside the host itself.
  doc.activeElement = inside;
  down('KeyA');
  expect(input.frame().left).toBe(true);
  up('KeyA');
  // .site-shell wins over .stage-space; the host's own dialog is no longer consulted.
  host.enclosing['.site-shell'] = shell;
  shell.dialog = true;
  down('KeyS');
  expect(input.frame().down).toBe(false);
  shell.dialog = false;
  space.dialog = true;
  host.dialog = true;
  down('KeyS');
  expect(input.frame().down).toBe(true);
  up('KeyS');
  // Focus outside the enclosing stage is ignored, even on the host.
  shell.nodes.clear();
  down('KeyD');
  expect(input.frame().right).toBe(false);
});

test('clear(false) releases everything without stopping the fire; clear() stops it', () => {
  down('KeyW');
  down('Space');
  host.emit('pointerdown', { button: 0, target: plain, pointerId: 1 });
  input.clear(false);
  expect(input.frame()).toMatchObject(idle);
  expect(calls.stopFire).toBe(0);
  input.clear();
  expect(calls.stopFire).toBe(1);
});

test('dispose releases everything and stops listening', () => {
  down('KeyW');
  input.dispose();
  expect(calls.stopFire).toBe(1);
  down('KeyW');
  host.emit('pointerdown', { button: 0, target: plain, pointerId: 1 });
  expect(input.frame()).toMatchObject(idle);
});
