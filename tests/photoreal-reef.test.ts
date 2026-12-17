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
import { worldLight } from '../src/game/core/world-light';
import {
  OUTSIDE_GROWTH,
  pieceColour,
  placeReefPieces,
  REEF_PIECE_SCALE,
} from '../src/game/render/photoreal/reef-pieces';

/** 37 pieces, smallest first, as reef-pieces.json lists them. */
const KINDS = 37;
const RADIUS = 423.75;

/** The sites shown over a large area around one arena at (0, 0), as share of the radius. */
function sitesAround(origin = { x: 0, y: 0 }) {
  const side = 8 * RADIUS;
  const view = { width: side, height: side };
  // the view's top left at (-side / 2, -side / 2): the arena sits in its middle
  const arena = { x: side / 2, y: side / 2, radius: RADIUS, alpha: 1 };
  return placeReefPieces(KINDS, view, origin, [arena], 0).map((piece) => ({
    ...piece,
    share: Math.hypot(piece.x - arena.x, piece.y - arena.y) / RADIUS,
  }));
}

test('the arena thins the reef toward its middle, whose third holds a few small pieces only', () => {
  const sites = sitesAround();
  const shown = (from: number, to: number) =>
    sites.filter((s) => s.share >= from && s.share < to).reduce((sum, s) => sum + s.alpha, 0) /
    // the lattice's sites per area: one per cell
    ((Math.PI * (to * to - from * from) * RADIUS * RADIUS) /
      ((REEF_CELL_PIXELS * REEF_CELL_PIXELS * Math.sqrt(3)) / 2));
  const middle = shown(0, 1 / 3),
    edge = shown(0.6, 1),
    outside = shown(1.6, 3);
  expect(middle).toBeLessThan(0.3);
  expect(edge).toBeGreaterThan(middle);
  expect(outside).toBeGreaterThan(edge);
  expect(outside).toBeGreaterThan(0.9);
  // the middle third: small pieces only
  for (const site of sites.filter((s) => s.share < 1 / 3))
    expect(site.kind / (KINDS - 1)).toBeLessThan(0.36);
  // fuller toward the edge
  expect(reefThreshold(0.9)).toBeLessThan(reefThreshold(0.5));
});

test('pieces are larger well outside the arena, by at most the outside growth', () => {
  const sites = sitesAround();
  for (const site of sites) {
    expect(site.scale).toBeGreaterThanOrEqual(REEF_PIECE_SCALE * 0.82 - 1e-9);
    expect(site.scale).toBeLessThanOrEqual(REEF_PIECE_SCALE * 1.18 * (1 + OUTSIDE_GROWTH) + 1e-9);
    if (site.share < 1) expect(site.scale).toBeLessThanOrEqual(REEF_PIECE_SCALE * 1.18 + 1e-9);
  }
  expect(sites.some((s) => s.scale > REEF_PIECE_SCALE * 1.18)).toBe(true);
});

test('no piece shows twice close together: sites within three steps differ', () => {
  // (away from the hash period's seam at multiples of 64)
  for (let i = 4; i < 60; i++)
    for (let j = 4; j < 60; j++)
      for (let di = -3; di <= 3; di++)
        for (let dj = -3; dj <= 3; dj++) {
          if ((di === 0 && dj === 0) || Math.max(Math.abs(di), Math.abs(dj), Math.abs(di + dj)) > 3)
            continue;
          expect(pieceColour(i, j)).not.toBe(pieceColour(i + di, j + dj));
        }
  // on a floor the size of a desktop, a piece comes back no nearer than four sites away
  const floor = placeReefPieces(KINDS, { width: 3000, height: 1800 }, { x: 0, y: 0 }, [], 0);
  for (const a of floor)
    for (const b of floor)
      if (a !== b && a.kind === b.kind)
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2.5 * REEF_CELL_PIXELS);
});

test('the pieces repeat with the lattice: wrapping the origin moves none of them', () => {
  const view = { width: 1600, height: 1200 };
  const period = REEF_HASH_PERIOD * REEF_CELL_PIXELS;
  const a = placeReefPieces(KINDS, view, { x: 37, y: -12 }, [], 0);
  for (const shift of [
    { x: period, y: 0 },
    { x: period / 2, y: (period * Math.sqrt(3)) / 2 },
    { x: -period * 3, y: 0 },
  ]) {
    const b = placeReefPieces(KINDS, view, { x: 37 + shift.x, y: -12 + shift.y }, [], 0);
    const key = (p: { kind: number; x: number; y: number; rotation: number }) =>
      `${p.kind} ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.rotation.toFixed(6)}`;
    expect(b.map(key).sort()).toEqual(a.map(key).sort());
  }
  // and every piece kind turns up on a large floor
  const floor = placeReefPieces(KINDS, { width: 6000, height: 6000 }, { x: 0, y: 0 }, [], 0);
  expect(new Set(floor.map((p) => p.kind)).size).toBe(KINDS);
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
