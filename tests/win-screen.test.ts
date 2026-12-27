import { expect, test } from 'bun:test';
import { WIN_PROGRESS_LAST, WinScreenState } from '../src/game/core/win-screen';
import { winLayout } from '../src/game/render/win-foam';

test('win preparation takes forty frames, with the dim progress at 39, before the fade', () => {
  const state = new WinScreenState();
  expect([state.contentFrame, state.alpha, state.progress, state.progressFraction]).toEqual([
    1, 0, 0, 0,
  ]);
  for (let i = 0; i < 20; i++) state.advance();
  expect(state.progressFraction).toBeCloseTo(20 / WIN_PROGRESS_LAST, 12);
  for (let i = 0; i < 19; i++) state.advance();
  expect([state.contentFrame, state.alpha, state.progress, state.progressFraction]).toEqual([
    1, 0, 39, 1,
  ]);
  state.advance();
  expect([state.contentFrame, state.alpha, state.progress]).toEqual([2, 0, 39]);
  state.advance();
  expect([state.contentFrame, state.alpha]).toEqual([3, 22 / 256]);
  for (let i = 0; i < 21; i++) state.advance();
  expect([state.contentFrame, state.alpha, state.complete]).toEqual([24, 1, false]);
  state.advance();
  expect([state.age, state.contentFrame, state.complete]).toEqual([63, 25, true]);
  state.advance();
  expect(state.age).toBe(63);
});

const WINDOWS = [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [600, 510],
  [700, 600],
  [820, 1180],
  [1024, 600],
  [1280, 800],
  [2560, 1080],
] as const;

test.each(WINDOWS)('the foam and the words of the win screen lie inside %ix%i', (width, height) => {
  const { seats, scale, x, y, picture, tank, words } = winLayout(width, height),
    at = (id: string) => {
      const seat = seats.find((seat) => seat.id === id)!;
      return { x: x + seat.x * scale, y: y + seat.y * scale, r: seat.r * scale };
    };
  for (const { id } of seats) {
    const { x, y, r } = at(id);
    expect(x - r, id).toBeGreaterThanOrEqual(0);
    expect(x + r, id).toBeLessThanOrEqual(width);
    expect(y - r, id).toBeGreaterThanOrEqual(0);
    expect(y + r, id).toBeLessThanOrEqual(height);
    expect(x - r).toBeGreaterThan(picture.left);
    expect(x + r).toBeLessThan(picture.left + picture.width);
    expect(y - r).toBeGreaterThan(picture.top);
    expect(y + r).toBeLessThan(picture.top + picture.height);
    // Clear of the words.
    if (words.beside) expect(x + r).toBeLessThan(words.left);
    else expect(y - r).toBeGreaterThan(words.y);
  }
  // The words have room.
  expect(words.width).toBeGreaterThan(180);
  if (!words.beside) {
    // One line of heading, about 17 times its size long, except on a phone.
    const lines = width < 600 ? 2 : 1;
    expect(words.heading * 17).toBeLessThan(words.width * lines);
    expect(words.y).toBeGreaterThan(words.heading * 1.15 * lines + words.text * 5);
  }
  // The corners of the tank's box touch its bubble, and the buttons are large enough for a thumb.
  expect(Math.hypot(tank.width, tank.height) / 2).toBeLessThanOrEqual(at('tank').r * 1.05);
  for (const id of ['continue', 'menu']) expect(at(id).r * 2, id).toBeGreaterThanOrEqual(66);
});
