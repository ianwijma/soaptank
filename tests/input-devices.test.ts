import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { InputFrame, Settings } from '../src/game/core/types';
import { GameInput } from '../src/game/services/game-input';
import {
  DeviceCombiner,
  type DeviceAction,
  type DeviceInput,
  type InputDevice,
} from '../src/game/services/input-device';
import { KeyboardMouseDevice } from '../src/game/services/keyboard-mouse-device';
import { installInputDom } from './support/input-dom';

const idle: DeviceInput = {
  move: { x: 0, y: 0 },
  held: { x: false, y: false },
  fire: false,
  secondary: false,
  aim: null,
  used: false,
};

let dom: ReturnType<typeof installInputDom>;
let settings: Settings;
let actions: DeviceAction[];
let device: KeyboardMouseDevice;
beforeEach(() => {
  dom = installInputDom();
  settings = { ...DEFAULT_SETTINGS };
  actions = [];
  device = new KeyboardMouseDevice(
    dom.hostElement,
    () => settings,
    (a) => actions.push(a),
  );
});
afterEach(() => {
  device.dispose();
  dom.restore();
});

test('the keyboard and mouse device has no aim until the pointer moves', () => {
  expect(device.poll(settings)).toEqual(idle);
  dom.pointermove(100 + 2 * 400, 50 + 2 * 125);
  expect(device.poll(settings).aim).toEqual({ x: 400, y: 125 });
  // The aim is in pixels of the visible area: the draw size is not applied by the device.
  expect(device.poll({ ...settings, drawSize: 2 }).aim).toEqual({ x: 400, y: 125 });
});

test('poll gives the held keys and buttons, read with the settings it is given', () => {
  dom.keydown('KeyW');
  dom.keydown('KeyD');
  dom.keydown('Space');
  dom.pointerdown();
  expect(device.poll(settings)).toEqual({
    ...idle,
    move: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
    fire: true,
    secondary: true,
    used: true,
  });
  expect(device.poll({ ...settings, h1: 'KeyX', h4: 'Space' })).toEqual({
    ...idle,
    move: { x: 1, y: 0 },
    fire: true,
    secondary: true,
  });
});

test('a device is used by a press or a pointer movement, once, and never by letting go', () => {
  const used = () => device.poll(settings).used;
  dom.keydown('KeyW');
  expect([used(), used()]).toEqual([true, false]);
  // The auto-repeat of a held key is not a new press.
  dom.keydown('KeyW', { repeat: true });
  expect(used()).toBe(false);
  dom.keyup('KeyW');
  expect(used()).toBe(false);
  dom.pointermove(300, 200);
  expect(used()).toBe(true);
  // An event that leaves the pointer where it is, as a layout change may send, moves nothing.
  dom.pointermove(300, 200);
  expect(used()).toBe(false);
  // Nor does the picture moving under a pointer that stays, though the aim changes with it.
  const before = device.poll(settings).aim;
  dom.host.rect = { left: 0, top: 0, width: 550, height: 450 };
  const after = device.poll(settings);
  expect(after.aim).not.toEqual(before);
  expect(after.used).toBe(false);
  dom.pointerdown();
  expect(used()).toBe(true);
  dom.pointerup();
  expect(used()).toBe(false);
  // After a release the key that is still held comes back with its auto-repeat: a use.
  dom.keydown('KeyW');
  used();
  device.release();
  expect(used()).toBe(false);
  dom.keydown('KeyW', { repeat: true });
  expect(used()).toBe(true);
});

test('actions leave in the order they happen: pause on keydown, lock on poll, release-fire on pointer-up', () => {
  dom.keydown('KeyP');
  dom.keydown('KeyQ');
  expect(actions).toEqual(['pause']);
  device.poll(settings);
  device.poll(settings);
  expect(actions).toEqual(['pause', 'lock']);
  dom.pointerdown();
  dom.pointerup();
  dom.keydown('Escape');
  expect(actions).toEqual(['pause', 'lock', 'release-fire', 'pause']);
});

test('blur and a hidden page release, send release-fire, then pause', () => {
  dom.keydown('KeyW');
  device.poll(settings);
  dom.blur();
  expect(actions).toEqual(['release-fire', 'pause']);
  expect(device.poll(settings)).toEqual(idle);
  actions.length = 0;
  dom.visibility(true);
  expect(actions).toEqual(['release-fire', 'pause']);
  actions.length = 0;
  dom.pointercancel();
  expect(actions).toEqual(['release-fire']);
});

