import { expect, test } from 'bun:test';
import { dimOpacity } from '../src/components/dim-layer';

const dim = { color: 'rgb(0,0,0)', strength: 64 / 255 };

test('the dim opacity runs from nothing to its strength and stays inside that range', () => {
  expect(dimOpacity(dim, 0)).toBe(0);
  expect(dimOpacity(dim, 1)).toBe(64 / 255);
  expect(dimOpacity(dim, 0.5)).toBeCloseTo(32 / 255, 12);
  expect(dimOpacity(dim, -3)).toBe(0);
  expect(dimOpacity(dim, 7)).toBe(64 / 255);
});
