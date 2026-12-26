import { expect, test } from 'bun:test';
import { LooseBubbles } from '../src/game/render/loose-bubbles';
import { Foam } from '../src/game/render/menu-foam';
import { pauseLayout, pauseSeats } from '../src/game/render/pause-foam';

const WINDOWS = [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [1280, 800],
  [2560, 1080],
] as const;

test('the buttons and the title lie inside any window, clear of each other', () => {
  for (const [width, height] of WINDOWS)
    for (const feedback of [true, false]) {
      const { scale, x, y, title } = pauseLayout(width, height);
      const where = `${width}x${height}`;
      expect(title.y - title.size / 2, where).toBeGreaterThanOrEqual(0);
      for (const seat of pauseSeats(feedback).filter(({ button }) => button)) {
        const at = { x: x + seat.x * scale, y: y + seat.y * scale, r: seat.r * scale };
        expect(at.x - at.r, `${where} ${seat.id}`).toBeGreaterThanOrEqual(0);
        expect(at.x + at.r, `${where} ${seat.id}`).toBeLessThanOrEqual(width);
        expect(at.y + at.r, `${where} ${seat.id}`).toBeLessThanOrEqual(height);
        expect(at.y - at.r, `${where} ${seat.id}`).toBeGreaterThan(title.y + title.size / 2);
      }
    }
});

test('the whole lump lies inside the picture it is painted in', () => {
  for (const [width, height] of WINDOWS) {
    const { scale, x, y, picture } = pauseLayout(width, height);
    for (const seat of pauseSeats(true)) {
      const r = seat.r * scale;
      expect(x + seat.x * scale - r).toBeGreaterThan(picture.left);
      expect(x + seat.x * scale + r).toBeLessThan(picture.left + picture.width);
      expect(y + seat.y * scale - r).toBeGreaterThan(picture.top);
      expect(y + seat.y * scale + r).toBeLessThan(picture.top + picture.height);
    }
  }
});

test('without feedback the settings lie in the middle', () => {
  const seats = pauseSeats(false);
  expect(seats.some(({ id }) => id === 'feedback')).toBe(false);
  expect(seats.find(({ id }) => id === 'settings')?.x).toBe(0);
  expect(pauseSeats(true).filter(({ button }) => button)).toHaveLength(5);
});

test('the foam of the pause screen comes to rest, that of home keeps swaying', () => {
  const movesOn = (sways: boolean) => {
    const foam = new Foam(pauseSeats(true), sways);
    let moved = false;
    for (let i = 0; i < 600; i++) moved = foam.step(1 / 60, i / 60, null, false, () => undefined);
    return moved;
  };
  expect(movesOn(false)).toBe(false);
  expect(movesOn(true)).toBe(true);
});

test('without a layout there are no loose bubbles, only what a burst leaves for a moment', () => {
  const spray = new LooseBubbles(() => 0.5);
  const step = (i: number) => spray.step(1 / 60, i / 60, null, false);
  for (let i = 0; i < 300; i++) expect(step(i)).toBe(false);
  spray.burst({ x: 50, y: 50, r: 20 });
  expect(step(300)).toBe(true);
  for (let i = 301; i < 600; i++) step(i);
  expect(step(600)).toBe(false);
  expect(spray.loose).toHaveLength(0);
});