test('release clears keys, fire, secondary and the lock edge; the release-fire action is optional', () => {
  dom.keydown('KeyW');
  dom.keydown('KeyQ');
  dom.keydown('Space');
  dom.pointerdown();
  device.poll(settings);
  device.release(false);
  expect(actions).toEqual(['lock']);
  expect(device.poll(settings)).toEqual(idle);
  dom.keydown('KeyQ');
  device.poll(settings);
  device.release();
  expect(actions).toEqual(['lock', 'lock', 'release-fire']);
  // The pointer position survives a release.
  dom.pointermove(100, 50);
  device.release();
  expect(device.poll(settings).aim).toEqual({ x: 0, y: 0 });
});

test('dispose releases, sends release-fire and removes the listeners', () => {
  dom.keydown('KeyW');
  device.poll(settings);
  device.dispose();
  expect(actions).toEqual(['release-fire']);
  dom.keydown('KeyW');
  dom.pointerdown();
  expect(device.poll(settings)).toEqual(idle);
});

// The combiner, with devices that hold what a test tells them to.
class StubDevice implements InputDevice {
  private state: DeviceInput = { ...idle };
  polled: Settings[] = [];
  released: (boolean | undefined)[] = [];
  disposed = 0;
  constructor(private emit: (action: DeviceAction) => void = () => {}) {}
  /** The player does something: the device holds this from now on, and was used. */
  use(change: Partial<DeviceInput>) {
    this.state = { ...idle, ...change, used: true };
  }
  /** What the device holds changes without the player doing anything. */
  drift(change: Partial<DeviceInput>) {
    this.state = { ...idle, ...change };
  }
  /** The player lets go of the fire button. */
  letGo() {
    this.state = { ...this.state, fire: false };
    this.emit('release-fire');
  }
  poll(s: Settings) {
    this.polled.push(s);
    const out = this.state;
    this.state = { ...out, used: false };
    return out;
  }
  release(stopFire?: boolean) {
    this.released.push(stopFire);
  }
  dispose() {
    this.disposed++;
  }
}

/** The record of a frame in which a device holding this is in control. */
const record = (change: Partial<DeviceInput> & Pick<InputFrame, 'aim'>): InputFrame => {
  const { used: _used, aim: _aim, ...rest } = idle;
  const { used: _, ...given } = change;
  return { ...rest, ...given, aim: change.aim };
};

const two = () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  return { a, b, combiner: new DeviceCombiner([a, b]) };
};

test('the most recently used device takes over movement, aim and fire', () => {
  const { a, b, combiner } = two();
  const centre = { x: 375, y: 225 };
  expect(combiner.frame(settings)).toEqual(record({ aim: centre }));
  const first = { move: { x: 0, y: -1 }, fire: true, aim: { x: 400, y: 125 } };
  a.use(first);
  expect(combiner.frame(settings)).toEqual(record(first));
  // The second device is used: nothing of the first one is left, though it still holds.
  const second = { move: { x: 0.6, y: 0.8 }, secondary: true, aim: { x: 30, y: 40 } };
  b.use(second);
  expect(combiner.frame(settings)).toEqual(record(second));
  // Both go on holding what they held: the last one used keeps counting.
  expect(combiner.frame(settings)).toEqual(record(second));
  // The first device is used again: it takes over with everything it holds.
  a.use({ ...first, aim: { x: 401, y: 125 } });
  expect(combiner.frame(settings)).toEqual(record({ ...first, aim: { x: 401, y: 125 } }));
});

test('what a device holds changing without the player does not take over', () => {
  const { a, b, combiner } = two();
  b.use({ aim: { x: 3, y: 4 } });
  combiner.frame(settings);
  a.use({ fire: true, aim: { x: 1, y: 2 } });
  combiner.frame(settings);
  b.drift({ aim: { x: 50, y: 60 } });
  expect(combiner.frame(settings)).toEqual(record({ fire: true, aim: { x: 1, y: 2 } }));
});

test('a layout change under a stationary mouse does not take control from another device', () => {
  const pad = new StubDevice();
  const combiner = new DeviceCombiner([device, pad]);
  dom.pointermove(300, 200);
  combiner.frame(settings);
  const steering = { move: { x: 1, y: 0 }, aim: { x: 30, y: 40 } };
  pad.use(steering);
  expect(combiner.frame(settings)).toEqual(record(steering));
  dom.host.rect = { left: 0, top: 0, width: 550, height: 450 };
  expect(combiner.frame(settings)).toEqual(record(steering));
});

