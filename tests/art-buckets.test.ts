import { expect, test } from 'bun:test';
import {
  ArtBuckets,
  backgroundPacer,
  type ArtBucketsOptions,
  type LeafArt,
} from '../src/game/assets/art-buckets';
import { AssetPack } from '../src/game/assets/asset-pack';
import { alphaHit, type Raster } from '../src/game/assets/raster';
import { ARTWORK_MEMORY_BUDGET, ARTWORK_RETRY_MS } from '../src/game/render/sharpness';

// Rasters here are plain objects with a canvas stand-in: `releaseRaster` zeroes its size, so a raster
// is alive while its canvas has pixels. The recipe itself (drawing at a scale) is the browser tests'.
const made: Raster[] = [];
const live = () => made.filter((r) => r.canvas.width > 0);
function fake(scale: number, alpha = 255): Raster {
  const width = 4 * scale,
    height = 4 * scale,
    data = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = alpha;
  const raster = {
    canvas: {
      width,
      height,
      getContext: () => ({ getImageData: () => ({ data }) }),
    } as unknown as HTMLCanvasElement,
    x: -2,
    y: -2,
    width: 4,
    height: 4,
    resolution: scale,
  };
  made.push(raster);
  return raster;
}
function fill(leaves: LeafArt, scale: number) {
  for (const id of [7, 8, 9]) leaves.set(id, fake(scale));
}

/** A pack with a base, a fake recipe that waits on `gates`, and timers the test fires by hand. */
function setup(extra: Partial<ArtBucketsOptions> = {}) {
  made.length = 0;
  const base = new AssetPack();
  fill(base.leaves, 2);
  // A part of the base with a hit pattern, as the editor reads it.
  base.frames.set(1001, [fake(2, 200)]);
  base.frames.set(2001, [fake(2)]);
  const baseCount = live().length;
  const timers: { id: number; fn: () => void }[] = [];
  let ids = 0;
  const fake_timers = {
    setTimeout: (fn: () => void) => {
      timers.push({ id: ++ids, fn });
      return ids;
    },
    clearTimeout: (id: number) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
  };
  const gates = new Map<number, () => void>();
  const log = { builds: [] as number[], swaps: [] as number[], released: [] as Raster[] };
  const buckets = new ArtBuckets(base, {
    timers: fake_timers as never,
    build: async (scale, into) => {
      log.builds.push(scale);
      await new Promise<void>((resolve) => gates.set(scale, resolve));
      fill(into, scale); // even when stopped: the pictures a stopped drawing made must be released
    },
    onSwap: (bucket) => log.swaps.push(bucket),
    onRelease: (rasters) => log.released.push(...rasters),
    ...extra,
  });
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return {
    base,
    baseCount,
    buckets,
    log,
    flush,
    pending: () => timers.length,
    /** Let the settle time pass. */
    fire: () => timers.splice(0).forEach((t) => t.fn()),
    /** Let the drawing at `scale` finish. */
    async finish(scale: number) {
      await flush();
      gates.get(scale)?.();
      gates.delete(scale);
      await flush();
    },
    /** Ask for a bucket, let it settle and finish. */
    async go(bucket: number) {
      buckets.request(bucket);
      this.fire();
      await this.finish(bucket);
    },
  };
}

test('a bucket change draws the leaves and the game views switch to them together', async () => {
  const s = setup();
  expect(s.buckets.bucket).toBe(2);
  expect(s.buckets.view.leaves).toBe(s.base.leaves); // the base is the smallest bucket
  await s.go(4);
  expect(s.buckets.bucket).toBe(4);
  expect(s.log.swaps).toEqual([4]);
  for (const id of [7, 8, 9]) expect(s.buckets.view.leaves.get(id)!.resolution).toBe(4);
  expect(s.buckets.extraRasters).toHaveLength(3);
  // Part pictures are not drawn again, and the pack the editor holds still has its 2x leaves.
  expect(s.buckets.view.part(1001)).toBe(s.base.part(1001));
  expect(s.base.leaves.get(7)!.resolution).toBe(2);
});

