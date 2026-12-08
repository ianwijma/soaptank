import { expect, test } from 'bun:test';
import { partRadius } from '../src/game/core/tank-build';
import { ICON_MARGIN, iconScale, shapesExtent } from '../src/game/render/part-icon-scale';
import { tankShapes } from '../src/game/render/tank-shapes';
import PARTS from '../src/game/data/parts.json';

const SIZE = 44;
const ids = (PARTS as { id: number }[]).map((p) => p.id);
const shapesOf = (type: number) =>
  tankShapes({
    parts: [{ key: 'icon', type, x: 0, y: 0, rotation: 0, scale: 1, radius: 0, twin: '' }],
  });

test('the extent of a plain circle is its radius, plus half its outline', () => {
  const circle = (rx: number, stroke?: number) => [
    {
      part: 'p',
      matrix: [1, 0, 0, 1, 0, 0] as const,
      alpha: 1,
      ellipses: [
        {
          x: 0,
          y: 0,
          rx,
          ry: rx,
          rotation: 0,
          fill: [0, 0, 0] as const,
          stroke: stroke ? { color: [0, 0, 0] as const, width: stroke } : undefined,
        },
      ],
    },
  ];
  expect(shapesExtent(circle(10))).toBeCloseTo(10);
  expect(shapesExtent(circle(10, 4))).toBeCloseTo(12);
  // Off to one side, under a scale and a shift of the matrix.
  const moved = [
    {
      part: 'p',
      matrix: [2, 0, 0, 2, 5, 0] as const,
      alpha: 1,
      ellipses: [{ x: 3, y: 0, rx: 1, ry: 4, rotation: 0, fill: [0, 0, 0] as const }],
    },
  ];
  expect(shapesExtent(moved)).toBeCloseTo(5 + 6 + 2);
});

test('the extent follows a turned ellipse and a turned matrix', () => {
  const shape = (
    matrix: readonly [number, number, number, number, number, number],
    rotation: number,
    stroke?: number,
  ) => [
    {
      part: 'p',
      matrix,
      alpha: 1,
      ellipses: [
        {
          x: 0,
          y: 0,
          rx: 6,
          ry: 2,
          rotation,
          fill: [0, 0, 0] as const,
          stroke: stroke ? { color: [0, 0, 0] as const, width: stroke } : undefined,
        },
      ],
    },
  ];
  const identity = [1, 0, 0, 1, 0, 0] as const;
  // A long ellipse lying flat reaches 6; stood up by a quarter turn it reaches 6 the other way.
  expect(shapesExtent(shape(identity, 0))).toBeCloseTo(6);
  expect(shapesExtent(shape(identity, Math.PI / 2))).toBeCloseTo(6);
  // At 45 degrees it reaches sqrt((6^2 + 2^2) / 2) on both axes.
  expect(shapesExtent(shape(identity, Math.PI / 4))).toBeCloseTo(Math.sqrt(20));
  // The same ellipse under a matrix that turns a quarter (x to y, y to -x), with a scale of 2.
  expect(shapesExtent(shape([0, 2, -2, 0, 0, 0], 0))).toBeCloseTo(12);
  // A shift of the matrix and an outline under a scale of 3: half of 1 times 3 more.
  expect(shapesExtent(shape([3, 0, 0, 3, 10, 0], 0, 1))).toBeCloseTo(10 + 18 + 1.5);
});

test('the art of every part fits inside its icon, with the margin to spare', () => {
  const over: string[] = [];
  for (const id of ids) {
    const shapes = shapesOf(id),
      reach = shapesExtent(shapes) * iconScale(id, shapes, SIZE);
    if (reach > SIZE / 2 - ICON_MARGIN + 1e-9) over.push(`${id}: ${reach.toFixed(2)}`);
  }
  expect(over).toEqual([]);
});

test('a part only ever shrinks; the 19 cards of the E22 report all do, and the small parts do not', () => {
  const shrunk = new Set<number>();
  for (const id of ids) {
    const old = Math.min(2.2, (SIZE / 2 - 3) / Math.max(8, partRadius(id))),
      now = iconScale(id, shapesOf(id), SIZE);
    expect(now).toBeLessThanOrEqual(old + 1e-12);
    if (now < old - 1e-9) shrunk.add(id);
  }
  // The cards that drew to the edge of their icon (lane E22's report).
  for (const id of [
    1105, 1501, 1502, 1503, 1504, 1505, 4004, 4007, 4011, 4016, 4018, 4020, 4021, 4025, 4026, 4032,
    6001, 6002, 6003,
  ])
    expect(shrunk.has(id)).toBe(true);
  // A part that was small and well inside its icon keeps its size (Small Bubble).
  expect(shrunk.has(1001)).toBe(false);
});
