import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { gunFit, tableExtent } from '../src/game/render/photoreal/gun-rest';
import { gunPose } from '../src/game/render/photoreal/gun-geometry';
import { FILM_STRIDE, type FilmMatrix, type FilmTank } from '../src/game/render/tank-film-hook';
import {
  FILM_FLOATS,
  FILM_POP_AT,
  FILM_TEXELS,
  packTank,
  newNeighbourCache,
  buildNeighbours,
} from '../src/game/render/photoreal/film-data';
import { FilmMotion, motionRules } from '../src/game/render/photoreal/film-motion';
import {
  FILM_FRAGMENT,
  FILM_VERTEX,
  countUniformVectors,
} from '../src/game/render/photoreal/film-shader-source';
import {
  LOOSE_FRAMES,
  MAX_FX,
  PopFx,
  TINY_PER_POP_CAP,
  dropletCount,
  looseAlpha,
  looseJitter,
  looseSink,
  tinyCount,
} from '../src/game/render/photoreal/pop-droplets';
import {
  FADE_MS,
  LOOSE_TYPE,
  POP_FLOATS,
  POP_MS,
  PopSystem,
  NUDGE_MS,
  REGROW_MS,
  STRETCH_MS,
  playerPopped,
  popModeOf,
  popOrder,
  tearMsFor,
  tremble,
  type PopMode,
} from '../src/game/render/photoreal/pop';
import { POP_FRAGMENT, POP_VERTEX } from '../src/game/render/photoreal/pop-shader-source';

const M: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const BODY = 1000;

/** One circle: x, y, r, part, type, angle, alpha. */
function list(items: [x: number, y: number, part: number, type?: number][], r = 20) {
  const out = new Float64Array(items.length * FILM_STRIDE);
  items.forEach(([x, y, part, type], i) => {
    out.set([x, y, r, part, type ?? BODY, 0, 1], i * FILM_STRIDE);
  });
  return out;
}

const tank = (over: Partial<FilmTank> = {}): FilmTank => ({ uid: 7, side: 'player', ...over });

/** Runs the system over frames of 16 ms from `from` to `to`; returns the last result. */
function run(
  sys: PopSystem,
  t: FilmTank,
  circles: Float64Array,
  from: number,
  to: number,
  mode: PopMode = 'full',
) {
  let result = null as ReturnType<PopSystem['apply']> | null;
  const count = circles.length / FILM_STRIDE;
  for (let now = from; now <= to; now += 16) {
    sys.beginFrame(now);
    result = sys.apply(t, M, circles, count, now, mode);
  }
  return result!;
}

const partsOf = (c: Float64Array, count: number) => {
  const parts: number[] = [];
  for (let i = 0; i < count; i++) parts.push(c[i * FILM_STRIDE + 3]!);
  return parts;
};

/** Five bubbles in a row, the centre one first: distance 0, 10, 20, 30, 40. */
const five = () =>
  list([
    [0, 0, 0],
    [10, 0, 1],
    [-20, 0, 2],
    [0, 30, 3],
    [0, -40, 4],
  ]);

test('player: popped = floor((1 - life/max) * (bubbles - 1)), never the last bubble', () => {
  expect([1, 0.9, 0.75, 0.5, 0.25, 0].map((l) => playerPopped(l * 100, 100, 5))).toEqual([
    0, 0, 1, 2, 3, 4,
  ]);
  expect(playerPopped(0, 100, 5)).toBe(4);
  expect(playerPopped(-20, 100, 5)).toBe(4);
  expect(playerPopped(0, 100, 1)).toBe(0);
  expect(playerPopped(50, 0, 5)).toBe(0);
  // 10% lost of 11 bubbles is exactly 1 (no 0.99999 from float error).
  expect(playerPopped(90, 100, 11)).toBe(1);
});

