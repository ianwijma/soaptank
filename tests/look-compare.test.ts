import { expect, test } from 'bun:test';
import {
  LABEL_BAR,
  checkFixtureNames,
  compareLayout,
  countChangedPixels,
  parseArgs,
} from '../tools/look-compare';

const image = (pixels: number[][], width: number, height: number) => ({
  data: Uint8Array.from(pixels.flat()),
  width,
  height,
});

test('parses the flags, with repeatable fixtures and a default size', () => {
  expect(
    parseArgs(['--out', 'o', '--fixture', 'a', '--fixture', 'b', '--baseline', 'base']),
  ).toEqual({
    fixtures: ['a', 'b'],
    out: 'o',
    size: { width: 1280, height: 800 },
    baseline: 'base',
  });
  expect(parseArgs(['--out', 'o', '--size', '640x480', '--url', 'http://x'])).toEqual({
    fixtures: [],
    out: 'o',
    size: { width: 640, height: 480 },
    url: 'http://x',
  });
});

test('--query is kept without a leading ? or &', () => {
  expect(parseArgs(['--out', 'o', '--query', 'light=0.5&field=60,0']).query).toBe(
    'light=0.5&field=60,0',
  );
  expect(parseArgs(['--out', 'o', '--query', '?light=1']).query).toBe('light=1');
  expect(parseArgs(['--out', 'o']).query).toBeUndefined();
});

test('rejects a missing out, a bad size, a missing value and an unknown flag', () => {
  expect(() => parseArgs([])).toThrow('--out');
  expect(() => parseArgs(['--out', 'o', '--size', '10'])).toThrow('WxH');
  expect(() => parseArgs(['--out'])).toThrow('needs a value');
  expect(() => parseArgs(['--out', 'o', '--nope', 'x'])).toThrow('Unknown');
});

test('an unknown fixture name fails with the name and the valid ones', () => {
  expect(() => checkFixtureNames(['healing', 'parts'], ['healing', 'parts'])).not.toThrow();
  expect(() => checkFixtureNames([], ['healing'])).not.toThrow();
  expect(() => checkFixtureNames(['nope'], ['healing', 'parts'])).toThrow(
    'Unknown fixture nope. Valid fixtures: healing, parts',
  );
});

test('counts the pixels that differ in any channel', () => {
  const a = image(
    [
      [1, 2, 3, 255],
      [4, 5, 6, 255],
      [7, 8, 9, 255],
    ],
    3,
    1,
  );
  expect(countChangedPixels(a, a)).toBe(0);
  const b = image(
    [
      [1, 2, 3, 255],
      [4, 5, 7, 255],
      [7, 8, 9, 0],
    ],
    3,
    1,
  );
  expect(countChangedPixels(a, b)).toBe(2);
});

test('images of different size differ everywhere', () => {
  const a = image(
    [
      [0, 0, 0, 255],
      [0, 0, 0, 255],
    ],
    2,
    1,
  );
  const b = image([[0, 0, 0, 255]], 1, 1);
  expect(countChangedPixels(a, b)).toBe(2);
});

test('the sheet holds both halves side by side under their label bars', () => {
  const layout = compareLayout(100, 60);
  expect(layout.width).toBe(200);
  expect(layout.height).toBe(60 + LABEL_BAR);
  expect(layout.images).toEqual([
    { left: 0, top: LABEL_BAR },
    { left: 100, top: LABEL_BAR },
  ]);
  expect(layout.bars.map((bar) => bar.left)).toEqual([0, 100]);
});
