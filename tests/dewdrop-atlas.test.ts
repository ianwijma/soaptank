import { expect, test } from 'bun:test';
import {
  DEWDROP_ATLAS_ENTRIES,
  DEWDROP_SIZE_CLASSES,
  DewdropAtlas,
  bucketLight,
  composePremultiplied,
  layoutDewdropAtlas,
  lightBucket,
  sizeClassFor,
  type AtlasCanvas,
} from '../src/game/render/dewdrop-atlas';

test('lightBucket rounds to nine steps and clamps', () => {
  expect(lightBucket(0)).toBe(0);
  expect(lightBucket(0.06)).toBe(0);
  expect(lightBucket(0.07)).toBe(1);
  expect(lightBucket(0.5)).toBe(4);
  expect(lightBucket(1)).toBe(8);
  expect(lightBucket(-3)).toBe(0);
  expect(lightBucket(9)).toBe(8);
  expect(bucketLight(4)).toBe(0.5);
});

test('sizeClassFor picks the smallest class that covers the radius', () => {
  expect(sizeClassFor(1)).toBe(0);
  expect(sizeClassFor(12)).toBe(0);
  expect(sizeClassFor(13)).toBe(1);
  expect(sizeClassFor(500)).toBe(DEWDROP_SIZE_CLASSES.length - 1);
});

test('layout packs ten frames without overlap inside the canvas', () => {
  const { width, height, frames } = layoutDewdropAtlas();
  expect(frames.length).toBe(10);
  expect(width % 4).toBe(0);
  expect(height % 4).toBe(0);
  for (const f of frames) {
    expect(f.x).toBeGreaterThanOrEqual(0);
    expect(f.y).toBeGreaterThanOrEqual(0);
    expect(f.x + f.w).toBeLessThanOrEqual(width);
    expect(f.y + f.h).toBeLessThanOrEqual(height);
    expect(f.w).toBeGreaterThanOrEqual(2 * 1.3 * f.radius);
  }
  frames.forEach((a, i) =>
    frames.slice(i + 1).forEach((b) => {
      const apart =
        a.x + a.w + 2 <= b.x ||
        b.x + b.w + 2 <= a.x ||
        a.y + a.h + 2 <= b.y ||
        b.y + b.h + 2 <= a.y;
      expect(apart).toBe(true);
    }),
  );
});

test('composePremultiplied adds the glow share and keeps the normal alpha', () => {
  // pixel 0: normal only; 1: glow only; 2: both; 3: glow sum clamps
  const a = [200, 100, 0, 255, 0, 0, 0, 0, 100, 100, 100, 128, 10, 10, 10, 255];
  const b = [0, 0, 0, 0, 50, 60, 70, 255, 100, 0, 200, 128, 255, 255, 255, 255];
  expect([...composePremultiplied(a, b)]).toEqual([
    200, 100, 0, 255, 50, 60, 70, 0, 100, 50, 151, 128, 255, 255, 255, 255,
  ]);
  // without a glow canvas only the premultiplied normal share remains
  expect([...composePremultiplied(a, null)]).toEqual([
    200, 100, 0, 255, 0, 0, 0, 0, 50, 50, 50, 128, 10, 10, 10, 255,
  ]);
});

