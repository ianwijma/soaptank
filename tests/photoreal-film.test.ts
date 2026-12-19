import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import { AssetPack } from '../src/game/assets/asset-pack';
import { catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import { AVATARS } from '../src/game/data/catalog';
import { DewdropAtlas, type AtlasCanvas } from '../src/game/render/dewdrop-atlas';
import type { TankLook } from '../src/game/render/dewdrop-tank';
import { barrelHeading, forEachCollar } from '../src/game/render/photoreal/collars';
import {
  FILM_FLOATS,
  appendGuns,
  MAX_FILM_BUBBLES,
  MAX_NEIGHBOURS,
  buildNeighbours,
  bubbleSeed,
  neighbourCacheFits,
  newNeighbourCache,
  packTank,
} from '../src/game/render/photoreal/film-data';
import { pickBackdrop, pickRoute } from '../src/game/render/photoreal/film-route';
import {
  FILM_FRAGMENT,
  FILM_VERTEX,
  countUniformVectors,
} from '../src/game/render/photoreal/film-shader-source';
import { lightAlpha } from '../src/game/render/photoreal/tank-film-sprites';
import { readoutText } from '../src/game/render/photoreal/readout';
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
  type FilmTank,
  type TankFilmHook,
} from '../src/game/render/tank-film-hook';
import { TankView } from '../src/game/render/tank-view';
import { createTank } from '../src/game/simulation/tank';

test('the route: the shader when it works, sprites for every other case, with the reason', () => {
  const rows: [Parameters<typeof pickRoute>[0], 'A' | 'B', string][] = [
    [{ film: 'shader', webgl2: true, shaderOk: true }, 'B', 'film shader'],
    [{ film: 'sprite', webgl2: true, shaderOk: true }, 'A', 'film=sprite'],
    [{ film: 'shader', webgl2: false, shaderOk: false }, 'A', 'no webgl2'],
    [{ film: 'shader', webgl2: true, shaderOk: false }, 'A', 'shader failed'],
    [{ film: 'sprite', webgl2: false, shaderOk: false }, 'A', 'film=sprite'],
  ];
  for (const [input, route, reason] of rows)
    expect([input, pickRoute(input)]).toEqual([input, { route, reason }]);
});

test('the readout names route A with its reason and route B without one', () => {
  const base = { fps: 60, worstMs: 16, drawCalls: 5, bubbles: 10, depth: 0 };
  expect(readoutText({ ...base, route: 'B', reason: 'film shader' })).toContain('route B\n');
  expect(readoutText({ ...base, route: 'A', reason: 'no webgl2' })).toContain(
    'route A (no webgl2)\n',
  );
});

