import { expect, test } from 'bun:test';
import { clampDrawSize, defaultDrawSize } from '../src/game/core/draw-size';

test.each([
  [2, 2],
  [0.5, 0.5],
  [0.25, 0.25],
  [3, 3],
  [0, 0.25],
  [-4, 0.25],
  [-Infinity, 0.25],
  [0.37, 0.25],
  [0.38, 0.5],
  [9, 3],
  [Infinity, 3],
  [NaN, 2],
  [1.1, 1],
  [1.13, 1.25],
  [1.37, 1.25],
  [1.38, 1.5],
  [0.74, 0.75],
  [2.99, 3],
])('clamp %p to %p', (value, expected) => {
  expect(clampDrawSize(value)).toBe(expected);
});

test('every result is a step in range and clamping is idempotent', () => {
  for (let v = -1; v <= 4; v += 0.013) {
    const c = clampDrawSize(v);
    expect(c).toBeGreaterThanOrEqual(0.25);
    expect(c).toBeLessThanOrEqual(3);
    expect(c * 4).toBe(Math.round(c * 4));
    expect(clampDrawSize(c)).toBe(c);
  }
});

test.each([
  ['phone', { coarsePointer: true, shortSide: 390 }, 1],
  ['phone at the edge', { coarsePointer: true, shortSide: 599 }, 1],
  ['tablet', { coarsePointer: true, shortSide: 768 }, 2],
  ['touch laptop (fine primary pointer)', { coarsePointer: false, shortSide: 900 }, 2],
  ['small fine-pointer window', { coarsePointer: false, shortSide: 390 }, 2],
  ['desktop', { coarsePointer: false, shortSide: 1080 }, 2],
  ['unknown short side', { coarsePointer: true, shortSide: NaN }, 2],
])('default for a %s', (_name, screen, expected) => {
  expect(defaultDrawSize(screen)).toBe(expected);
});
