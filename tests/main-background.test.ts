import { StageRuntime } from '../src/game/services/stage-runtime';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';
import { expect, test } from 'bun:test';
import {
  BackgroundParticles,
  BASE_PARTICLE_COUNT,
  MainBackground,
  MAX_PARTICLE_COUNT,
  MIN_PARTICLE_COUNT,
  particleTarget,
} from '../src/game/core/main-background';
import { viewGeometry, windowView } from '../src/game/core/view-geometry';
import paint from '../src/game/data/main-background.json';
import {
  backgroundScale,
  MainBackgroundView,
  particleParallax,
} from '../src/game/render/main-background-view';

/** A canvas stand-in's calls, and the particle pixels its picture holds. */
interface FakeCanvas {
  /** Particle pixels now on the picture, as `x,y`. */
  painted: () => string[];
  /** Every gradient fill (of the kept bare picture): its rectangle. */
  gradientFills: { rect: number[] }[];
  /** Every copy of the bare picture onto the visible one: the destination `x,y,w,h`. */
  copies: { rect: number[] }[];
  /** Every particle fill: `x,y,w,h` and the alpha it was drawn with (fill alpha x global alpha). */
  particleFills: { rect: number[]; alpha: number }[];
  /** The gradients' end points, one entry per `createLinearGradient`. */
  gradients: number[][];
  /** The canvas elements made, with their sizes. */
  canvases: { width: number; height: number }[];
}

/**
 * Runs `body` with a canvas stand-in that keeps the pixels the view paints: a copy of the bare
 * picture (the gradient, kept by the view on a canvas of its own) puts the background back over its
 * rectangle, a particle fill adds a pixel.
 */
