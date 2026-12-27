import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES } from '../src/game/data/catalog';
import { forEachCollar } from '../src/game/render/photoreal/collars';
import { GunModels, parseGunManifest } from '../src/game/render/photoreal/gun-cache';
import { BASE_BOOST, buildGunGeometry } from '../src/game/render/photoreal/gun-geometry';
import { turnedGunBox } from '../src/game/render/photoreal/gun-live';
import { fixedGunRadius } from '../src/game/render/photoreal/gun-rest';
import { readGltfMesh } from '../src/game/render/photoreal/gltf-lite';
import {
  fitRequest,
  frameRequest,
  iconRequest,
  stillRequest,
  type PictureRequest,
} from '../src/game/render/photoreal/picture-request';
import {
  FILM_OWN,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
} from '../src/game/render/tank-film-hook';
import { framing } from '../src/game/render/portrait-view';
import { TankPose } from '../src/game/render/tank-shapes';

// Decision 309: a tank card shows every gun whole. Checked with the real gun models: every vertex,
// placed the way the film places a gun, against the edge of the card.

const PHOTOREAL = new URL('../public/photoreal/', import.meta.url);
const models = new GunModels();
models.set(
  parseGunManifest(JSON.parse(readFileSync(new URL('gun-models.json', PHOTOREAL), 'utf8')))!,
);
const geometries = new Map<number, ReturnType<typeof readGun>>();
function readGun(type: number) {
  const { vertices, outline } = buildGunGeometry(
      readGltfMesh(readFileSync(new URL(`guns/${type}.glb`, PHOTOREAL))),
    ),
    points: [number, number][] = [];
  // Ten numbers a vertex; the last four are the shadow's.
  for (let i = 0; i < vertices.length - 40; i += 10) points.push([vertices[i]!, vertices[i + 1]!]);
  return { outline, points };
}
function gun(type: number) {
  if (!geometries.has(type)) geometries.set(type, readGun(type));
  return geometries.get(type)!;
}
const gunBox = (type: number, angle: number, shadow: boolean) =>
  models.has(type)
    ? turnedGunBox(gun(type).outline, type, models.scale(type), angle, shadow)
    : null;

/** The request as the maker paints it once the guns are in. */
const painted = (request: PictureRequest) => (request.fit ? fitRequest(request, gunBox) : request);

/** The box of everything solid the film draws of a request, in the card's pixels. */
function drawn({ circles, design, scale, originX, originY }: PictureRequest) {
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  const add = (x: number, y: number, r = 0) => {
    box.minX = Math.min(box.minX, x - r);
    box.maxX = Math.max(box.maxX, x + r);
    box.minY = Math.min(box.minY, y - r);
    box.maxY = Math.max(box.maxY, y + r);
  };
  for (let i = 0; i < circles.count; i++) {
    const at = (field: number) => circles.circles[i * FILM_STRIDE + field]!;
    // A gun model takes the place of its weapon's art, but for the bubble that holds it.
    if (models.has(at(FILM_TYPE)) && !at(FILM_OWN)) continue;
    add(originX + at(FILM_X) * scale, originY + at(FILM_Y) * scale, at(FILM_R) * scale);
  }
  const matrix = { a: scale, b: 0, c: 0, d: scale, tx: originX, ty: originY };
  forEachCollar(matrix, circles.circles, circles.count, (place) => {
    if (!models.has(place.type)) return;
    const unit =
        fixedGunRadius(place.type, design.parts[place.part]?.scale, place.radius / scale) *
        scale *
        BASE_BOOST *
        models.scale(place.type),
      cos = Math.cos(place.heading) * unit,
      sin = Math.sin(place.heading) * unit;
    for (const [x, y] of gun(place.type).points)
      add(place.x + x * cos - y * sin, place.y + x * sin + y * cos);
  });
  return box;
}

