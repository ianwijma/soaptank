import { expect, test } from 'bun:test';
import {
  Foam,
  FOAM_MOST,
  homeLayout,
  homeSeats,
  restingPlaces,
  type FoamCell,
} from '../src/game/render/menu-foam';

// The foam of the home menu (decision 293).

const none = () => undefined;
const rested = (newGame = false) => {
  const foam = new Foam(homeSeats(newGame));
  foam.settle();
  return foam;
};
const run = (foam: Foam, seconds: number, calm = true) => {
  let moved = false;
  for (let t = 0; t < seconds; t += 1 / 60) moved = foam.step(1 / 60, t, null, calm, none);
  return moved;
};
const cell = (foam: Foam, id: string): FoamCell => foam.cells.find((one) => one.seat.id === id)!;

test('a calm lump at rest stands still, so that it need not be drawn again', () => {
  const foam = rested();
  expect(run(foam, 1)).toBe(false);
  // Swaying, it moves, but only a little.
  expect(run(foam, 1, false)).toBe(true);
  for (const { seat, x, y } of foam.cells)
    expect(Math.hypot(x - seat.x, y - seat.y)).toBeLessThan(6);
});

test('it grows bubble by bubble and comes to rest', () => {
  const foam = rested();
  foam.clear();
  expect(run(foam, 1)).toBe(false);
  expect(foam.cells.every(({ r }) => r === 0)).toBe(true);
  foam.grow();
  run(foam, 0.25);
  expect(cell(foam, 'play_btn').r).toBeGreaterThan(50);
  expect(foam.cells.at(-1)!.r).toBe(0);
  run(foam, 4);
  for (const { seat, r } of foam.cells) expect(r).toBeCloseTo(seat.r, 0);
});

test('a popped bubble is gone, its neighbours fall in, and it comes back', () => {
  const foam = rested(),
    suds = cell(foam, 'suds-0'),
    play = cell(foam, 'play_btn');
  expect(foam.at(suds.x, suds.y)).toBe(suds);
  foam.pop(suds, 1);
  expect(suds.r).toBe(0);
  expect(foam.at(suds.x, suds.y)).not.toBe(suds);
  // Toward the hole: up and to the left.
  expect(play.vx).toBeLessThan(0);
  expect(play.vy).toBeLessThan(0);
  run(foam, 0.8);
  expect(suds.r).toBe(0);
  run(foam, 3);
  expect(suds.r).toBeCloseTo(suds.seat.r, 0);
});

test('a place belongs to the bubble it lies deepest in, and to none outside the lump', () => {
  const foam = rested();
  for (const one of foam.cells) {
    const { x, y } = foam.middle(one);
    expect(foam.at(x, y)?.seat.id).toBe(one.seat.id);
  }
  expect(foam.at(900, 900)).toBeUndefined();
});

test('New game gets a bubble of its own; the others keep their place', () => {
  const foam = rested(),
    play = cell(foam, 'play_btn');
  foam.seat(homeSeats(true));
  expect(cell(foam, 'play_btn')).toBe(play);
  expect(cell(foam, 'newGame_btn').r).toBe(0);
  run(foam, 3);
  expect(cell(foam, 'newGame_btn').r).toBeCloseTo(62, 0);
  // Found while the menu is away, it waits with the others.
  const away = rested();
  away.seat(homeSeats(true));
  away.clear();
  run(away, 1);
  expect(away.cells.every(({ r }) => r === 0)).toBe(true);
  for (const newGame of [false, true]) {
    const seats = homeSeats(newGame);
    expect(seats.length).toBeLessThanOrEqual(FOAM_MOST);
    expect(new Set(seats.map(({ id }) => id)).size).toBe(seats.length);
  }
});

test('in every window the bubbles and the name are inside it and clear of each other', () => {
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [844, 390],
    [820, 1180],
    [1280, 800],
    [2560, 1080],
    [600, 400],
  ] as const) {
    const layout = homeLayout(width, height),
      seats = homeSeats(true),
      places = restingPlaces(seats, layout.scale),
      buttons = seats.filter(({ button }) => button);
    let top = Infinity;
    for (const { id, r } of seats) {
      const at = places.get(id)!,
        x = layout.x + at.x,
        y = layout.y + at.y,
        reach = r * layout.scale;
      top = Math.min(top, y - reach);
      expect(x - reach, `${id} left at ${width}x${height}`).toBeGreaterThanOrEqual(0);
      expect(x + reach, `${id} right at ${width}x${height}`).toBeLessThanOrEqual(width);
      expect(y - reach, `${id} top at ${width}x${height}`).toBeGreaterThanOrEqual(0);
      expect(y + reach, `${id} bottom at ${width}x${height}`).toBeLessThanOrEqual(height);
    }
    // The letters are about 0.212 of the name's width high, half of it under its middle.
    expect(layout.title.y + layout.title.width * 0.106).toBeLessThanOrEqual(top + 12);
    // A thumb hits every button.
    for (const { r } of buttons) expect(2 * r * layout.scale).toBeGreaterThanOrEqual(44);
  }
});
