import { expect, test } from 'bun:test';
import { dimOpacity, SCREEN_DIM } from '../src/components/dim-layer';

test('the shared screen dim is black at exactly 50%', () => {
  expect(SCREEN_DIM).toEqual({ color: 'rgb(0,0,0)', strength: 0.5 });
});

test('the dim opacity runs from nothing to its strength and stays inside that range', () => {
  expect(dimOpacity(SCREEN_DIM, 0)).toBe(0);
  expect(dimOpacity(SCREEN_DIM, 1)).toBe(0.5);
  expect(dimOpacity(SCREEN_DIM, 0.5)).toBe(0.25);
  expect(dimOpacity(SCREEN_DIM, -3)).toBe(0);
  expect(dimOpacity(SCREEN_DIM, 7)).toBe(0.5);
});
