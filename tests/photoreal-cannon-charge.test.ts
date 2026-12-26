import { expect, test } from 'bun:test';
import { fieldRadius } from '../src/game/core/field-radius';
import { movementFrom } from '../src/game/core/movement';
import { STARTER } from '../src/game/data/catalog';
import { ChargeLayer } from '../src/game/render/photoreal/cannon-charge-layer';
import type { Tank, TankDesign, TankPart } from '../src/game/core/types';
import {
  BOIL_AHEAD,
  BOIL_ASIDE,
  CANNON_TYPE,
  ChargeBatch,
  KIND_BUBBLE,
  MAX_CHARGES,
  MAX_SHAPES,
  SHAPE_FLOATS,
} from '../src/game/render/photoreal/cannon-charge-pack';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { SHOT_RELEASE_STEPS } from '../src/game/simulation/shot-charges';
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

/** The circle list a view of this design would hand to the film. */
function circlesOf(design: TankDesign) {
  const bubbles = tankBubbles(design),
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
  return { circles, count: bubbles.length };
}

/** A tank of these parts with its circle list. */
function build(parts: TankPart[], side: 'player' | 'enemy' = 'player') {
  const design: TankDesign = { ...STARTER, parts };
  return { tank: createTank(1, design, side), ...circlesOf(design) };
}

type Built = ReturnType<typeof build>;

/** The rules' time from the trigger to the shot, in steps (`fireWeapon`). */
const SHOT_STEP = 26;

/** Puts gun `index` of the tank `elapsed` steps into its charge: the shot leaves at `SHOT_STEP`. */
function charge(tank: Tank, elapsed: number, index = 0) {
  tank.guns[index]!.charge = {
    frame: Math.min(elapsed, SHOT_STEP),
    total: SHOT_STEP,
    steps: Math.min(elapsed, SHOT_STEP),
    shot: elapsed < SHOT_STEP ? -1 : elapsed - SHOT_STEP,
  };
}

/** A running world whose player is one cannon, and that cannon's real trigger and steps. */
function realRun() {
  const world = new World([], [], 3);
  world.field.enemies = [];
  world.player = createTank(
    world.nextId(),
    { ...STARTER, parts: [STARTER.parts[0]!, cannon('massive')] },
    'player',
  );
  importAvatarFixture(world);
  const tank = world.player,
    gun = tank.guns.find((candidate) => candidate.part.type === CANNON_TYPE)!;
  const step = (fire = false, right = false) => {
    world.field.enemies = [];
    world.step({ ...emptyInput(), ...movementFrom({ right }), fire, secondary: fire });
  };
  /** Pulls the trigger and runs `steps` more steps. */
  const trigger = (steps = 0, right = false) => {
    gun.counter = 0;
    step(true, right);
    expect(picture().length).toBeGreaterThan(0);
    for (let i = 0; i < steps; i++) step();
  };
  const built = circlesOf(tank.design);
  /** What the film would draw of the charge now. */
  const picture = () => pack({ tank, ...built });
  return { world, tank, gun, step, trigger, picture };
}

/** Before the shot every bubble of the boil is at full strength; from the burst on they fade. */
const bursting = (shapes: ReturnType<typeof pack>) =>
  bubblesOf(shapes).some((s) => s.strength! < 0.999);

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

test('a real shot: the boil bursts on the step the shot appears, then is gone', () => {
  const { world, step, trigger, picture } = realRun();
  trigger();
  let steps = 0;
  while (!world.bullets.length && steps < 40) {
    expect(bursting(picture()), `step ${steps}`).toBe(false);
    step();
    steps++;
  }
  expect(world.bullets.length).toBe(1);
  expect(bursting(picture())).toBe(true);
  for (let i = 1; i < 9; i++) {
    step();
    expect(picture().length).toBeGreaterThan(0);
  }
  step();
  expect(picture()).toEqual([]);
});

test('paused or in the upgrade menu the charge stands still and still ends with its shot', () => {
  for (const [hold, goOn] of [
    ['pause', (world: World) => world.resume()],
    ['upgrade', (world: World) => world['flow'].closeUpgrade()],
  ] as const)
    for (const held of [10, 20, 27, 60]) {
      const { world, step, trigger, picture } = realRun(),
        at = `${hold} ${held}`;
      trigger(10);
      const still = picture();
      if (hold === 'pause') world.pause();
      else world['flow'].openUpgrade();
      for (let i = 0; i < held; i++) {
        step();
        expect(picture(), at).toEqual(still);
      }
      expect(world.bullets.length).toBe(0);
      goOn(world);
      let steps = 0;
      while (!world.bullets.length && steps < 40) {
        // Still charging for as long as the shot is to come.
        expect(bubblesOf(picture()).length, at).toBeGreaterThan(0);
        expect(bursting(picture()), at).toBe(false);
        step();
        steps++;
      }
      expect(world.bullets.length, at).toBe(1);
      expect(bursting(picture()), at).toBe(true);
    }
});

