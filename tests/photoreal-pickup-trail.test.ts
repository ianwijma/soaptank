import { expect, test } from 'bun:test';
import {
  MOVE_MIN,
  PickupHistory,
  TRAIL_CAP,
  TRAIL_DRAWS,
  trailOf,
} from '../src/game/render/photoreal/pickup-trail';

function history(points: [number, number][]) {
  const h = new PickupHistory();
  for (const [x, y] of points) h.push(x, y);
  return h;
}

test('an idle pickup has no trail', () => {
  expect(trailOf(history([]))).toBeNull();
  expect(trailOf(history([[5, 5]]))).toBeNull();
  expect(
    trailOf(
      history([
        [5, 5],
        [5, 5],
        [5, 5],
      ]),
    ),
  ).toBeNull();
  expect(
    trailOf(
      history([
        [0, 0],
        [MOVE_MIN, 0],
      ]),
    ),
  ).toBeNull();
});

test('the trail follows the displacement of the last draws and points along the flight', () => {
  const east = trailOf(
    history([
      [0, 0],
      [3, 0],
      [6, 0],
      [9, 0],
    ]),
  )!;
  expect(east.length).toBeCloseTo(9);
  expect(east.angle).toBeCloseTo(0);
  const north = trailOf(
    history([
      [0, 10],
      [0, 6],
      [0, 2],
    ]),
  )!;
  expect(north.length).toBeCloseTo(8);
  expect(north.angle).toBeCloseTo(-Math.PI / 2);
});

test('only the last TRAIL_DRAWS draws count, and the trail is capped', () => {
  const points: [number, number][] = [];
  for (let i = 0; i < 20; i++) points.push([i * 4, 0]);
  const h = history(points);
  expect(trailOf(h)!.length).toBeCloseTo(4 * TRAIL_DRAWS);
  const fast = history([
    [0, 0],
    [30, 0],
    [60, 0],
    [90, 0],
  ]);
  expect(trailOf(fast)!.length).toBe(TRAIL_CAP);
});

test('a pickup that stops loses its trail on the next draw; a shorter scale shortens it', () => {
  const h = history([
    [0, 0],
    [10, 0],
    [20, 0],
  ]);
  expect(trailOf(h)).not.toBeNull();
  h.push(20, 0);
  expect(trailOf(h)).toBeNull();
  const moving = history([
    [0, 0],
    [10, 0],
  ]);
  expect(trailOf(moving, 0.4)!.length).toBeCloseTo(4);
});
