import { expect, test } from 'bun:test';
import {
  CAMERA_SNAP_DISTANCE,
  MotionHistory,
  THING_SNAP_DISTANCE,
  blendPlacement,
  emptyPlacement,
  shortestAngle,
  type Placement,
} from '../src/game/render/motion-history';

const at = (x: number, y = 0, angle = 0, more: Partial<Placement> = {}): Placement => ({
  ...emptyPlacement(),
  x,
  y,
  angles: [angle],
  ...more,
});
/** The blend, or undefined when the latest placement is to be drawn as it is. */
function blend(from: Placement, to: Placement, alpha: number, snap = THING_SNAP_DISTANCE) {
  const out = emptyPlacement();
  return blendPlacement(from, to, alpha, snap, out) ? out : undefined;
}
const turned = (degrees: number, scale = 1) => {
  const r = (degrees * Math.PI) / 180;
  return [scale * Math.cos(r), scale * Math.sin(r), -scale * Math.sin(r), scale * Math.cos(r)];
};
function frame(history: MotionHistory, things: [object, Placement][]) {
  history.begin();
  for (const [key, placement] of things) Object.assign(history.record(key).to, placement);
  history.end();
}
function drawn(history: MotionHistory, key: object, current: Placement, alpha: number) {
  const track = history.find(key);
  if (!track) return undefined;
  Object.assign(track.current, current);
  return history.blend(track, alpha);
}

test('shortest angle goes the short way across the wrap', () => {
  expect(shortestAngle(350, 10)).toBe(20);
  expect(shortestAngle(10, 350)).toBe(-20);
  expect(shortestAngle(0, 180)).toBe(-180);
  expect(shortestAngle(-170, 170)).toBe(-20);
});

test('blends position and matrix linearly and angles the short way', () => {
  const blended = blend(
    at(10, 0, 350, { matrix: [1, 0, 0, 1] }),
    at(20, 10, 10, { matrix: [1.2, 0, 0, 1.2] }),
    0.5,
  )!;
  expect(blended.x).toBe(15);
  expect(blended.y).toBe(5);
  expect(blended.angles[0]).toBe(360);
  expect(blended.matrix[0]).toBeCloseTo(1.1);
  expect(blended.matrix[1]).toBe(0);
});

test('alpha 1 leaves the latest to be drawn as it is', () => {
  expect(blend(at(10), at(20, 10, 10), 1)).toBeUndefined();
});

test('a jump, a change of space and a change of shape show the latest', () => {
  expect(blend(at(0), at(THING_SNAP_DISTANCE + 1), 0.5)).toBeUndefined();
  expect(blend(at(0), at(CAMERA_SNAP_DISTANCE - 1), 0.5, CAMERA_SNAP_DISTANCE)).toBeDefined();
  const a = {},
    b = {};
  expect(blend(at(0, 0, 0, { space: a }), at(5, 0, 0, { space: b }), 0.5)).toBeUndefined();
  expect(blend(at(0), at(5, 0, 0, { angles: [0, 0] }), 0.5)).toBeUndefined();
  // Another design with the same number of parts: its angles belong to other parts.
  expect(blend(at(0, 0, 0, { shape: a }), at(5, 0, 90, { shape: b }), 0.5)).toBeUndefined();
  expect(blend(at(0, 0, 0, { shape: a }), at(5, 0, 90, { shape: a }), 0.5)).toBeDefined();
});

test('a matrix that flips or turns far in one step shows the latest', () => {
  const pair = (from: number[], to: number[]) =>
    blend(at(0, 0, 0, { matrix: from }), at(0, 0, 0, { matrix: to }), 0.5);
  expect(pair([1, 0, 0, 1], [-1, 0, 0, 1])).toBeUndefined(); // Mirrored.
  expect(pair(turned(0), turned(180))).toBeUndefined();
  expect(pair(turned(10), turned(100))).toBeUndefined();
  expect(pair(turned(0), turned(40))).toBeUndefined();
  expect(pair([0, 0, 0, 0], [1, 0, 0, 1])).toBeUndefined();
  expect(pair(turned(0), turned(20))).toBeDefined();
  expect(pair(turned(0, 0.2), turned(0, 0.199))).toBeDefined(); // A shrinking field.
  expect(pair([-1, 0, 0, 1], [-1, 0, 0, 1])).toBeDefined(); // Mirrored and staying so.
});

test('history blends between its two frames and forgets what vanished', () => {
  const history = new MotionHistory(),
    thing = {},
    gone = {};
  frame(history, [
    [thing, at(0)],
    [gone, at(0)],
  ]);
  expect(drawn(history, thing, at(0), 0.5)).toBeUndefined(); // No previous step yet.
  frame(history, [
    [thing, at(10)],
    [gone, at(10)],
  ]);
  expect(drawn(history, thing, at(10), 0.25)!.x).toBe(2.5);
  frame(history, [[thing, at(20)]]);
  expect(history.size).toBe(1);
  expect(drawn(history, gone, at(20), 0.5)).toBeUndefined();
  // A thing that comes back is new again.
  frame(history, [
    [thing, at(30)],
    [gone, at(40)],
  ]);
  expect(drawn(history, gone, at(40), 0.5)).toBeUndefined();
  expect(drawn(history, thing, at(30), 0.5)!.x).toBe(25);
});

test('a thing keeps its placements from step to step and from draw to draw', () => {
  const history = new MotionHistory(),
    thing = {};
  frame(history, [[thing, at(0)]]);
  frame(history, [[thing, at(10)]]);
  const first = drawn(history, thing, at(10), 0.25)!;
  expect(drawn(history, thing, at(10), 0.75)).toBe(first);
  const track = history.find(thing)!,
    objects = new Set([track.from, track.to]);
  frame(history, [[thing, at(20)]]);
  expect(history.find(thing)).toBe(track);
  expect(new Set([track.from, track.to])).toEqual(objects);
  expect(track.from.x).toBe(10);
  expect(track.to.x).toBe(20);
});

test('a still thing is drawn still at every alpha', () => {
  const history = new MotionHistory(),
    thing = {};
  frame(history, [[thing, at(7, 3, 123)]]);
  frame(history, [[thing, at(7, 3, 123)]]);
  for (const alpha of [0, 0.1, 0.5, 0.999]) {
    const blended = drawn(history, thing, at(7, 3, 123), alpha)!;
    expect(blended.x).toBe(7);
    expect(blended.y).toBe(3);
    expect(blended.angles[0]).toBe(123);
  }
});
