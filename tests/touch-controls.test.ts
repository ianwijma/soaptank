import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  stickKnob,
  stickPush,
  TOUCH_AIM_DISTANCE,
  TOUCH_DEAD_ZONE,
  TOUCH_STICK_RADIUS,
} from '../src/game/core/touch-stick';
import { viewGeometry } from '../src/game/core/view-geometry';
import { GameInput } from '../src/game/services/game-input';
import { GamepadDevice } from '../src/game/services/gamepad-device';
import type { DeviceAction } from '../src/game/services/input-device';
import { TouchDevice } from '../src/game/services/touch-device';
import { installInputDom } from './support/input-dom';

// The fake host shows the 550x450 view at twice its size from (100, 50): its middle is x = 650.
const MIDDLE = 650;
const plain = { closest: () => null };
const settings = { ...DEFAULT_SETTINGS };

let dom: ReturnType<typeof installInputDom>;
let actions: DeviceAction[];
let device: TouchDevice;
beforeEach(() => {
  dom = installInputDom();
  actions = [];
  device = new TouchDevice(dom.hostElement, (action) => actions.push(action));
});
afterEach(() => {
  device.dispose();
  dom.restore();
});

type Type = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';
const pointer =
  (type: Type) =>
  (pointerId: number, clientX = 0, clientY = 0, fields: object = {}) =>
    dom.host.emit(type, {
      pointerType: 'touch',
      pointerId,
      clientX,
      clientY,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      target: plain,
      ...fields,
    });
const down = pointer('pointerdown'),
  moveTo = pointer('pointermove'),
  up = pointer('pointerup'),
  cancel = pointer('pointercancel');

const idle = {
  move: { x: 0, y: 0 },
  held: { x: false, y: false },
  fire: false,
  secondary: false,
  aim: null,
};
const poll = () => device.poll(settings);

test('a push is nothing in the dead zone, grows with the distance and is at most 1', () => {
  const push = (dx: number, dy = 0) =>
    stickPush({ origin: { x: 10, y: 20 }, at: { x: 10 + dx, y: 20 + dy } });
  expect(push(0)).toEqual({ x: 0, y: 0 });
  expect(push(TOUCH_DEAD_ZONE)).toEqual({ x: 0, y: 0 });
  expect(push((TOUCH_DEAD_ZONE + TOUCH_STICK_RADIUS) / 2)).toEqual({ x: 0.5, y: 0 });
  expect(push(0, -TOUCH_STICK_RADIUS)).toEqual({ x: 0, y: -1 });
  expect(push(-500)).toEqual({ x: -1, y: 0 });
  // The input record and the recordings refuse a movement longer than 1 by even one bit.
  for (let angle = 0; angle < 360; angle += 0.5) {
    const radians = (angle * Math.PI) / 180;
    const { x, y } = push(300 * Math.cos(radians), 300 * Math.sin(radians));
    expect(Math.sqrt(x * x + y * y)).toBeLessThanOrEqual(1);
    expect(Math.sqrt(x * x + y * y)).toBeGreaterThan(0.999999);
  }
  // The knob stays on the thumb, but never outside the ring.
  const origin = { x: 0, y: 0 };
  expect(stickKnob({ origin, at: { x: 10, y: -5 } })).toEqual({ x: 10, y: -5 });
  expect(stickKnob({ origin, at: { x: 0, y: 500 } })).toEqual({ x: 0, y: TOUCH_STICK_RADIUS });
});

test('a stick appears where the thumb lands: the left half moves, the right half aims and fires', () => {
  expect(poll()).toEqual({ ...idle, used: false });
  down(1, 300, 600);
  expect(device.sticks()).toEqual({
    move: { origin: { x: 300, y: 600 }, at: { x: 300, y: 600 } },
    aim: null,
  });
  expect(poll()).toEqual({ ...idle, used: true });
  moveTo(1, 300, 400);
  expect(poll()).toEqual({ ...idle, move: { x: 0, y: -1 }, used: true });
  // Both at once.
  down(2, 900, 500);
  moveTo(2, 900, 600);
  const aim = { x: 275, y: 225 + TOUCH_AIM_DISTANCE };
  expect(poll()).toEqual({ ...idle, move: { x: 0, y: -1 }, fire: true, aim, used: true });
  // Held still, it goes on counting and is not a new use.
  expect(poll()).toEqual({ ...idle, move: { x: 0, y: -1 }, fire: true, aim, used: false });
  expect(actions).toEqual([]);
});

