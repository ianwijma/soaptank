import { afterEach, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import type { AssetPack } from '../src/game/assets/asset-pack';
import { STARTER } from '../src/game/data/catalog';
import { DEFAULT_HUD_LAYOUT } from '../src/game/core/hud-layout';
import { movementFrom } from '../src/game/core/movement';
import type { Settings } from '../src/game/core/types';
import { GameRenderer } from '../src/game/render/pixi-renderer';
import { tankBubbles } from '../src/game/render/tank-shapes';
import { GamePicture } from '../src/game/services/game-picture';
import { IncompleteFieldGeometryError } from '../src/game/simulation/field-display';
import { spawnPickups } from '../src/game/simulation/pickups';
import { createTank } from '../src/game/simulation/tank';
import { emptyInput, World } from '../src/game/simulation/world';
import { importGameRenderer, TEST_LOOK_MARKER } from '../tools/test-look';
import { TEST_BUBBLE_COLOR, TEST_GROUND_COLOR, TestRenderer } from '../tools/test-look/renderer';

// The light game renderer of the test build (decision 288), on a canvas that records its calls.

const scope = globalThis as unknown as { document?: unknown; window?: unknown };
const saved = { document: scope.document, window: scope.window };
afterEach(() => {
  scope.document = saved.document;
  scope.window = saved.window;
});

const settings = { efficient: false } as Settings;

/** A page with one element to hold canvases, and every canvas made on it. */
function page() {
  const calls: unknown[][] = [],
    onPage: unknown[] = [],
    state = { sizes: 0, made: 0, fillFails: false };
  const context = {
    fillStyle: '',
    fillRect: (...a: number[]) => void calls.push(['ground', context.fillStyle, ...a]),
    beginPath: () => void calls.push(['begin']),
    moveTo() {},
    arc: (...a: number[]) => void calls.push(['arc', ...a]),
    fill() {
      if (state.fillFails) throw new Error('fill failed');
      calls.push(['fill', context.fillStyle]);
    },
    drawImage() {},
  };
  const element = () => {
    state.made++;
    let width = 300,
      height = 150;
    const self = {
      attributes: {} as Record<string, string>,
      style: {} as Record<string, string>,
      dataset: {} as Record<string, string>,
      className: '',
      parentNode: null as unknown,
      get width() {
        return width;
      },
      set width(value: number) {
        width = value;
        state.sizes++;
      },
      get height() {
        return height;
      },
      set height(value: number) {
        height = value;
        state.sizes++;
      },
      setAttribute: (name: string, value: string) => void (self.attributes[name] = value),
      getContext: () => context,
      remove() {
        const at = onPage.indexOf(self);
        if (at >= 0) onPage.splice(at, 1);
      },
    };
    return self;
  };
  const host = { appendChild: (child: unknown) => void onPage.push(child) };
  scope.document = { createElement: element };
  const arcs = () => calls.filter(([name]) => name === 'arc').length;
  return { calls, onPage, state, host: host as unknown as HTMLElement, arcs, element };
}

async function started(world = new World([], [], 4)) {
  const stage = page(),
    renderer = new TestRenderer();
  await renderer.init(stage.host, settings);
  /** Draws and tells how many circles that took. */
  const draw = (alpha = 1) => {
    stage.calls.length = 0;
    renderer.draw(world, settings, alpha);
    return stage.arcs();
  };
  return { ...stage, world, renderer, draw };
}

const playerBubbles = (world: World) => tankBubbles(world.player.design);

test('a draw is the ground and one circle for each bubble of the player', async () => {
  const { world, renderer, calls, onPage, draw } = await started();
  const bubbles = playerBubbles(world).length;
  expect(bubbles).toBeGreaterThan(0);
  expect(draw()).toBe(bubbles);
  expect(calls[0]!.slice(0, 2)).toEqual(['ground', TEST_GROUND_COLOR]);
  expect(calls.filter(([name]) => name === 'begin')).toHaveLength(1);
  expect(calls.filter(([name]) => name === 'fill')).toEqual([['fill', TEST_BUBBLE_COLOR]]);
  expect(renderer.rendered).toBe('live');
  expect(onPage).toEqual([renderer.app.canvas]);
  const canvas = renderer.app.canvas as unknown as { attributes: Record<string, string> };
  expect(canvas.attributes).toEqual({ 'aria-hidden': 'true', 'data-test-look': TEST_LOOK_MARKER });
});

test('the bubbles of a hidden or removed part are not drawn', async () => {
  const { world, draw } = await started();
  const bubbles = playerBubbles(world),
    { key } = world.player.design.parts[bubbles[0]!.part]!,
    own = bubbles.filter((b) => world.player.design.parts[b.part]!.key === key).length;
  for (const set of [world.player.hiddenParts, world.player.removedParts]) {
    set.add(key);
    expect(draw()).toBe(bubbles.length - own);
    set.delete(key);
    expect(draw()).toBe(bubbles.length);
  }
});

/** The circles after the first `skip`, from the middle of the 550x450 view, on a 1/20 px grid. */
const circles = (calls: unknown[][], skip = 0) =>
  calls
    .filter(([name]) => name === 'arc')
    .slice(skip)
    .map(([, x, y, r]) => [(x as number) - 275, (y as number) - 225, r as number]);
/** The same circles, within the 1/20 px grid that places are rounded to. */
function expectCircles(actual: number[][], expected: number[][]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((circle, i) =>
    circle.forEach((value, k) =>
      expect(Math.abs(value - expected[i]![k]!), `circle ${i}, value ${k}`).toBeLessThan(0.06),
    ),
  );
}

test('an enemy is drawn at its place and heading, blended between two steps', async () => {
  const { world, renderer, calls, draw } = await started();
  const enemy = createTank(world.nextId(), STARTER, 'enemy', 0, 0);
  world.attachActor(enemy, world.field);
  const pose = tankBubbles(enemy.design);
  // A turn can only be seen on a bubble that is not at the centre.
  expect(pose.some((b) => Math.hypot(b.x, b.y) > 1)).toBe(true);
  const at = (x: number, y: number, degrees: number) => {
    const turn = (degrees * Math.PI) / 180;
    return pose.map((b) => [
      x + b.x * Math.cos(turn) - b.y * Math.sin(turn),
      y + b.x * Math.sin(turn) + b.y * Math.cos(turn),
      b.r,
    ]);
  };
  const place = (x: number, y: number, degrees: number) => {
    Object.assign(enemy, { x, y, rotation: degrees });
    renderer.frame(world);
  };
  place(100, -60, 0);
  place(140, -40, 90);
  for (const [alpha, expected] of [
    [0, at(100, -60, 0)],
    [0.5, at(120, -50, 45)],
    [1, at(140, -40, 90)],
  ] as const) {
    expect(draw(alpha)).toBe(playerBubbles(world).length + pose.length);
    // The player is painted last.
    expectCircles(circles(calls).slice(0, pose.length), expected);
  }
});

test('XP bubbles are drawn at their size and place, blended between two steps', async () => {
  const { world, renderer, calls, draw } = await started();
  spawnPickups(world, { x: 0, y: 0 }, 56);
  expect(world.pickups).toHaveLength(3);
  const place = (x: number, y: number) => {
    world.pickups.forEach((pickup, i) => Object.assign(pickup, { x: x + 30 * i, y }));
    renderer.frame(world);
  };
  place(-100, 50);
  place(-60, 90);
  const at = (x: number, y: number) => [8, 4, 2].map((r, i) => [x + 30 * i, y, r]);
  for (const [alpha, expected] of [
    [0, at(-100, 50)],
    [0.5, at(-80, 70)],
    [1, at(-60, 90)],
  ] as const) {
    draw(alpha);
    expectCircles(circles(calls, playerBubbles(world).length), expected);
  }
});

test('a field of unknown size fails the draw, as in the real renderer', async () => {
  const world = new World([], [], 5, undefined, undefined, undefined, () => undefined);
  world.editPlayer({ ...STARTER, parts: [{ ...STARTER.parts[0]!, x: 0, y: 0 }] });
  const { renderer, calls } = await started(world);
  expect(() => renderer.draw(world, settings)).toThrow(IncompleteFieldGeometryError);
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  renderer.onContext = () => {};
  renderer.unsee();
  expect(renderer.draw(world, settings)).toBe('failed');
  warn.mockRestore();
  expect(renderer.failure).toBeInstanceOf(IncompleteFieldGeometryError);
  expect(renderer.pictureLost).toBe(true);
  expect(renderer.rendered).toBeNull();
  // The picture that was there stays.
  expect(calls).toEqual([]);
});

test('every draw empties the effect records, also one that keeps a held picture', async () => {
  const { world, renderer, draw } = await started();
  const records = (world as unknown as { fx: unknown[] }).fx;
  renderer.holdBehindScreens = true;
  world.command({ type: 'pause' });
  draw();
  records.push({});
  expect(draw()).toBe(0);
  expect(renderer.rendered).toBeNull();
  expect(records).toHaveLength(0);
});

test('a held picture is kept on pause and painted again after a layout change', async () => {
  const { world, renderer, draw } = await started();
  renderer.holdBehindScreens = true;
  world.command({ type: 'pause' });
  expect(draw()).toBeGreaterThan(0);
  expect(renderer.rendered).toBe('held');
  expect(draw()).toBe(0);
  renderer.setHudLayout({ ...DEFAULT_HUD_LAYOUT });
  expect(draw()).toBeGreaterThan(0);
  renderer.setRenderScale({ cssScale: 2, devicePixelRatio: 1 });
  expect(draw()).toBeGreaterThan(0);
  expect(renderer.app.renderer.resolution).toBe(2);
});

test('after unsee the picture is lost until a whole draw, which builds a held one again', async () => {
  const { world, renderer, draw } = await started();
  renderer.holdBehindScreens = true;
  world.command({ type: 'pause' });
  draw();
  for (const unsee of [() => renderer.unsee(), () => renderer.reattach()]) {
    unsee();
    expect(renderer.pictureLost).toBe(true);
    expect(renderer.present()).toBe(false);
    expect(draw()).toBeGreaterThan(0);
    expect(renderer.pictureLost).toBe(false);
    expect(renderer.present()).toBe(true);
  }
});

test('the lettering and the tank switch as in the real renderer', async () => {
  expect(new TestRenderer().captionsShown).toBe(new GameRenderer({} as AssetPack).captionsShown);
  expect(new TestRenderer().avatarShown).toBe(new GameRenderer({} as AssetPack).avatarShown);
  const { world, renderer, draw } = await started();
  renderer.holdBehindScreens = true;
  world.command({ type: 'pause' });
  draw();
  renderer.captionsHidden = true;
  expect(draw()).toBeGreaterThan(0);
  expect(renderer.captionsShown).toBe(false);
  expect(renderer.avatarShown).toBe(true);
  renderer.avatarHidden = true;
  expect(draw()).toBe(0);
  expect(renderer.avatarShown).toBe(false);
  expect(renderer.rendered).toBe('held');
  // Only out of a held picture.
  world.command({ type: 'resume' });
  expect(draw()).toBeGreaterThan(0);
  expect(renderer.avatarShown).toBe(true);
});

test('the canvas size is only set when it changes', async () => {
  const { renderer, state, draw } = await started();
  const before = state.sizes;
  draw();
  draw();
  expect(state.sizes).toBe(before);
  renderer.setRenderScale({ cssScale: 2, devicePixelRatio: 1 });
  draw();
  expect(state.sizes).toBe(before + 2);
});

test('a failing draw is reported to an owner, and thrown without one', async () => {
  const { world, renderer, state } = await started();
  state.fillFails = true;
  expect(() => renderer.draw(world, settings)).toThrow('fill failed');
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  renderer.onContext = () => {};
  expect(renderer.draw(world, settings)).toBe('failed');
  expect((renderer.failure as Error).message).toBe('fill failed');
  warn.mockRestore();
});

test('destroy leaves nothing on the page, also before init', async () => {
  const { renderer, onPage } = await started();
  renderer.destroy();
  renderer.destroy();
  expect(onPage).toEqual([]);
  expect(renderer.app.canvas.width).toBe(0);
  const stage = page(),
    early = new TestRenderer();
  early.destroy();
  await early.init(stage.host, settings);
  expect(stage.onPage).toEqual([]);
  expect(stage.state.made).toBe(0);
});

test('the test build gives the light renderer unless a spec asks for the real one', async () => {
  scope.window = {};
  expect(await importGameRenderer()).toBe(TestRenderer);
  scope.window = { __soaptankRealRenderer: true };
  expect(await importGameRenderer()).toBe(GameRenderer);
});

test('the owner of the picture starts with the light renderer', async () => {
  const stage = page(),
    world = new World([], [], 4);
  let starts = 0;
  const picture = new GamePicture(
    {
      create: () => new TestRenderer(),
      host: stage.host,
      world,
      settings: () => settings,
      menuOpen: () => false,
      onStarted: () => void starts++,
    },
    {
      now: () => 0,
      later: () => () => {},
      hidden: () => false,
      onVisibility: () => () => {},
      onInput: () => () => {},
      createCanvas: () => stage.element() as unknown as HTMLCanvasElement,
    },
  );
  picture.start();
  await new Promise((resolve) => setTimeout(resolve, 0));
  world.step({ ...emptyInput(), ...movementFrom({ right: true }) });
  picture.frame();
  picture.draw(0.5);
  expect(starts).toBe(1);
  expect(picture.held).toBe(false);
  picture.destroy();
  expect(stage.onPage).toEqual([]);
});

/** The files of `entry`'s import graph that import Pixi. */
async function pixiImporters(entry: string) {
  const importers: string[] = [];
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, '..', entry)],
    target: 'browser',
    plugins: [
      {
        name: 'pixi-importers',
        setup(build) {
          build.onResolve({ filter: /^@?pixi/ }, ({ path, importer }) => {
            importers.push(importer);
            return { path, external: true };
          });
        },
      },
    ],
  });
  expect(built.success).toBe(true);
  return importers;
}

test('nothing of Pixi is in the light renderer', async () => {
  // The control: the same look does find Pixi behind the real one.
  expect((await pixiImporters('src/game/render/pixi-renderer.ts')).length).toBeGreaterThan(0);
  expect(await pixiImporters('tools/test-look/renderer.ts')).toEqual([]);
});
