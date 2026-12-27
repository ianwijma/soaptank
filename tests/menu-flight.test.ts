import { expect, test } from 'bun:test';
import { MENU_PLACES } from '../src/game/render/menu-camera';
import {
  FLIGHTS,
  flightOfHome,
  flightOfReef,
  flightOfScreen,
  flightSpan,
  type FlightTo,
} from '../src/game/render/menu-flight';
import { MENU_REEF_SHAPES } from '../src/game/render/menu-reef';
import { placeReefPieces } from '../src/game/render/photoreal/reef-pieces';
import { flightResolution } from '../src/game/render/sharpness';

// The flights from home to a run, the arena and the editor (decision 296).

const NAMES = Object.keys(FLIGHTS) as FlightTo[];
/** The two numbers of a `translate(a%, b%)`, as parts. */
const moved = (transform: string) =>
  [...transform.matchAll(/(-?[\d.]+)%/g)].map((found) => Number(found[1]) / 100);

test('Build lies down to the left and the arena down to the right, clear of every other screen', () => {
  expect(FLIGHTS.editor.x).toBeLessThan(0);
  expect(FLIGHTS.arena.x).toBeGreaterThan(0);
  for (const { x, y } of [FLIGHTS.editor, FLIGHTS.arena]) {
    expect(y).toBeGreaterThan(0);
    for (const place of Object.values(MENU_PLACES))
      expect(Math.max(Math.abs(place.x - x), Math.abs(place.y - y))).toBeGreaterThan(1);
  }
});

test('the open sand flown to does not reach into home, whose coral stays where it was', () => {
  for (const { name, stage, origin, arena } of MENU_REEF_SHAPES)
    for (const { x, y, clear } of [FLIGHTS.editor, FLIGHTS.arena]) {
      const home = { ...arena, alpha: 1 },
        there = {
          x: arena.x + x * stage.width,
          y: arena.y + y * stage.height,
          radius: arena.radius * clear,
          alpha: 1,
        },
        // (37 kinds, as reef-pieces.json lists; pieces just outside the window reach into it.)
        pieces = (arenas: (typeof home)[]) => placeReefPieces(37, stage, origin, arenas, 120);
      expect(pieces([home, there]), name).toEqual(pieces([home]));
    }
});

test.each(NAMES)('the picture of the flight to the %s covers the window all the way', (to) => {
  const path = FLIGHTS[to],
    { left, top, width, height } = flightSpan(path),
    end = flightOfReef(path).frames[1]!.transform,
    [x, y] = moved(end) as [number, number];
  // At the start, and at the end, when the window is over the other corner of it. (In windows.)
  for (const [l, t] of [
    [left, top],
    [left + x * width, top + y * height],
  ] as const) {
    expect(l).toBeLessThanOrEqual(1e-4);
    expect(t).toBeLessThanOrEqual(1e-4);
    expect(l + width).toBeGreaterThanOrEqual(1 - 1e-4);
    expect(t + height).toBeGreaterThanOrEqual(1 - 1e-4);
  }
  // Home and the screen move as far as the reef does.
  expect(x * width).toBeCloseTo(-path.x, 3);
  expect(y * height).toBeCloseTo(-path.y, 3);
  if (path.zoom === 1) {
    expect(moved(flightOfHome(path)[1]!.transform!)).toEqual([-path.x, -path.y]);
    expect(moved(flightOfScreen(path)[0]!.transform)).toEqual([path.x, path.y]);
  }
});

test('the picture of a flight has at most six million pixels, and never more than the reef', () => {
  expect(flightResolution(960, 600, 2)).toBe(2);
  const resolution = flightResolution(5760, 3384, 2);
  expect(5760 * 3384 * resolution ** 2).toBeCloseTo(6_000_000, 0);
});