test('player: outermost first, ties by part index, no gun bubble', () => {
  const c = list([
    [0, 0, 0],
    [10, 0, 1],
    [0, 10, 2],
    [0, -50, 3, 2001],
    [-30, 0, 4],
  ]);
  const order = popOrder(c, 5);
  // Parts 4 (30 away), then 1 and 2 (10 away, part 1 first), then 0; the gun's part 3 is not there.
  expect(order.map((k) => k >> 4)).toEqual([4, 1, 2, 0]);
});

test('player: pop count per life, the outermost go first, heal brings them back in reverse', () => {
  const sys = new PopSystem();
  const c = five();
  const t = tank({ life: 100, maxLife: 100 });
  run(sys, t, c, 0, 32);
  t.life = 50;
  const during = run(sys, t, c, 48, 64);
  // Two bubbles pop (parts 4 and 3): they are still drawn, popping.
  expect(during.count).toBe(5);
  expect(during.pop).not.toBeNull();
  const after = run(sys, t, c, 80, 48 + POP_MS + 100);
  expect(after.count).toBe(3);
  expect(partsOf(after.circles, after.count)).toEqual([0, 1, 2]);
  // Never the last bubble, whatever the life.
  t.life = 0;
  const dead = run(sys, t, c, 400, 400 + POP_MS + 100);
  expect(partsOf(dead.circles, dead.count)).toEqual([0]);
  // Heal to 75%: one popped (part 4); the bubbles come back in reverse order: 1, 2, 3 first.
  t.life = 75;
  const healing = run(sys, t, c, 700, 716);
  expect(partsOf(healing.circles, healing.count)).toEqual([0, 1, 2, 3]);
  expect(sys.regrowsStarted).toBeGreaterThan(0);
});

test('player: a gun bubble never pops', () => {
  const sys = new PopSystem();
  const c = list([
    [0, 0, 0],
    [10, 0, 1],
    [0, 40, 2, 2001],
  ]);
  const t = tank({ life: 100, maxLife: 100 });
  run(sys, t, c, 0, 32);
  t.life = 0;
  const r = run(sys, t, c, 48, 48 + POP_MS + 100);
  expect(partsOf(r.circles, r.count)).toEqual([0, 2]);
  expect(r.shown).toBe(2);
});

test('player: a one-bubble starter thins and trembles below half life instead of popping', () => {
  const sys = new PopSystem();
  const c = list([[0, 0, 0]]);
  const t = tank({ life: 100, maxLife: 100 });
  run(sys, t, c, 0, 32);
  expect(run(sys, t, c, 48, 64).pop).toBeNull();
  t.life = 60;
  expect(run(sys, t, c, 80, 96).pop).toBeNull();
  t.life = 20;
  const r = run(sys, t, c, 112, 112);
  expect(r.count).toBe(1);
  expect(r.pop![0]).toBeGreaterThan(0.2);
  expect(sys.popsStarted).toBe(0);
  const r2 = run(sys, t, c, 128, 128);
  // It trembles: the centre moves a little from frame to frame, within 2% of the radius.
  expect(r2.circles[0]).not.toBe(0);
  expect(Math.abs(r2.circles[0]!)).toBeLessThan(0.05 * 20);
  expect(tremble(100, 100)).toBe(0);
  expect(tremble(25, 100)).toBeCloseTo(0.5);
  expect(tremble(0, 100)).toBe(1);
});

