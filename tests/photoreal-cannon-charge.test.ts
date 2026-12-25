import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import type { Tank, TankDesign, TankPart } from '../src/game/core/types';
import {
  BOIL_AHEAD,
  BOIL_ASIDE,
  CANNON_TYPE,
  ChargeBatch,
  KIND_BUBBLE,
  MAX_CHARGES,
  MAX_SHAPES,
  RELEASE_STEPS,
  SHAPE_FLOATS,
  SHOT_STEP,
  chargeAt,
} from '../src/game/render/photoreal/cannon-charge-pack';
import { ShaderFilm } from '../src/game/render/photoreal/film-shader';
import { FilmMotion, motionRules } from '../src/game/render/photoreal/film-motion';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_OWN,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../src/game/render/tank-film-hook';
import { tankBubbles } from '../src/game/render/tank-shapes';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';
import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';

const IDENTITY: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const MOVING = { boil: true, burst: true };

const cannon = (key: string, placed: Partial<TankPart> = {}): TankPart => ({
  ...STARTER.parts[1]!,
  key,
  type: CANNON_TYPE,
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  ...placed,
});

/** A tank of these parts and the circle list its view would hand to the film. */
function build(parts: TankPart[], side: 'player' | 'enemy' = 'player') {
  const design: TankDesign = { ...STARTER, parts },
    tank = createTank(1, design, side),
    bubbles = tankBubbles(design),
    circles = new Float64Array(bubbles.length * FILM_STRIDE);
  bubbles.forEach((b, i) => {
    const o = i * FILM_STRIDE;
    circles[o + FILM_X] = b.x;
    circles[o + FILM_Y] = b.y;
    circles[o + FILM_R] = b.r;
    circles[o + FILM_PART] = b.part;
    circles[o + FILM_TYPE] = b.type;
    circles[o + FILM_ANGLE] = b.angle;
    circles[o + FILM_ALPHA] = b.alpha;
    circles[o + FILM_OWN] = b.own ? 1 : 0;
  });
  return { tank, circles, count: bubbles.length };
}

type Built = ReturnType<typeof build>;

/** Puts gun `index` of the tank `elapsed` steps into its charge. */
function charge(tank: Tank, elapsed: number, index = 0) {
  tank.artAge = 100;
  tank.guns[index]!.mountedPlay = { child: 'bullet_mc', age: 101 - elapsed, frames: 27 };
}

function pack(
  { tank, circles, count }: Built,
  { matrix = IDENTITY, motion = MOVING, batch = new ChargeBatch() } = {},
) {
  batch.begin();
  batch.addTank(tank, matrix, circles, count, circles, motion);
  return Array.from({ length: batch.count }, (_, i) => {
    const [cx, cy, ax, ay, x, y, hx, hy, kind, strength, value, side] = batch.data.subarray(
      i * SHAPE_FLOATS,
      (i + 1) * SHAPE_FLOATS,
    );
    return {
      cx: cx!,
      cy: cy!,
      ax: ax!,
      ay: ay!,
      x: x!,
      y: y!,
      hx,
      hy,
      kind,
      strength,
      value,
      side,
    };
  });
}

const bubblesOf = (shapes: ReturnType<typeof pack>) => shapes.filter((s) => s.kind === KIND_BUBBLE);
const reachOf = (shapes: ReturnType<typeof pack>) =>
  Math.max(...bubblesOf(shapes).map((s) => Math.hypot(s.x, s.y)));

test('the charge runs from the trigger to the shot, is released, and is then gone', () => {
  expect(chargeAt(-1)).toBeNull();
  expect(chargeAt(0)).toMatchObject({ charge: 0, release: -1 });
  expect(chargeAt(SHOT_STEP - 1)).toMatchObject({ charge: 1, release: -1 });
  expect(chargeAt(SHOT_STEP)!.release).toBeGreaterThan(0);
  expect(chargeAt(SHOT_STEP + RELEASE_STEPS - 1)!.release).toBeLessThan(1);
  expect(chargeAt(SHOT_STEP + RELEASE_STEPS)).toBeNull();
  expect(chargeAt(Number.NaN)).toBeNull();
});

