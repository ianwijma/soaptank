import { expect, test } from 'bun:test';
import { GunAnchors, GunArtFilter, forEachCollar } from '../src/game/render/photoreal/collars';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../src/game/render/tank-film-hook';

// Decision 235: a gun that stands still is drawn the same every frame. The old gun art of a big
// weapon (The One's cannon 3008, the Forcefield 5005) has several bubbles of nearly one size whose
// radii trade places as the art breathes; the gun sat on whichever was biggest that frame.

const matrix: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 300, ty: 200 };

/** One weapon part of two bubbles, 26 px apart, whose radii swap every frame, plus a body bubble. */
function frame(n: number): Float64Array {
  const circles = new Float64Array(3 * FILM_STRIDE);
  const set = (i: number, x: number, y: number, r: number, part: number, type: number) => {
    const o = i * FILM_STRIDE;
    circles[o + FILM_X] = x;
    circles[o + FILM_Y] = y;
    circles[o + FILM_R] = r;
    circles[o + FILM_PART] = part;
    circles[o + FILM_TYPE] = type;
    circles[o + FILM_ANGLE] = 0;
    circles[o + FILM_ALPHA] = 1;
  };
  set(0, 0, 0, 40, 0, 1);
  set(1, -28, 0, n % 2 ? 20 : 20.4, 1, 3008);
  set(2, -2, 1, n % 2 ? 20.4 : 20, 1, 3008);
  return circles;
}

function poses(frames: number, anchors?: GunAnchors, artAnchors?: GunAnchors) {
  const tank = {},
    filter = new GunArtFilter(artAnchors),
    seen: string[] = [];
  for (let n = 0; n < frames; n++) {
    anchors?.use(tank);
    artAnchors?.use(tank);
    const art = filter.apply(frame(n), 3, () => true);
    forEachCollar(
      matrix,
      art.circles,
      art.count,
      // (The gun's size is fixed by `fixedGunRadius`, not by the breathing bubble.)
      (place) => seen.push([place.x, place.y, place.heading, place.part].join(',')),
      art.circles,
      anchors,
    );
  }
  return seen;
}

test('without a memory the gun jumps between the two near-equal bubbles', () => {
  expect(new Set(poses(30)).size).toBe(2);
});

test('an idle gun is drawn with the same place and heading every frame', () => {
  const seen = poses(200, new GunAnchors(), new GunAnchors());
  expect(seen.length).toBe(200);
  expect(new Set(seen).size).toBe(1);
});

test('a part that changes its number of bubbles picks again, and keeps that pick', () => {
  const anchors = new GunAnchors(),
    tank = {};
  anchors.use(tank);
  expect(anchors.recall(1, 2)).toBe(-1);
  anchors.remember(1, 2, 1);
  expect(anchors.recall(1, 2)).toBe(1);
  expect(anchors.recall(1, 3)).toBe(-1);
  anchors.use({});
  expect(anchors.recall(1, 2)).toBe(-1);
});
