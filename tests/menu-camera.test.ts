import { expect, test } from 'bun:test';
import {
  glide,
  homeAway,
  MENU_PLACES,
  MenuCamera,
  spotNearness,
  type MenuPlace,
} from '../src/game/render/menu-camera';

// The camera that flies between the menu screens (decision 296).

const NAMES = Object.keys(MENU_PLACES) as MenuPlace[],
  WINDOW = { width: 1000, height: 600 };

test('no two screens are ever in the window together', () => {
  for (const a of NAMES)
    for (const b of NAMES)
      if (a !== b) {
        const p = MENU_PLACES[a],
          q = MENU_PLACES[b];
        expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBeGreaterThan(1);
      }
});

test('a glide only goes forward, without a jump', () => {
  expect([glide(-1), glide(0), glide(1), glide(2)]).toEqual([0, 0, 1, 1]);
  let last = 0;
  for (let t = 0; t <= 1; t += 0.005) {
    const k = glide(t);
    expect(k).toBeGreaterThanOrEqual(last);
    expect(k - last).toBeLessThan(0.02);
    last = k;
  }
  expect(last).toBeGreaterThan(0.99);
});

test('it flies from where it is, also when it is sent elsewhere on the way', () => {
  const camera = new MenuCamera();
  camera.flies = true;
  camera.go('tanks', 100);
  expect(camera.at(100)).toMatchObject({ x: 0, y: 0 });
  expect(camera.offset('home', 100, WINDOW)).toEqual({ x: 0, y: 0 });
  const half = camera.at(500);
  expect(half.x).toBeLessThan(-0.2);
  expect(half.x).toBeGreaterThan(MENU_PLACES.tanks.x);
  camera.go('home', 500);
  expect(camera.at(500)).toEqual(half);
  const left = camera.left(500);
  expect(left).toBeGreaterThan(800);
  expect(left).toBeLessThan(1500);
  expect(camera.at(500 + left)).toEqual({ x: 0, y: 0, light: 1 });
  expect(camera.left(500 + left)).toBe(0);
  // It is there: asking for the same place again starts nothing.
  camera.go('home', 9000);
  expect(camera.left(9000)).toBe(0);
});

test('home goes out with the camera, stays where nothing flies, and never comes back over another screen', () => {
  const camera = new MenuCamera(),
    away = (left: boolean, now: number) => homeAway(camera, left, now, WINDOW).x;
  camera.go('tanks', 0);
  expect(away(false, 0)).toBe(0);
  camera.go('home', 0);
  camera.flies = true;
  camera.go('tanks', 0);
  expect(away(true, 400)).toBeGreaterThan(0);
  // The reef is lost on the way.
  camera.flies = false;
  camera.settle();
  expect(away(true, 401)).toBeGreaterThan(WINDOW.width);
});

test('at rest only the own open sand counts', () => {
  for (const a of NAMES)
    for (const b of NAMES)
      expect(spotNearness(MENU_PLACES[a], MENU_PLACES[b])).toBe(a === b ? 1 : 0);
  expect(spotNearness(MENU_PLACES.home, { x: -0.5, y: 0 })).toBeCloseTo(0.5);
});

test('without a moving reef, or when that goes, it is there at once', () => {
  const camera = new MenuCamera();
  camera.go('enemies', 0);
  expect(camera.left(0)).toBe(0);
  expect(camera.offset('enemies', 0, WINDOW)).toEqual({ x: 0, y: 0 });
  camera.flies = true;
  camera.go('settings', 10);
  expect(camera.left(10)).toBeGreaterThan(0);
  camera.settle();
  expect(camera.offset('settings', 11, WINDOW)).toEqual({ x: 0, y: 0 });
});