test('enemy: a hidden part pops where it was, a returning part regrows', () => {
  const sys = new PopSystem(),
    t = tank({ side: 'enemy' }),
    all = five(),
    fewer = list([
      [0, 0, 0],
      [10, 0, 1],
      [-20, 0, 2],
      [0, -40, 4],
    ]);
  run(sys, t, all, 0, 32);
  // The rules hide part 3: the circle list loses it. It is drawn on, popping.
  sys.beginFrame(48);
  const first = sys.apply(t, M, fewer, 4, 48, 'full');
  expect(first.count).toBe(5);
  expect(partsOf(first.circles, 5)).toEqual([0, 1, 2, 3, 4]);
  expect(sys.popsStarted).toBe(1);
  expect(sys.ghostsOf(t.uid)).toBe(1);
  // The state at its start: no stretch yet is 0..1, the tear has not begun.
  expect(first.pop![3 * POP_FLOATS + 1]).toBe(0);
  // Stretching, then tearing.
  const mid = run(sys, t, fewer, 64, 48 + STRETCH_MS + 40);
  expect(mid.pop![3 * POP_FLOATS]).toBeGreaterThan(0.99);
  expect(mid.pop![3 * POP_FLOATS + 1]).toBeGreaterThan(0);
  expect(mid.circles[3 * FILM_STRIDE + 2]!).toBeGreaterThan(20);
  // Gone after the pop.
  const done = run(sys, t, fewer, 300, 340);
  expect(done.count).toBe(4);
  expect(sys.ghostsOf(t.uid)).toBe(0);
  // It comes back: grows from a smaller size, fades in.
  const back = run(sys, t, all, 360, 376);
  expect(back.count).toBe(5);
  const at = partsOf(back.circles, 5).indexOf(3);
  expect(back.circles[at * FILM_STRIDE + 2]!).toBeLessThan(20 * 0.9);
  expect(back.circles[at * FILM_STRIDE + 6]!).toBeLessThan(1);
  const grown = run(sys, t, all, 400, 376 + REGROW_MS + 80);
  expect(grown.circles[at * FILM_STRIDE + 2]).toBe(20);
  expect(grown.circles[at * FILM_STRIDE + 6]).toBe(1);
});

test('a tank seen for the first time, or after a gap, does not pop or regrow', () => {
  const sys = new PopSystem(),
    t = tank({ side: 'enemy' });
  sys.beginFrame(0);
  sys.apply(t, M, five(), 5, 0, 'full');
  // Not drawn for a few frames, then back with fewer bubbles.
  sys.beginFrame(16);
  sys.beginFrame(32);
  const r = sys.apply(t, M, list([[0, 0, 0]]), 1, 32, 'full');
  expect(r.count).toBe(1);
  expect(sys.popsStarted).toBe(0);
  expect(sys.regrowsStarted).toBe(0);
});

test('the tear takes longer for a big bubble: 60 ms at the least, 130 ms at the most', () => {
  expect(tearMsFor(2)).toBe(60);
  expect(tearMsFor(20)).toBeGreaterThan(60);
  expect(tearMsFor(20)).toBeLessThan(tearMsFor(40));
  expect(tearMsFor(200)).toBe(130);
  expect(POP_MS).toBe(STRETCH_MS + 130);
});

test('a neighbour swells into the gap once with one soft wobble, then settles at its size', () => {
  const sys = new PopSystem(),
    t = tank({ side: 'enemy' }),
    both = list([
      [0, 0, 0],
      [30, 0, 1],
    ]),
    one = list([[0, 0, 0]]);
  run(sys, t, both, 0, 16);
  let peak = 0,
    low = 99;
  for (let now = 32; now < 32 + STRETCH_MS + NUDGE_MS + 100; now += 8) {
    sys.beginFrame(now);
    const r = sys.apply(t, M, one, 1, now, 'full');
    const radius = r.circles[2]!;
    peak = Math.max(peak, radius);
    if (now > 32 + STRETCH_MS + 0.7 * NUDGE_MS) low = Math.min(low, radius);
    if (now < 32 + STRETCH_MS - 8) expect(radius).toBe(20);
  }
  expect(peak).toBeGreaterThan(20 * 1.04);
  expect(peak).toBeLessThan(20 * 1.15);
  // A small undershoot, then back to exactly its size.
  expect(low).toBeLessThan(20);
  sys.beginFrame(2000);
  expect(sys.apply(t, M, one, 1, 2000, 'full').circles[2]).toBe(20);
});

