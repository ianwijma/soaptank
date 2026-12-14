import { afterEach, expect, test } from 'bun:test';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { NO_FIELD_LIGHT, worldLight } from '../src/game/core/world-light';
import {
  backgroundLightOf,
  backgroundLightOverride,
  transitProgress,
  type LightWorld,
} from '../src/game/render/background-light';

afterEach(() => {
  backgroundLightOverride.value = null;
});

const field = (col: number, row: number) => ({ col, row, scale: 1, boss: false });
const world = (col: number, row: number, extra: Partial<LightWorld> = {}): LightWorld => ({
  arena: false,
  currentWrapper: field(col, row),
  player: { x: 0, y: 0 } as LightWorld['player'],
  transit: null,
  ...extra,
});

test('no world, or the arena, is full light (decision 148)', () => {
  expect(backgroundLightOf(null)).toBe(NO_FIELD_LIGHT);
  expect(backgroundLightOf(undefined)).toBe(NO_FIELD_LIGHT);
  expect(backgroundLightOf(world(60, 0, { arena: true }))).toBe(NO_FIELD_LIGHT);
});

test('a field gives its world light: start 1, 60 fields out 0', () => {
  expect(backgroundLightOf(world(0, 0))).toBe(1);
  expect(backgroundLightOf(world(60, 0))).toBe(0);
  expect(backgroundLightOf(world(30, 0))).toBeCloseTo(0.5, 12);
});

test('a transit blends from the old light to the new one by the avatar progress', () => {
  const edge = FIELD_RADIUS;
  const transit = {
    next: field(60, 0),
    target: { x: edge + 200, y: 0 },
    direction: { x: 1, y: 0 },
  };
  const at = (x: number) => world(59, 0, { player: { x, y: 0 } as LightWorld['player'], transit });
  const from = worldLight(59, 0);
  expect(transitProgress(at(edge))).toBe(0);
  expect(backgroundLightOf(at(edge))).toBeCloseTo(from, 12);
  expect(transitProgress(at(edge + 100))).toBeCloseTo(0.5, 12);
  expect(backgroundLightOf(at(edge + 100))).toBeCloseTo(from / 2, 12);
  expect(backgroundLightOf(at(edge + 200))).toBe(0);
  // Progress is clamped on both sides.
  expect(transitProgress(at(0))).toBe(0);
  expect(transitProgress(at(edge + 900))).toBe(1);
});

test('the fixtures override wins over the world', () => {
  backgroundLightOverride.value = 0.25;
  expect(backgroundLightOf(world(0, 0))).toBe(0.25);
  expect(backgroundLightOf(null)).toBe(0.25);
});
