import { expect, test } from 'bun:test';
import {
  cropMask,
  distanceTransform,
  fillMaskHoles,
  maskArea,
  maskBBox,
  maskFromRgba,
  maskIoU,
  type Mask,
} from '../tools/tank-design/lib/mask';

const maskOf = (rows: string[]): Mask => ({
  width: rows[0].length,
  height: rows.length,
  data: Uint8Array.from(
    rows
      .join('')
      .split('')
      .map((c) => (c === '#' ? 1 : 0)),
  ),
});

/** RGBA pixels from one function per pixel. */
function rgbaOf(
  w: number,
  h: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(pixel(x, y), (y * w + x) * 4);
  return out;
}

test('alpha mode: opaque pixels are the shape, cropped to the bounding box', () => {
  const rgba = rgbaOf(10, 8, (x, y) =>
    x >= 2 && x < 6 && y >= 3 && y < 7 ? [0, 0, 0, 255] : [0, 0, 0, 0],
  );
  const { mask, mode } = maskFromRgba(rgba, 10, 8);
  expect(mode).toBe('alpha');
  expect([mask.width, mask.height, maskArea(mask)]).toEqual([4, 4, 16]);
});

test('alpha threshold: half-transparent pixels follow the threshold', () => {
  const rgba = rgbaOf(4, 1, (x) => [0, 0, 0, [0, 100, 160, 255][x]]);
  expect(maskArea(maskFromRgba(rgba, 4, 1, { mode: 'alpha', crop: false }).mask)).toBe(2);
  expect(
    maskArea(maskFromRgba(rgba, 4, 1, { mode: 'alpha', threshold: 0.3, crop: false }).mask),
  ).toBe(3);
});

test('luminance mode: dark-on-light and light-on-dark are both detected from the border', () => {
  const dark = rgbaOf(12, 12, (x, y) =>
    x >= 3 && x < 9 && y >= 3 && y < 9 ? [10, 10, 10, 255] : [245, 245, 245, 255],
  );
  const light = rgbaOf(12, 12, (x, y) =>
    x >= 3 && x < 9 && y >= 3 && y < 9 ? [240, 240, 240, 255] : [5, 5, 5, 255],
  );
  const a = maskFromRgba(dark, 12, 12),
    b = maskFromRgba(light, 12, 12);
  expect([a.mode, b.mode]).toEqual(['dark', 'light']);
  expect([maskArea(a.mask), maskArea(b.mask)]).toEqual([36, 36]);
  expect(maskIoU(a.mask, b.mask)).toBe(1);
});

test('holes are kept unless filled', () => {
  const ring = maskOf(['#####', '#...#', '#...#', '#####']);
  expect(maskArea(ring)).toBe(14);
  expect(maskArea(fillMaskHoles(ring))).toBe(20);
  const open = maskOf(['#####', '#...#', '#....', '#####']);
  expect(maskArea(fillMaskHoles(open))).toBe(maskArea(open));
});

test('bounding box and crop', () => {
  const mask = maskOf(['.....', '..##.', '..#..', '.....']);
  expect(maskBBox(mask)).toEqual({ x0: 2, y0: 1, x1: 3, y1: 2 });
  expect(cropMask(mask)).toEqual(maskOf(['##', '#.']));
  expect(cropMask(mask, 1).width).toBe(4);
});

test('distance transform: inside distance to the nearest background, outside distance to the shape', () => {
  const mask = maskOf(['.......', '.#####.', '.#####.', '.#####.', '.......']);
  const inside = distanceTransform(mask);
  expect(inside[2 * 7 + 3]).toBeCloseTo(2, 5);
  expect(inside[1 * 7 + 1]).toBeCloseTo(1, 5);
  expect(inside[0]).toBe(0);
  const outside = distanceTransform(mask, { outside: true });
  expect(outside[0]).toBeCloseTo(Math.SQRT2, 5);
  expect(outside[3 * 7 + 0]).toBeCloseTo(1, 5);
  expect(outside[2 * 7 + 3]).toBe(0);
  // A shape that fills the picture is thin at the edge: the border counts as background.
  const full = maskOf(['###', '###', '###']);
  expect(distanceTransform(full)[4]).toBeCloseTo(2, 5);
  expect(distanceTransform(full)[0]).toBeCloseTo(1, 5);
});

test('IoU: identical 1, disjoint 0, half overlap 1/3, both empty 1, sizes must match', () => {
  const a = maskOf(['##..', '##..']),
    b = maskOf(['..##', '..##']),
    c = maskOf(['.##.', '.##.']);
  expect(maskIoU(a, a)).toBe(1);
  expect(maskIoU(a, b)).toBe(0);
  expect(maskIoU(a, c)).toBeCloseTo(1 / 3, 10);
  expect(maskIoU(maskOf(['..']), maskOf(['..']))).toBe(1);
  expect(() => maskIoU(a, maskOf(['##']))).toThrow();
});