// A context that accepts every call; the real drawing needs a browser.
const stubContext: any = new Proxy(function () {}, {
  get: (_, key) =>
    typeof key === 'symbol'
      ? undefined
      : key === 'globalAlpha'
        ? 1
        : key === 'getImageData'
          ? (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : stubContext,
  set: () => true,
  apply: () => stubContext,
});

function makeAtlas(maxBuckets?: number) {
  const log = { canvases: 0, destroyed: 0 };
  const atlas = new DewdropAtlas<{ destroy(): void }>({
    maxBuckets,
    createCanvas: (width, height): AtlasCanvas => {
      log.canvases++;
      return { width, height, getContext: () => stubContext };
    },
    makeTexture: () => ({ destroy: () => void log.destroyed++ }),
  });
  return { atlas, log };
}

const PLAYER = 0x0aa0c8;
const ENEMY = 0xd85a28;

test('atlas bakes lazily once per bucket and colour', () => {
  const { atlas, log } = makeAtlas();
  expect(atlas.bakeCount).toBe(0);
  const first = atlas.frames(0.5, PLAYER);
  expect(Object.keys(first.body).length).toBe(5);
  expect(Object.keys(first.film).length).toBe(5);
  expect(atlas.frames(0.51, PLAYER)).toBe(first);
  expect(atlas.bakeCount).toBe(1);
  expect(log.canvases).toBe(2); // normal canvas and glow canvas
  expect(atlas.has(1, PLAYER)).toBe(false);
  atlas.frames(1, PLAYER);
  expect(log.canvases).toBe(3); // full light has no glow share
  expect(atlas.has(0.5, PLAYER)).toBe(true);
});

test('colour is part of the key', () => {
  const { atlas } = makeAtlas();
  const player = atlas.frames(0.5, PLAYER);
  const enemy = atlas.frames(0.5, ENEMY);
  expect(enemy).not.toBe(player);
  expect(atlas.bakeCount).toBe(2);
  expect(atlas.has(0.5, ENEMY)).toBe(true);
});

test('default size holds 4 sets x 2 crossfading buckets without re-baking', () => {
  const { atlas, log } = makeAtlas();
  const PINATA = 0x5bc52e;
  const GOLD = 0xc08a0a;
  expect(DEWDROP_ATLAS_ENTRIES).toBe(8);
  for (let i = 0; i < 3; i++) {
    for (const light of [0.5, 0.625]) {
      atlas.frames(light, PLAYER);
      atlas.frames(light, ENEMY);
      atlas.frames(light, PINATA);
      atlas.frames(light, GOLD, 'weapon');
    }
  }
  expect(atlas.bakeCount).toBe(8);
  expect(log.destroyed).toBe(0);
  expect(atlas.size).toBe(8);
});

test('the weapon set is its own bake, painted with the gold ring', () => {
  const { atlas } = makeAtlas();
  const GOLD = 0xc08a0a;
  const calls: string[] = [];
  const painted = new Proxy(stubContext, {
    get: (t, key) => {
      if (key === 'createLinearGradient') return () => (calls.push('linear'), t);
      return Reflect.get(t, key);
    },
  });
  const probe = new DewdropAtlas<{ destroy(): void }>({
    createCanvas: (width, height): AtlasCanvas => ({ width, height, getContext: () => painted }),
    makeTexture: () => ({ destroy() {} }),
  });
  probe.frames(1, GOLD); // round bubble: no linear gradient in its body
  expect(calls.length).toBe(0);
  probe.frames(1, GOLD, 'weapon'); // the ring is lit by a linear gradient, one per size class
  expect(calls.length).toBe(5);
  const round = atlas.frames(1, GOLD);
  expect(atlas.frames(1, GOLD, 'weapon')).not.toBe(round);
  expect(atlas.has(1, GOLD, 'weapon')).toBe(true);
  expect(atlas.bakeCount).toBe(2);
});

test('the oldest entry is destroyed past the limit', () => {
  const { atlas, log } = makeAtlas(3);
  atlas.frames(0, PLAYER);
  atlas.frames(0.25, PLAYER);
  atlas.frames(0.5, PLAYER);
  expect(log.destroyed).toBe(0);
  atlas.frames(0, PLAYER); // touch the oldest, so 0.25 is now the oldest
  atlas.frames(1, PLAYER);
  expect(log.destroyed).toBe(10);
  expect(atlas.has(0.25, PLAYER)).toBe(false);
  expect(atlas.has(0, PLAYER)).toBe(true);
  expect(atlas.size).toBe(3);
  atlas.destroy();
  expect(log.destroyed).toBe(40);
  expect(atlas.size).toBe(0);
});