test('the tear opens on the side of the last hit, else from the seed', () => {
  const sys = new PopSystem(),
    t = tank({ side: 'enemy' }),
    fewer = list([[0, 0, 0]]);
  run(
    sys,
    t,
    list([
      [0, 0, 0],
      [30, 0, 1],
    ]),
    0,
    16,
  );
  sys.beginFrame(32);
  const hit = sys.apply(t, M, fewer, 1, 32, 'full', (part) => (part === 1 ? 1.25 : NaN));
  expect(hit.pop![1 * POP_FLOATS + 2]).toBeCloseTo(1.25);
  // Without a hit it is seeded: the same pop gives the same angle.
  const angle = (s: PopSystem) => {
    run(
      s,
      t,
      list([
        [0, 0, 0],
        [30, 0, 1],
      ]),
      0,
      16,
    );
    s.beginFrame(32);
    return s.apply(t, M, fewer, 1, 32, 'full').pop![1 * POP_FLOATS + 2]!;
  };
  expect(angle(new PopSystem())).toBe(angle(new PopSystem()));
});

test('a pop throws 30 to 64 droplets and a few tiny bubbles, capped at 12', () => {
  expect(dropletCount(4)).toBe(30);
  expect(dropletCount(80)).toBe(64);
  for (let r = 4; r < 100; r += 3) {
    expect(dropletCount(r)).toBeGreaterThanOrEqual(30);
    expect(dropletCount(r)).toBeLessThanOrEqual(64);
    expect(tinyCount(r)).toBeLessThanOrEqual(TINY_PER_POP_CAP);
    expect(tinyCount(r)).toBeGreaterThanOrEqual(3);
  }
  expect(tinyCount(1000)).toBe(12);
  const fx = new PopFx();
  const spawn = {
    x: 0,
    y: 0,
    r: 80,
    vx: 0,
    vy: 0,
    angle: 0,
    tint: 0,
    seed: 0.3,
    startMs: 85,
    tearMs: 75,
  };
  const full = fx.spawnPop({ ...spawn, mode: 'full' });
  expect(full.droplets).toBe(64);
  expect(full.tiny).toBe(12);
  const light = new PopFx().spawnPop({ ...spawn, mode: 'efficient' });
  expect(light.droplets).toBe(32);
  expect(light.tiny).toBeLessThanOrEqual(TINY_PER_POP_CAP);
});

test('droplets keep their speed with drag, break up, fade; the same seed throws the same pop', () => {
  const make = () => {
    const fx = new PopFx();
    fx.spawnPop({
      x: 0,
      y: 0,
      r: 40,
      vx: 0,
      vy: 0,
      angle: 0,
      tint: 1,
      seed: 0.5,
      mode: 'full',
      startMs: 0,
      tearMs: 0,
    });
    return fx;
  };
  const a = make(),
    b = make();
  expect([...a.x]).toEqual([...b.x]);
  const speed = (fx: PopFx, i: number) => Math.hypot(fx.vx[i]!, fx.vy[i]!);
  const first = a.kind.findIndex((k, i) => k === 0 && a.life[i]! > 0);
  const v0 = speed(a, first);
  a.step(1);
  a.step(1);
  expect(speed(a, first)).toBeLessThan(v0);
  expect(speed(a, first)).toBeGreaterThan(v0 * 0.8);
  const before = a.alive;
  for (let k = 0; k < 20; k++) a.step(1);
  // Some broke in two on the way.
  expect(a.alive).toBeGreaterThan(before);
  for (let k = 0; k < 120; k++) a.step(1);
  expect(a.alive).toBe(0);
  // Droplets wait for the tear to reach them.
  const c = new PopFx();
  c.spawnPop({
    x: 0,
    y: 0,
    r: 40,
    vx: 0,
    vy: 0,
    angle: 0,
    tint: 0,
    seed: 0.5,
    mode: 'full',
    startMs: 85,
    tearMs: 75,
  });
  expect(c.wait.some((w) => w > 4)).toBe(true);
  expect(MAX_FX).toBeGreaterThanOrEqual(256);
});

