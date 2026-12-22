import { expect, test } from 'bun:test';
import { Container } from 'pixi.js';
import type { AssetPack } from '../src/game/assets/asset-pack';
import type { Settings } from '../src/game/core/types';
import { GameRenderer } from '../src/game/render/pixi-renderer';
import type { Readiness } from '../src/game/render/photoreal/first-frame';
import { World } from '../src/game/simulation/world';

// Decision 268: every way photoreal can fail detaches it and tells the tab. No GPU is needed: a
// stand-in handle is put on a renderer that was never started.

function fixture(readiness: Readiness = 'wait', test = false) {
  const renderer = new GameRenderer({} as AssetPack, true);
  const state = { failed: 0, destroyed: 0 };
  const layer = () => new Container();
  const handle = {
    background: layer(),
    walls: layer(),
    filmLayer: layer(),
    shotLayer: layer(),
    pickupGlow: { layer: layer() },
    readiness: () => readiness,
    reveal() {},
    destroy() {
      state.destroyed++;
    },
  };
  const inner = renderer as unknown as {
    photorealHandle?: unknown;
    photorealStartedAt?: number;
  };
  inner.photorealHandle = handle;
  inner.photorealStartedAt = performance.now();
  renderer.photoreal = true;
  renderer.photorealTest = test;
  renderer.onPhotorealFailed = () => state.failed++;
  return { renderer, inner, state, handle };
}

const world = new World([], [], 4);
const settings = (look: 'classic' | 'new') => ({ look }) as Settings;

test('the wait reporting failed detaches photoreal and marks the tab failed', async () => {
  const f = fixture('failed');
  await f.renderer.awaitPhotoreal(world, settings('new'));
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.renderer.photoreal).toBe(false);
  expect(f.state).toEqual({ failed: 1, destroyed: 1 });
});

test('a timeout detaches photoreal too: late pictures no longer replace the look', async () => {
  const f = fixture('wait');
  // The startup began 9 s ago: the 8 s bound is over at the first check.
  f.inner.photorealStartedAt = performance.now() - 9000;
  await f.renderer.awaitPhotoreal(world, settings('new'));
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.state).toEqual({ failed: 1, destroyed: 1 });
});

test('a wait that throws detaches photoreal and marks the tab failed', async () => {
  const f = fixture('wait');
  f.handle.readiness = () => {
    throw new Error('broken');
  };
  // There is no canvas on a renderer that was never started.
  f.renderer.showPhotoreal = () => {};
  await f.renderer.awaitPhotoreal(world, settings('new'));
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.state.failed).toBe(1);
});

test('a ready photoreal stays attached and nothing is marked', async () => {
  const f = fixture('ready');
  await f.renderer.awaitPhotoreal(world, settings('new'));
  expect(f.inner.photorealHandle).toBe(f.handle);
  expect(f.state).toEqual({ failed: 0, destroyed: 0 });
});

test('a renderer that is gone while waiting marks nothing', async () => {
  const f = fixture('wait');
  (f.renderer as unknown as { destroyed: boolean }).destroyed = true;
  await f.renderer.awaitPhotoreal(world, settings('new'));
  expect(f.state.failed).toBe(0);
});

test('three draws in a row that throw detach photoreal and mark the tab failed', () => {
  // The renderer was never started, so every draw throws.
  const f = fixture('ready');
  f.renderer.draw(world, settings('new'));
  f.renderer.draw(world, settings('new'));
  expect(f.state.failed).toBe(0);
  expect(f.inner.photorealHandle).toBe(f.handle);
  try {
    f.renderer.draw(world, settings('new'));
  } catch {
    // The normal look's draw also needs a started renderer.
  }
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.state).toEqual({ failed: 1, destroyed: 1 });
});

test('New to Classic detaches photoreal at once and is not a failure', () => {
  const f = fixture('ready');
  try {
    f.renderer.draw(world, settings('classic'));
  } catch {
    // Not started: the normal draw throws, the detach came first.
  }
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.state).toEqual({ failed: 0, destroyed: 1 });
});

test('a held picture is built again when photoreal leaves, and what it hid is shown', () => {
  const f = fixture('ready');
  const inner = f.renderer as unknown as {
    heldPicture: { next: (...args: unknown[]) => string };
    holdBehindScreens: boolean;
    appliedResolution: number;
    appliedSize: { width: number; height: number };
    appliedEfficient: boolean;
    view: { visible: { width: number; height: number } };
    gates: { root: Container };
    fieldNodes: Map<unknown, Container>;
    stageResolution: (settings: Settings) => number;
  };
  // A paused game holds its picture. No GPU: only the held picture's decision is looked at.
  const paused = new World([], [], 4);
  paused.mode = 'paused';
  inner.holdBehindScreens = true;
  Object.defineProperty(f.renderer, 'contextLost', { get: () => false });
  (f.handle as { noteFx?: () => void }).noteFx = () => {};
  const both = { look: 'new', efficient: false } as Settings;
  inner.appliedResolution = inner.stageResolution(both);
  inner.appliedSize = { ...inner.view.visible };
  inner.appliedEfficient = false;
  const actions: string[] = [];
  const real = inner.heldPicture.next.bind(inner.heldPicture);
  inner.heldPicture.next = (...args) => {
    const action = real(...args);
    actions.push(action);
    // The rest of a draw needs a started renderer.
    throw new Error('stop after the held picture decides');
  };
  const draw = (settings: Settings) => {
    try {
      f.renderer.draw(paused, settings);
    } catch {
      // Stopped on purpose.
    }
  };
  draw(both);
  draw(both);
  // The film hid the field and the gates; a field node stands in for the hidden ones.
  inner.gates.root.visible = false;
  const node = new Container();
  node.visible = false;
  inner.fieldNodes.set({}, node);
  draw({ ...both, look: 'classic' });
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(actions).toEqual(['draw', 'keep', 'draw']);
  expect(inner.gates.root.visible).toBe(true);
  expect(node.visible).toBe(true);
});

test('test mode does not keep photoreal in the Classic look either (Classic never gets photoreal)', () => {
  const f = fixture('ready', true);
  try {
    f.renderer.draw(world, settings('classic'));
  } catch {
    // Not started: the normal draw throws, the detach came first.
  }
  expect(f.inner.photorealHandle).toBeUndefined();
  expect(f.state).toEqual({ failed: 0, destroyed: 1 });
});
