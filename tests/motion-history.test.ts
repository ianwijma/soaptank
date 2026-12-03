import { expect, test } from 'bun:test';
import {
  CAMERA_SNAP_DISTANCE,
  MotionHistory,
  THING_SNAP_DISTANCE,
  blendPlacement,
  shortestAngle,
  type Placement,
} from '../src/game/render/motion-history';
import { MotionView, sampleWorld } from '../src/game/render/motion-view';
import { plainTransforms } from '../src/game/render/field-transform';
import { World, emptyInput } from '../src/game/simulation/world';

const at = (x: number, y = 0, angle = 0, space?: object): Placement => ({
  x,
  y,
  angles: [angle],
  scalars: [1],
  space,
});

test('shortest angle goes the short way across the wrap', () => {
  expect(shortestAngle(350, 10)).toBe(20);
  expect(shortestAngle(10, 350)).toBe(-20);
  expect(shortestAngle(0, 180)).toBe(-180);
  expect(shortestAngle(-170, 170)).toBe(-20);
});

test('blends position and scalars linearly and angles the short way', () => {
  const blended = blendPlacement(at(10, 0, 350), at(20, 10, 10), 0.5, THING_SNAP_DISTANCE);
  expect(blended.x).toBe(15);
  expect(blended.y).toBe(5);
  expect(blended.angles[0]).toBe(360);
  expect(blended.scalars[0]).toBe(1);
});

test('alpha 1 and a thing without a previous placement give the latest, as the same object', () => {
  const latest = at(20, 10, 10);
  expect(blendPlacement(at(10), latest, 1, THING_SNAP_DISTANCE)).toBe(latest);
  expect(blendPlacement(undefined, latest, 0.3, THING_SNAP_DISTANCE)).toBe(latest);
});

test('a jump, a change of space and a change of shape show the latest', () => {
  const far = at(THING_SNAP_DISTANCE + 1);
  expect(blendPlacement(at(0), far, 0.5, THING_SNAP_DISTANCE)).toBe(far);
  const near = at(CAMERA_SNAP_DISTANCE - 1);
  expect(blendPlacement(at(0), near, 0.5, CAMERA_SNAP_DISTANCE)).not.toBe(near);
  const a = {},
    b = {};
  const moved = at(5, 0, 0, b);
  expect(blendPlacement(at(0, 0, 0, a), moved, 0.5, THING_SNAP_DISTANCE)).toBe(moved);
  const shaped = { ...at(5), angles: [0, 0] };
  expect(blendPlacement(at(0), shaped, 0.5, THING_SNAP_DISTANCE)).toBe(shaped);
});

test('history blends between its two frames and forgets what vanished', () => {
  const history = new MotionHistory(),
    thing = {},
    gone = {};
  history.frame([
    [thing, '', at(0)],
    [gone, '', at(0)],
  ]);
  history.frame([
    [thing, '', at(10)],
    [gone, '', at(10)],
  ]);
  expect(history.blend(thing, '', at(10), 0.25).x).toBe(2.5);
  history.frame([[thing, '', at(20)]]);
  history.frame([[thing, '', at(30)]]);
  expect(history.size).toBe(2);
  const latest = at(30);
  expect(history.blend(gone, '', latest, 0.5)).toBe(latest);
});

test('a still thing is drawn still at every alpha', () => {
  const history = new MotionHistory(),
    thing = {};
  history.frame([[thing, '', at(7, 3, 123)]]);
  history.frame([[thing, '', at(7, 3, 123)]]);
  for (const alpha of [0, 0.1, 0.5, 0.999]) {
    const blended = history.blend(thing, '', at(7, 3, 123), alpha);
    expect(blended.x).toBe(7);
    expect(blended.y).toBe(3);
    expect(blended.angles[0]).toBe(123);
  }
});

function worldAt() {
  const world = new World([], [], 4);
  return { world, field: world.currentWrapper };
}

test('the camera blends between steps and the avatar stays put against it', () => {
  const { world, field } = worldAt();
  const history = new MotionHistory();
  history.frame(sampleWorld(world));
  world.fieldDisplays.moveCurrent(field, { x: 10, y: 0 });
  history.frame(sampleWorld(world));
  const plain = plainTransforms(world);
  const latest = plain.field(field, 'actors'),
    start = latest.x + 10;
  const half = new MotionView(history, world, 0.5).field(field, 'actors');
  expect(half.x).toBeCloseTo((start + latest.x) / 2, 1);
  expect(new MotionView(history, world, 1).field(field, 'actors')).toEqual(latest);
  expect(new MotionView(history, world, 0.5).avatar()).toEqual(plain.avatar());
});

test('a camera jump (a teleport) is not blended', () => {
  const { world, field } = worldAt();
  const history = new MotionHistory();
  history.frame(sampleWorld(world));
  world.fieldDisplays.moveCurrent(field, { x: CAMERA_SNAP_DISTANCE + 50, y: 0 });
  history.frame(sampleWorld(world));
  const latest = plainTransforms(world).field(field, 'actors');
  expect(new MotionView(history, world, 0.5).field(field, 'actors')).toEqual(latest);
});

test('a world that holds still gives one picture for every alpha, also after artwork frames', () => {
  const { world, field } = worldAt();
  const history = new MotionHistory();
  world.command({ type: 'pause' });
  world.step(emptyInput());
  history.frame(sampleWorld(world));
  world.artworkFrame();
  history.frame(sampleWorld(world));
  const plain = plainTransforms(world);
  for (const alpha of [0, 0.4, 0.99]) {
    const view = new MotionView(history, world, alpha);
    expect(view.field(field, 'actors')).toEqual(plain.field(field, 'actors'));
    expect(view.layer(field, 'bullet')).toEqual(plain.layer(field, 'bullet'));
    expect(view.avatar()).toEqual(plain.avatar());
    const tank = view.tank(world.player);
    if (tank) expect(tank.angles[0]).toBe(world.player.rotation);
  }
});