test('the old bucket is released, so live pictures stay bounded over many changes', async () => {
  const s = setup();
  const sizes: number[] = [];
  for (const bucket of [4, 8, 2, 4, 8, 4, 2, 8]) {
    await s.go(bucket);
    expect(s.buckets.bucket).toBe(bucket);
    // The base, plus the bucket in use (none at 2: the base is it).
    sizes.push(live().length);
    expect(live().length).toBe(s.baseCount + (bucket === 2 ? 0 : 3));
  }
  expect(Math.max(...sizes)).toBe(s.baseCount + 3);
  // Everything the game stopped using was handed to the renderer to destroy its textures.
  const retired = made.filter((r) => r.canvas.width === 0);
  expect(retired.length).toBe(made.length - live().length);
  for (const r of retired) expect(s.log.released).toContain(r);
  for (const r of live()) expect(s.log.released).not.toContain(r);
});

test('a change that is superseded before it finishes is abandoned and leaks nothing', async () => {
  const s = setup();
  s.buckets.request(4);
  s.fire();
  await s.flush();
  expect(s.log.builds).toEqual([4]);
  // The window moved again while 4 was still being drawn.
  s.buckets.request(8);
  s.fire();
  await s.flush();
  expect(s.log.builds).toEqual([4, 8]);
  await s.finish(4); // the abandoned drawing ends: nothing is switched to
  expect(s.buckets.bucket).toBe(2);
  expect(s.log.swaps).toEqual([]);
  expect(live().length).toBe(s.baseCount);
  await s.finish(8);
  expect(s.buckets.bucket).toBe(8);
  expect(live().length).toBe(s.baseCount + 3);
  expect(s.log.swaps).toEqual([8]);
});

test('asking for the bucket the game has cancels the change in progress', async () => {
  const s = setup();
  s.buckets.request(4);
  s.fire();
  await s.flush();
  s.buckets.request(2);
  await s.finish(4);
  expect(s.buckets.bucket).toBe(2);
  expect(s.log.swaps).toEqual([]);
  expect(live().length).toBe(s.baseCount);
});

test('a wanted bucket must stay wanted before any work starts (a drag across a threshold)', async () => {
  const s = setup();
  s.buckets.request(4);
  expect(s.pending()).toBe(1);
  s.buckets.request(2);
  expect(s.pending()).toBe(0);
  s.buckets.request(4);
  s.buckets.request(8);
  expect(s.pending()).toBe(1); // one timer, restarted
  s.fire();
  await s.flush();
  expect(s.log.builds).toEqual([8]);
  await s.finish(8);
  // Asking again for what is wanted starts nothing.
  s.buckets.request(8);
  expect(s.pending()).toBe(0);
});

test('the hysteresis follows the bucket the game has, not the last one decided', async () => {
  const s = setup();
  const follow = (resolution: number) =>
    s.buckets.follow({
      resolution,
      magnification: 1,
      maxTextureSize: 16384,
      sizes: [{ width: 4, height: 4 }],
      baseBytes: 0,
      budget: ARTWORK_MEMORY_BUDGET,
    });
  // A drag crosses 2 for one frame and settles below it: 2 is enough, 4 is never drawn.
  follow(2.25);
  expect(s.pending()).toBe(1);
  follow(1.9);
  expect(s.pending()).toBe(0);
  s.fire();
  await s.flush();
  expect(s.log.builds).toEqual([]);
  expect(s.buckets.bucket).toBe(2);
  // Once the game has 4, the same 1.9 keeps it.
  follow(2.25);
  s.fire();
  await s.finish(4);
  follow(1.9);
  expect(s.pending()).toBe(0);
  expect(s.buckets.bucket).toBe(4);
});

test('the base the editor reads is never released and its hit tests do not change', async () => {
  const s = setup();
  const part = s.base.part(1001),
    leaves = [...s.base.leaves.values()];
  const hits = () => {
    const out: boolean[] = [];
    for (let x = -3; x <= 3; x += 0.25)
      for (let y = -3; y <= 3; y += 0.25) out.push(alphaHit(part, x, y));
    return out;
  };
  const before = hits();
  expect(before.some(Boolean)).toBe(true);
  for (const bucket of [4, 8, 2, 4, 2]) await s.go(bucket);
  s.buckets.dispose();
  expect(hits()).toEqual(before);
  expect(s.base.part(1001)).toBe(part);
  expect([...s.base.leaves.values()]).toEqual(leaves);
  expect(part.canvas.width).toBe(8);
  for (const r of [part, ...leaves]) expect(s.log.released).not.toContain(r);
  expect(s.baseCount).toBe(live().length);
});

