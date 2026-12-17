import { expect, test } from 'bun:test';
import {
  REEF_CELL_PIXELS,
  REEF_HASH_PERIOD,
  REEF_KEY_LIGHTS,
  REEF_PARALLAX,
  ReefAnchor,
  reefBlend,
  reefThreshold,
  wrapReefOrigin,
  type FieldPlace,
} from '../src/game/render/photoreal/reef-keys';
import { REEF_SHARE_AT } from '../src/game/render/photoreal/reef-colours';
import { worldLight } from '../src/game/core/world-light';

/** The share of the key tile that shows reef at a threshold (the bake's table, interpolated). */
function reefShare(threshold: number): number {
  if (threshold <= REEF_SHARE_AT[0]![0]) return 1;
  for (let i = 1; i < REEF_SHARE_AT.length; i++) {
    const [x1, y1] = REEF_SHARE_AT[i]!;
    const [x0, y0] = REEF_SHARE_AT[i - 1]!;
    if (threshold <= x1) return y0 + ((y1 - y0) * (threshold - x0)) / (x1 - x0);
  }
  return 0;
}

test('an arena is about a third reef, toward its edge; its middle stays sand', () => {
  // area-weighted over the disc
  const steps = 400;
  let reef = 0,
    area = 0,
    middle = 0,
    middleArea = 0;
  for (let i = 0; i < steps; i++) {
    const share = (i + 0.5) / steps;
    const ring = share;
    const shown = reefShare(reefThreshold(share));
    reef += shown * ring;
    area += ring;
    if (share < 1 / 3) {
      middle += shown * ring;
      middleArea += ring;
    }
  }
  expect(reef / area).toBeGreaterThan(0.25);
  expect(reef / area).toBeLessThan(0.35);
  expect(middle / middleArea).toBeLessThan(0.03);
  // fuller toward the edge, and outside as full as the key picture (about two fifths reef)
  expect(reefThreshold(0.9)).toBeLessThan(reefThreshold(0.5));
  expect(reefShare(reefThreshold(1.3))).toBeGreaterThan(0.4);
});

test('each key shows alone at its own light, and neighbours blend linearly between', () => {
  REEF_KEY_LIGHTS.forEach((light, key) => {
    const blend = reefBlend(light);
    const shown = blend.t === 0 ? blend.lower : blend.t === 1 ? blend.upper : -1;
    expect([light, shown]).toEqual([light, key]);
  });
  expect(reefBlend(0.875)).toEqual({ lower: 0, upper: 1, t: 0.5 });
  expect(reefBlend(0.6)).toMatchObject({ lower: 1, upper: 2 });
  expect(reefBlend(0.6).t).toBeCloseTo(0.6, 10);
  expect(reefBlend(0.1)).toMatchObject({ lower: 3, upper: 4 });
  // out of range and broken values hold the ends
  expect(reefBlend(2)).toEqual({ lower: 0, upper: 1, t: 0 });
  expect(reefBlend(-1)).toEqual({ lower: 3, upper: 4, t: 1 });
  expect(reefBlend(Number.NaN)).toEqual({ lower: 0, upper: 1, t: 0 });
});

test('the blend is continuous over the whole light range (no jump between keys)', () => {
  const picture = (light: number) => {
    const { lower, upper, t } = reefBlend(light);
    const weights = [0, 0, 0, 0, 0];
    weights[lower]! += 1 - t;
    weights[upper]! += t;
    return weights;
  };
  for (let i = 0; i < 1000; i++) {
    const a = picture(i / 1000),
      b = picture((i + 1) / 1000);
    const step = a.reduce((sum, w, k) => sum + Math.abs(w - b[k]!), 0);
    expect(step).toBeLessThan(0.01 + 1e-9);
  }
});

test('the test depths 0, 20, 40 and 60 show the expected keys', () => {
  const at = (d: number) => reefBlend(worldLight(d, 0));
  expect(at(0)).toEqual({ lower: 0, upper: 1, t: 0 });
  expect(at(20)).toMatchObject({ lower: 1, upper: 2 }); // light 0.74: A-2, a touch of A-3
  expect(at(20).t).toBeLessThan(0.1);
  expect(at(40)).toMatchObject({ lower: 2, upper: 3 }); // light 0.26: A-4, a touch of A-3
  expect(at(40).t).toBeGreaterThan(0.9);
  expect(at(60)).toEqual({ lower: 3, upper: 4, t: 1 });
});