test('the release begins on the step the rules fire the shot', () => {
  const world = new World([], [], 3);
  world.field.enemies = [];
  world.player = createTank(7, { ...STARTER, parts: [cannon('massive')] }, 'player');
  const tank = world.player,
    gun = tank.guns[0]!;
  importAvatarFixture(world);
  world.fireGun(tank, gun, emptyInput());
  let left = -1;
  for (let i = 0; i < 40 && left < 0; i++) {
    world.step(emptyInput());
    if (world.bullets.length) left = tank.artAge + 1 - gun.mountedPlay!.age;
  }
  expect(left).toBe(SHOT_STEP);
});

test('a tank at rest, a card tank and a tank without a cannon pack nothing', () => {
  const built = build([cannon('massive')]);
  expect(pack(built)).toEqual([]);
  charge(built.tank, SHOT_STEP + RELEASE_STEPS);
  expect(pack(built)).toEqual([]);
  charge(built.tank, 10);
  const { uid, side, design } = built.tank;
  // A card or editor picture: no guns and no art clock, so the gun is at rest.
  expect(pack({ ...built, tank: { uid, side, design } as Tank })).toEqual([]);
  expect(pack(build([...STARTER.parts]))).toEqual([]);
});

test('the boil grows: more bubbles, further out, and the rings light back to front', () => {
  const built = build([cannon('massive')]);
  const at = (elapsed: number) => {
    charge(built.tank, elapsed);
    return pack(built);
  };
  const [start, half, full] = [at(3), at(13), at(25)];
  expect(bubblesOf(start).length).toBeLessThan(bubblesOf(half).length);
  expect(bubblesOf(half).length).toBeLessThan(bubblesOf(full).length);
  expect(reachOf(start)).toBeLessThan(reachOf(half));
  expect(reachOf(half)).toBeLessThan(reachOf(full));
  const rings = (shapes: ReturnType<typeof pack>) =>
    shapes.filter((s) => s.kind === 1).map((s) => s.x);
  expect(rings(start)).toEqual([-34]);
  expect(rings(full)).toEqual([-34, -23, -12]);
});

test('the boil is in the side colour', () => {
  for (const [side, value] of [
    ['player', 0],
    ['enemy', 1],
  ] as const) {
    const built = build([cannon('massive')], side);
    charge(built.tank, 20);
    expect(new Set(pack(built).map((s) => s.side))).toEqual(new Set([value]));
  }
});

test('the boil stays ahead of a turned, scaled and moved part', () => {
  for (const [rotation, scale] of [
    [0, 1],
    [90, 1.5],
    [-135, 0.6],
  ] as const) {
    const built = build([cannon('massive', { x: 20, y: -8, rotation, scale })]);
    charge(built.tank, 20);
    // The tank at twice the size, turned a quarter and moved.
    const matrix = { a: 0, b: 2, c: -2, d: 0, tx: 300, ty: 200 },
      [shape] = pack(built, { matrix }),
      turn = (rotation * Math.PI) / 180,
      // 34 ahead of the part's centre at scale 1, as the shot starts.
      x = 20 + Math.cos(turn) * 34 * scale,
      y = -8 + Math.sin(turn) * 34 * scale;
    expect(BOIL_AHEAD - 34).toBeCloseTo(11.6);
    expect(BOIL_ASIDE).toBe(0.5);
    expect(Math.abs(shape!.cx - (-2 * y + 300))).toBeLessThan(0.5);
    expect(Math.abs(shape!.cy - (2 * x + 200))).toBeLessThan(0.5);
    expect(Math.hypot(shape!.ax, shape!.ay)).toBeCloseTo(2 * scale, 4);
    expect(Math.atan2(shape!.ay, shape!.ax)).toBeCloseTo(
      Math.atan2(Math.sin(turn + Math.PI / 2), Math.cos(turn + Math.PI / 2)),
      4,
    );
  }
});

test('each cannon of a tank charges on its own', () => {
  const built = build([cannon('left', { y: -40 }), cannon('right', { y: 40 })]);
  const heads = () => new Set(pack(built).map((s) => Math.round(s.cy)));
  charge(built.tank, 20, 1);
  expect(heads()).toEqual(new Set([40]));
  charge(built.tank, 5, 0);
  expect(heads()).toEqual(new Set([-40, 40]));
});

