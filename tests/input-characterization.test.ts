import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { InputFrame, Settings } from '../src/game/core/types';
import { GameInput } from '../src/game/services/game-input';
import { installInputDom } from './support/input-dom';

// Pins what keyboard and mouse input produce: the record that each frame() returns and the
// moments at which the pause, lock and stop-fire callbacks fire. Every expectation is a literal.
// A record is written as six flags (u d l r = directions, f = fire, s = secondary; '-' is off)
// and the aim: "u---f- 400,125" is up and fire held, aiming at (400, 125). The directions are
// read back from the movement: its signs, and both of an axis that is held against itself.
const show = ({ move, held, fire, secondary, aim }: InputFrame) =>
  `${move.y < 0 || held.y ? 'u' : '-'}${move.y > 0 || held.y ? 'd' : '-'}` +
  `${move.x < 0 || held.x ? 'l' : '-'}${move.x > 0 || held.x ? 'r' : '-'}` +
  `${fire ? 'f' : '-'}${secondary ? 's' : '-'} ${aim.x},${aim.y}`;

let dom: ReturnType<typeof installInputDom>;
let settings: Settings;
let log: string[];
let input: GameInput;
const set = (patch: Partial<Settings>) => void (settings = { ...settings, ...patch });
const frame = () => show(input.frame());
beforeEach(() => {
  dom = installInputDom();
  settings = { ...DEFAULT_SETTINGS };
  log = [];
  input = new GameInput(
    dom.hostElement,
    () => settings,
    () => log.push('pause'),
    () => log.push('lock'),
    () => log.push('stop-fire'),
  );
});
afterEach(() => {
  input.dispose();
  dom.restore();
});

test('before any pointer move the aim is 100 pixels right of the center, whatever the draw size', () => {
  expect(frame()).toBe('------ 375,225');
  set({ drawSize: 3 });
  expect(frame()).toBe('------ 375,225');
  set({ drawSize: 0.5 });
  expect(frame()).toBe('------ 375,225');
  expect(log).toEqual([]);
});

test('movement keys, and which direction wins when two directions share a key', () => {
  dom.keydown('KeyW');
  expect(frame()).toBe('u----- 375,225');
  dom.keydown('KeyS');
  expect(frame()).toBe('ud---- 375,225');
  dom.keydown('KeyA');
  dom.keydown('KeyD');
  expect(frame()).toBe('udlr-- 375,225');
  dom.keyup('KeyW');
  dom.keyup('KeyA');
  expect(frame()).toBe('-d-r-- 375,225');
  dom.keyup('KeyS');
  dom.keyup('KeyD');
  // Down shares the up key: only up counts.
  set({ h2: 'KeyW' });
  dom.keydown('KeyW');
  expect(frame()).toBe('u----- 375,225');
  // Right shares the left key: only left counts.
  set({ h4: 'KeyA' });
  dom.keydown('KeyA');
  expect(frame()).toBe('u-l--- 375,225');
  dom.keyup('KeyW');
  dom.keyup('KeyA');
  // One key may drive an up and a left binding at once.
  set({ h1: 'KeyZ', h2: 'KeyS', h3: 'KeyZ', h4: 'KeyD' });
  dom.keydown('KeyZ');
  expect(frame()).toBe('u-l--- 375,225');
  // Arrow keys are not bound by default.
  dom.keyup('KeyZ');
  dom.keydown('ArrowUp');
  expect(frame()).toBe('------ 375,225');
  set({ h1: 'ArrowUp' });
  expect(frame()).toBe('u----- 375,225');
  dom.keyup('ArrowUp');
  expect(frame()).toBe('------ 375,225');
  expect(log).toEqual([]);
});

