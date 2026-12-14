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
  SOLID_FLOOR,
  shotStyle,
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
  expect(dropClassFor(3)).toBe(0);
  expect(dropClassFor(4)).toBe(1);
  expect(dropClassFor(7)).toBe(2);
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

test('a shot keeps a solid body and a ring at every light, darker in the light water', () => {
  for (const light of [0, 0.25, 0.5, 1]) {
    const style = shotStyle(light, 0x0aa0c8);
    expect(style.fillAlpha).toBeGreaterThanOrEqual(0.75 * SOLID_FLOOR);
    expect(style.ringAlpha).toBeGreaterThanOrEqual(0.8 * SOLID_FLOOR);
  }
  const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
  expect(lum(shotStyle(1, 0x0aa0c8).col)).toBeLessThan(lum(0x0aa0c8));
  expect(shotStyle(0, 0x0aa0c8).col).toBe(0x0aa0c8);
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