test('the boil goes with its part: lost, faded, phased out or dead', () => {
  const built = build([cannon('massive')]);
  charge(built.tank, 20);
  const whole = pack(built);
  // The part is not drawn (lost, hidden or popped): none of its circles are in the list.
  expect(pack({ ...built, count: 0 })).toEqual([]);
  const faded = (alpha: number) => {
    const circles = built.circles.slice();
    for (let i = 0; i < built.count; i++) circles[i * FILM_STRIDE + FILM_ALPHA] = alpha;
    return pack({ ...built, circles });
  };
  expect(faded(0.5)[0]!.strength).toBeCloseTo(whole[0]!.strength! / 2);
  expect(faded(0)).toEqual([]);
  expect(faded(-0.2)).toEqual([]);
  built.tank.dead = true;
  expect(pack(built)).toEqual([]);
});

test('the picture follows the charge alone: paused it stands still, skipped frames are right', () => {
  const built = build([cannon('massive')]),
    used = new ChargeBatch();
  for (let elapsed = 0; elapsed < 20; elapsed++) {
    charge(built.tank, elapsed);
    pack(built, { batch: used });
  }
  charge(built.tank, 20);
  const stepped = pack(built, { batch: used });
  expect(pack(built, { batch: used })).toEqual(stepped);
  // A batch that saw none of the steps (a long frame, or a repaired device) draws the same.
  expect(pack(built)).toEqual(stepped);
});

test('without motion the warning stays and grows, but nothing boils or flies', () => {
  const built = build([cannon('massive')]),
    still = { boil: false, burst: false };
  const angles = (elapsed: number, motion: typeof still) => {
    charge(built.tank, elapsed);
    return bubblesOf(pack(built, { motion })).map((s) => Math.atan2(s.y, s.x));
  };
  const early = angles(10, still),
    late = angles(25, still);
  early.forEach((angle, i) => expect(late[i]).toBeCloseTo(angle, 5));
  expect(angles(25, MOVING)[0]).not.toBeCloseTo(late[0]!, 2);
  expect(late.length).toBeGreaterThan(early.length);
  charge(built.tank, SHOT_STEP + 6);
  expect(reachOf(pack(built, { motion: still }))).toBeLessThan(reachOf(pack(built)) * 0.8);
});

test('cannons out of view are left out, and many in view stay inside the buffer', () => {
  const built = build([cannon('massive')]);
  charge(built.tank, 25);
  const batch = new ChargeBatch();
  batch.setView(0, 0, 500, 500);
  expect(pack(built, { batch, matrix: { ...IDENTITY, tx: 2000, ty: 100 } })).toEqual([]);
  batch.begin();
  for (let i = 0; i < MAX_CHARGES * 2; i++)
    batch.addTank(
      built.tank,
      { ...IDENTITY, tx: 100, ty: 100 },
      built.circles,
      built.count,
      built.circles,
      MOVING,
    );
  const one = pack(built).length;
  expect(batch.count).toBe(one * MAX_CHARGES);
  expect(batch.count).toBeLessThanOrEqual(MAX_SHAPES);
});

/** Runs `run` with just enough of a page for Pixi to make a shader program (bun has no canvas). */
function withShaderPage<T>(run: () => T): T {
  const had = 'document' in globalThis,
    before = (globalThis as { document?: unknown }).document;
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), isContextLost: () => false };
  Object.assign(globalThis, {
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => gl }) },
  });
  try {
    return run();
  } finally {
    if (had) Object.assign(globalThis, { document: before });
    else delete (globalThis as { document?: unknown }).document;
  }
}

test('the film draws the charge of the tanks it is given, in Efficiency Mode too', () => {
  const built = build([cannon('massive')]);
  charge(built.tank, 20);
  const shapes = (efficient: boolean, reduced: boolean) =>
    withShaderPage(() => {
      const motion = new FilmMotion();
      motion.setRules(motionRules(efficient, reduced));
      const film = new ShaderFilm(() => 1, motion);
      film.beginFrame();
      film.drawTank(built.tank, IDENTITY, built.circles, built.count);
      film.endFrame();
      const { batch } = (film as unknown as { charge: { batch: ChargeBatch } }).charge;
      const data = batch.data.slice(0, batch.count * SHAPE_FLOATS);
      film.destroy();
      return data;
    });
  const full = shapes(false, false),
    efficient = shapes(true, false);
  expect(full.length).toBeGreaterThan(20 * SHAPE_FLOATS);
  expect(efficient.length).toBe(full.length);
  // Efficiency Mode and reduced motion hold the boil still.
  expect(efficient).not.toEqual(full);
  expect(shapes(false, true)).toEqual(efficient);
});