test('the aim point is at one distance from the tank, however far the stick is pushed', () => {
  down(1, 900, 300);
  // Held without a push it fires and has no opinion about the aim.
  expect(poll()).toEqual({ ...idle, fire: true, used: true });
  const aims = [TOUCH_DEAD_ZONE + 1, TOUCH_STICK_RADIUS, 300].map((distance) => {
    moveTo(1, 900 + distance, 300);
    return poll().aim;
  });
  expect(aims).toEqual(Array(3).fill({ x: 275 + TOUCH_AIM_DISTANCE, y: 225 }));
  // In a wide view the tank is at the box's centre, wherever that is in the view.
  const wide = viewGeometry({ visible: { width: 975, height: 450 } });
  expect(device.poll(settings, wide).aim).toEqual({ x: 487.5 + TOUCH_AIM_DISTANCE, y: 225 });
});

test('a thumb keeps its stick across the middle, and a second thumb in a half does nothing', () => {
  down(1, MIDDLE - 10, 300);
  moveTo(1, MIDDLE + 400, 300);
  expect(poll()).toEqual({ ...idle, move: { x: 1, y: 0 }, used: true });
  // The right half is still free; the left half is taken.
  down(2, MIDDLE + 10, 300);
  down(3, 200, 300);
  moveTo(3, 100, 100);
  expect(poll()).toEqual({ ...idle, move: { x: 1, y: 0 }, fire: true, used: true });
  up(3);
  expect(poll()).toEqual({ ...idle, move: { x: 1, y: 0 }, fire: true, used: false });
});

test('lifting a thumb releases its stick, and lifting the aim thumb stops the fire', () => {
  down(1, 300, 300);
  moveTo(1, 400, 300);
  down(2, 900, 300);
  poll();
  up(1);
  expect(actions).toEqual([]);
  expect(poll()).toEqual({ ...idle, fire: true, used: false });
  up(2);
  expect(actions).toEqual(['release-fire']);
  expect(poll()).toEqual({ ...idle, used: false });
  expect(device.sticks()).toEqual({ move: null, aim: null });
});

test('a cancelled touch, blur, a resize, a hidden page and release let go of everything', () => {
  const hold = () => {
    actions.length = 0;
    down(1, 300, 300);
    moveTo(1, 400, 300);
    down(2, 900, 300);
    poll();
  };
  const lettingGo = [
    () => cancel(1),
    () => dom.blur(),
    // A rotation arrives as a resize.
    () => dom.win.emit('resize'),
    () => dom.visibility(true),
    () => device.release(),
  ];
  for (const letGo of lettingGo) {
    hold();
    letGo();
    expect(poll()).toEqual({ ...idle, used: false });
    expect(device.sticks()).toEqual({ move: null, aim: null });
    expect(actions).toEqual(['release-fire']);
    // A thumb that stays on the screen is no longer a stick.
    moveTo(1, 500, 300);
    expect(poll()).toEqual({ ...idle, used: false });
    dom.doc.hidden = false;
  }
  hold();
  device.release(false);
  expect(actions).toEqual([]);
  // With no aim stick held there is no fire to stop.
  device.release();
  expect(actions).toEqual([]);
});

test('mouse pointers and taps on a button or a dialog start no stick', () => {
  down(1, 300, 300, { pointerType: 'mouse' });
  down(2, 900, 300, { pointerType: 'pen' });
  down(3, 900, 300, { target: { closest: (selector: string) => selector } });
  expect(device.sticks()).toEqual({ move: null, aim: null });
  expect(poll()).toEqual({ ...idle, used: false });
});

