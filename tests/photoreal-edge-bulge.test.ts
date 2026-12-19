import { expect, test } from 'bun:test';
import {
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../src/game/render/tank-film-hook';
import {
  journeyShapes,
  pathAt,
  type JourneyInput,
} from '../src/game/render/photoreal/journey-state';
import { variationFor } from '../src/game/render/photoreal/journey-variation';
import {
  MAX_BULGE,
  MAX_PRESS,
  PRESS_BULGE,
  WallPress,
  wallPress,
  wallPressState,
} from '../src/game/render/photoreal/press';
import { journeySteps } from '../src/game/simulation/journey-steps';
import { World, emptyInput } from '../src/game/simulation/world';

const identity: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const WALL = { x: 0, y: 0, r: 400 };

function circlesOf(rows: [number, number, number][]): Float64Array {
  const out = new Float64Array(rows.length * FILM_STRIDE);
  rows.forEach(([x, y, r], i) => {
    const o = i * FILM_STRIDE;
    out[o + FILM_X] = x;
    out[o + FILM_Y] = y;
    out[o + FILM_R] = r;
    out[o + FILM_PART] = 0;
    out[o + FILM_TYPE] = 1;
  });
  return out;
}

/** A big tank: a ring of bubbles of radius 50, 90 from its centre. */
const BODY = circlesOf(
  [0, 1, 2, 3, 4, 5].map((k) => [
    90 * Math.cos((k * Math.PI) / 3),
    90 * Math.sin((k * Math.PI) / 3),
    50,
  ]),
);

function press(tx: number, ty = 0, player = true) {
  wallPress.reset();
  wallPress.setWalls([WALL]);
  wallPress.noteBody({ ...identity, tx, ty }, BODY, 6, player);
  return wallPressState();
}

test('a big tank with its centre inside but its bubbles over the rim presses at their angles', () => {
  // Centre 300 from the wall's centre: the outer bubbles reach 300 + 90 + 50 = 440, 40 past the rim.
  const state = press(300)!;
  expect(state).not.toBeNull();
  expect(Math.abs(state.angle)).toBeLessThan(1e-6);
  expect(state.amount).toBeCloseTo(40, 4);
  const out = new Float32Array(MAX_PRESS * 4);
  const n = wallPress.fill(0, 1, out);
  expect(n).toBeGreaterThan(0);
  // Every contact is on the +x side, where the bubbles are over, and nonzero.
  for (let k = 0; k < n; k++) {
    expect(Math.abs(out[k * 4]!)).toBeLessThan(1);
    expect(out[k * 4 + 2]).toBeGreaterThan(0);
  }
});

test('the bulge starts with the first touch and grows with how far the body is over', () => {
  expect(press(259)).toBeNull();
  expect(press(260)).toBeNull();
  let last = 0;
  for (let tx = 261; tx <= 380; tx += 1) {
    const amount = press(tx)?.amount ?? 0;
    expect(amount).toBeGreaterThanOrEqual(last);
    // No jump from one pixel of travel.
    expect(amount - last).toBeLessThan(1.5);
    last = amount;
  }
  expect(last).toBeCloseTo(120, 4);
});

test("no overlap gives no contact; other walls and the rules' dent switch are respected", () => {
  expect(press(200)).toBeNull();
  expect(wallPress.n).toBe(0);
  wallPress.reset();
  wallPress.setWalls([WALL]);
  wallPress.noteBody({ ...identity, tx: 380 }, BODY, 6, true, false);
  expect(wallPress.n).toBe(0);
  // A tank far from every wall (its centre beyond 1.15 radii) presses on none.
  expect(press(520)).toBeNull();
  // Only the player's press is told to the journey.
  expect(press(330, 0, false)).toBeNull();
  expect(wallPress.n).toBeGreaterThan(0);
});

test('the highest contact is the body outline and is kept to the quad', () => {
  const p = new WallPress();
  p.add(0, 0, 50, 5000 / (50 * PRESS_BULGE));
  const out = new Float32Array(MAX_PRESS * 4);
  expect(p.fill(0, 1, out)).toBe(1);
  expect(out[2]).toBe(MAX_BULGE);
});

test('the press at the journey start is what the journey continues', () => {
  const state = press(330)!;
  const planned = journeySteps(0);
  const transit = {
    start: { x: 330, y: 0 },
    target: { x: 1300, y: 0 },
    planned,
    entrySlope: 1,
  };
  const make = (age: number): JourneyInput => ({
    a: WALL,
    b: { x: 1391, y: 0, r: 400 },
    tank: pathAt(transit, age),
    rb: 120,
    transit,
    press: { amount: state.amount, angle: state.angle, width: state.width },
    age,
    sinceArrival: 0,
    closed: false,
    depth: 0,
    efficient: false,
    variation: variationFor({ fromCol: 0, fromRow: 0, toCol: 1, toRow: 0, jumpFrame: 31 }),
  });
  const first = journeyShapes(make(0)).a.bump;
  expect(first[2]).toBeCloseTo(state.amount, 3);
  expect(first[0]).toBeCloseTo(state.angle, 3);
  // The next steps eat it smoothly, no jump.
  const next = journeyShapes(make(1)).a.bump;
  expect(Math.abs(next[2] - first[2])).toBeLessThan(0.25 * state.amount);
});

test('the render side does not move when the journey starts', () => {
  const frameOfJump = (noteBodies: boolean) => {
    const world = new World(
      [],
      [],
      3,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      false,
      undefined,
      { journey: true },
    );
    world.jump({ x: 1, y: 0 });
    for (let f = 0; f < 4000; f++) {
      if (noteBodies) press(330);
      if (world.transit) return f;
      world.step(emptyInput());
    }
    return -1;
  };
  expect(frameOfJump(true)).toBe(frameOfJump(false));
});