const TANKS = [...AVATARS, ...ENEMIES, ...BOSSES];
/** Every size a card is asked for (`TankPreview`), and its default. */
const SIZES = [24, 34, 36, 62, 72, 84, 96, 110, 130, 150, 240, 300];
const NEAR = 0.001;

test('every built-in tank is whole on every card; one that already was stays exactly the same', () => {
  expect(TANKS).toHaveLength(90);
  const smaller: Record<string, number[]> = {};
  for (const tank of TANKS)
    for (const size of SIZES) {
      const asked = stillRequest(tank, size, 2),
        shown = painted(asked),
        before = drawn(asked),
        name = `${tank.name} at ${size}`;
      if (Math.min(before.minX, before.minY, size - before.maxX, size - before.maxY) >= 0) {
        expect(shown, name).toBe(asked);
        continue;
      }
      (smaller[tank.name] ??= []).push(size);
      const box = drawn(shown);
      // Inside with 1 px of room, centred, and no smaller than that takes.
      expect(Math.min(box.minX, box.minY), name).toBeGreaterThanOrEqual(1 - NEAR);
      expect(Math.max(box.maxX, box.maxY), name).toBeLessThanOrEqual(size - 1 + NEAR);
      expect(Math.abs(box.minX + box.maxX - size), name).toBeLessThan(NEAR);
      expect(Math.abs(box.minY + box.maxY - size), name).toBeLessThan(NEAR);
      // (Nimble is small enough to need no more than the centring at 72.)
      if (shown.scale !== asked.scale)
        expect(Math.max(box.maxX - box.minX, box.maxY - box.minY), name).toBeGreaterThan(
          size - 2 - NEAR,
        );
    }
  expect(smaller).toEqual({
    Nimble: [72],
    Manta: [110, 130, 150, 240, 300],
    Trident: [72, 84, 96, 110, 130, 150, 240, 300],
  });
});

test('"My tank" shows every player tank whole in the room of any window, its shield too', () => {
  for (const tank of AVATARS)
    for (const [width, height] of [
      [362, 440],
      [816, 280],
      [1252, 590],
    ] as const)
      for (const shield of [0, 400]) {
        const still = stillRequest(tank, 1, 2),
          shields = shield ? [{ radius: shield, alpha: 1 }] : [],
          shown = painted({
            ...still,
            width,
            height,
            scale: 3,
            originX: width / 2,
            originY: height / 2,
            fit: 'portrait',
            still: framing(still.circles, shields),
          }),
          box = drawn(shown),
          name = `${tank.name} in ${width}x${height}, shield ${shield}`;
        expect(shown.scale, name).toBeLessThanOrEqual(3);
        expect(box.minX, name).toBeGreaterThanOrEqual(14 - NEAR);
        expect(box.minY, name).toBeGreaterThanOrEqual(14 - NEAR);
        expect(box.maxX, name).toBeLessThanOrEqual(width - 14 + NEAR);
        expect(box.maxY, name).toBeLessThanOrEqual(height - 14 + NEAR);
        // The dome lies round the tank's own middle.
        const reach = shield * shown.scale;
        expect(shown.originX - reach, name).toBeGreaterThanOrEqual(14 - NEAR);
        expect(shown.originX + reach, name).toBeLessThanOrEqual(width - 14 + NEAR);
        expect(shown.originY - reach, name).toBeGreaterThanOrEqual(14 - NEAR);
        expect(shown.originY + reach, name).toBeLessThanOrEqual(height - 14 + NEAR);
      }
});

const part = (type: number, more: Partial<TankPart> = {}): TankPart => ({
  key: `p${type}${more.y ?? 0}`,
  type,
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 0,
  twin: '',
  ...more,
});