test('Efficiency Mode takes the nearest key, no blend', () => {
  expect(reefBlend(1, true)).toEqual({ lower: 0, upper: 0, t: 0 });
  expect(reefBlend(0.7, true)).toEqual({ lower: 1, upper: 1, t: 0 });
  expect(reefBlend(0.3, true)).toEqual({ lower: 3, upper: 3, t: 0 });
  expect(reefBlend(0, true)).toEqual({ lower: 4, upper: 4, t: 0 });
});

const place = (key: object, x: number, y: number, col = 0, row = 0): FieldPlace => ({
  key,
  col,
  row,
  x,
  y,
});

/** The origin as the shader sees it: moved by whole lattice periods it is the same picture. */
const cellPixels = REEF_CELL_PIXELS;
function samePicture(a: { x: number; y: number }, b: { x: number; y: number }) {
  // in the shader's lattice coordinates the difference must be whole hash periods
  const dx = (a.x - b.x) / cellPixels,
    dy = (a.y - b.y) / cellPixels;
  const sx = (dx - dy / Math.sqrt(3)) / REEF_HASH_PERIOD,
    sy = (dy * 2) / Math.sqrt(3) / REEF_HASH_PERIOD;
  return Math.abs(sx - Math.round(sx)) < 1e-6 && Math.abs(sy - Math.round(sy)) < 1e-6;
}

test('the reef stays put in the world: it makes the parallax share of the field’s move', () => {
  const field = {};
  const anchor = new ReefAnchor();
  const first = anchor.update(place(field, 100, 50), [place(field, 100, 50)]);
  // the camera moves: the field moves on the screen by (-30, 12)
  const second = anchor.update(place(field, 70, 62), [place(field, 70, 62)]);
  expect(
    samePicture(second, { x: first.x - 30 * REEF_PARALLAX, y: first.y + 12 * REEF_PARALLAX }),
  ).toBe(true);
  // the camera standing still keeps the reef still (no swimming with time)
  const third = anchor.update(place(field, 70, 62), [place(field, 70, 62)]);
  expect(third).toEqual(second);
  expect(REEF_PARALLAX).toBeGreaterThan(0.7);
  expect(REEF_PARALLAX).toBeLessThanOrEqual(1);
});

test('handing over to the next field during a crossing does not move the reef', () => {
  const old = {},
    next = {};
  const anchor = new ReefAnchor();
  anchor.update(place(old, 0, 0), [place(old, 0, 0), place(next, 900, 0, 1, 0)]);
  const before = anchor.update(place(old, -20, 0), [place(old, -20, 0), place(next, 880, 0, 1, 0)]);
  // the player's field becomes the next one; this frame the camera moved 20 more pixels
  const after = anchor.update(place(next, 860, 0, 1, 0), [
    place(old, -40, 0),
    place(next, 860, 0, 1, 0),
  ]);
  expect(samePicture(after, { x: before.x - 20 * REEF_PARALLAX, y: before.y })).toBe(true);
});

test('a field never seen before places the reef anew, at its own part of the reef', () => {
  const anchor = new ReefAnchor();
  const a = anchor.update(place({}, 0, 0, 0, 0), []);
  const b = anchor.update(place({}, 0, 0, 40, 0), []);
  expect(samePicture(a, b)).toBe(false);
  const again = new ReefAnchor().update(place({}, 0, 0, 40, 0), []);
  expect(again).toEqual(b);
});

test('the origin stays small, and wrapping it never changes the picture', () => {
  for (const point of [
    { x: 0, y: 0 },
    { x: 123456.7, y: -98765.4 },
    { x: -5e6, y: 3e6 },
    { x: 77, y: 1e5 },
  ]) {
    const wrapped = wrapReefOrigin(point);
    expect(samePicture(wrapped, point)).toBe(true);
    const period = REEF_HASH_PERIOD * cellPixels;
    expect(Math.abs(wrapped.x)).toBeLessThan(2 * period);
    expect(Math.abs(wrapped.y)).toBeLessThan(period);
  }
  // a long run: the anchor followed over 60 fields keeps a small origin
  const field = {};
  const anchor = new ReefAnchor();
  let origin = anchor.update(place(field, 0, 0), [place(field, 0, 0)]);
  for (let i = 1; i <= 600; i++)
    origin = anchor.update(place(field, -i * 200, i * 37), [place(field, -i * 200, i * 37)]);
  expect(Math.abs(origin.x) + Math.abs(origin.y)).toBeLessThan(4 * REEF_HASH_PERIOD * cellPixels);
});
