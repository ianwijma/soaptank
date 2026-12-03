import { expect, test } from 'bun:test';
import { alphaHit, rasterPixels, rasterUrl, type Raster } from '../src/game/assets/raster';
import { composeSymbol } from '../src/game/assets/svg-compose';
import { nextTask, runLoadSteps, timePacer, type LoadPacer } from '../src/game/assets/load-steps';

/** A canvas stand-in that counts how often its pixels and PNG are read. */
function fakeCanvas(width: number, height: number, alpha: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = alpha(x, y);
  const calls = { image: 0, png: 0 };
  const canvas = {
    width,
    height,
    getContext: () => ({
      getImageData: () => {
        calls.image++;
        return { data };
      },
    }),
    toDataURL: () => {
      calls.png++;
      return 'data:image/png;base64,AAAA';
    },
  } as unknown as HTMLCanvasElement;
  return { canvas, data, calls };
}
const raster = (canvas: HTMLCanvasElement): Raster => ({
  canvas,
  x: -3,
  y: -2,
  width: 6,
  height: 4,
  resolution: 2,
});

test('lazy pixels give the same hit results as an eager copy, and are read once', () => {
  // Alpha 16 is a miss, 17 a hit; the left column and bottom row are transparent.
  const { canvas, data, calls } = fakeCanvas(12, 8, (x, y) =>
    x === 0 || y === 7 ? 0 : (x + y) % 3 === 0 ? 16 : (x * 31 + y * 7) % 256,
  );
  const lazy = raster(canvas),
    eager = { ...raster(canvas), pixels: data };
  expect(calls.image).toBe(0);
  let hits = 0;
  for (let x = -4; x <= 3.5; x += 0.25)
    for (let y = -3; y <= 2.5; y += 0.25) {
      const got = alphaHit(lazy, x, y);
      expect(got).toBe(alphaHit(eager, x, y));
      if (got) hits++;
    }
  expect(hits).toBeGreaterThan(0);
  expect(calls.image).toBe(1);
  expect(rasterPixels(lazy)).toBe(rasterPixels(lazy));
  expect(calls.image).toBe(1);
  // Edges: just outside is a miss, the last pixel is read, and nothing is read for a miss.
  expect(alphaHit(lazy, -3.01, 0)).toBe(false);
  expect(alphaHit(lazy, 3, 0)).toBe(false);
});

test('a hit test that misses the bounds does not read the pixels', () => {
  const { canvas, calls } = fakeCanvas(4, 4, () => 255);
  expect(alphaHit(raster(canvas), 100, 100)).toBe(false);
  expect(calls.image).toBe(0);
});

test('a composed leaf still gets its PNG, once, and the raster is not encoded before', () => {
  const { canvas, calls } = fakeCanvas(4, 4, () => 255);
  const leaf = raster(canvas);
  expect(calls.png).toBe(0);
  const source = {
    leaves: new Map([[7, leaf]]),
    art: { shapeBounds: () => undefined, spriteInfo: () => undefined },
    displayList: () => [],
  } as unknown as Parameters<typeof composeSymbol>[0];
  const first = composeSymbol(source, 7)!,
    second = composeSymbol(source, 7)!;
  expect(first.body).toContain('xlink:href="data:image/png;base64,AAAA"');
  expect(second.body).toBe(first.body);
  expect(calls.png).toBe(1);
  expect(rasterUrl(leaf)).toBe('data:image/png;base64,AAAA');
  expect(rasterUrl({ ...leaf, url: '' })).toBe('');
});

const immediate: LoadPacer = { tick: async () => {}, paint: async () => {} };

test('progress starts at 0, never goes back, ends at exactly 1 and counts every step', async () => {
  const seen: number[] = [],
    ran: number[] = [];
  const steps = Array.from({ length: 7 }, (_, i) => ({
    label: `step ${i}`,
    run: i % 2 ? () => void ran.push(i) : async () => void ran.push(i),
  }));
  const reports = await runLoadSteps(steps, (n) => seen.push(n), immediate);
  expect(seen[0]).toBe(0);
  expect(seen.at(-1)).toBe(1);
  expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  expect(seen).toHaveLength(steps.length + 1);
  expect(reports).toBe(seen.length);
  expect(new Set(seen).size).toBe(seen.length);
  expect(ran).toEqual([0, 1, 2, 3, 4, 5, 6]);
});

test('the total is fixed before the first step runs', async () => {
  const seen: [number, number][] = [];
  let done = 0;
  const steps = Array.from({ length: 5 }, () => ({ label: 'x', run: () => void done++ }));
  await runLoadSteps(steps, (n) => seen.push([n, done]), immediate);
  // Each report is done-steps / total: the fraction is exactly steps finished over five.
  for (const [n, finished] of seen) expect(n).toBe(finished / 5);
});

test('no steps report nothing', async () => {
  const seen: number[] = [];
  expect(await runLoadSteps([], (n) => seen.push(n), immediate)).toBe(0);
  expect(seen).toEqual([]);
});

test('a visible page yields only when its time budget is used up', async () => {
  let clock = 0,
    yields = 0;
  const pacer = timePacer(
    10,
    () => clock,
    async () => void yields++,
    () => false,
  );
  for (let i = 0; i < 9; i++) {
    clock += 1;
    await pacer.tick();
  }
  expect(yields).toBe(0);
  clock += 1;
  await pacer.tick();
  expect(yields).toBe(1);
  clock += 5;
  await pacer.tick();
  expect(yields).toBe(1);
});

test('the first paint waits for a frame and then a task', async () => {
  const seen: string[] = [];
  const pacer = timePacer(
    10,
    () => 0,
    async () => void seen.push('task'),
    () => false,
    async () => void seen.push('frame'),
  );
  await pacer.paint();
  expect(seen).toEqual(['frame', 'task']);
});

test('a hidden page does not yield or wait for a frame', async () => {
  let clock = 0,
    waits = 0,
    hidden = true;
  const wait = async () => void waits++;
  const pacer = timePacer(
    10,
    () => clock,
    wait,
    () => hidden,
    wait,
  );
  await pacer.paint();
  clock += 100;
  await pacer.tick();
  expect(waits).toBe(0);
  // Shown again: the budget is long used up, so the next step yields.
  hidden = false;
  await pacer.tick();
  expect(waits).toBe(1);
});

test('a task yield uses scheduler.yield, or a message post where it is missing', async () => {
  let yielded = 0,
    posted = 0;
  class Channel extends MessageChannel {
    constructor() {
      super();
      posted++;
    }
  }
  const scheduler = { yield: async () => void yielded++ };
  await nextTask({ scheduler, MessageChannel: Channel });
  expect([yielded, posted]).toEqual([1, 0]);
  await nextTask({ MessageChannel: Channel });
  await nextTask({ scheduler: {}, MessageChannel: Channel });
  expect([yielded, posted]).toEqual([1, 2]);
});

test('a failing step stops the load and reports the error', async () => {
  const seen: number[] = [];
  const steps = [
    { label: 'a', run: () => {} },
    {
      label: 'b',
      run: () => {
        throw new Error('no poster');
      },
    },
    { label: 'c', run: () => {} },
  ];
  await expect(runLoadSteps(steps, (n) => seen.push(n), immediate)).rejects.toThrow('no poster');
  expect(seen).toEqual([0, 1 / 3]);
});