test('a dropped shot takes its charge with it', () => {
  const dropped = realRun();
  dropped.trigger(5);
  for (const carrier of dropped.world['runtime'].pending)
    dropped.world.effectEngine.discard(carrier);
  dropped.step();
  expect(dropped.gun.charge).toBeUndefined();
});

test('a charge driven into the next field leaves nothing behind', () => {
  const { world, tank, gun, step, trigger, picture } = realRun(),
    from = world.field;
  // Drive to just inside the edge.
  for (let i = 0; i < 2000 && Math.hypot(tank.x, tank.y) < fieldRadius(from) - 30; i++)
    step(false, true);
  expect(world.field).toBe(from);
  trigger(0, true);
  // The crossing begins while the shot is still to come. (The field itself changes when the
  // journey ends, which by the rules is later than any shot.)
  let crossedCharging = false;
  for (let i = 0; i < 100; i++) {
    step(false, true);
    if (world.transit && gun.charge?.shot === -1) crossedCharging = true;
  }
  expect(crossedCharging).toBe(true);
  expect(world.transit).toBeNull();
  expect([world.field.col, world.field.row]).toEqual([from.col + 1, from.row]);
  expect(gun.charge).toBeUndefined();
  expect(picture()).toEqual([]);
});

test('a save taken during a charge holds none of it', () => {
  const { world, trigger } = realRun();
  trigger(8);
  world.pause();
  const captured = captureCheckpoint(world);
  if (!captured.safe) throw new Error(captured.reason);
  const restored = restoreCheckpoint(JSON.parse(JSON.stringify(captured.checkpoint)));
  if (!restored.ok) throw new Error(restored.reason);
  const gun = restored.world.player.guns.find((g) => g.part.type === CANNON_TYPE)!;
  expect(gun.charge).toBeUndefined();
});

test('a tank at rest, a card tank and a tank without a cannon pack nothing', () => {
  const built = build([cannon('massive')]);
  expect(pack(built)).toEqual([]);
  charge(built.tank, SHOT_STEP + SHOT_RELEASE_STEPS);
  expect(pack(built)).toEqual([]);
  charge(built.tank, 10);
  const { uid, side, design } = built.tank;
  // A card or editor picture: no guns, so the gun is at rest.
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

test('the picture follows the record alone: skipped frames and a new batch are right', () => {
  const built = build([cannon('massive')]),
    used = new ChargeBatch();
  for (let elapsed = 1; elapsed < 20; elapsed++) {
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

test('the warm-up draws one shape of no size, once, and only used rows are uploaded', () =>
  withShaderPage(() => {
    const layer = new ChargeLayer(),
      { mesh, geometry, source } = layer as unknown as {
        mesh: { visible: boolean };
        geometry: { instanceCount: number };
        source: { update: (start?: number, end?: number) => void };
      },
      uploads: unknown[][] = [];
    source.update = (...range) => void uploads.push(range);
    const draw = (built?: Built) => {
      layer.batch.begin();
      if (built)
        layer.batch.addTank(
          built.tank,
          IDENTITY,
          built.circles,
          built.count,
          built.circles,
          MOVING,
        );
      layer.end();
    };
    draw();
    expect([mesh.visible, uploads]).toEqual([false, []]);
    layer.warmUp();
    draw();
    expect([mesh.visible, geometry.instanceCount]).toEqual([true, 1]);
    expect([...layer.batch.data.subarray(0, SHAPE_FLOATS)].every((v) => v === 0)).toBe(true);
    draw();
    expect(mesh.visible).toBe(false);
    expect(uploads).toEqual([[0, SHAPE_FLOATS / 4]]);
    const built = build([cannon('massive')]);
    charge(built.tank, 20);
    draw(built);
    const used = layer.batch.count;
    expect(used).toBeGreaterThan(1);
    expect([mesh.visible, geometry.instanceCount]).toEqual([true, used]);
    expect(uploads[1]).toEqual([0, (used * SHAPE_FLOATS) / 4]);
    layer.destroy();
  }));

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
