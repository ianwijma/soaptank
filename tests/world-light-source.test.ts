import { expect, test } from 'bun:test';
import { NO_FIELD_LIGHT, worldLight } from '../src/game/core/world-light';
import { fieldLight, pinWorldLight, transitProgress } from '../src/game/render/world-light-source';
import { World, emptyInput } from '../src/game/simulation/world';

test('at the start field the light is 1, a pin overrides it and releasing restores it', () => {
  const world = new World([], [], 1);
  expect(fieldLight(world)).toBe(1);
  pinWorldLight(0.25);
  try {
    expect(fieldLight(world)).toBe(0.25);
  } finally {
    pinWorldLight(null);
  }
  expect(fieldLight(world)).toBe(1);
});

test('no world (menus, arena, editor) is full light, a pin wins there too (decision 148)', () => {
  expect(fieldLight(null)).toBe(NO_FIELD_LIGHT);
  expect(fieldLight(undefined)).toBe(NO_FIELD_LIGHT);
  // The arena is full light wherever its field is; the check comes before any field is read.
  expect(fieldLight({ arena: true } as unknown as World)).toBe(NO_FIELD_LIGHT);
  pinWorldLight(0.25);
  try {
    expect(fieldLight(null)).toBe(0.25);
  } finally {
    pinWorldLight(null);
  }
});

test('a field gives its world light: 60 fields out is 0', () => {
  const world = new World([], [], 1);
  world.currentWrapper.col = 60;
  world.currentWrapper.row = 0;
  expect(fieldLight(world)).toBe(0);
});

test('a crossing blends the light from the old field to the new one without a jump', () => {
  const world = new World([], [], 1);
  world.jump({ x: 1, y: 0 });
  const next = worldLight(world.transit!.next.col, world.transit!.next.row);
  expect(next).toBeLessThan(1);
  const seen: { progress: number; light: number }[] = [];
  for (let i = 0; i < 2000 && world.transit; i++) {
    seen.push({ progress: transitProgress(world), light: fieldLight(world) });
    world.step(emptyInput());
  }
  expect(world.transit).toBeNull();
  expect(seen.length).toBeGreaterThan(5);
  // Starts near the old light, only ever moves towards the new one, and ends at it.
  expect(seen[0].progress).toBeLessThan(0.35);
  for (let i = 1; i < seen.length; i++) {
    expect(seen[i].progress).toBeGreaterThanOrEqual(seen[i - 1].progress - 1e-9);
    expect(seen[i].light).toBeLessThanOrEqual(seen[i - 1].light + 1e-9);
  }
  const last = seen[seen.length - 1];
  expect(last.progress).toBeGreaterThan(0.85);
  // After arrival the light is exactly the new field's: the step from the last blended frame
  // is no bigger than one frame of the crossing.
  expect(fieldLight(world)).toBe(next);
  const step = Math.max(...seen.slice(1).map((s, i) => seen[i].light - s.light));
  expect(last.light - next).toBeLessThanOrEqual(Math.max(step * 3, 1e-3));
});
