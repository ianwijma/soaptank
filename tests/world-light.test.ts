import { expect, test } from 'bun:test';
import {
  NO_FIELD_LIGHT,
  WORLD_LIGHT_FAR,
  transitLight,
  worldLight,
} from '../src/game/core/world-light';

test('the start field is fully light and 60 fields out is fully dark', () => {
  expect(WORLD_LIGHT_FAR).toBe(60);
  expect(worldLight(0, 0)).toBe(1);
  expect(worldLight(60, 0)).toBe(0);
  expect(worldLight(0, -60)).toBe(0);
  expect(worldLight(100, 0)).toBe(0);
  expect(worldLight(80, 80)).toBe(0);
});

test('light is 0.5 halfway out', () => {
  expect(worldLight(30, 0)).toBeCloseTo(0.5, 12);
  expect(worldLight(0, 30)).toBeCloseTo(0.5, 12);
});

test('light depends on distance only: symmetric in every direction', () => {
  const light = worldLight(12, 5);
  for (const [col, row] of [
    [-12, 5],
    [12, -5],
    [-12, -5],
    [5, 12],
    [-5, 12],
    [5, -12],
    [-5, -12],
  ])
    expect(worldLight(col, row)).toBe(light);
});

test('light never rises while moving away from the start', () => {
  let last = worldLight(0, 0);
  for (let step = 1; step <= 90; step++) {
    const light = worldLight(step * 0.6, step * 0.8);
    expect(light).toBeLessThanOrEqual(last);
    last = light;
  }
});

test('transit blends the old light into the new one and clamps progress', () => {
  expect(transitLight(1, 0.2, 0)).toBe(1);
  expect(transitLight(1, 0.2, 0.5)).toBeCloseTo(0.6, 12);
  expect(transitLight(1, 0.2, 1)).toBe(0.2);
  expect(transitLight(1, 0.2, -3)).toBe(1);
  expect(transitLight(1, 0.2, 7)).toBe(0.2);
});

test('places that are not fields use full light', () => {
  expect(NO_FIELD_LIGHT).toBe(1);
});