test('every film shader source declares at most 224 uniform vectors (WebGL2 minimum)', () => {
  for (const source of [FILM_VERTEX, FILM_FRAGMENT]) {
    const vectors = countUniformVectors(source);
    expect(vectors).toBeGreaterThan(0);
    expect(vectors).toBeLessThanOrEqual(224);
  }
  // The counter counts a mat3 as three, an array by its length and a sampler as none.
  expect(
    countUniformVectors(
      'uniform mat3 m; uniform vec4 v[10]; uniform sampler2D s; uniform float f;',
    ),
  ).toBe(3 + 10 + 1);
  // The per-bubble data is in a texture, not in uniform arrays.
  expect(FILM_FRAGMENT).not.toMatch(/uniform\s+\w+\s+\w+\s*\[/);
  expect(FILM_VERTEX).not.toMatch(/uniform\s+\w+\s+\w+\s*\[/);
});

/** A tank's circle list: x, y, radius, part, type, angle, alpha. */
function circlesOf(rows: [number, number, number, number?, number?][]): Float64Array {
  const out = new Float64Array(rows.length * FILM_STRIDE);
  rows.forEach(([x, y, r, part = 0, type = 1], i) => {
    const o = i * FILM_STRIDE;
    out[o + FILM_X] = x;
    out[o + FILM_Y] = y;
    out[o + FILM_R] = r;
    out[o + FILM_PART] = part;
    out[o + FILM_TYPE] = type;
    out[o + FILM_ANGLE] = 0;
    out[o + FILM_ALPHA] = 1;
  });
  return out;
}

const identity: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

test('neighbours are the overlapping circles of the same tank, nearest first, at most 8', () => {
  // 0 and 1 touch, 2 overlaps 1, 3 is far away.
  const circles = circlesOf([
    [0, 0, 10, 0],
    [18, 0, 10, 1],
    [30, 0, 5, 2],
    [100, 0, 10, 3],
  ]);
  const cache = newNeighbourCache();
  expect(neighbourCacheFits(cache, circles, 4)).toBe(false);
  buildNeighbours(cache, circles, 4);
  const of = (i: number) =>
    [...cache.list.slice(i * MAX_NEIGHBOURS, (i + 1) * MAX_NEIGHBOURS)].filter((n) => n >= 0);
  expect(of(0)).toEqual([1]);
  // The most overlapping first: circle 2 reaches 3 into it, circle 0 only 2.
  expect(of(1)).toEqual([2, 0]);
  expect(of(2)).toEqual([1]);
  expect(of(3)).toEqual([]);
  expect(neighbourCacheFits(cache, circles, 4)).toBe(true);
  // The tank's build changes (a part pops): the cache no longer fits.
  expect(neighbourCacheFits(cache, circles, 3)).toBe(false);
  expect(
    neighbourCacheFits(
      cache,
      circlesOf([
        [0, 0, 10, 0],
        [18, 0, 10, 1],
        [30, 0, 5, 2],
        [1, 1, 1, 9],
      ]),
      4,
    ),
  ).toBe(false);
  // A crowd of 12 around one centre: each keeps its 8 nearest.
  const crowd = circlesOf(
    Array.from(
      { length: 12 },
      (_, i) => [i === 0 ? 0 : 5 + i, i === 0 ? 0 : 0, 10, i] as [number, number, number, number],
    ),
  );
  buildNeighbours(cache, crowd, 12);
  expect(cache.list.slice(0, MAX_NEIGHBOURS)).toEqual(Int16Array.from([1, 2, 3, 4, 5, 6, 7, 8]));
});

test('the data texture holds five texels per bubble: centre, radius, tint, seed, alpha, neighbours, shape', () => {
  const circles = circlesOf([
    [0, 0, 10, 0],
    [18, 0, 10, 1],
    [100, 0, 10, 3],
  ]);
  const cache = newNeighbourCache();
  buildNeighbours(cache, circles, 3);
  const out = new Float32Array(10 * FILM_FLOATS).fill(-9);
  // The tank is scaled by 2 and moved; it comes after 4 bubbles of other tanks.
  const matrix: FilmMatrix = { a: 2, b: 0, c: 0, d: 2, tx: 5, ty: 7 };
  expect(packTank(out, 4, cache, 77, 1, matrix, circles, 3)).toBe(3);
  const at = (bubble: number) => [...out.slice(bubble * FILM_FLOATS, (bubble + 1) * FILM_FLOATS)];
  const second = at(5);
  expect(second.slice(0, 4)).toEqual([41, 7, 20, 1]);
  expect(second[4]).toBeCloseTo(bubbleSeed(77, 1), 6);
  expect(second[5]).toBe(1);
  // Spare slots for wobble and popping are present and zero.
  expect(second.slice(6, 8)).toEqual([0, 0]);
  // Neighbour indices are global: bubble 5 touches the tank's first (4), no more.
  expect(second.slice(8, 16)).toEqual([4, -1, -1, -1, -1, -1, -1, -1]);
  expect(at(4).slice(8, 9)).toEqual([5]);
  expect(at(6).slice(8, 16)).toEqual([-1, -1, -1, -1, -1, -1, -1, -1]);
  // The shape texel (oval x, oval y, dent angle, dent param) is zero without motion ...
  expect(second.slice(16, 20)).toEqual([0, 0, 0, 0]);
  // ... and so is the pop texel (package 6).
  expect(second.slice(20)).toEqual([0, 0, 0, 0]);
  // ... and holds the circle's own numbers when the motion gives them (index = circle index).
  const shapes = Float32Array.from([0, 0, 0, 0, 0.05, -0.02, 1.5, -0.9, 0, 0, 0, 0.1]);
  packTank(out, 4, cache, 77, 1, matrix, circles, 3, false, MAX_FILM_BUBBLES, shapes);
  expect(at(5).slice(16, 20)).toEqual([
    Math.fround(0.05),
    Math.fround(-0.02),
    Math.fround(1.5),
    Math.fround(-0.9),
  ]);
  expect(at(6).slice(16, 20)[3]).toBeCloseTo(0.1, 6);
  // A rotated tank keeps the radius (the scale is the matrix's determinant root).
  const turned: FilmMatrix = { a: 0, b: 3, c: -3, d: 0, tx: 0, ty: 0 };
  packTank(out, 0, cache, 1, 0, turned, circles, 3);
  expect(at(0).slice(0, 4)).toEqual([0, 0, 30, 0]);
  expect(at(1).slice(0, 2)).toEqual([0, 54]);
  // The texture stops at its limit: bubbles past it are not written.
  expect(packTank(out, MAX_FILM_BUBBLES - 1, cache, 1, 0, identity, circles, 3)).toBe(1);
});

test('gun bubbles are not neighbours of body bubbles, and are packed apart from them', () => {
  // A big core (part 0) with two gun bubbles (part 1) inside it, and a body bubble (part 2) by it.
  const circles = circlesOf([
    [0, 0, 30, 0, 1],
    [5, 0, 6, 1, 2001],
    [12, 0, 4, 1, 2001],
    [40, 0, 12, 2, 1],
  ]);
  const cache = newNeighbourCache();
  buildNeighbours(cache, circles, 4);
  const of = (i: number) =>
    [...cache.list.slice(i * MAX_NEIGHBOURS, (i + 1) * MAX_NEIGHBOURS)].filter((n) => n >= 0);
  // Body bubbles ignore the guns; guns see only guns of their own part.
  expect(of(0)).toEqual([3]);
  expect(of(3)).toEqual([0]);
  expect(of(1)).toEqual([2]);
  expect(of(2)).toEqual([1]);
  expect([cache.bodies, cache.guns]).toEqual([2, 2]);
  // Packed apart: the bodies from 0, the guns from their own base, each with its own neighbours.
  const bodies = new Float32Array(4 * FILM_FLOATS).fill(-9),
    guns = new Float32Array(4 * FILM_FLOATS).fill(-9);
  expect(packTank(bodies, 0, cache, 1, 0, identity, circles, 4)).toBe(2);
  expect(packTank(guns, 0, cache, 1, 0, identity, circles, 4, true)).toBe(2);
  const first = (out: Float32Array, i: number) => out[i * FILM_FLOATS + 2];
  expect([first(bodies, 0), first(bodies, 1)]).toEqual([30, 12]);
  expect([first(guns, 0), first(guns, 1)]).toEqual([6, 4]);
  expect(bodies[8]).toBe(1);
  expect(guns[8]).toBe(1);
  // A different part's gun bubble is no neighbour either.
  const two = circlesOf([
    [0, 0, 8, 1, 2001],
    [6, 0, 8, 2, 2002],
  ]);
  buildNeighbours(cache, two, 2);
  expect([...cache.list.filter((n) => n >= 0)]).toEqual([]);
});

test('gun bubbles of all tanks are sorted after all body bubbles, with global neighbours', () => {
  // Two tanks, each a body bubble and two touching gun bubbles of one part; the radius says which.
  const make = (x: number, body: number, gun: number) =>
    circlesOf([
      [x, 0, body, 0, 1],
      [x + 3, 0, gun, 1, 2001],
      [x + 6, 0, gun + 1, 1, 2001],
    ]);
  const tanks = [make(0, 20, 5), make(100, 21, 7)];
  const data = new Float32Array(8 * FILM_FLOATS),
    staged = new Float32Array(8 * FILM_FLOATS);
  let bodies = 0,
    guns = 0;
  for (const [uid, circles] of tanks.entries()) {
    const cache = newNeighbourCache();
    buildNeighbours(cache, circles, 3);
    bodies += packTank(data, bodies, cache, uid, 1, identity, circles, 3);
    guns += packTank(staged, guns, cache, uid, 1, identity, circles, 3, true);
  }
  expect([bodies, guns]).toEqual([2, 4]);
  expect(appendGuns(data, bodies, staged, guns)).toBe(6);
  const radius = (i: number) => data[i * FILM_FLOATS + 2];
  expect([0, 1, 2, 3, 4, 5].map(radius)).toEqual([20, 21, 5, 6, 7, 8]);
  const near = (i: number) => data[i * FILM_FLOATS + 8];
  // Bodies point at no gun; each gun points at its twin among the (global) guns.
  expect(near(0)).toBe(-1);
  expect([near(2), near(3), near(4), near(5)]).toEqual([3, 2, 5, 4]);
  // A frame too full for every gun keeps the first ones and drops the neighbours that are gone.
  const room = new Float32Array(MAX_FILM_BUBBLES * FILM_FLOATS);
  expect(appendGuns(room, MAX_FILM_BUBBLES - 3, staged, 4)).toBe(MAX_FILM_BUBBLES);
  expect(room[(MAX_FILM_BUBBLES - 3) * FILM_FLOATS + 8]).toBe(MAX_FILM_BUBBLES - 2);
  expect(room[(MAX_FILM_BUBBLES - 1) * FILM_FLOATS + 8]).toBe(-1);
});

test('the backdrop is the reef picture, or a neutral one with the lens off', () => {
  const neutral = { name: 'white' };
  const picture = { name: 'reef' };
  expect(pickBackdrop({ filmBackdrop: picture, root: { visible: true } }, neutral)).toEqual({
    picture,
    lens: true,
  });
  // No getter, a null picture, or a hidden reef: the neutral picture, no lens.
  for (const reef of [
    { root: { visible: true } },
    { filmBackdrop: null, root: { visible: true } },
    { filmBackdrop: picture, root: { visible: false } },
  ])
    expect(pickBackdrop(reef, neutral)).toEqual({ picture: neutral, lens: false });
});

test('a bubble keeps its seed and the seeds differ between parts', () => {
  expect(bubbleSeed(3, 4)).toBe(bubbleSeed(3, 4));
  expect(bubbleSeed(3, 4)).not.toBe(bubbleSeed(3, 5));
  expect(bubbleSeed(3, 4)).toBeGreaterThanOrEqual(0);
  expect(bubbleSeed(3, 4)).toBeLessThan(1);
});

test('route A fades its film with the world light and stays at full in light water', () => {
  const range = { light: 1, deep: 0.5 };
  expect(lightAlpha(range, 1)).toBe(1);
  expect(lightAlpha(range, 0)).toBe(0.5);
  expect(lightAlpha(range, 2)).toBe(1);
  expect(lightAlpha(range, -1)).toBe(0.5);
});

test('a gun collar sits on its bubble and turns with the barrel', () => {
  const circles = circlesOf([
    [0, 0, 10, 0, 1],
    [30, 5, 8, 1, 2001],
    [34, 5, 3, 1, 2001],
  ]);
  circles[1 * FILM_STRIDE + FILM_ANGLE] = Math.PI / 2;
  const seen: { x: number; y: number; radius: number; heading: number }[] = [];
  const matrix: FilmMatrix = { a: 2, b: 0, c: 0, d: 2, tx: 100, ty: 0 };
  forEachCollar(matrix, circles, 3, (place) => seen.push({ ...place }));
  // One collar for the weapon part (its first bubble), none for the ordinary part.
  expect(seen).toHaveLength(1);
  expect(seen[0]!.x).toBe(160);
  expect(seen[0]!.y).toBe(10);
  expect(seen[0]!.radius).toBe(16);
  expect(seen[0]!.heading).toBeCloseTo(Math.PI / 2 + barrelHeading(2001));
  // The tank's own turn is added.
  const turned: FilmMatrix = { a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0 };
  const again: number[] = [];
  forEachCollar(turned, circles, 3, (place) => again.push(place.heading));
  expect(again[0]).toBeCloseTo(Math.PI / 2 + Math.PI / 2 + barrelHeading(2001));
});

// The tank view with and without the film hook.
const stubContext: any = new Proxy(function () {}, {
  get: (_, key) =>
    typeof key === 'symbol'
      ? undefined
      : key === 'globalAlpha'
        ? 1
        : key === 'getImageData'
          ? (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : stubContext,
  set: () => true,
  apply: () => stubContext,
});

function makeLook(): TankLook {
  const atlas = new DewdropAtlas<Texture>({
    createCanvas: (width, height): AtlasCanvas => ({
      width,
      height,
      getContext: () => stubContext,
    }),
    makeTexture: () => new Texture(),
  });
  return { look: 'new', atlas, light: () => 1, resolution: () => 1 };
}

const pack = new AssetPack(catalogArt),
  poses = new PoseStore(catalogArt),
  textures = { get: () => Texture.EMPTY };
/** Striker: body bubbles and weapon bubbles, all with timelines. */
const design = AVATARS.find((d) => d.id === 'A10000055')!;

class Spy implements TankFilmHook {
  frames = 0;
  taken: { tank: FilmTank; matrix: FilmMatrix; circles: Float64Array; count: number }[] = [];
  constructor(public active: boolean) {}
  beginFrame() {
    this.frames++;
  }
  drawTank(tank: FilmTank, matrix: FilmMatrix, circles: Float64Array, count: number) {
    this.taken.push({
      tank,
      matrix: { ...matrix },
      circles: circles.slice(0, count * FILM_STRIDE),
      count,
    });
  }
  endFrame() {}
}

test('a tank view without a film, or with one that is not active, creates the same objects as before', () => {
  const tank = createTank(1, design, 'player');
  const plain = new TankView(tank.design, pack, textures, poses, makeLook());
  plain.update(tank);
  const shape = (view: TankView) => ({
    bodies: view.bodyLayer.children.filter((c) => c.visible).length,
    films: view.filmLayer.children.filter((c) => c.visible).length,
    kids: view.container.children.map((c) => c.label),
  });
  const before = shape(plain);
  expect(before.bodies).toBeGreaterThan(5);
  const waiting = new TankView(tank.design, pack, textures, poses, makeLook());
  const spy = new Spy(false);
  waiting.film = spy;
  waiting.update(tank);
  waiting.drawFilm(tank);
  expect(shape(waiting)).toEqual(before);
  // An inactive hook is given nothing.
  expect(spy.taken).toHaveLength(0);
  plain.destroy();
  waiting.destroy();
});

test('with an active film the bubbles are handed over, not drawn; the guns still are', () => {
  const tank = createTank(1, design, 'enemy');
  const plain = new TankView(tank.design, pack, textures, poses, makeLook());
  tank.rotation = 20;
  plain.update(tank);
  const sprites = plain.bodyLayer.children.filter((c) => c.visible);
  const view = new TankView(tank.design, pack, textures, poses, makeLook());
  const spy = new Spy(true);
  // Drawn as sprites first, then the film becomes active: the sprites go away.
  view.update(tank);
  expect(view.bodyLayer.children.filter((c) => c.visible).length).toBe(sprites.length);
  view.film = spy;
  view.update(tank);
  expect(view.bodyLayer.children.filter((c) => c.visible)).toHaveLength(0);
  expect(view.filmLayer.children.filter((c) => c.visible)).toHaveLength(0);
  view.container.position.set(30, 40);
  view.drawFilm(tank);
  expect(spy.taken).toHaveLength(1);
  const taken = spy.taken[0]!;
  expect(taken.tank).toBe(tank);
  expect(taken.count).toBe(sprites.length);
  // Each circle is where its body sprite was.
  for (const [i, sprite] of sprites.entries()) {
    expect(taken.circles[i * FILM_STRIDE + FILM_X]).toBeCloseTo(sprite.x, 5);
    expect(taken.circles[i * FILM_STRIDE + FILM_Y]).toBeCloseTo(sprite.y, 5);
    expect(taken.circles[i * FILM_STRIDE + FILM_R]).toBeGreaterThan(0);
    expect(taken.circles[i * FILM_STRIDE + FILM_ALPHA]).toBe(1);
  }
  // The weapon bubbles are marked by their part type.
  const types = [...Array(taken.count).keys()].map(
    (i) => taken.circles[i * FILM_STRIDE + FILM_TYPE]!,
  );
  expect(types.some((t) => t >= 2000)).toBe(true);
  expect(types.some((t) => t < 2000)).toBe(true);
  // The matrix carries the tank's place, scale and turn.
  expect(taken.matrix.tx).toBe(30);
  expect(taken.matrix.ty).toBe(40);
  expect(Math.atan2(taken.matrix.b, taken.matrix.a)).toBeCloseTo((20 * Math.PI) / 180, 5);
  // A part that is hidden drops out of the list.
  tank.hiddenParts.add(tank.design.parts[0]!.key);
  view.update(tank);
  view.drawFilm(tank);
  expect(spy.taken[1]!.count).toBeLessThan(taken.count);
  // The film lets go: the sprites come back.
  spy.active = false;
  tank.hiddenParts.clear();
  view.update(tank);
  expect(view.bodyLayer.children.filter((c) => c.visible)).toHaveLength(sprites.length);
  plain.destroy();
  view.destroy();
});