test('a gun is whole whichever way it points, mirrored ones too', () => {
  for (const rotation of [0, 37, 90, 145, 180, -90, -120])
    for (const type of [2001, 2023, 3018]) {
      const parts = [
          part(1002),
          part(type, { x: 6, y: 12, rotation, scale: 3 }),
          part(type, { x: 6, y: -12, rotation: -rotation, scale: 3 }),
        ],
        asked = stillRequest({ parts }, 96, 2),
        box = drawn(painted(asked)),
        name = `${type} at ${rotation}`;
      expect(Math.min(box.minX, box.minY), name).toBeGreaterThanOrEqual(-NEAR);
      expect(Math.max(box.maxX, box.maxY), name).toBeLessThanOrEqual(96 + NEAR);
    }
});

test('a tank that plays keeps the framing of its still picture', () => {
  for (const name of ['Trident', 'Maelstrom', 'Kraken']) {
    const tank = TANKS.find((t) => t.name === name) as TankDesign,
      base = stillRequest(tank, 96, 2),
      still = painted(base),
      pose = new TankPose(tank);
    for (let i = 0; i < 60; i++) {
      pose.step();
      const frame = painted(frameRequest(base, pose.bubbles()));
      expect([frame.scale, frame.originX, frame.originY]).toEqual([
        still.scale,
        still.originX,
        still.originY,
      ]);
    }
  }
});

test('a gun that is given up or not there leaves the framing on the bubbles', () => {
  const trident = TANKS.find((t) => t.name === 'Trident')!,
    asked = stillRequest(trident, 300, 2);
  expect(painted(asked).scale).toBeLessThan(asked.scale);
  const without = { ...asked, without: asked.circles.weapons };
  expect(painted(without)).toBe(without);
  expect(fitRequest(asked, () => null)).toBe(asked);
});

test('a gun without a finite reach counts with its bubble only', () => {
  const trident = stillRequest(
      TANKS.find((t) => t.name === 'Trident')!,
      300,
      2,
    ),
    nowhere = { minX: NaN, maxX: Infinity, minY: NaN, maxY: NaN };
  expect(fitRequest(trident, () => nowhere)).toBe(trident);
});

test('a gun turned by a number that overflows does not touch the framing of the rest', () => {
  // A stored profile may hold such a turn: in radians it is infinite, and its sine not a number.
  const body = part(1005),
    broken = part(2023, { x: 6, y: 12, rotation: Number.MAX_VALUE, scale: 3 }),
    alone = stillRequest({ parts: [body, broken] }, 96, 2);
  expect(painted(alone)).toBe(alone);
  // Another gun that crosses the edge is still fitted.
  const long = part(2023, { x: 6, y: -12, scale: 3 }),
    asked = stillRequest({ parts: [body, broken, long] }, 96, 2),
    shown = painted(asked);
  expect([shown.scale, shown.originX, shown.originY].every(Number.isFinite)).toBe(true);
  expect(shown.scale).toBeLessThan(asked.scale);
});

test('a fit that comes to no size or place leaves the picture as asked', () => {
  const tank = stillRequest(
      TANKS.find((t) => t.name === 'Trident')!,
      300,
      2,
    ),
    circles = { ...tank.circles, circles: tank.circles.circles.slice() };
  // Two bubbles so far apart that their distance overflows.
  circles.circles[FILM_X] = Number.MAX_VALUE;
  circles.circles[FILM_STRIDE + FILM_X] = -Number.MAX_VALUE;
  const far = { ...tank, circles };
  expect(painted(far)).toBe(far);
  const lost = { ...tank, originX: NaN, width: NaN };
  expect(painted(lost)).toBe(lost);
});

test('an icon keeps its own room, with the shadow of its gun', () => {
  for (const type of [2001, 2004, 2023, 3018]) {
    const asked = iconRequest({ parts: [part(type)] }, 44, 3);
    expect(asked.fit).toBe('icon');
    const box = drawn(painted(asked));
    expect(Math.min(box.minX, box.minY)).toBeGreaterThanOrEqual(3 - NEAR);
    expect(Math.max(box.maxX, box.maxY)).toBeLessThanOrEqual(41 + NEAR);
  }
});
