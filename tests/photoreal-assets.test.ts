// The photoreal test's pictures (docs/photoreal-test-spec.md, section 6): within the test's budget
// of 2 MB download and 64 MB graphics memory, and fetched by nothing but the photoreal module.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  REEF_KEYS,
  REEF_SAND_SIDE,
  REEF_TEXTURE_SIDE,
} from '../src/game/render/photoreal/reef-keys';

const DIR = join(import.meta.dir, '..', 'public', 'photoreal');
const MB = 1024 * 1024;

/** Width and height from a WebP file's header (lossy, lossless or extended). */
function webpSize(bytes: Uint8Array): { width: number; height: number } {
  const text = (from: number, length: number) =>
    String.fromCharCode(...bytes.subarray(from, from + length));
  expect(text(0, 4)).toBe('RIFF');
  expect(text(8, 4)).toBe('WEBP');
  const chunk = text(12, 4);
  const u24 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
  if (chunk === 'VP8X') return { width: u24(24) + 1, height: u24(27) + 1 };
  if (chunk === 'VP8L') {
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  expect(chunk).toBe('VP8 ');
  return {
    width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
    height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
  };
}

const files = readdirSync(DIR).sort();
const size = (file: string) => webpSize(new Uint8Array(readFileSync(join(DIR, file))));

test('the baked pictures are all there', () => {
  expect(files).toEqual(
    [
      'arena-film.webp',
      'bubbles.json',
      'bubbles.webp',
      'guns.json',
      'guns.webp',
      ...Array.from({ length: REEF_KEYS }, (_, i) => `reef-${i}.webp`),
      ...Array.from({ length: REEF_KEYS }, (_, i) => `sand-${i}.webp`),
    ].sort(),
  );
  for (let i = 0; i < REEF_KEYS; i++) {
    expect(size(`reef-${i}.webp`)).toEqual({
      width: REEF_TEXTURE_SIDE,
      height: REEF_TEXTURE_SIDE,
    });
    expect(size(`sand-${i}.webp`)).toEqual({ width: REEF_SAND_SIDE, height: REEF_SAND_SIDE });
  }
  expect(size('arena-film.webp')).toEqual({ width: 1024, height: 64 });
  expect(size('guns.webp')).toEqual({ width: 2048, height: 512 });
  expect(statSync(join(DIR, 'guns.webp')).size).toBeLessThanOrEqual(300 * 1024);
});

test('the whole test downloads at most 2 MB', () => {
  const bytes = files.reduce((sum, file) => sum + statSync(join(DIR, file)).size, 0);
  expect(bytes).toBeLessThanOrEqual(2 * MB);
});

test('the whole test holds at most 64 MB of graphics memory', () => {
  // RGBA, 4 bytes a texel; a mipmapped texture takes a third more.
  const texture = (file: string, mipmaps: boolean) => {
    const { width, height } = size(file);
    return width * height * 4 * (mipmaps ? 4 / 3 : 1);
  };
  let bytes =
    texture('arena-film.webp', false) + texture('bubbles.webp', true) + texture('guns.webp', true);
  for (let i = 0; i < REEF_KEYS; i++)
    bytes += texture(`reef-${i}.webp`, true) + texture(`sand-${i}.webp`, true);
  // the reef's half-resolution picture: a 3x phone at 1290 x 2796 pixels, at half resolution
  bytes += (1290 / 2) * (2796 / 2) * 4;
  expect(bytes).toBeLessThanOrEqual(64 * MB);
});

test('the bubble atlas frame map fits its picture and has every frame', () => {
  const map = JSON.parse(readFileSync(join(DIR, 'bubbles.json'), 'utf8')) as {
    image: string;
    size: [number, number];
    classes: number[];
    frames: Record<string, { x: number; y: number; w: number; h: number; r: number }>;
  };
  expect(map.image).toBe('bubbles.webp');
  const { width, height } = size('bubbles.webp');
  expect(map.size).toEqual([width, height]);
  expect(map.classes).toEqual([12, 24, 48, 96, 192]);
  const names = Object.keys(map.frames);
  for (const r of map.classes) {
    for (const side of ['blue', 'pink'])
      for (const layer of ['film', 'rim']) expect(names).toContain(`${layer}-${side}-${r}`);
    expect(names).toContain(`collar-${r}`);
  }
  for (let i = 0; i < 6; i++) expect(names).toContain(`tiny-${i}`);
  for (let i = 0; i < 4; i++) expect(names).toContain(`drop-${i}`);
  for (const frame of Object.values(map.frames)) {
    expect(frame.x + frame.w).toBeLessThanOrEqual(width);
    expect(frame.y + frame.h).toBeLessThanOrEqual(height);
    expect(2 * frame.r).toBeLessThanOrEqual(Math.min(frame.w, frame.h));
  }
});

test('the gun atlas has the 10 families, a frame and accent per gun, and every gun part', () => {
  type Frame = {
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    pivot: [number, number];
    muzzles: [number, number][];
  };
  const map = JSON.parse(readFileSync(join(DIR, 'guns.json'), 'utf8')) as {
    image: string;
    size: [number, number];
    extent: { back: number; front: number; side: number };
    guns: string[];
    frames: Record<string, Frame>;
    parts: Record<string, { gun: string; scale: number; tint: string }>;
    none: number[];
  };
  expect(map.image).toBe('guns.webp');
  const { width, height } = size('guns.webp');
  expect(map.size).toEqual([width, height]);
  const families = new Set(map.guns.map((gun) => gun.replace(/-.*$/, '')));
  expect(families.size).toBe(10);
  const { back, front, side } = map.extent;
  for (const gun of map.guns) {
    for (const name of [gun, `${gun}-accent`]) {
      const frame = map.frames[name]!;
      expect(frame.x + frame.w).toBeLessThanOrEqual(width);
      expect(frame.y + frame.h).toBeLessThanOrEqual(height);
      expect(frame.w).toBe(Math.round((back + front) * frame.r));
      expect(frame.h).toBe(Math.round(2 * side * frame.r));
      expect(frame.pivot).toEqual([Math.round(back * frame.r), Math.round(side * frame.r)]);
      expect(frame.muzzles.length).toBeGreaterThan(0);
      for (const [forward, across] of frame.muzzles) {
        expect(Math.abs(forward)).toBeLessThanOrEqual(front);
        expect(Math.abs(across)).toBeLessThanOrEqual(side);
      }
    }
  }
  // every part from 2000 up has a gun or is a behaviour mark without one
  const parts = JSON.parse(
    readFileSync(join(import.meta.dir, '..', 'src', 'game', 'data', 'parts.json'), 'utf8'),
  ) as { id: number }[];
  const guns = parts.filter((part) => part.id >= 2000).map((part) => part.id);
  expect(Object.keys(map.parts).length).toBe(75);
  expect(map.none).toEqual([6001, 6002, 6003, 6004, 6005]);
  expect([...Object.keys(map.parts).map(Number), ...map.none].sort()).toEqual(guns.sort());
  for (const part of Object.values(map.parts)) {
    expect(map.guns).toContain(part.gun);
    expect(part.scale).toBeGreaterThan(0);
    expect(part.tint === 'side' || /^#[0-9a-f]{6}$/.test(part.tint)).toBe(true);
  }
});

test('only the photoreal module asks for its pictures', () => {
  const src = join(import.meta.dir, '..', 'src');
  const askers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx|js|css)$/.test(entry.name)) {
        const text = readFileSync(path, 'utf8');
        if (
          /['"`]\/photoreal\//.test(text) ||
          /(reef|sand)-\d\.webp|arena-film\.webp|bubbles\.webp|guns\.webp/.test(text)
        )
          askers.push(relative(src, path));
      }
    }
  };
  walk(src);
  expect(askers.every((path) => path.startsWith('game/render/photoreal/'))).toBe(true);
  expect(askers).toContain('game/render/photoreal/assets.ts');
});