function withCanvas(body: (painted: () => string[], fake: FakeCanvas) => void) {
  const pixels = new Set<string>();
  const fake: FakeCanvas = {
    painted: () => [...pixels],
    gradientFills: [],
    copies: [],
    particleFills: [],
    gradients: [],
    canvases: [],
  };
  // The view's own canvas is the first of a view's two, the kept bare picture the second.
  const makeContext = (visible: boolean) => {
    const context = {
      fillStyle: '' as unknown,
      globalAlpha: 1,
      createLinearGradient: (...end: number[]) => {
        fake.gradients.push(end);
        return { addColorStop() {} };
      },
      fillRect(x: number, y: number, w: number, h: number) {
        if (typeof context.fillStyle !== 'string') {
          fake.gradientFills.push({ rect: [x, y, w, h] });
          return;
        }
        const alpha = Number(/\/ ([\d.]+)\)/.exec(context.fillStyle)![1]) * context.globalAlpha;
        fake.particleFills.push({ rect: [x, y, w, h], alpha });
        // A fully clear fill leaves nothing of a particle.
        if (alpha > 0) pixels.add(`${x},${y}`);
      },
      drawImage(_source: unknown, ...a: number[]) {
        if (!visible) return;
        // (source, dx, dy) copies it whole, (source, sx, sy, sw, sh, dx, dy, dw, dh) a part.
        const [dx, dy, dw, dh] = a.length === 2 ? [a[0], a[1], Infinity, Infinity] : a.slice(4);
        fake.copies.push({ rect: [dx, dy, dw, dh] });
        for (const key of [...pixels]) {
          const [px, py] = key.split(',').map(Number);
          if (px >= dx && px < dx + dw && py >= dy && py < dy + dh) pixels.delete(key);
        }
      },
    };
    return context;
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => {
        const context = makeContext(fake.canvases.length % 2 === 0);
        const canvas = { width: 0, height: 0, getContext: () => context };
        fake.canvases.push(canvas);
        return canvas;
      },
    },
  });
  try {
    body(fake.painted, fake);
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
  expect(particleTarget({ width: 1920, height: 1080 })).toBe(126); // 4K at draw size 2
  expect(particleTarget({ width: 20, height: 20 })).toBe(MIN_PARTICLE_COUNT);
  // Above that the count is capped: the cost does not grow with a huge view.
  expect(MAX_PARTICLE_COUNT).toBe(128);
  expect(particleTarget({ width: 2000, height: 1100 })).toBe(MAX_PARTICLE_COUNT); // 133 uncapped
  expect(particleTarget({ width: 5120, height: 2880 })).toBe(MAX_PARTICLE_COUNT); // 2560x1440 at 0.5
  expect(particleTarget({ width: 7680, height: 4320 })).toBe(MAX_PARTICLE_COUNT); // 4K at 0.5
  // Per area it stays within rounding of the original, below the cap.
  for (const [w, h] of [
    [960, 540],
    [1280, 540],
    [683, 384],
    [1500, 800],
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
  withCanvas((painted, fake) => {
    const background = new MainBackground(() => 0.5);
    background.advance();
    const view = new MainBackgroundView(),
      layer = background.layers[0];
    // One canvas holds the picture, and one more the bare gradient it is restored from: no layer
    // bitmaps. The gradient is filled once, on the second.
    expect(fake.canvases).toHaveLength(2);
    expect(fake.gradientFills).toEqual([{ rect: [0, 0, 550, 450] }]);
    // The first draw with a background paints the whole picture: a copy of all of the bare one.
    view.draw(background);
    expect(fake.copies.at(-1)).toEqual({ rect: [0, 0, Infinity, Infinity] });
    const first = fake.copies.length,
      firstParticles = fake.particleFills.length,
      before = painted().sort();
    expect(firstParticles).toBeGreaterThan(0);
    // The same state again: nothing is touched.
    view.draw(background);
    view.draw(background, { x: 0, y: 0 });
    expect(fake.copies).toHaveLength(first);
    expect(fake.particleFills).toHaveLength(firstParticles);
    // One particle moves by a pixel: the pictures of its two pixels are put right, each a copy of
    // that pixel of the bare picture, and the picture is the one a whole paint would give.
    const moved = layer.painted[0];
    background.layers[0].painted = layer.painted.map((p) =>
      p === moved ? { ...p, x: p.x + 1 } : p,
    );
    background.revision++;
    view.draw(background);
    expect(fake.copies.length - first).toBeGreaterThanOrEqual(1);
    expect(fake.copies.length - first).toBeLessThanOrEqual(2);
    for (const { rect } of fake.copies.slice(first)) expect(rect.slice(2)).toEqual([1, 1]);
    // The gradient is not filled again, whole or through a clip.
    expect(fake.gradientFills).toHaveLength(1);
    for (const { rect } of fake.particleFills.slice(firstParticles))
      expect(rect.slice(2)).toEqual([1, 1]);
    // Only the changed pixels' particles are painted again, not the whole layer.
    expect(fake.particleFills.length - firstParticles).toBeLessThanOrEqual(4);
    const after = painted().sort();
    expect(after).not.toEqual(before);
    // What a whole paint of these layers would hold: each layer's last particle per pixel, if opaque.
    const expected = new Set<string>();
    for (const l of background.layers) {
      const last = new Map<string, number>();
      for (const p of l.painted) last.set(`${Math.trunc(p.x)},${Math.trunc(p.y)}`, p.alpha);
      for (const [key, alpha] of last) if (alpha > 0) expected.add(key);
    }
    expect(after).toEqual([...expected].sort());
  });
});

test('the view paints particles anywhere in a wide window and sizes its canvases to it', () => {
  withCanvas((painted) => {
    const background = new MainBackground(() => 0.5),
      layers = background.layers;
    background.setArea({ width: 960, height: 540 });
    background.advance();
    const view = new MainBackgroundView(windowView({ width: 1920, height: 1080, drawSize: 2 }));
    expect(view.size).toEqual({ width: 960, height: 540 });
    // A particle beyond the old 550x450 box is drawn.
    for (const layer of layers)
      layer.painted.forEach((p) => {
        p.x = 900;
        p.y = 500;
      });
    view.draw(background);
    expect(painted()).toEqual(['900,500']);
    // A new view resizes it, and the next draw paints the whole of the new size.
    view.resize(windowView({ width: 390, height: 844, drawSize: 1 }));
    expect(view.size).toEqual({ width: 390, height: 844 });
    for (const layer of layers)
      layer.painted.forEach((p) => {
        p.x = 389;
        p.y = 843;
      });
    view.draw(background);
    expect(painted()).toEqual(['389,843']);
  });
});

test('the gradient is laid over the box and held past it, like the stylesheet', () => {
  withCanvas((_, fake) => {
    new MainBackgroundView();
    new MainBackgroundView(windowView({ width: 1920, height: 1080, drawSize: 2 }));
    const stops = fake.gradients;
    // At 550x450 it is the authored one; in 960x540 it is moved down by the box's top (45).
    expect(stops[0][1]).toBeCloseTo(-0.95);
    expect(stops[0][3]).toBeCloseTo(450.95);
    expect(stops[1][1]).toBeCloseTo(45 - 0.95);
    expect(stops[1][3]).toBeCloseTo(45 + 450.95);
    expect(stops[1][0]).toBeCloseTo(205 + 275);
  });
});

test('the background has at most one canvas pixel per CSS pixel, and the picture at draw size 1 and up is as before', () => {
  const scale = (width: number, height: number, drawSize: number) =>
    backgroundScale(windowView({ width, height, drawSize }));
  // One canvas pixel per stage pixel, as it always was, from draw size 1 up.
  for (const drawSize of [1, 1.5, 2, 3]) expect(scale(1920, 1080, drawSize)).toBe(1);
  expect(backgroundScale(viewGeometry())).toBe(1); // no draw size: the fixtures' 550x450
  // Below draw size 1 a stage pixel is less than a CSS pixel: the canvas is the window's size.
  expect(scale(1920, 1080, 0.5)).toBe(0.5);
  expect(scale(1920, 1080, 0.75)).toBe(0.75);
  withCanvas((_, fake) => {
    for (const [width, height, drawSize] of [
      [1920, 1080, 2],
      [1920, 1080, 0.5],
      [3840, 2160, 0.5],
    ]) {
      const view = new MainBackgroundView(windowView({ width, height, drawSize }));
      // The canvas never has more pixels than the window has CSS pixels, nor than its stage pixels.
      const canvas = fake.canvases.at(-1)!;
      expect(canvas.width * canvas.height).toBeLessThanOrEqual(width * height);
      expect(view.size).toEqual({ width: width / drawSize, height: height / drawSize });
    }
    expect(fake.canvases.at(-1)).toMatchObject({ width: 3840, height: 2160 });
    // A view's canvases are two: the visible one and the kept bare picture, of one size.
    expect(fake.canvases.at(-2)).toMatchObject({ width: 3840, height: 2160 });
    expect(fake.canvases.at(-5)).toMatchObject({ width: 960, height: 540 });
  });
});

test('at a small draw size the particles and the gradient are painted in canvas pixels', () => {
  withCanvas((painted, fake) => {
    const background = new MainBackground(() => 0.5),
      layers = background.layers;
    background.setArea({ width: 3840, height: 2160 });
    background.advance();
    const view = new MainBackgroundView(windowView({ width: 1920, height: 1080, drawSize: 0.5 }));
    expect(view.size).toEqual({ width: 3840, height: 2160 });
    expect(view.canvasScale).toBe(0.5);
    expect(fake.canvases).toHaveLength(2);
    expect(fake.canvases[0]).toMatchObject({ width: 1920, height: 1080 });
    expect(fake.canvases[1]).toMatchObject({ width: 1920, height: 1080 });
    // The gradient runs over the box, in canvas pixels: half the stage pixel numbers.
    expect(fake.gradients[0][1]).toBeCloseTo(((2160 - 450) / 2 - 0.95) * 0.5);
    for (const layer of layers)
      layer.painted.forEach((p) => {
        p.x = 3000;
        p.y = 1000;
      });
    background.revision++;
    view.draw(background);
    expect(painted()).toEqual(['1500,500']);
    // One particle is one canvas pixel, not a stage pixel's quarter of one.
    expect(fake.particleFills.at(-1)!.rect.slice(2)).toEqual([1, 1]);
    // A particle outside the canvas is not painted.
    for (const layer of layers)
      layer.painted.forEach((p) => {
        p.x = 3839;
        p.y = 2159;
      });
    background.revision++;
    view.draw(background);
    expect(painted()).toEqual(['1919,1079']);
  });
});

test('a particle at an alpha is painted at that alpha over the half-alpha layer, a clear one not at all', () => {
  withCanvas((painted, fake) => {
    const background = new MainBackground(() => 0.5),
      layer = background.layers[0];
    background.advance();
    layer.painted = layer.painted.map((p, i) => ({
      ...p,
      alpha: [255, 0, 136][i % 3],
      x: 10 + i,
      y: 10,
    }));
    const view = new MainBackgroundView();
    fake.particleFills.length = 0;
    view.draw(background);
    const alphas = new Set(fake.particleFills.map((f) => f.alpha));
    expect(alphas.has(0.5)).toBe(true); // 255 at the layer's 0.5
    expect(alphas.has(0)).toBe(false);
    expect(alphas.has((136 / 255) * 0.5)).toBe(true);
    expect(painted().length).toBeGreaterThan(0);
  });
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
  world.step({ ...emptyInput(), ...movementFrom({ right: true }) });
  expect(moves).toEqual([{ x: 0.6, y: 0 }]);
  world.jump({ x: 1, y: 0 });
  while (world.transit) world.step(emptyInput());
  expect(moves.every((p) => Math.abs(p.x) < 100 && Math.abs(p.y) < 100)).toBe(true);
  const count = moves.length;
  world.pause();
  world.step(emptyInput());
  expect(moves).toHaveLength(count);
});

test('setLook lays the bare picture out again only for a new look or a new light in the new look', () => {
  const calls: string[] = [];
  const context = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        (..._args: unknown[]) => {
          calls.push(String(name));
          return { addColorStop() {} };
        },
      set: () => true,
    },
  );
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    const view = new MainBackgroundView();
    const relaid = (look: 'classic' | 'new', light: number) => {
      calls.length = 0;
      const changed = view.setLook(look, light);
      // The new look's water is the only thing that draws a radial gradient.
      expect(changed).toBe(calls.includes('createLinearGradient'));
      return { changed, water: calls.includes('createRadialGradient') };
    };
    // Classic is the default: the same look at any light changes nothing.
    expect(relaid('classic', 0.3)).toEqual({ changed: false, water: false });
    expect(relaid('new', 0.5)).toEqual({ changed: true, water: true });
    // Quantised to 0.01.
    expect(relaid('new', 0.504)).toEqual({ changed: false, water: false });
    expect(relaid('new', 0.6)).toEqual({ changed: true, water: true });
    expect(relaid('classic', 0.1)).toEqual({ changed: true, water: false });
    expect(relaid('classic', 0.9)).toEqual({ changed: false, water: false });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