test('seeker carrier 4013: its bubble pops and the gun falls loose and fades in 1.5 s', () => {
  const sys = new PopSystem(),
    t = tank({ side: 'enemy', uid: 9 }),
    c = list([
      [0, 0, 0],
      [25, 0, 1, LOOSE_TYPE],
    ]),
    gone = list([[0, 0, 0]]);
  run(sys, t, c, 0, 16);
  sys.beginFrame(32);
  const r = sys.apply(t, M, gone, 1, 32, 'full');
  // The gun's ghost is after the circles the gun layers get.
  expect(r.shown).toBe(1);
  expect(r.count).toBe(2);
  expect(sys.fx.loose.length).toBe(1);
  const g = sys.fx.loose[0]!;
  expect(g.type).toBe(LOOSE_TYPE);
  // It starts at the size the live gun had on the tank (decision 228): the same function of the
  // design scale times the layer scale and the model's box, not of the bubble.
  const model = tableExtent(LOOSE_TYPE)!,
    onTank = (k: number) =>
      gunPose({ x: 0, y: 0, radius: gunFit(LOOSE_TYPE, k, model, 0)!.unit, heading: 0 }, -1).scale;
  expect(g.gunK).toBe(1);
  expect(gunFit(LOOSE_TYPE, g.gunK!, model, 0)!.unit).toBe(onTank(1));
  const designed = new PopSystem(),
    td = { ...tank({ side: 'enemy', uid: 10 }), design: { parts: [{ scale: 1 }, { scale: 1.2 }] } };
  run(designed, td, c, 0, 16);
  designed.beginFrame(32);
  designed.apply(td, M, gone, 1, 32, 'full');
  expect(designed.fx.loose[0]!.gunK).toBeCloseTo(1.2, 9);
  expect(gunFit(LOOSE_TYPE, designed.fx.loose[0]!.gunK!, model, 0)!.unit).toBeCloseTo(
    onTank(1.2),
    9,
  );
  const x0 = g.x,
    h0 = g.heading;
  // A kick and a quick turn at the pop that slow down, and a sink that is fast at first.
  const spin0 = Math.abs(g.spin),
    speed0 = Math.hypot(g.vx, g.vy);
  expect(spin0).toBeGreaterThan(0.05);
  expect(speed0).toBeGreaterThan(1);
  for (let k = 0; k < 30; k++) sys.fx.step(1);
  expect(g.x).not.toBe(x0);
  expect(g.heading).not.toBe(h0);
  expect(Math.abs(g.spin)).toBeLessThan(spin0);
  expect(Math.hypot(g.vx, g.vy)).toBeLessThan(speed0);
  expect(looseSink(g.age)).toBeGreaterThan(0.5);
  expect(looseAlpha(0)).toBe(1);
  expect(looseAlpha(LOOSE_FRAMES)).toBe(0);
  expect(looseAlpha(LOOSE_FRAMES * 0.9)).toBeLessThan(0.05);
  expect(looseJitter(LOOSE_FRAMES * 0.8)).not.toBe(0);
  expect(looseJitter(0)).toBe(0);
  for (let k = 0; k < LOOSE_FRAMES; k++) sys.fx.step(1);
  expect(sys.fx.loose.length).toBe(0);
  // Another gun type does not fall loose.
  const s2 = new PopSystem();
  run(
    s2,
    t,
    list([
      [0, 0, 0],
      [25, 0, 1, 2001],
    ]),
    0,
    16,
  );
  s2.beginFrame(32);
  s2.apply(t, M, gone, 1, 32, 'full');
  expect(s2.fx.loose.length).toBe(0);
});