test.each([
  ['the first', 0],
  ['the second', 1],
])('when both are used in one step, %s device keeps the control it had', (_, holder) => {
  const devices = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner(devices);
  devices[holder].use({ aim: { x: 1, y: 2 } });
  combiner.frame(settings);
  const kept = { fire: true, aim: { x: 5, y: 6 } };
  devices[holder].use(kept);
  devices[1 - holder].use({ secondary: true, aim: { x: 7, y: 8 } });
  expect(combiner.frame(settings)).toEqual(record(kept));
});

test('two devices used in one step while none has control: neither gets it', () => {
  const { a, b, combiner } = two();
  a.use({ fire: true, aim: { x: 1, y: 2 } });
  b.use({ secondary: true, aim: { x: 3, y: 4 } });
  expect(combiner.frame(settings)).toEqual(record({ aim: { x: 375, y: 225 } }));
  b.use({ secondary: true, aim: { x: 3, y: 4 } });
  expect(combiner.frame(settings)).toEqual(record({ secondary: true, aim: { x: 3, y: 4 } }));
});

test('a device without an aim leaves it as it was when it takes over', () => {
  const { a, b, combiner } = two();
  a.use({ aim: { x: 400, y: 125 } });
  combiner.frame(settings);
  b.use({ move: { x: 1, y: 0 } });
  expect(combiner.frame(settings)).toEqual(
    record({ move: { x: 1, y: 0 }, aim: { x: 400, y: 125 } }),
  );
});

test('every device is polled, once per frame, with the settings read for that frame', () => {
  const { a, b, combiner } = two();
  combiner.frame(settings);
  const later = { ...settings, drawSize: 2 };
  combiner.frame(later);
  expect(a.polled).toEqual([settings, later]);
  expect(b.polled).toEqual([settings, later]);
});

test('the combiner keeps the last aim a device gave, whatever the draw size', () => {
  const { a, b, combiner } = two();
  expect(combiner.frame({ ...settings, drawSize: 2 }).aim).toEqual({ x: 375, y: 225 });
  a.use({ aim: { x: 400, y: 125 } });
  expect(combiner.frame(settings).aim).toEqual({ x: 400, y: 125 });
  // No device has an opinion any more: the aim stays.
  a.drift({});
  expect(combiner.frame({ ...settings, drawSize: 0.5 }).aim).toEqual({ x: 400, y: 125 });
  expect(combiner.frame({ ...settings, drawSize: 3 }).aim).toEqual({ x: 400, y: 125 });
  // The other device's aim counts once it is used.
  b.use({ aim: { x: 30, y: 40 } });
  expect(combiner.frame(settings).aim).toEqual({ x: 30, y: 40 });
});

test('release and dispose reach every device', () => {
  const { a, b, combiner } = two();
  combiner.release(false);
  combiner.release(true);
  combiner.release();
  for (const stub of [a, b]) expect(stub.released).toEqual([false, true, undefined]);
  combiner.dispose();
  expect([a.disposed, b.disposed]).toEqual([1, 1]);
});

// The game's input with the keyboard and mouse and one more device, and its stop-fire calls.
function withPad() {
  let stops = 0;
  let pad!: StubDevice;
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => stops++,
    { devices: [(emit) => (pad = new StubDevice(emit))] },
  );
  return { game, pad, stops: () => stops };
}

test('letting go on a device that is not in control does not stop the fire of the one that is', () => {
  const { game, pad, stops } = withPad();
  dom.pointerdown();
  game.frame();
  pad.use({ fire: true });
  expect(game.frame().fire).toBe(true);
  dom.pointerup();
  dom.pointercancel();
  expect(stops()).toBe(0);
  // The one in control stops its own.
  pad.letGo();
  expect(stops()).toBe(1);
  game.dispose();
});

test('the device in control, or any device while none is, stops the fire', () => {
  const { game, pad, stops } = withPad();
  // Nothing has been polled yet.
  dom.pointerdown();
  dom.pointerup();
  expect(stops()).toBe(1);
  dom.pointerdown();
  game.frame();
  pad.letGo();
  expect(stops()).toBe(1);
  dom.pointerup();
  expect(stops()).toBe(2);
  game.dispose();
});