test('a long press opens no menu while a stick is held', () => {
  expect(dom.host.emit('contextmenu')).toBe(false);
  down(1, 300, 300);
  expect(dom.host.emit('contextmenu')).toBe(true);
});

test('in the game the last used device takes over, and only touch in control shows sticks', () => {
  device.dispose();
  let stopped = 0;
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => game.clear(false),
    () => {},
    () => stopped++,
  );
  expect(game.sticks()).toBeNull();
  // The mouse aims, then the keyboard drives.
  dom.pointermove(100 + 2 * 400, 50 + 2 * 125);
  dom.keydown('KeyW');
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  expect(game.sticks()).toBeNull();
  // A thumb takes over movement, aim and fire. The keyboard and mouse device ignores it, so the
  // touch's left button is not the mouse's fire.
  down(1, 300, 300);
  moveTo(1, 400, 300);
  expect(game.frame()).toMatchObject({
    move: { x: 1, y: 0 },
    fire: false,
    aim: { x: 400, y: 125 },
  });
  expect(game.sticks()?.move).not.toBeNull();
  down(2, 900, 300);
  moveTo(2, 900, 100);
  expect(game.frame()).toMatchObject({
    move: { x: 1, y: 0 },
    fire: true,
    aim: { x: 275, y: 225 - TOUCH_AIM_DISTANCE },
  });
  // Lifting the aim thumb stops the fire; the aim stays where the stick left it.
  up(2);
  expect(stopped).toBe(1);
  expect(game.frame()).toMatchObject({
    fire: false,
    aim: { x: 275, y: 225 - TOUCH_AIM_DISTANCE },
  });
  // The movement thumb's lift is no mouse button going up, and a cancel is no mouse cancel.
  down(3, 900, 300);
  game.frame();
  up(1);
  expect(stopped).toBe(1);
  expect(game.frame()).toMatchObject({ move: { x: 0, y: 0 }, fire: true });
  // In the same step as a key, the device in control stays: touch.
  dom.keyup('KeyW');
  dom.keydown('KeyW');
  moveTo(3, 900, 200);
  expect(game.frame().move).toEqual({ x: 0, y: 0 });
  // Another key alone takes over: the sticks go, though a thumb is still down.
  dom.keydown('KeyD');
  expect(game.frame().fire).toBe(false);
  expect(game.sticks()).toBeNull();
  // Blur lets go of everything, and the thumb's fire stops before the pause clears the input.
  moveTo(3, 900, 100);
  game.frame();
  dom.blur();
  expect(stopped).toBe(2);
  expect(game.sticks()).toEqual({ move: null, aim: null });
  game.dispose();
});

test('beside a gamepad: the pad comes before touch, and the last one used takes over', () => {
  device.dispose();
  const axes = [0, 0, 0, 0],
    buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
  const pad = { index: 0, connected: true, mapping: 'standard', axes, buttons };
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    {
      devices: [(emit) => new GamepadDevice(emit, { pads: () => [pad as unknown as Gamepad] })],
    },
  );
  // Both new in one step with none in control yet: the gamepad.
  down(1, 300, 300);
  moveTo(1, 400, 300);
  axes[1] = -1;
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  expect(game.sticks()).toBeNull();
  // The thumb alone takes over, though the pad's stick is still held.
  moveTo(1, 400, 301);
  expect(game.frame().move.x).toBeGreaterThan(0.99);
  expect(game.sticks()?.move).not.toBeNull();
  // The pad alone takes over again: its trigger fires and the sticks go.
  // The right trigger, where the default settings have the primary fire (`Pad7`).
  buttons[7]!.pressed = true;
  expect(game.frame()).toMatchObject({ move: { x: 0, y: -1 }, fire: true });
  expect(game.sticks()).toBeNull();
  game.dispose();
});

test('from nothing, keyboard and mouse comes before touch in the same step', () => {
  device.dispose();
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
  );
  down(1, 300, 300);
  moveTo(1, 400, 300);
  dom.keydown('KeyW');
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  expect(game.sticks()).toBeNull();
  game.dispose();
});