test('reduced motion: a pop is a fade, with no droplets', () => {
  expect(popModeOf(false, false)).toBe('fade');
  expect(popModeOf(true, true)).toBe('full');
  expect(popModeOf(false, true)).toBe('efficient');
  const rules = motionRules(false, true);
  expect(popModeOf(rules.wobble, rules.dent)).toBe('fade');
  const sys = new PopSystem(),
    t = tank({ side: 'enemy' }),
    fewer = list([
      [0, 0, 0],
      [10, 0, 1],
      [-20, 0, 2],
      [0, -40, 4],
    ]);
  run(sys, t, five(), 0, 32, 'fade');
  sys.beginFrame(48);
  const a = sys.apply(t, M, fewer, 4, 48, 'fade');
  expect(a.count).toBe(5);
  expect(a.pop).toBeNull();
  expect(a.circles[3 * FILM_STRIDE + 6]).toBe(1);
  sys.beginFrame(48 + FADE_MS / 2);
  const mid = sys.apply(t, M, fewer, 4, 48 + FADE_MS / 2, 'fade');
  expect(mid.circles[3 * FILM_STRIDE + 6]!).toBeLessThan(0.7);
  expect(mid.circles[3 * FILM_STRIDE + 6]!).toBeGreaterThan(0.2);
  expect(mid.circles[3 * FILM_STRIDE + 2]).toBe(20);
  sys.beginFrame(48 + FADE_MS + 20);
  expect(sys.apply(t, M, fewer, 4, 48 + FADE_MS + 20, 'fade').count).toBe(4);
  expect(sys.fx.spawned).toBe(0);
});

test('the motion hook: a pop pushes its neighbours, and the drawn list keeps the gun layers apart', () => {
  const motion = new FilmMotion();
  motion.setRules(motionRules(false, false));
  const t = tank({ side: 'enemy', uid: 3 });
  const both = list([
    [0, 0, 0],
    [30, 0, 1],
  ]);
  motion.beginFrame();
  motion.popTank(t, M, both, 2, 0);
  motion.beginFrame();
  const r = motion.popTank(t, M, list([[0, 0, 0]]), 1, 16);
  expect(r.count).toBe(2);
  expect(motion.pops.pushCount).toBe(1);
  expect(motion.pops.pushes[0]!.part).toBe(0);
  expect(motion.pops.pushes[0]!.dx).toBeLessThan(0);
});

test('the film data holds the pop state in the sixth texel, and the shader reads it', () => {
  expect(FILM_TEXELS).toBe(6);
  expect(FILM_POP_AT).toBe(20);
  expect(FILM_FLOATS).toBe(24);
  const c = list([
    [0, 0, 0],
    [30, 0, 1],
  ]);
  const cache = newNeighbourCache();
  buildNeighbours(cache, c, 2);
  const out = new Float32Array(2 * FILM_FLOATS).fill(-9);
  const pops = new Float32Array([0, 0, 0, 0, 0.5, 0.25, 1.5, 0]);
  packTank(out, 0, cache, 1, 0, M, c, 2, false, 100, null, null, pops);
  expect([...out.slice(FILM_FLOATS + FILM_POP_AT, FILM_FLOATS + FILM_POP_AT + 4)]).toEqual([
    0.5, 0.25, 1.5, 0,
  ]);
  expect([...out.slice(FILM_POP_AT, FILM_POP_AT + 4)]).toEqual([0, 0, 0, 0]);
  expect(FILM_VERTEX).toContain('ivec2(5, id)');
  expect(FILM_FRAGMENT).toContain('vQ.y');
  expect(FILM_FRAGMENT).toContain('ownK');
  expect(countUniformVectors(FILM_FRAGMENT)).toBeLessThan(224);
  expect(countUniformVectors(FILM_VERTEX)).toBeLessThan(224);
  expect(countUniformVectors(POP_FRAGMENT)).toBeLessThan(224);
  expect(countUniformVectors(POP_VERTEX)).toBeLessThan(224);
});

test('the pop files do not import the simulation', () => {
  for (const file of ['pop', 'pop-droplets', 'pop-shader-source', 'pop-layer']) {
    const source = readFileSync(`src/game/render/photoreal/${file}.ts`, 'utf8');
    expect(source).not.toMatch(/from\s+['"][^'"]*simulation/);
  }
});
