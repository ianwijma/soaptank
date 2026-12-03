import { StageRuntime } from '../src/game/services/stage-runtime';
import { World, emptyInput } from '../src/game/simulation/world';
import { expect, test } from 'bun:test';
import {
  BackgroundParticles,
  BASE_PARTICLE_COUNT,
  MainBackground,
  MIN_PARTICLE_COUNT,
  particleTarget,
} from '../src/game/core/main-background';
import { windowView } from '../src/game/core/view-geometry';
import paint from '../src/game/data/main-background.json';
import { MainBackgroundView, particleParallax } from '../src/game/render/main-background-view';

/** Runs `body` with a canvas stand-in that keeps the pixels the view uploads. */
function withCanvas(body: (painted: () => string[]) => void) {
  let pixels: string[] = [];
  const context = {
    createImageData: (width: number, height: number) => ({
      width,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: ({ width, data }: ImageData) => {
      pixels = [];
      for (let i = 3; i < data.length; i += 4)
        if (data[i]) pixels.push(`${((i - 3) / 4) % width},${Math.floor((i - 3) / 4 / width)}`);
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage() {},
    fillRect() {},
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    body(() => pixels);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('the view draws particles on by their parallax share of the lag, unless stopped', () => {
  withCanvas((painted) => {
    const background = new MainBackground(() => 0.5);
    background.advance();
    const view = new MainBackgroundView(),
      lag = { x: 40, y: -20 },
      layer = background.layers[1];
    const expected = (x: number, y: number) =>
      [
        ...new Set(
          layer.painted.map((p) => {
            const share = particleParallax(p.z);
            return `${Math.trunc(p.x + x * share)},${Math.trunc(p.y + y * share)}`;
          }),
        ),
      ].sort();
    view.draw(background);
    expect(painted().sort()).toEqual(expected(0, 0));
    view.draw(background, lag);
    expect(painted().sort()).toEqual(expected(lag.x, lag.y));
    expect(expected(lag.x, lag.y)).not.toEqual(expected(0, 0));
    background.stop();
    view.draw(background, lag);
    expect(painted().sort()).toEqual(expected(0, 0));
  });
});

test('Main shape356 retains its authored gradient matrix and duplicate end stops', () => {
  expect(paint.symbol).toBe(357);
  const m = paint.fill.matrix;
  expect(-819.2 * m.b + m.ty / 20).toBeCloseTo(-0.95);
  expect(819.2 * m.b + m.ty / 20).toBeCloseTo(450.95);
  expect(paint.fill.stops.map((stop) => [stop.ratio, stop.color])).toEqual([
    [0, [7, 163, 180]],
    [255, [6, 61, 96]],
    [255, [120, 69, 103]],
  ]);
});

test('background construction, previous visited count and counter produce the overfill', () => {
  const layer = new BackgroundParticles(() => 0.5);
  expect(layer.particles).toHaveLength(5);
  expect(layer.painted).toHaveLength(0); // constructors create nodes, not bitmap pixels
  layer.advance();
  expect(layer.particles).toHaveLength(20); // previous length is0, not current list length5
  expect(layer.painted[0]).toMatchObject({ x: 275, y: 225, z: -0.7, alpha: 136 });
  for (let i = 0; i < 4; i++) layer.advance();
  expect(layer.particles).toHaveLength(20);
  layer.advance(); // counter5
  expect(layer.particles).toHaveLength(21);
  for (let i = 0; i < 5; i++) layer.advance(); // counter10
  expect(layer.particles).toHaveLength(22);
});

test('particle construction preserves draw order, duplicate BB alpha and insertion after the head', () => {
  const draws = [
    0, 0.75, 0, 0.1, 0.2, 0.3, 0.5, 0.5, 0.25, 0.2, 0.3, 0.4, 0.5, 0.5, 0.31, 0.3, 0.4, 0.5, 0.5,
    0.5, 0.99, 0.4, 0.5, 0.6, 0.5, 0.5, 0.5, 0.5, 0.6, 0.7,
  ];
  let cursor = 0;
  const layer = new BackgroundParticles(() => draws[cursor++]);
  expect(cursor).toBe(30);
  expect(layer.particles[0]).toMatchObject({
    vx: -0.25,
    vy: 0.125,
    x: 55,
    y: 90,
    z: -0.5,
    alpha: 255,
  });
  expect(layer.particles.map((p) => p.x)).toEqual([55, 275, 220, 165, 110]);
  expect(layer.particles.map((p) => p.alpha)).toEqual([255, 136, 0, 187, 187]);
});

test('dead-next unlink precedes random pruning and consumes no pruning draw for that node', () => {
  let calls = 0;
  const layer = new BackgroundParticles(() => {
    calls++;
    return 0.5;
  });
  layer.advance();
  layer.advance();
  const removed = layer.particles[1],
    before = calls;
  removed.dead = true;
  layer.advance(); // counter2:19 visited nodes,18 next checks, one already dead
  expect(layer.particles).not.toContain(removed);
  expect(layer.painted).toHaveLength(19);
  expect(calls - before).toBe(17);
});

test('camera parallax scales by negative particle depth and consumes its shift once', () => {
  const layer = new BackgroundParticles(() => 0.5);
  layer.move(10, -5);
  layer.advance();
  const p = layer.particles[0];
  expect(p.x).toBeCloseTo(275 - 4 / 0.65);
  expect(p.y).toBeCloseTo(225 + 2 / 0.65);
  const x = p.x;
  layer.advance();
  expect(p.x).toBe(x);
});

test('transparent particles paint once, then unlink; bounds never wrap', () => {
  const layer = new BackgroundParticles(() => 0.99);
  layer.advance();
  expect(layer.painted).toHaveLength(20);
  expect(layer.painted.every((p) => p.alpha === 0 && p.dead)).toBe(true);
  expect(layer.particles).toHaveLength(19); // only the marked head is removed at Update end
  layer.advance();
  expect(layer.painted).toHaveLength(10); // next-node unlink skips alternate dead nodes
  const edge = new BackgroundParticles(() => 0.5);
  edge.move(1000, 0);
  edge.advance();
  expect(edge.painted.every((p) => p.x < 0 && p.dead)).toBe(true);
});

test('Main has two identical layers and efficiency freezes their pixels and frame counter', () => {
  const background = new MainBackground(() => 0.5);
  background.advance();
  expect(background.layers[0].painted).toEqual(background.layers[1].painted);
  const previous = background.layers[0].painted;
  background.efficient = true;
  background.advance();
  background.running = true; // ordinary resume cannot override the efficiency latch
  background.advance();
  expect(background.layers[0].painted).toBe(previous);
  expect(background.revision).toBe(1);
  background.efficient = false;
  background.running = false;
  background.advance();
  expect(background.revision).toBe(1);
  background.running = true;
  background.advance();
  expect(background.revision).toBe(2);
});

/** A small seeded source with the full range, so particles spread over any area. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

test('the particle target is the original density per area: 15 at 550x450, more in a wider window', () => {
  expect(particleTarget({ width: 550, height: 450 })).toBe(BASE_PARTICLE_COUNT);
  expect(BASE_PARTICLE_COUNT).toBe(15);
  expect(particleTarget({ width: 960, height: 540 })).toBe(31); // 1920x1080 at draw size 2
  expect(particleTarget({ width: 1280, height: 540 })).toBe(42); // 2560x1080 at 2
  expect(particleTarget({ width: 390, height: 844 })).toBe(20); // a phone upright at 1
  expect(particleTarget({ width: 5120, height: 2880 })).toBe(894); // 2560x1440 at 0.5
  expect(particleTarget({ width: 20, height: 20 })).toBe(MIN_PARTICLE_COUNT);
  // Per area it stays within rounding of the original.
  for (const [w, h] of [
    [960, 540],
    [1280, 540],
    [683, 384],
    [3440, 1440],
  ]) {
    const perArea = (particleTarget({ width: w, height: h }) * 550 * 450) / (w * h);
    // Rounding to whole particles moves it by at most half a particle's worth of area.
    expect(Math.abs(perArea - 15)).toBeLessThanOrEqual((0.5 * (550 * 450)) / (w * h) + 1e-9);
  }
});

test('an area of 550x450 changes nothing: the same draws give the same particles', () => {
  const plain = new BackgroundParticles(seeded(7)),
    sized = new BackgroundParticles(seeded(7));
  sized.setArea({ width: 550, height: 450 });
  for (let i = 0; i < 60; i++) {
    plain.advance();
    sized.advance();
    expect(sized.painted).toEqual(plain.painted);
  }
});

test('particles are born over the whole area, die at its edge, and fill it to its density', () => {
  const area = { width: 1280, height: 540 },
    layer = new BackgroundParticles(seeded(11));
  layer.setArea(area);
  let beyondOldBox = 0,
    most = 0;
  for (let i = 0; i < 400; i++) {
    layer.advance();
    for (const p of layer.painted) {
      if (!p.dead) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(area.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(area.height);
      }
      if (p.x > 550 || p.y > 450) beyondOldBox++;
    }
    most = Math.max(most, layer.painted.length);
  }
  // Particles live well past the old box edge: it is no edge of the picture.
  expect(beyondOldBox).toBeGreaterThan(100);
  expect(most).toBeGreaterThanOrEqual(particleTarget(area));
});

test('a smaller area takes the particles outside it with it', () => {
  const layer = new BackgroundParticles(seeded(3));
  layer.setArea({ width: 1000, height: 800 });
  for (let i = 0; i < 50; i++) layer.advance();
  layer.setArea({ width: 300, height: 200 });
  layer.advance();
  for (const p of layer.painted) if (p.x > 300 || p.y > 200) expect(p.dead).toBe(true);
});

test('after the first paint the view paints only the pixels that changed, and nothing when none did', () => {
  const calls = { put: [] as unknown[][], draws: 0, clipped: [] as number[][] };
  let clip: number[][] = [];
  const context = {
    createImageData: (width: number, height: number) => ({
      width,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: (...args: unknown[]) => calls.put.push(args.slice(1)),
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: () => calls.draws++,
    fillRect() {},
    save() {},
    restore() {
      calls.clipped.push(...clip);
      clip = [];
    },
    beginPath() {},
    rect: (...r: number[]) => clip.push(r),
    clip() {},
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    const background = new MainBackground(() => 0.5);
    background.advance();
    const view = new MainBackgroundView();
    view.draw(background);
    const first = calls.draws,
      layer = background.layers[0];
    expect(calls.put.length).toBe(2); // one whole bitmap per layer
    // The same state again: nothing is touched.
    calls.put.length = 0;
    view.draw(background);
    view.draw(background, { x: 0, y: 0 });
    expect(calls.put).toEqual([]);
    expect(calls.draws).toBe(first);
    // One particle moves by a pixel: one pixel is set free and one painted, in one layer's bitmap,
    // and three draws put the picture back through them.
    const moved = layer.painted[0];
    background.layers[0].painted = layer.painted.map((p) =>
      p === moved ? { ...p, x: p.x + 1 } : p,
    );
    background.revision++;
    view.draw(background);
    expect(calls.put.length).toBeGreaterThanOrEqual(1);
    expect(calls.put.length).toBeLessThanOrEqual(2);
    for (const args of calls.put) expect(args.slice(-2)).toEqual([1, 1]);
    expect(calls.draws - first).toBe(3);
    expect(calls.clipped.length).toBeLessThanOrEqual(2);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('the view paints particles anywhere in a wide window and sizes its canvases to it', () => {
  withCanvas((painted) => {
    const background = new MainBackground(() => 0.5),
      layer = background.layers[1];
    background.setArea({ width: 960, height: 540 });
    background.advance();
    const view = new MainBackgroundView(windowView({ width: 1920, height: 1080, drawSize: 2 }));
    expect(view.size).toEqual({ width: 960, height: 540 });
    // A particle beyond the old 550x450 box is drawn.
    layer.painted.forEach((p) => {
      p.x = 900;
      p.y = 500;
    });
    view.draw(background);
    expect(painted()).toEqual(['900,500']);
    // A new view resizes it, and the next draw paints the whole of the new size.
    view.resize(windowView({ width: 390, height: 844, drawSize: 1 }));
    expect(view.size).toEqual({ width: 390, height: 844 });
    layer.painted.forEach((p) => {
      p.x = 389;
      p.y = 843;
    });
    view.draw(background);
    expect(painted()).toEqual(['389,843']);
  });
});

test('the gradient is laid over the box and held past it, like the stylesheet', () => {
  const stops: [number, number, number, number][] = [];
  const context = {
    createImageData: (width: number, height: number) => ({
      width,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData() {},
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      stops.push([x0, y0, x1, y1]);
      return { addColorStop() {} };
    },
    drawImage() {},
    fillRect() {},
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    new MainBackgroundView();
    new MainBackgroundView(windowView({ width: 1920, height: 1080, drawSize: 2 }));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
  // At 550x450 it is the authored one; in 960x540 it is moved down by the box's top (45).
  expect(stops[0][1]).toBeCloseTo(-0.95);
  expect(stops[0][3]).toBeCloseTo(450.95);
  expect(stops[1][1]).toBeCloseTo(45 - 0.95);
  expect(stops[1][3]).toBeCloseTo(45 + 450.95);
  expect(stops[1][0]).toBeCloseTo(205 + 275);
});

test('efficiency Off forcibly resumes a paused background, including repeated Off actions', () => {
  const background = new MainBackground(() => 0.5);
  background.stop();
  background.advance();
  expect(background.revision).toBe(0);
  background.efficient = false;
  background.advance();
  expect(background.revision).toBe(1);
  background.efficient = true;
  background.resume();
  background.advance();
  expect(background.revision).toBe(1);
  background.efficient = false;
  background.advance();
  expect(background.revision).toBe(2);
  background.stop();
  background.efficient = false;
  background.advance();
  expect(background.revision).toBe(3);
});

test('stage runs the background after Main listeners, and movement reports no arrival teleport', () => {
  const stage = new StageRuntime();
  stage.subscribe({
    mainStep: () => {
      expect(stage.background.revision).toBe(0);
      stage.background.move(1, 2);
    },
  });
  stage.advance(20);
  expect(stage.background.revision).toBe(1);
  const world = new World([], [], 123);
  const moves: { x: number; y: number }[] = [];
  world.onCameraMove = (x, y) => moves.push({ x, y });
  world.step({ ...emptyInput(), right: true });
  expect(moves).toEqual([{ x: 0.6, y: 0 }]);
  world.jump({ x: 1, y: 0 });
  while (world.transit) world.step(emptyInput());
  expect(moves.every((p) => Math.abs(p.x) < 100 && Math.abs(p.y) < 100)).toBe(true);
  const count = moves.length;
  world.pause();
  world.step(emptyInput());
  expect(moves).toHaveLength(count);
});
