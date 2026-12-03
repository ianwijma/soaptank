import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { Settings } from '../src/game/core/types';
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
  });
  expect(device.poll({ ...settings, h1: 'KeyX', h4: 'Space' })).toEqual({
    ...idle,
    move: { x: 1, y: 0 },
    fire: true,
    secondary: true,
  });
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
  device.dispose();
  expect(actions).toEqual(['release-fire']);
  dom.keydown('KeyW');
  dom.pointerdown();
  expect(device.poll(settings)).toEqual(idle);
});

/** A contribution with an aim, which is also what the record of its frame looks like. */
type Aimed = DeviceInput & { aim: { x: number; y: number } };

// The combiner, with devices that return what a test tells them to.
class StubDevice implements InputDevice {
  next: DeviceInput = { ...idle };
  polled: Settings[] = [];
  released: (boolean | undefined)[] = [];
  disposed = 0;
  poll(s: Settings) {
    this.polled.push(s);
    return this.next;
  }
  release(stopFire?: boolean) {
    this.released.push(stopFire);
  }
  dispose() {
    this.disposed++;
  }
}

test('the most recently used device takes over movement, aim and fire', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  expect(combiner.frame(settings)).toEqual({ ...idle, aim: { x: 375, y: 225 } });
  const first: Aimed = {
    ...idle,
    move: { x: 0, y: -1 },
    fire: true,
    aim: { x: 400, y: 125 },
  };
  a.next = first;
  expect(combiner.frame(settings)).toEqual(first);
  // The second device is used: nothing of the first one is left, though it still holds.
  const second: Aimed = {
    ...idle,
    move: { x: 0.6, y: 0.8 },
    secondary: true,
    aim: { x: 30, y: 40 },
  };
  b.next = second;
  expect(combiner.frame(settings)).toEqual(second);
  // Both go on holding what they held: the last one used keeps counting.
  expect(combiner.frame(settings)).toEqual(second);
  // Letting go is a use too, and the first device's held input does not come back by itself.
  b.next = { ...idle, aim: { x: 30, y: 40 } };
  expect(combiner.frame(settings)).toEqual({ ...idle, aim: { x: 30, y: 40 } });
  // The first device is used again, by its aim alone: it takes over with everything it holds.
  a.next = { ...first, aim: { x: 401, y: 125 } };
  expect(combiner.frame(settings)).toEqual({ ...first, aim: { x: 401, y: 125 } });
});

test('of two devices used in the same step the later one counts', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  const later: Aimed = { ...idle, secondary: true, aim: { x: 3, y: 4 } };
  a.next = { ...idle, fire: true, aim: { x: 1, y: 2 } };
  b.next = later;
  expect(combiner.frame(settings)).toEqual(later);
});

test('a device without an aim leaves it as it was when it takes over', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  a.next = { ...idle, aim: { x: 400, y: 125 } };
  combiner.frame(settings);
  b.next = { ...idle, move: { x: 1, y: 0 } };
  expect(combiner.frame(settings)).toEqual({
    ...idle,
    move: { x: 1, y: 0 },
    aim: { x: 400, y: 125 },
  });
});

test('a release is not a use: a pointer left where it was does not take over', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  a.next = { ...idle, fire: true, aim: { x: 1, y: 2 } };
  combiner.frame(settings);
  b.next = { ...idle, fire: true, aim: { x: 3, y: 4 } };
  combiner.frame(settings);
  combiner.release();
  a.next = { ...idle, aim: { x: 1, y: 2 } };
  const kept: Aimed = { ...idle, aim: { x: 3, y: 4 } };
  b.next = kept;
  expect(combiner.frame(settings)).toEqual(kept);
});

test('every device is polled, once per frame, with the settings read for that frame', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  combiner.frame(settings);
  const later = { ...settings, drawSize: 2 };
  combiner.frame(later);
  expect(a.polled).toEqual([settings, later]);
  expect(b.polled).toEqual([settings, later]);
});

test('the combiner keeps the last aim a device gave, whatever the draw size', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  expect(combiner.frame({ ...settings, drawSize: 2 }).aim).toEqual({ x: 375, y: 225 });
  a.next = { ...idle, aim: { x: 400, y: 125 } };
  expect(combiner.frame(settings).aim).toEqual({ x: 400, y: 125 });
  // No device has an opinion any more: the aim stays.
  a.next = { ...idle };
  expect(combiner.frame({ ...settings, drawSize: 0.5 }).aim).toEqual({ x: 400, y: 125 });
  expect(combiner.frame({ ...settings, drawSize: 3 }).aim).toEqual({ x: 400, y: 125 });
  // The other device's aim counts once it is used.
  b.next = { ...idle, aim: { x: 30, y: 40 } };
  expect(combiner.frame(settings).aim).toEqual({ x: 30, y: 40 });
});

test('release and dispose reach every device', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  combiner.release(false);
  combiner.release(true);
  combiner.release();
  for (const stub of [a, b]) expect(stub.released).toEqual([false, true, undefined]);
  combiner.dispose();
  expect([a.disposed, b.disposed]).toEqual([1, 1]);
});
