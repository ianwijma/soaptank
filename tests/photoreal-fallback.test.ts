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

/** A renderer with a stage as `init` leaves it, a stand-in photoreal module and no GPU. */
function stageFixture() {
  const renderer = new GameRenderer({} as AssetPack, true);
  const layers: ReturnType<typeof make>[] = [];
  const state = { readiness: 'ready' as Readiness, broken: false, reveals: 0, resets: 0, draws: 0 };
  const layer = (label: string) => new Container({ label });
  function make() {
    return {
      destroyed: 0,
      background: layer('reef'),
      walls: layer('arena'),
      filmLayer: layer('film'),
      shotLayer: layer('shots'),
      pickupGlow: { layer: layer('glow') },
      readiness: () => state.readiness,
      warmGuns() {},
      reveal: () => void state.reveals++,
      destroy() {
        this.destroyed++;
      },
    };
  }
  const canvas = { style: {} as Record<string, string> };
  const app = {
    stage: new Container(),
    canvas,
    renderer: { texture: { resetState: () => state.resets++ } },
  };
  renderer.app = app as unknown as GameRenderer['app'];
  renderer.fields.label = 'fields';
  renderer.underAvatars.label = 'under';
  renderer.entities.label = 'tanks';
  renderer.projectiles.label = 'projectiles';
  renderer.pickupArt.label = 'pickups';
  renderer.root.label = 'root';
  renderer.pickupArt.addChild(layer('drops'));
  const inner = renderer as unknown as {
    gates: { root: Container };
    host: unknown;
    stageBuilt: boolean;
    photorealModule: unknown;
    photorealHandle?: unknown;
    drawFrame: () => void;
    contextRestored: () => void;
  };
  inner.gates.root.label = 'gates';
  renderer.root.addChild(
    renderer.fields,
    inner.gates.root,
    renderer.underAvatars,
    renderer.pickupArt,
    renderer.entities,
    renderer.projectiles,
  );
  app.stage.addChild(renderer.root);
  inner.host = {};
  inner.stageBuilt = true;
  inner.photorealModule = {
    attachPhotoreal: () => {
      if (state.broken) throw new Error('no layer');
      const made = make();
      layers.push(made);
      return made;
    },
  };
  inner.drawFrame = () => void state.draws++;
  Object.defineProperty(renderer, 'contextLost', { get: () => false });
  renderer.photoreal = true;
  const order = () => ({
    stage: app.stage.children.map((c) => c.label),
    root: renderer.root.children.map((c) => c.label),
    projectiles: renderer.projectiles.children.map((c) => c.label),
    pickups: renderer.pickupArt.children.map((c) => c.label),
  });
  return { renderer, inner, state, layers, canvas, order };
}

const ATTACHED = {
  stage: ['reef', 'root'],
  root: ['fields', 'gates', 'arena', 'under', 'pickups', 'tanks', 'film', 'projectiles'],
  projectiles: ['shots'],
  pickups: ['glow', 'drops'],
};

test('attach twice and detach twice are safe, and a second attach orders the layers alike', () => {
  const f = stageFixture();
  const bare = f.order();
  f.renderer.detachLayer();
  expect(f.order()).toEqual(bare);
  f.renderer.attachLayer();
  f.renderer.attachLayer();
  expect(f.layers).toHaveLength(1);
  expect(f.order()).toEqual(ATTACHED);
  f.renderer.detachLayer();
  f.renderer.detachLayer();
  expect(f.layers[0]!.destroyed).toBe(1);
  expect(f.order()).toEqual(bare);
  f.renderer.attachLayer();
  expect(f.order()).toEqual(ATTACHED);
});

test('in a run no failure changes the look: it is only reported', () => {
  const f = stageFixture();
  const told: string[] = [];
  f.renderer.attachLayer();
  f.renderer.inRun = true;
  f.renderer.onContext = (event) => told.push(event);
  f.renderer.onPhotorealFailed = () => told.push('failed');
  f.inner.drawFrame = () => {
    throw new Error('broken');
  };
  for (let i = 0; i < 4; i++) expect(f.renderer.draw(world, settings('new'))).toBe('failed');
  expect(f.layers.map((l) => l.destroyed)).toEqual([0]);
  expect([f.renderer.photoreal, told]).toEqual([true, []]);
  // A restore is reported; the layer stays until the repair attaches it again.
  f.inner.drawFrame = () => {};
  f.inner.contextRestored();
  expect([told, f.layers.length, f.renderer.pictureLost]).toEqual([['restored'], 1, true]);
  f.state.readiness = 'failed';
  expect(f.renderer.draw(world, settings('new'))).toBe('layer-failed');
  f.state.broken = true;
  expect(() => f.renderer.reattach()).toThrow('no layer');
  expect(f.renderer.draw(world, settings('new'))).toBe('waiting');
  f.state.broken = false;
  f.state.readiness = 'ready';
  f.renderer.reattach();
  expect(f.renderer.draw(world, settings('new'))).toBe('ok');
  expect(f.renderer.pictureLost).toBe(false);
});

test('a restored context gets a new layer and holds the picture until it is ready and drawn', () => {
  const f = stageFixture();
  f.renderer.attachLayer();
  f.renderer.showPhotoreal();
  f.state.readiness = 'wait';
  f.inner.contextRestored();
  expect(f.state.resets).toBe(1);
  expect(f.layers.map((l) => l.destroyed)).toEqual([1, 0]);
  expect(f.order()).toEqual(ATTACHED);
  // The readout of the new layer shows as the old one did.
  expect(f.state.reveals).toBe(2);
  f.renderer.draw(world, settings('new'));
  expect(f.state.draws).toBe(1);
  expect(f.renderer.pictureLost).toBe(true);
  expect(f.canvas.style.opacity).toBe('0');
  expect(f.renderer.present()).toBe(false);
  f.state.readiness = 'ready';
  f.renderer.draw(world, settings('new'));
  expect(f.renderer.pictureLost).toBe(false);
  expect(f.canvas.style.opacity).toBe('');
});

test('a layer that cannot be attached again keeps the run held, not in another look', () => {
  const f = stageFixture();
  f.renderer.attachLayer();
  f.state.broken = true;
  f.inner.contextRestored();
  f.renderer.draw(world, settings('new'));
  expect(f.state.draws).toBe(0);
  expect(f.renderer.pictureLost).toBe(true);
  expect(f.renderer.photoreal).toBe(true);
  // The next restore tries again.
  f.state.broken = false;
  f.inner.contextRestored();
  f.renderer.draw(world, settings('new'));
  expect(f.renderer.pictureLost).toBe(false);
});