test('Space is the secondary fire while held, with the quirks of its bindings', () => {
  dom.keydown('Space');
  expect(frame()).toBe('-----s 375,225');
  dom.keyup('Space');
  expect(frame()).toBe('------ 375,225');
  // Bound to left or right: it moves and does not fire the secondary.
  set({ h3: 'Space' });
  dom.keydown('Space');
  expect(frame()).toBe('--l--- 375,225');
  dom.keyup('Space');
  set({ h3: 'KeyA', h4: 'Space' });
  dom.keydown('Space');
  expect(frame()).toBe('---r-- 375,225');
  dom.keyup('Space');
  // Bound to up or down: it moves and still fires the secondary.
  set({ h4: 'KeyD', h1: 'Space' });
  dom.keydown('Space');
  expect(frame()).toBe('u----s 375,225');
  dom.keyup('Space');
  set({ h1: 'KeyW', h2: 'Space' });
  dom.keydown('Space');
  expect(frame()).toBe('-d---s 375,225');
  dom.keyup('Space');
  // Latch: a secondary already on stays on when Space is bound to left or right, until release.
  set({ h2: 'KeyS' });
  dom.keydown('Space');
  expect(frame()).toBe('-----s 375,225');
  set({ h4: 'Space' });
  expect(frame()).toBe('---r-s 375,225');
  set({ h4: 'KeyD' });
  expect(frame()).toBe('-----s 375,225');
  dom.keyup('Space');
  expect(frame()).toBe('------ 375,225');
  // Space held while bound to the left: no secondary, until the binding moves off it.
  set({ h3: 'Space' });
  dom.keydown('Space');
  expect(frame()).toBe('--l--- 375,225');
  set({ h3: 'KeyA' });
  expect(frame()).toBe('-----s 375,225');
  expect(log).toEqual([]);
});

test('fire follows the left button on the stage; pointer-up with any button stops it', () => {
  dom.pointerdown({ button: 2 });
  expect(frame()).toBe('------ 375,225');
  dom.pointerdown({ target: { closest: () => ({}) } });
  expect(frame()).toBe('------ 375,225');
  dom.pointerdown();
  expect(frame()).toBe('----f- 375,225');
  dom.pointerup({ button: 2 });
  expect(frame()).toBe('------ 375,225');
  dom.pointerup();
  dom.pointerdown({ pointerId: 4 });
  dom.pointerdown({ pointerId: 5 });
  expect(frame()).toBe('----f- 375,225');
  expect(dom.host.captured).toEqual([1, 4, 5]);
  dom.pointerup();
  expect(frame()).toBe('------ 375,225');
  expect(log).toEqual(['stop-fire', 'stop-fire', 'stop-fire']);
});

test('the pointer maps from the drawn stage to 550x450', () => {
  dom.pointermove(100 + 2 * 400, 50 + 2 * 125);
  expect(frame()).toBe('------ 400,125');
  set({ drawSize: 1.5 });
  expect(frame()).toBe('------ 400,125');
  // The stage rectangle is read at each frame: a stationary pointer follows a moving stage.
  dom.host.rect = { left: 0, top: 0, width: 550, height: 450 };
  expect(frame()).toBe('------ 900,300');
  dom.host.rect = { left: 10, top: 20, width: 275, height: 225 };
  expect(frame()).toBe('------ 1780,560');
  // The last position stays after input is cleared.
  input.clear();
  expect(frame()).toBe('------ 1780,560');
  expect(log).toEqual(['stop-fire']);
});

test('the lock key fires inside frame() on its press edge, once per press', () => {
  dom.keydown('KeyQ');
  expect(log).toEqual([]);
  expect(frame()).toBe('------ 375,225');
  expect(log).toEqual(['lock']);
  frame();
  frame();
  expect(log).toEqual(['lock']);
  dom.keyup('KeyQ');
  frame();
  dom.keydown('KeyQ');
  frame();
  expect(log).toEqual(['lock', 'lock']);
  // Cleared input forgets the edge.
  input.clear(false);
  dom.keydown('KeyQ');
  frame();
  expect(log).toEqual(['lock', 'lock', 'lock']);
  // The edge is of the bound key being held, not of one key: moving the binding from a held
  // key to another held key is no new press.
  dom.keydown('KeyE');
  set({ h6: 'KeyE' });
  frame();
  expect(log).toEqual(['lock', 'lock', 'lock']);
  // Released and pressed through a binding that nothing holds: a press.
  dom.keyup('KeyQ');
  dom.keyup('KeyE');
  frame();
  dom.keydown('KeyE');
  frame();
  expect(log).toEqual(['lock', 'lock', 'lock', 'lock']);
  // A key already held when it becomes the binding counts as a press.
  set({ h6: 'KeyQ' });
  frame();
  set({ h6: 'KeyE' });
  frame();
  expect(log).toEqual(['lock', 'lock', 'lock', 'lock', 'lock']);
});

