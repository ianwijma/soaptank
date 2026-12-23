import { expect, test } from 'bun:test';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import {
  filmCircles,
  liveLayout,
  liveRequest,
  viewCircles,
  type LiveTankParts,
} from '../src/game/render/photoreal/picture-request';
import { FILM_STRIDE } from '../src/game/render/tank-film-hook';

// The live picture of the tank information portrait: the pure parts of it.

const design = AVATARS.find(
  (t) => t.parts.length > 1 && t.parts.some((p) => p.type >= 2000),
) as TankDesign;

const whole = (parts = design.parts): LiveTankParts => ({
  design: { parts },
  displayChildren: parts.map((p) => `part:${p.key}`),
  hiddenParts: new Set(),
  removedParts: new Set(),
});

test('the circles of a view are a copy of as many as it counts, with its guns', () => {
  const made = filmCircles(design),
    buffer = new Float64Array(made.circles.length + FILM_STRIDE);
  buffer.set(made.circles);
  const taken = viewCircles(buffer, made.count);
  expect(taken).toEqual(made);
  buffer.fill(0);
  expect(taken.circles).toEqual(made.circles);
});

test('the layout of a live tank changes when a part is hidden, removed or gone, and then only', () => {
  const tank = whole(),
    full = liveLayout(tank),
    key = design.parts[0]!.key;
  expect(liveLayout(whole())).toBe(full);
  expect(liveLayout({ ...tank, hiddenParts: new Set([key]) })).not.toBe(full);
  expect(liveLayout({ ...tank, removedParts: new Set([key]) })).not.toBe(full);
  expect(liveLayout({ ...tank, displayChildren: tank.displayChildren.slice(1) })).not.toBe(full);
  const moved = design.parts.map((p, i) => (i ? p : { ...p, x: p.x + 5 }));
  expect(liveLayout(whole(moved))).not.toBe(full);
});

test('the picture of a live tank takes the place, size and heading its view has, unthickened', () => {
  const tank = { ...whole(), uid: 7 },
    turn = Math.PI / 3,
    request = liveRequest({
      tank,
      circles: filmCircles(design),
      matrix: { a: Math.cos(turn) * 2, b: Math.sin(turn) * 2, tx: 275, ty: 225 },
      width: 550,
      height: 450,
      pixelRatio: 3,
      light: 0.4,
    });
  expect(request.uid).toBe(7);
  expect(request.layout).toBe(liveLayout(tank));
  expect(request.scale).toBeCloseTo(2);
  expect(request.rotation).toBeCloseTo(turn);
  expect([request.originX, request.originY, request.width, request.height]).toEqual([
    275, 225, 550, 450,
  ]);
  expect([request.pixelRatio, request.light, request.thicken]).toEqual([3, 0.4, false]);
});

test('a live request carries a copy of the shields only when there are some', () => {
  const live = {
      tank: { ...whole(), uid: 7 },
      circles: filmCircles(design),
      matrix: { a: 1, b: 0, tx: 0, ty: 0 },
      width: 550,
      height: 450,
      pixelRatio: 1,
      light: 1,
    },
    shield = { radius: 40, alpha: 1 };
  expect('shields' in liveRequest(live)).toBe(false);
  expect('shields' in liveRequest({ ...live, shields: [] })).toBe(false);
  const { shields } = liveRequest({ ...live, shields: [shield] });
  expect(shields).toEqual([shield]);
  expect(shields![0]).not.toBe(shield);
});
