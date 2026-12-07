import { expect, test } from 'bun:test';
import { addPart, type AddContext } from '../src/game/simulation/editor-add';
import { costs } from '../src/game/data/catalog';
import type { TankPart } from '../src/game/core/types';
import geometry from '../src/game/data/part-geometry.json';

const context: AddContext = { avatar: true, level: 6, maxTier: 6 };
const body = (key: string, x: number): TankPart => ({
  key,
  type: 1003,
  twin: '',
  x,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 22.5,
});

test('a part is added after the others, with its mirror copy linked to it', () => {
  const result = addPart([body('b', 0)], 2001, { x: 10, y: 20 }, 'top-bottom', 'n', context);
  if ('error' in result) throw new Error(result.error);
  expect(result.parts.map((p) => p.key)).toEqual(['b', 'n', 'n-twin']);
  expect(result.parts[1]).toMatchObject({ type: 2001, x: 10, y: 20, twin: 'n-twin' });
  expect(result.parts[2]).toMatchObject({ x: 10, y: -20, twin: 'n' });
});

test('each mode adds one, two or four parts', () => {
  const count = (mode: Parameters<typeof addPart>[3]) => {
    const result = addPart([body('b', 0)], 1001, { x: 30, y: 20 }, mode, 'n', context);
    return 'parts' in result ? result.parts.length - 1 : -1;
  };
  expect([count('off'), count('top-bottom'), count('left-right'), count('four-way')]).toEqual([
    1, 2, 2, 4,
  ]);
});

// Replaces the old creator's `parts` browser spec (the placed type and the authored extent).
test('a placed gun or behavior has its own type and the radius of its authored extent', () => {
  const layouts = geometry as Record<number, { bounds: { width: number } }>;
  const hull = [{ ...body('hull', 0), type: 1004, radius: 28.75, scale: 2 }];
  for (const id of [4004, 4006, 6003]) {
    const result = addPart(hull, id, { x: 0, y: -30 }, 'off', 'n', {
      avatar: false,
      level: 6,
      maxTier: 6,
    });
    if ('error' in result) throw new Error(`${id}: ${result.error}`);
    const placed = result.parts.at(-1)!;
    expect(placed.type).toBe(id);
    expect(Math.abs(placed.radius - layouts[id].bounds.width / 2)).toBeLessThan(0.05);
  }
});

test('a click is rounded to hundredths', () => {
  const result = addPart([], 1001, { x: 12.3456, y: 7.891 }, 'off', 'n', context);
  if ('error' in result) throw new Error(result.error);
  expect(result.parts[0]).toMatchObject({ x: 12.35, y: 7.89 });
});

test('a part past the edge is added, not refused (it is marked invalid instead)', () => {
  const result = addPart([body('b', 0)], 1001, { x: 900, y: 0 }, 'off', 'n', context);
  expect('parts' in result).toBe(true);
});

test('too many gun points or too much complexity refuses the part with the editor message', () => {
  // A player tank at level 1 has few gun points; keep adding Basic Cannons until they run out.
  let parts: TankPart[] = [body('b', 0)];
  let last = '';
  for (let i = 0; i < 40 && !last; i++) {
    const result = addPart(parts, 2001, { x: 5 + i, y: 3 }, 'off', `n${i}`, {
      ...context,
      level: 1,
    });
    if ('error' in result) last = result.error;
    else parts = result.parts;
  }
  expect(last).toBe('Not enough Gun Points!');
  expect(parts.length).toBeGreaterThan(1);

  // 100 BP is the limit: a hundred Small Bubbles fit, one more does not.
  const bubble = (i: number): TankPart => ({ ...body(`c${i}`, i), type: 1001, radius: 7 });
  const full = Array.from({ length: 100 }, (_, i) => bubble(i));
  expect(costs(full).bp).toBe(100);
  expect(addPart(full, 1001, { x: 0, y: 40 }, 'off', 'n', context)).toEqual({
    error: 'Exceeds max complexity.',
  });
  expect('parts' in addPart(full.slice(1), 1001, { x: 0, y: 40 }, 'off', 'n', context)).toBe(true);
});

test('a second behavior type is refused', () => {
  const first = addPart([body('b', 0)], 6001, { x: 0, y: 0 }, 'off', 'a', {
    ...context,
    avatar: false,
  });
  if ('error' in first) throw new Error(first.error);
  const second = addPart(first.parts, 6002, { x: 0, y: 0 }, 'off', 'b2', {
    ...context,
    avatar: false,
  });
  expect(second).toEqual({ error: 'You may only place one type of Behavior Part.' });
});