/** A recipe that draws one leaf and then fails at the scales in `bad`; a fake clock. */
function failing(bad: Set<number>) {
  const clock = { now: 0 },
    builds: number[] = [];
  const s = setup({
    now: () => clock.now,
    build: async (scale, into) => {
      builds.push(scale);
      if (!bad.has(scale)) return fill(into, scale);
      into.set(7, fake(scale)); // part of the bucket was drawn before it failed
      throw new Error('no canvas');
    },
  });
  /** The renderer asks every frame; each frame here also lets a settle timer run out. */
  const frames = async (bucket: number, count = 5) => {
    for (let i = 0; i < count; i++) {
      s.buckets.request(bucket);
      s.fire();
      await s.flush();
    }
  };
  return { s, clock, builds, frames };
}

test('a failed drawing is not repeated until the request changes or a long time has passed', async () => {
  const warn = console.warn;
  let warnings = 0;
  console.warn = () => warnings++;
  try {
    const bad = new Set([8]),
      { s, clock, builds, frames } = failing(bad);
    await frames(8, 50);
    expect(builds).toEqual([8]);
    expect(s.buckets.bucket).toBe(2);
    expect(live().length).toBe(s.baseCount); // what the failed drawing made is released
    clock.now = ARTWORK_RETRY_MS - 1;
    await frames(8);
    expect(builds).toEqual([8]);
    clock.now = ARTWORK_RETRY_MS;
    await frames(8);
    expect(builds).toEqual([8, 8]);
    // Another request, then this one again: it is tried once more.
    await frames(2);
    await frames(8);
    expect(builds).toEqual([8, 8, 8]);
    expect(warnings).toBe(1);
    expect(ARTWORK_RETRY_MS).toBeGreaterThanOrEqual(30_000);
  } finally {
    console.warn = warn;
  }
});

test('a failed drawing falls back to the largest bucket that worked', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const bad = new Set<number>(),
      { s, builds, frames } = failing(bad);
    await frames(4);
    await frames(2);
    expect(builds).toEqual([4]);
    bad.add(8);
    await frames(8);
    expect(builds).toEqual([4, 8, 4]);
    expect(s.buckets.bucket).toBe(4);
    expect(live().length).toBe(s.baseCount + 3);
    // The fallback failing too ends at the base, without going round.
    await frames(2);
    bad.add(4);
    builds.length = 0;
    await frames(8, 20);
    expect(builds).toEqual([8, 4]);
    expect(s.buckets.bucket).toBe(2);
  } finally {
    console.warn = warn;
  }
});

test('a bucket is uploaded ahead of the switch, and an abandoned upload is dropped', async () => {
  const uploads: { resolutions: number[]; done: () => void }[] = [];
  const s = setup({
    prepare: (rasters) =>
      new Promise<void>((done) =>
        uploads.push({ resolutions: rasters.map((r) => r.resolution), done }),
      ),
  });
  await s.go(4);
  expect(uploads[0].resolutions).toEqual([4, 4, 4]);
  expect(s.buckets.bucket).toBe(2); // drawn, but not switched to until the upload ends
  uploads[0].done();
  await s.flush();
  expect(s.buckets.bucket).toBe(4);
  // Going back to the base uploads it too; abandoned, its textures go and its pixels stay.
  s.buckets.request(2);
  s.fire();
  await s.flush();
  expect(uploads[1].resolutions).toEqual([2, 2, 2]);
  s.log.released.length = 0;
  s.buckets.request(4);
  uploads[1].done();
  await s.flush();
  expect(s.log.released).toEqual([...s.base.leaves.values()]);
  expect(live().length).toBe(s.baseCount + 3);
  expect(s.buckets.bucket).toBe(4);
});

test('disposing releases the bucket in use and points the views back at the base', async () => {
  const s = setup();
  await s.go(8);
  expect(live().length).toBe(s.baseCount + 3);
  s.buckets.dispose();
  expect(live().length).toBe(s.baseCount);
  expect(s.buckets.view.leaves).toBe(s.base.leaves);
  s.buckets.request(4); // ignored once disposed
  expect(s.pending()).toBe(0);
});

test('a bucket change still yields in a hidden page, so it never blocks in one piece', async () => {
  const scope = globalThis as unknown as Record<string, unknown>;
  const saved = { document: scope.document, scheduler: scope.scheduler };
  let yields = 0;
  scope.document = { hidden: true };
  scope.scheduler = {
    yield: async () => {
      yields++;
    },
  };
  try {
    const pacer = backgroundPacer();
    const end = performance.now() + 8;
    while (performance.now() < end); // more than the 6 ms budget
    await pacer.tick();
    expect(yields).toBe(1);
  } finally {
    scope.document = saved.document;
    scope.scheduler = saved.scheduler;
  }
});