test('pause fires on keydown of the pause key and of Escape, never on key repeat', () => {
  expect(dom.keydown('KeyP')).toBe(true);
  expect(log).toEqual(['pause']);
  dom.keydown('KeyP', { repeat: true });
  expect(log).toEqual(['pause']);
  expect(dom.keydown('Escape')).toBe(true);
  expect(log).toEqual(['pause', 'pause']);
  dom.keydown('Escape', { repeat: true });
  expect(log).toEqual(['pause', 'pause']);
  // The pause key is read live; Escape pauses whatever is bound.
  set({ h5: 'KeyO' });
  dom.keydown('KeyP');
  expect(log).toEqual(['pause', 'pause']);
  dom.keydown('KeyO');
  dom.keydown('Escape');
  expect(log).toEqual(['pause', 'pause', 'pause', 'pause']);
  set({ h5: 'Escape' });
  dom.keydown('Escape');
  expect(log).toEqual(['pause', 'pause', 'pause', 'pause', 'pause']);
  // Pausing does not release anything by itself.
  dom.keydown('KeyW');
  expect(frame()).toBe('u----- 375,225');
});

test('keys do nothing in form fields, under a dialog or when focus is outside the stage', () => {
  const field = { closest: (selector: string) => (selector.includes('input') ? {} : null) };
  dom.keydown('KeyP', { target: field });
  dom.keydown('KeyW', { target: field });
  expect(log).toEqual([]);
  dom.host.querySelector = () => ({}) as never;
  expect(dom.keydown('KeyP')).toBe(false);
  dom.keydown('KeyA');
  dom.host.querySelector = () => null;
  dom.doc.activeElement = {};
  dom.keydown('KeyS');
  expect(log).toEqual([]);
  expect(frame()).toBe('------ 375,225');
  dom.doc.activeElement = dom.host;
  expect(dom.keydown('KeyD')).toBe(true);
  expect(dom.keydown('KeyX')).toBe(false);
  expect(frame()).toBe('---r-- 375,225');
});

test('blur and a hidden page release everything, stop the fire, then pause, in that order', () => {
  const hold = () => {
    dom.keydown('KeyW');
    dom.keydown('Space');
    dom.pointerdown();
    log.length = 0;
  };
  hold();
  expect(frame()).toBe('u---fs 375,225');
  dom.blur();
  expect(log).toEqual(['stop-fire', 'pause']);
  expect(frame()).toBe('------ 375,225');
  // The stop-fire and pause come even when nothing is held.
  log.length = 0;
  dom.blur();
  expect(log).toEqual(['stop-fire', 'pause']);
  // Becoming visible does nothing; hiding clears.
  hold();
  dom.visibility(false);
  expect(log).toEqual([]);
  expect(frame()).toBe('u---fs 375,225');
  dom.visibility(true);
  expect(log).toEqual(['stop-fire', 'pause']);
  expect(frame()).toBe('------ 375,225');
  // Keys pressed after the release count again.
  dom.visibility(false);
  dom.keydown('KeyD');
  expect(frame()).toBe('---r-- 375,225');
});

test('pointer cancel releases everything and stops the fire, without pausing', () => {
  dom.keydown('KeyW');
  dom.keydown('Space');
  dom.pointerdown();
  dom.pointercancel();
  expect(log).toEqual(['stop-fire']);
  expect(frame()).toBe('------ 375,225');
});

test('clear(true) stops the fire; clear(false) does not; both release everything', () => {
  const hold = () => {
    dom.keydown('KeyW');
    dom.keydown('KeyQ');
    dom.keydown('Space');
    dom.pointerdown();
  };
  hold();
  input.clear(false);
  expect(log).toEqual([]);
  expect(frame()).toBe('------ 375,225');
  hold();
  input.clear(true);
  expect(log).toEqual(['stop-fire']);
  expect(frame()).toBe('------ 375,225');
  hold();
  input.clear();
  expect(log).toEqual(['stop-fire', 'stop-fire']);
  // The pointer works again after a clear.
  dom.pointerdown();
  expect(frame()).toBe('----f- 375,225');
  expect(log).toEqual(['stop-fire', 'stop-fire']);
});

