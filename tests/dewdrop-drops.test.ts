import { expect, test } from 'bun:test';
import type { AtlasCanvas } from '../src/game/render/dewdrop-atlas';
import {
  DROP_ATLAS_ENTRIES,
  DROP_PAD,
  DROP_SIZE_CLASSES,
  DropAtlas,
  dropClassFor,
  dropFrameSide,
  glowIsAdditive,
  layoutDrops,
} from '../src/game/render/dewdrop-drops';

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
  const atlas = new DropAtlas<{ destroy(): void }>({
    maxBuckets,
    createCanvas: (width, height): AtlasCanvas => {
      log.canvases++;
      return { width, height, getContext: () => stubContext };
    },
    makeTexture: () => ({ destroy: () => void log.destroyed++ }),
  });
  return { atlas, log };
}

test('a drop class is the smallest that covers the radius', () => {
  expect(dropClassFor(1)).toBe(0);
  expect(dropClassFor(6)).toBe(0);
  expect(dropClassFor(7)).toBe(1);
  expect(dropClassFor(900)).toBe(DROP_SIZE_CLASSES.length - 1);
});

test('frames are padded for the glow: 2.6 radii for a shot, 3.2 for a pickup', () => {
  expect(DROP_PAD).toEqual({ shot: 2.6, pickup: 3.2 });
  for (const kind of ['shot', 'pickup'] as const)
    for (const radius of DROP_SIZE_CLASSES)
      expect(dropFrameSide(kind, radius)).toBeGreaterThanOrEqual(2 * DROP_PAD[kind] * radius);
});

test('the layout packs one frame per class without overlap inside the canvas', () => {
  for (const kind of ['shot', 'pickup'] as const) {
    const { width, height, frames } = layoutDrops(kind);
    expect(frames.length).toBe(DROP_SIZE_CLASSES.length);
    expect(width % 4).toBe(0);
    expect(height % 4).toBe(0);
    frames.forEach((a, i) => {
      expect(a.x + a.w).toBeLessThanOrEqual(width);
      expect(a.y + a.h).toBeLessThanOrEqual(height);
      for (const b of frames.slice(i + 1)) expect(a.x + a.w + 2 <= b.x).toBe(true);
    });
  }
});

test('the glow is additive in the dark water only', () => {
  expect(glowIsAdditive(false)).toBe(true);
  expect(glowIsAdditive(true)).toBe(false);
});

test('a bake draws on two canvases; the same bucket, kind and colour bakes once', () => {
  const { atlas, log } = makeAtlas();
  atlas.frames(1, 'shot', 0x0aa0c8);
  expect(log.canvases).toBe(2);
  // Lights in the same bucket share the bake.
  atlas.frames(0.99, 'shot', 0x0aa0c8);
  expect(atlas.bakeCount).toBe(1);
  atlas.frames(1, 'pickup', 0x0aa0c8);
  atlas.frames(1, 'shot', 0xd85a28);
  expect(atlas.bakeCount).toBe(3);
});

test('the cache keeps the newest entries, and destroying releases every texture', () => {
  const { atlas, log } = makeAtlas();
  expect(DROP_ATLAS_ENTRIES).toBe(6);
  for (let bucket = 0; bucket < 8; bucket++) atlas.frames(bucket / 8, 'shot', 0x0aa0c8);
  expect(atlas.size).toBe(DROP_ATLAS_ENTRIES);
  expect(atlas.has(0, 'shot', 0x0aa0c8)).toBe(false);
  expect(atlas.has(7 / 8, 'shot', 0x0aa0c8)).toBe(true);
  atlas.destroy();
  expect(atlas.size).toBe(0);
  expect(log.destroyed).toBe(8 * DROP_SIZE_CLASSES.length);
});
