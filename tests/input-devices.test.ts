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
  up: false,
  down: false,
  left: false,
  right: false,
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
  // The aim is in pixels of the visible area: zoom is not applied by the device.
  expect(device.poll({ ...settings, zoom: 2 }).aim).toEqual({ x: 400, y: 125 });
});

test('poll gives the held keys and buttons, read with the settings it is given', () => {
  dom.keydown('KeyW');
  dom.keydown('KeyD');
  dom.keydown('Space');
  dom.pointerdown();
  expect(device.poll(settings)).toEqual({
    ...idle,
    up: true,
    right: true,
    fire: true,
    secondary: true,
  });
  expect(device.poll({ ...settings, h1: 'KeyX', h4: 'Space' })).toEqual({
    ...idle,
    right: true,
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

test('the combiner turns a button on when any device holds it', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  expect(combiner.frame(settings)).toEqual({ ...idle, aim: { x: 375, y: 225 } });
  a.next = { ...idle, up: true, fire: true };
  b.next = { ...idle, left: true, fire: true, secondary: true };
  expect(combiner.frame(settings)).toEqual({
    up: true,
    down: false,
    left: true,
    right: false,
    fire: true,
    secondary: true,
    aim: { x: 375, y: 225 },
  });
  b.next = { ...idle, down: true, right: true };
  expect(combiner.frame(settings)).toMatchObject({
    up: true,
    down: true,
    left: false,
    right: true,
    fire: true,
    secondary: false,
  });
});

test('every device is polled, once per frame, with the settings read for that frame', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  combiner.frame(settings);
  const later = { ...settings, zoom: 2 };
  combiner.frame(later);
  expect(a.polled).toEqual([settings, later]);
  expect(b.polled).toEqual([settings, later]);
});

test('the combiner keeps the last aim a device gave, and the zoom maps it to the simulation box', () => {
  const [a, b] = [new StubDevice(), new StubDevice()];
  const combiner = new DeviceCombiner([a, b]);
  expect(combiner.frame({ ...settings, zoom: 2 }).aim).toEqual({ x: 325, y: 225 });
  a.next = { ...idle, aim: { x: 400, y: 125 } };
  expect(combiner.frame(settings).aim).toEqual({ x: 400, y: 125 });
  // No device has an opinion any more: the aim stays, and zoom applies again.
  a.next = { ...idle };
  expect(combiner.frame({ ...settings, zoom: 0.5 }).aim).toEqual({ x: 525, y: 25 });
  expect(combiner.frame({ ...settings, zoom: 2 }).aim).toEqual({ x: 337.5, y: 175 });
  // Of two devices with an aim, the later one in the list wins.
  a.next = { ...idle, aim: { x: 10, y: 20 } };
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
