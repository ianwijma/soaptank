import { expect, test } from 'bun:test';
import {
  edgeTapWeight,
  glowKernel,
  glowPadding,
  scaledGlowKernel,
  steppedBox,
} from '../src/game/assets/glow-kernel';
import {
  composeColor,
  fixedColorMultiplier,
  IDENTITY_COLOR,
} from '../src/game/assets/color-transform';
import type { GlowFilter } from '../src/game/core/art/art-types';

test('box kernels retain fractional edge quantization, no-op axes and the255px cap', () => {
  for (const n of [-4, 0, 0.5, 1]) expect(glowKernel(n)).toBeUndefined();
  expect(glowKernel(5)).toEqual({ size: 5, extent: 2, edge: 1 });
  expect(glowKernel(6)).toEqual({ size: 6, extent: 3, edge: 127 / 255 });
  expect(glowKernel(5.5)).toEqual({ size: 5.5, extent: 3, edge: 63 / 255 });
  expect(glowKernel(300)).toEqual({ size: 255, extent: 127, edge: 1 });
});
test('the scaled kernel is the authored kernel at resolution 1', () => {
  for (const n of [-4, 0, 0.5, 1]) expect(scaledGlowKernel(n, 3)).toBeUndefined();
  for (const n of [1.5, 5, 5.5, 6, 20, 300]) {
    const { stride, ...kernel } = scaledGlowKernel(n, 1)!;
    expect(stride).toBe(1);
    expect(kernel).toEqual(glowKernel(n)!);
  }
});
test('the scaled kernel covers the authored width in texture pixels at any resolution', () => {
  for (const width of [2, 5.5, 6, 20, 100, 255])
    for (const resolution of [1, 1.25, 2, 2.5, 3.5, 4, 7]) {
      const k = scaledGlowKernel(width, resolution)!;
      expect(k.size * k.stride).toBeCloseTo(Math.min(255, width) * resolution, 9);
      expect(k.extent).toBe(Math.ceil((k.size - 1) / 2));
      // taps stay flat: never more than 1.5x the taps of resolution 1, and within the shader loop
      expect(k.extent).toBeLessThanOrEqual(Math.ceil((glowKernel(width)!.extent + 1) * 1.5));
      expect(k.extent).toBeLessThanOrEqual(191);
    }
});
test('below resolution 1 the box covers the authored width in texture pixels, without stepping', () => {
  for (const width of [3, 5.5, 6, 20, 100, 255])
    for (const resolution of [0.25, 0.5, 0.75]) {
      const k = scaledGlowKernel(width, resolution);
      if (Math.min(255, width) * resolution <= 1) {
        expect(k).toBeUndefined();
        continue;
      }
      expect(k!.stride).toBe(1);
      expect(k!.size).toBeCloseTo(Math.min(255, width) * resolution, 9);
      expect(k!.extent).toBe(Math.ceil((k!.size - 1) / 2));
      expect(k!.size).toBeLessThan(glowKernel(width)!.size);
      expect(steppedBox(k!)).toBeUndefined();
    }
  // A blur that is one texture pixel or less blurs nothing.
  expect(scaledGlowKernel(2, 0.5)).toBeUndefined();
  expect(scaledGlowKernel(4, 0.25)).toBeUndefined();
  expect(scaledGlowKernel(5, 0.5)).toEqual({ size: 2.5, extent: 1, edge: 191 / 255, stride: 1 });
  // A resolution that is not a positive number counts as 1.
  for (const bad of [0, -1, Number.NaN])
    expect(scaledGlowKernel(5, bad)).toMatchObject({ size: 5 });
});
test('wider steps keep tap counts flat on sharp canvases', () => {
  expect(scaledGlowKernel(20, 2)).toMatchObject({ stride: 2, size: 20 });
  expect(scaledGlowKernel(20, 4)).toMatchObject({ stride: 3 });
  expect(scaledGlowKernel(20, 7)!.stride).toBe(5);
  expect(scaledGlowKernel(1.2, 1.5)!.stride).toBe(1); // too narrow to step
});
test('no pre-pass where the taps step one pixel', () => {
  for (const resolution of [1, 1.25, 1.5])
    for (const width of [2, 5.5, 20, 255])
      expect(steppedBox(scaledGlowKernel(width, resolution)!)).toBeUndefined();
  expect(steppedBox(scaledGlowKernel(1.2, 1.5)!)).toBeUndefined();
});
test('the pre-pass box and the stepped taps add up to the plain box of every pixel', () => {
  for (const resolution of [1.75, 2, 2.5, 4, 7.25])
    for (const width of [4, 6, 12, 20, 255]) {
      const kernel = scaledGlowKernel(width, resolution)!,
        split = steppedBox(kernel)!,
        { pre, steps, first, last } = split,
        { stride } = kernel;
      const taps = new Map<number, number>();
      const add = (x: number, weight: number) => taps.set(x, (taps.get(x) ?? 0) + weight);
      // The stepped pass reads the pre-pass average at each step, times the stride...
      for (let step = -steps; step <= steps; step++)
        for (let i = -pre.extent; i <= pre.extent; i++)
          add(step * stride + i, ((Math.abs(i) === pre.extent ? pre.edge : 1) / pre.size) * stride);
      // ...and the pixels' own values at the edges.
      for (let x = first; x <= last; x++)
        for (const side of [x, -x]) add(side, edgeTapWeight(x, split));
      const full = width * resolution,
        reach = Math.ceil(full / 2) + 2 * stride;
      let total = 0;
      for (let x = -reach; x <= reach; x++) {
        const plain = Math.max(0, Math.min(x + 0.5, full / 2) - Math.max(x - 0.5, -full / 2));
        expect(taps.get(x) ?? 0).toBeCloseTo(plain, 9);
        total += taps.get(x) ?? 0;
        taps.delete(x);
      }
      expect(taps.size).toBe(0);
      expect(total).toBeCloseTo(full, 9);
      // Within the shader's loop bounds, and about size + 2 * stride taps per axis.
      expect(steps).toBeLessThanOrEqual(191);
      expect(first).toBeGreaterThanOrEqual(1);
      expect(last - first + 1).toBeLessThanOrEqual(16);
      const count = 2 * pre.extent + 1 + (2 * steps + 1) + 2 * Math.max(0, last - first + 1);
      expect(count).toBeLessThanOrEqual(kernel.size + 2 * stride + 5);
    }
});
test('filter padding follows repeated-pass growth with twip truncation before outward pixel rounding', () => {
  const f = { blurX: 5, blurY: 0, passes: 1 } as GlowFilter;
  expect(glowPadding(f)).toBe(5);
  expect(glowPadding({ ...f, passes: 2 })).toBe(11);
  expect(glowPadding({ ...f, passes: 3 })).toBe(14);
  expect(glowPadding({ ...f, blurX: 5.0000152587890625 })).toBe(5);
});
test('color-transform concatenation uses signed Fixed8 multiply and signed integer offsets', () => {
  const parent = { mult: [202 / 256, 0.5, -0.5, 0.5], add: [0, 115, 20, 0] };
  const child = { mult: [95 / 256, 2, 3, 1], add: [1, 40, 3, 0] };
  expect(composeColor(parent, child)).toEqual({
    mult: [74 / 256, 1, -1.5, 0.5],
    add: [0, 135, 18, 0],
  });
  expect(composeColor(IDENTITY_COLOR, child)).toEqual(child);
  expect(fixedColorMultiplier(0.7899)).toBe(202 / 256);
  expect(fixedColorMultiplier(-0.1)).toBe(-25 / 256);
});
test('CT wrapping preserves overflow instead of clamping the concatenated transform', () => {
  const extreme = { mult: [127, -128, 1, 1], add: [32767, -32768, 0, 0] };
  expect(composeColor(extreme, { mult: [2, 2, 1, 1], add: [2, 1, 0, 0] })).toEqual({
    mult: [-2, 0, 1, 1],
    add: [-32515, 32640, 0, 0],
  });
});

test('runtime alpha assignment saturates the signed fixed range and normalizes nonfinite values', () => {
  expect([128, -129, NaN, Infinity, -Infinity].map(fixedColorMultiplier)).toEqual([
    32767 / 256,
    -128,
    0,
    32767 / 256,
    -128,
  ]);
});