test('dispose releases, stops the fire and removes every listener', () => {
  dom.keydown('KeyW');
  input.dispose();
  expect(log).toEqual(['stop-fire']);
  const counts = [
    ...['pointermove', 'pointerdown', 'pointerup', 'pointercancel'].map((t) => dom.host.count(t)),
    ...['keydown', 'keyup', 'blur'].map((t) => dom.win.count(t)),
    dom.doc.count('visibilitychange'),
  ];
  expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  dom.keydown('KeyW');
  dom.pointerdown();
  expect(frame()).toBe('------ 375,225');
});

test('modifier keys: either side presses, either side releases both', () => {
  set({ h1: 'ShiftLeft', h2: 'ControlLeft', h3: 'AltLeft', h4: 'Enter' });
  dom.keydown('ShiftRight');
  dom.keydown('ControlRight');
  dom.keydown('AltRight');
  dom.keydown('NumpadEnter');
  expect(frame()).toBe('udlr-- 375,225');
  dom.keydown('ShiftLeft');
  dom.keyup('ShiftRight');
  expect(frame()).toBe('-dlr-- 375,225');
  dom.keyup('ControlLeft');
  dom.keyup('AltLeft');
  dom.keyup('NumpadEnter');
  expect(frame()).toBe('------ 375,225');
  // A modifier as the lock key and as the pause key.
  set({ h6: 'AltLeft', h5: 'ShiftLeft' });
  dom.keydown('AltRight');
  dom.keydown('ShiftRight');
  expect(log).toEqual(['pause']);
  frame();
  expect(log).toEqual(['pause', 'lock']);
});

// A broad net: a long scripted run with a seeded generator, reduced to a hash.
const mulberry32 = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const codes = [
  ...['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyP', 'KeyQ', 'KeyE', 'Escape', 'Space', 'Enter'],
  ...['ShiftLeft', 'ShiftRight', 'ControlRight', 'AltLeft', 'ArrowUp', 'NumpadEnter'],
];
const presets: Partial<Settings>[] = [
  { h1: 'KeyW', h2: 'KeyS', h3: 'KeyA', h4: 'KeyD', h5: 'KeyP', h6: 'KeyQ' },
  { h1: 'KeyW', h2: 'KeyW', h3: 'KeyA', h4: 'KeyA' },
  { h3: 'Space', h4: 'KeyD' },
  { h1: 'Space', h2: 'Enter', h3: 'KeyA', h4: 'ShiftLeft' },
  { h5: 'KeyE', h6: 'ControlLeft' },
  { h1: 'ArrowUp', h2: 'KeyS', h3: 'AltLeft', h4: 'KeyD', h5: 'KeyP', h6: 'Space' },
];
const rects = [
  { left: 100, top: 50, width: 1100, height: 900 },
  { left: 0, top: 0, width: 550, height: 450 },
  { left: -30, top: 12, width: 733, height: 600 },
];

test('a seeded random script of 600 steps gives the same frames and callbacks', () => {
  const random = mulberry32(20240607);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const lines: string[] = [];
  for (let step = 0; step < 600; step++) {
    const r = random();
    if (r < 0.3) lines.push(frame());
    else if (r < 0.45) dom.keydown(pick(codes), { repeat: random() < 0.3 });
    else if (r < 0.58) dom.keyup(pick(codes));
    else if (r < 0.68)
      dom.pointermove(Math.floor(random() * 1500 - 100), Math.floor(random() * 1100 - 50));
    else if (r < 0.74) dom.pointerdown({ button: random() < 0.8 ? 0 : 2 });
    else if (r < 0.8) dom.pointerup();
    else if (r < 0.82) dom.pointercancel();
    else if (r < 0.84) dom.blur();
    else if (r < 0.87) dom.visibility(random() < 0.5);
    else if (r < 0.9) input.clear(random() < 0.5);
    else if (r < 0.96) set(pick(presets));
    else dom.host.rect = pick(rects);
    lines.push(`${step}:${log.splice(0).join(',')}`);
  }
  const digest = createHash('sha256').update(lines.join('\n')).digest('hex');
  expect([lines.length, digest]).toEqual([
    769,
    // Taken with every preset at zoom 1, before the zoom setting was removed.
    '47e50406505f378571f6b74cd279232c659d12c50a961548325e71c0e67e25f9',
  ]);
});
