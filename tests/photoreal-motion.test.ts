import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ARENA_FILM_SOURCE } from '../src/game/render/photoreal/arena-film';
import {
  DENT_IN_MS,
  DENT_MAX,
  DENT_MS,
  DENT_OUT_MS,
  DENT_SLOTS,
  TankDents,
  dentAt,
  edgeRadius,
  spriteLinear,
  wallTarget,
} from '../src/game/render/photoreal/dent';
import {
  MAX_PRESS,
  PRESS_WIDTH,
  WallPress,
  wallPress,
  wallPressState,
} from '../src/game/render/photoreal/press';
import { FILM_FLOATS, bubbleSeed } from '../src/game/render/photoreal/film-data';
import { FilmMotion, SHAPE_FLOATS, motionRules } from '../src/game/render/photoreal/film-motion';
import {
  FILM_FRAGMENT,
  FILM_VERTEX,
  countUniformVectors,
} from '../src/game/render/photoreal/film-shader-source';
import {
  MAX_RIPPLES,
  RIPPLE_MS,
  RippleSet,
  ShotWatch,
  type ShotLike,
} from '../src/game/render/photoreal/ripple';
import {
  BubbleSprings,
  FRAME_MS,
  MAX_FRAME_UNITS,
  MAX_OFFSET,
  MAX_SHAPE,
  SPRING_FLOATS,
  easeWall,
  impulseBubble,
  newWobble,
  readBubble,
  stepBubble,
} from '../src/game/render/photoreal/wobble';
import {
  FILM_ANGLE,
  FILM_ALPHA,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type FilmTank,
} from '../src/game/render/tank-film-hook';

const identity: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function circlesOf(rows: [number, number, number, number?][]): Float64Array {
  const out = new Float64Array(rows.length * FILM_STRIDE);
  rows.forEach(([x, y, r, part = 0], i) => {
    const o = i * FILM_STRIDE;
    out[o + FILM_X] = x;
    out[o + FILM_Y] = y;
    out[o + FILM_R] = r;
    out[o + FILM_PART] = part;
    out[o + FILM_TYPE] = 1;
    out[o + FILM_ANGLE] = 0;
    out[o + FILM_ALPHA] = 1;
  });
  return out;
}

/** The shape change a frame gives a bubble: oval amplitude plus the breath, as a share of the radius. */
const shapeChange = (ex: number, ey: number, breath: number) =>
  Math.hypot(ex, ey) + Math.abs(breath);

test('the springs stay inside 3 px of offset and 18% of the radius under extreme input', () => {
  const s = new Float32Array(SPRING_FLOATS),
    w = newWobble();
  const extremes = [1e12, -1e12, Number.POSITIVE_INFINITY, Number.NaN, 3, -0.2, 1e-9];
  let worstOffset = 0,
    worstShape = 0;
  for (let frame = 0; frame < 4000; frame++) {
    const ax = extremes[frame % extremes.length]!,
      ay = extremes[(frame * 3 + 1) % extremes.length]!;
    if (frame % 7 === 0) impulseBubble(s, 0, ax, ay, extremes[frame % 5]!);
    // Frame lengths from nothing to a long hitch (the caller clamps them; the spring must cope anyway).
    const u = [0, 0.4, 1, MAX_FRAME_UNITS, 0.1][frame % 5]!;
    stepBubble(s, 0, [3, 12, 40, 200][frame % 4]!, (frame % 11) / 11, u, {
      ax,
      ay,
      turn: extremes[(frame + 2) % extremes.length]!,
    });
    readBubble(s, 0, (frame % 11) / 11, frame * 0.0167, w);
    worstOffset = Math.max(worstOffset, Math.hypot(w.ox, w.oy));
    worstShape = Math.max(worstShape, shapeChange(w.ex, w.ey, w.breath));
  }
  expect(Number.isFinite(worstOffset) && Number.isFinite(worstShape)).toBe(true);
  expect(worstOffset).toBeLessThanOrEqual(MAX_OFFSET + 1e-6);
  expect(worstShape).toBeLessThanOrEqual(MAX_SHAPE + 1e-6);
  expect(MAX_OFFSET).toBe(3);
  expect(MAX_SHAPE).toBe(0.18);
  // And the motion is really there: a hard push moves the bubble.
  const t = new Float32Array(SPRING_FLOATS);
  impulseBubble(t, 0, 1, 0, 0.5);
  stepBubble(t, 0, 30, 0.5, 1, { ax: 0, ay: 0, turn: 0 });
  readBubble(t, 0, 0.5, 0, w);
  expect(Math.hypot(w.ox, w.oy)).toBeGreaterThan(0.05);
});

test('a struck bubble settles: the springs come to rest after a hit', () => {
  const s = new Float32Array(SPRING_FLOATS),
    w = newWobble();
  impulseBubble(s, 0, 1, 0.5, 1);
  for (let frame = 0; frame < 600; frame++) stepBubble(s, 0, 30, 0.3, 1, { ax: 0, ay: 0, turn: 0 });
  readBubble(s, 0, 0.3, 0, w);
  expect(Math.hypot(w.ox, w.oy)).toBeLessThan(0.05);
  expect(shapeChange(w.ex, w.ey, w.breath)).toBeLessThan(0.03);
});

test('a tank that stands still and is not hit settles: no shape, no offset, and it stays so (decision 235)', () => {
  const motion = new FilmMotion(),
    circles = circlesOf([
      [0, 0, 40, 0],
      [60, 0, 30, 1],
      [-50, 20, 12, 2],
    ]),
    tank = tankOf(5, { x: 0, y: 0 });
  let worst = 0;
  // 10 s at 60 fps, with the float noise of a velocity that is still dying away on the first frames.
  for (let f = 0; f < 600; f++) {
    tank.velocity!.x = f < 30 ? 0.0004 * 0.8 ** f : 0;
    motion.beginFrame();
    const out = motion.shape(tank, identity, circles, 3, 1000 + f * FRAME_MS);
    if (f >= 120) {
      // After 2 s: the same circles as put in, and no oval.
      for (let k = 0; k < 3 * FILM_STRIDE; k++)
        worst = Math.max(worst, Math.abs(out.circles[k]! - circles[k]!));
      for (let k = 0; k < 3; k++)
        worst = Math.max(worst, Math.abs(out.shapes?.[k * SHAPE_FLOATS] ?? 0));
    }
  }
  expect(worst).toBe(0);
  // A hit still shakes it, a push still moves it, and both settle again.
  const swing = (act: (f: number) => void, from: number) => {
    let peak = 0,
      late = 0;
    for (let f = 0; f < 300; f++) {
      act(f);
      motion.beginFrame();
      const out = motion.shape(tank, identity, circles, 3, from + f * FRAME_MS);
      let m = 0;
      for (let k = 0; k < 3; k++)
        for (const at of [FILM_X, FILM_Y, FILM_R])
          m = Math.max(
            m,
            Math.abs(out.circles[k * FILM_STRIDE + at]! - circles[k * FILM_STRIDE + at]!),
          );
      peak = Math.max(peak, m, Math.abs(out.shapes?.[0] ?? 0));
      if (f >= 150) late = Math.max(late, m, Math.abs(out.shapes?.[0] ?? 0));
    }
    return { peak, late };
  };
  const hit = swing((f) => f === 0 && motion.impulse(5, -1, 1, 0.5, 0.3), 20_000);
  expect(hit.peak).toBeGreaterThan(0.2);
  expect(hit.late).toBeLessThan(0.05);
  const push = swing((f) => {
    tank.velocity!.x = f < 6 ? 0.15 * (f + 1) : 0.9;
  }, 40_000);
  expect(push.peak).toBeGreaterThan(0.1);
  const stop = swing(() => {
    tank.velocity!.x = 0;
  }, 60_000);
  expect(stop.late).toBeLessThan(0.05);
});

test('driving moves every bubble of a tank as one body: no seed, no radius in it (decision 245)', () => {
  const run = (uid: number, part: number, radius: number) => {
    const springs = new BubbleSprings(),
      w = newWobble(),
      at = springs.slot(part * 16),
      seed = bubbleSeed(uid, part * 16),
      out: number[] = [];
    for (let frame = 0; frame < 90; frame++) {
      stepBubble(springs.data, at, radius, seed, 1, {
        ax: frame < 5 ? 0.4 : 0,
        ay: frame < 5 ? -0.2 : 0,
        turn: 0.05,
      });
      readBubble(springs.data, at, seed, frame / 60, w);
      if (frame % 10 === 0) out.push(w.ox, w.oy, w.ex, w.ey, w.breath);
    }
    return out;
  };
  expect(run(7, 2, 30)).toEqual(run(7, 2, 30));
  expect(run(7, 2, 30)).toEqual(run(7, 3, 12));
  expect(run(7, 2, 30)).toEqual(run(8, 2, 64));
  expect(bubbleSeed(7, 2)).toBe(bubbleSeed(7, 2));
});

/** Runs one bubble for `frames` frames with `drive(f)` and gives the oval, breath and offset per frame. */
function trace(
  drive: (f: number) => { ax: number; ay: number; turn: number },
  frames: number,
  radius = 60,
) {
  const s = new Float32Array(SPRING_FLOATS),
    w = newWobble(),
    rows: { ex: number; ey: number; breath: number; ox: number; oy: number }[] = [];
  for (let f = 0; f < frames; f++) {
    stepBubble(s, 0, radius, 0.37, 1, drive(f));
    readBubble(s, 0, 0.37, f / 60, w);
    rows.push({ ex: w.ex, ey: w.ey, breath: w.breath, ox: w.ox, oy: w.oy });
  }
  return rows;
}

test('steady driving and steady turning leave a bubble round and in place (decision 245)', () => {
  for (const radius of [8, 30, 64, 120]) {
    // Steady speed: no acceleration, turning at up to 0.3 rad per frame, for 5 s.
    for (const turn of [0, 0.006, 0.05, 0.3, -0.3]) {
      const rows = trace(() => ({ ax: 0, ay: 0, turn }), 300, radius);
      for (const r of rows) {
        expect(Math.hypot(r.ex, r.ey)).toBe(0);
        expect(r.breath).toBe(0);
        expect(Math.hypot(r.ox, r.oy)).toBe(0);
      }
    }
  }
});

test('a sudden start, stop or reverse gives at most a small give that settles in 15 frames without ringing (decision 245)', () => {
  // A hard push for 8 frames (a heavy tank speeding up or braking), then steady speed again.
  for (const [ax, ay] of [
    [0.3, 0],
    [-0.5, 0],
    [0, 0.8],
    [2, -2],
  ] as const) {
    for (const radius of [10, 40, 64]) {
      const rows = trace(
        (f) => ({ ax: f < 8 ? ax : 0, ay: f < 8 ? ay : 0, turn: 0.02 }),
        60,
        radius,
      );
      const ovals = rows.map((r) => Math.hypot(r.ex, r.ey));
      const peak = Math.max(...ovals);
      // At most 1.5% of the radius (the old springs reached the 18% limit).
      expect(peak).toBeLessThanOrEqual(0.015 + 1e-6);
      expect(Math.max(...rows.map((r) => Math.abs(r.breath)))).toBe(0);
      // The offset stays a small lag: at most 1.5 px.
      expect(Math.max(...rows.map((r) => Math.hypot(r.ox, r.oy)))).toBeLessThanOrEqual(1.5 + 1e-6);
      // No ringing: the oval along the push never flips to the other axis, the offset never
      // swings past rest.
      const along = rows.map(
        (r) => (r.ex * (ax * ax - ay * ay) + r.ey * 2 * ax * ay) / (ax * ax + ay * ay),
      );
      expect(Math.min(...along)).toBeGreaterThanOrEqual(-1e-6);
      const back = rows.map((r) => -(r.ox * ax + r.oy * ay));
      expect(Math.min(...back)).toBeGreaterThanOrEqual(-1e-6);
      // Settled within 15 frames of the push ending: under a fifth of the peak, and at rest later.
      expect(ovals[8 + 15]!).toBeLessThan(peak * 0.2);
      expect(ovals[59]!).toBe(0);
    }
  }
});

test('a hit still gives a clear dent-like give, and it settles without swinging back (decision 245)', () => {
  const s = new Float32Array(SPRING_FLOATS),
    w = newWobble(),
    ovals: number[] = [],
    along: number[] = [];
  impulseBubble(s, 0, 1, 0, 0.3);
  for (let f = 0; f < 60; f++) {
    stepBubble(s, 0, 40, 0.5, 1, { ax: 0, ay: 0, turn: 0 });
    readBubble(s, 0, 0.5, 0, w);
    ovals.push(Math.hypot(w.ex, w.ey));
    along.push(w.ex);
  }
  const peak = Math.max(...ovals);
  expect(peak).toBeGreaterThan(0.04);
  expect(peak).toBeLessThan(0.1);
  expect(Math.min(...along)).toBeGreaterThanOrEqual(-1e-6);
  expect(ovals[20]!).toBeLessThan(peak * 0.25);
  expect(ovals[59]!).toBe(0);
});

test('the dent eases in over 60 ms and out over 400 ms and stays deep for several frames', () => {
  expect(DENT_IN_MS).toBe(60);
  expect(DENT_OUT_MS).toBe(400);
  expect(dentAt(-5)).toBe(0);
  expect(dentAt(0)).toBe(0);
  expect(dentAt(DENT_IN_MS)).toBe(1);
  expect(dentAt(DENT_MS)).toBe(0);
  expect(dentAt(DENT_MS + 1000)).toBe(0);
  // Rises over the first 60 ms, falls over the next 400 ms, never leaves 0..1.
  let before = -1;
  for (let age = 0; age <= DENT_IN_MS; age += 5) {
    expect(dentAt(age)).toBeGreaterThanOrEqual(before);
    before = dentAt(age);
  }
  for (let age = DENT_IN_MS; age <= DENT_MS; age += 5) {
    expect(dentAt(age)).toBeLessThanOrEqual(before + 1e-9);
    before = dentAt(age);
  }
  // A frame series at 30 ms: from the peak on, seven frames hold at least half the depth.
  const series = Array.from({ length: 12 }, (_, f) => dentAt(f * 30));
  const held = series.filter((d, f) => f >= 2 && d >= 0.5);
  expect(held.length).toBeGreaterThanOrEqual(6);
  expect(DENT_MAX).toBe(0.18);
});

test('tank dents: the dent faces the side the shot came from, restarts, and keeps six', () => {
  const dents = new TankDents(),
    out = { angle: 0 };
  dents.note(3, 0.5, 1000);
  expect(dents.depthOf(3, 1000 + DENT_IN_MS, out)).toBeCloseTo(DENT_MAX, 9);
  expect(out.angle).toBeCloseTo(0.5 + Math.PI, 9);
  expect(dents.depthOf(4, 1000 + DENT_IN_MS, out)).toBe(0);
  // Struck again: starts over from that moment, with the new heading.
  dents.note(3, 1.5, 1300);
  expect(dents.depthOf(3, 1300 + DENT_IN_MS, out)).toBeCloseTo(DENT_MAX, 9);
  expect(out.angle).toBeCloseTo(1.5 + Math.PI, 9);
  // Over: gone.
  expect(dents.depthOf(3, 1300 + DENT_MS, out)).toBe(0);
  // More parts than slots: the oldest is taken.
  for (let p = 0; p < DENT_SLOTS + 1; p++) dents.note(10 + p, 0, 2000 + p);
  expect(dents.depthOf(10, 2100, out)).toBe(0);
  expect(dents.depthOf(10 + DENT_SLOTS, 2100, out)).toBeGreaterThan(0);
});

test('the wall cut starts at contact, grows with the reach and never passes 18%', () => {
  expect(wallTarget(100, 30)).toBe(0);
  expect(wallTarget(30 * 1.05, 30)).toBe(0);
  expect(wallTarget(30, 30)).toBeCloseTo(0.05, 9);
  expect(wallTarget(25, 30)).toBeGreaterThan(wallTarget(30, 30));
  expect(wallTarget(-50, 30)).toBe(DENT_MAX);
  expect(wallTarget(0, 0)).toBe(0);
  const s = new Float32Array(SPRING_FLOATS);
  // Eased: quick in, slower out, never snaps to the target in one frame.
  const first = easeWall(s, 0, 0.18, 1);
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(0.18);
  for (let i = 0; i < 200; i++) easeWall(s, 0, 0.18, 1);
  expect(easeWall(s, 0, 0.18, 1)).toBeCloseTo(0.18, 3);
  // Release: it does not snap, springs back past rest (a little), and settles at none.
  const drop = easeWall(s, 0, 0, 1);
  expect(drop).toBeGreaterThan(0.18 * 0.5);
  let low = drop;
  for (let i = 0; i < 400; i++) low = Math.min(low, easeWall(s, 0, 0, 1));
  expect(low).toBeLessThan(0);
  expect(low).toBeGreaterThanOrEqual(-0.1);
  expect(easeWall(s, 0, 0, 1)).toBe(0);
});

test('the shape follows the dent: a hit presses the edge in, the wall cuts it flat', () => {
  const R = 50;
  // A hit dent on the +x side: deepest there, none on the opposite side, smooth between.
  const hit = (angle: number) => edgeRadius(R, Math.cos(angle), Math.sin(angle), 0, 0, 0, 0.18);
  expect(hit(0)).toBeCloseTo(R * (1 - 0.18), 9);
  expect(hit(Math.PI)).toBe(R);
  expect(hit(Math.PI / 2)).toBe(R);
  // The bottom of the pit is flat (to about 18 degrees), then it rises smoothly to the edge.
  expect(hit(0.3)).toBeGreaterThanOrEqual(hit(0));
  expect(hit(0.6)).toBeGreaterThan(hit(0.3));
  expect(hit(0.9)).toBeGreaterThan(hit(0.6));
  // The wall cut at k = 0.82 on the +x side: a straight edge, 0.82 R from the centre.
  const k = 0.82;
  const wall = (angle: number) => edgeRadius(R, Math.cos(angle), Math.sin(angle), 0, 0, 0, -k);
  expect(wall(0)).toBeCloseTo(R * k, 9);
  expect(wall(0.4) * Math.cos(0.4)).toBeCloseTo(R * k, 9);
  expect(wall(Math.PI / 2)).toBe(R);
  expect(wall(Math.PI)).toBe(R);
  // The oval: stretched along x for a positive x component, shortened along y.
  expect(edgeRadius(R, 1, 0, 0.1, 0, 0, 0)).toBeCloseTo(R * 1.1, 9);
  expect(edgeRadius(R, 0, 1, 0.1, 0, 0, 0)).toBeCloseTo(R * 0.9, 9);
  // A flat sprite map for route A keeps its shape: no oval and no dent is the identity.
  const m = { a: 0, b: 0, c: 0, d: 0 };
  spriteLinear(0, 0, 0, 0, m);
  expect([m.a, m.b, m.c, m.d]).toEqual([1, 0, 0, 1]);
  spriteLinear(0, 0, 0, 0.18, m);
  expect(m.a).toBeCloseTo(0.82, 9);
  expect(m.d).toBeCloseTo(1.072, 9);
});

test('ownership uses the dented edge for both bubbles: the shared wall follows the dent', () => {
  // Two bubbles side by side, A at x = 0 and B at x = 40, both radius 30 (they overlap by 20). The
  // pixel belongs to the bubble with the smaller power distance |P - c|^2 - edge(P)^2, as in the shader.
  const power = (px: number, cx: number, r: number, depth: number, dentAngle: number) => {
    const dx = px - cx,
      len = Math.abs(dx),
      edge = edgeRadius(r, dx / len, 0, 0, 0, dentAngle, depth);
    return len * len - edge * edge;
  };
  const wallAt = (depthB: number) => {
    let owner = 'A',
      switches = 0,
      at = NaN;
    for (let x = 5; x <= 35; x += 0.01) {
      // B's dent faces A (towards -x).
      const next = power(x, 0, 30, 0, 0) <= power(x, 40, 30, depthB, Math.PI) ? 'A' : 'B';
      if (next !== owner) {
        switches++;
        at = x;
        owner = next;
      }
    }
    return { switches, at };
  };
  const none = wallAt(0),
    dented = wallAt(DENT_MAX);
  // Along the line there is one wall each time (nothing flickers) ...
  expect(none.switches).toBe(1);
  expect(dented.switches).toBe(1);
  // ... at the middle without a dent, and moved towards B when B's dent faces A (B gives up ground).
  expect(none.at).toBeCloseTo(20, 1);
  expect(dented.at).toBeGreaterThan(none.at);
  // A deeper dent moves it further, and the move is smooth in the depth (no jump).
  const steps = [0, 0.04, 0.08, 0.12, 0.16, 0.18].map((d) => wallAt(d).at);
  for (let i = 1; i < steps.length; i++) {
    expect(steps[i]!).toBeGreaterThan(steps[i - 1]!);
    expect(steps[i]! - steps[i - 1]!).toBeLessThan(2.5);
  }
  // The shader asks the same function for the bubble and for each neighbour.
  expect(FILM_FRAGMENT.match(/edgeR\(/g)!.length).toBeGreaterThanOrEqual(3);
});

/** A tank for the motion tests: it stays at the origin of the layer unless a matrix says otherwise. */
const tankOf = (uid = 1, velocity?: { x: number; y: number }): FilmTank => ({
  uid,
  side: 'enemy',
  velocity,
});

test('a hit dents the struck part along the hit heading, for several frames, then lets go', () => {
  const motion = new FilmMotion();
  const circles = circlesOf([
    [0, 0, 40, 0],
    [60, 0, 30, 1],
  ]);
  const tank = tankOf();
  const t0 = 10_000;
  motion.beginFrame();
  motion.shape(tank, identity, circles, 2, t0 - 17);
  // The shot travelled along +x, so the struck side is the -x side of part 1 (angle pi).
  motion.noteHit(tank, 1, 0, t0);
  const depths: number[] = [];
  for (let f = 0; f < 8; f++) {
    motion.beginFrame();
    const { shapes } = motion.shape(tank, identity, circles, 2, t0 + f * 30);
    depths.push(shapes ? shapes[SHAPE_FLOATS + 3]! : 0);
    if (shapes && f > 0) {
      expect(shapes[SHAPE_FLOATS + 2]).toBeCloseTo(Math.PI, 6);
      // The other part has no dent.
      expect(shapes[3]).toBe(0);
    }
  }
  expect(depths[0]).toBe(0);
  for (const d of depths.slice(1)) expect(d).toBeGreaterThanOrEqual(DENT_MAX * 0.5 - 1e-6);
  expect(Math.max(...depths)).toBeLessThanOrEqual(DENT_MAX + 1e-6);
  // It follows the tank's turn: the angle is in the layer's frame.
  const turned: FilmMatrix = { a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0 };
  motion.noteHit(tank, 1, 0, t0 + 1000);
  motion.beginFrame();
  const { shapes } = motion.shape(tank, turned, circles, 2, t0 + 1000 + DENT_IN_MS);
  expect(shapes![SHAPE_FLOATS + 2]).toBeCloseTo(Math.PI + Math.PI / 2, 6);
  // Gone after the whole dent.
  motion.beginFrame();
  const over = motion.shape(tank, identity, circles, 2, t0 + 1000 + DENT_MS + 500);
  expect(over.shapes === null || over.shapes[SHAPE_FLOATS + 3] === 0).toBe(true);
});

test('a bubble that reaches the arena wall is squashed against it, and springs back', () => {
  const motion = new FilmMotion();
  // Efficiency Mode: no wobble, so the only shape is the wall's.
  motion.setRules(motionRules(true, false));
  motion.setArenas([{ x: 0, y: 0, r: 400 }]);
  const tank = tankOf();
  const here: FilmMatrix = { ...identity, tx: 385, ty: 0 };
  const circles = circlesOf([[0, 0, 30, 0]]);
  let oval = 0;
  for (let f = 0; f < 80; f++) {
    motion.beginFrame();
    const { shapes } = motion.shape(tank, here, circles, 1, 1000 + f * FRAME_MS);
    oval = shapes ? shapes[0]! : 0;
    if (f === 0) expect(oval).toBe(0);
    // No flat cut: the squash is an oval along the wall's normal (+x), the dent param stays 0.
    if (shapes) expect(shapes[3]).toBe(0);
  }
  // Shorter along the normal by the pressed-in share (18%), wider along the wall.
  expect(oval).toBeCloseTo(-DENT_MAX, 2);
  // The wall bulges outward at the same spot, from the bubble's size and its squash.
  expect(wallPress.n).toBe(1);
  const out = new Float32Array(MAX_PRESS * 4);
  expect(wallPress.fill(0, 1, out)).toBe(1);
  expect(Math.abs(out[0]!)).toBeLessThan(1e-6);
  expect(out[2]).toBeGreaterThan(3);
  expect(wallPress.fill(1, 1, out)).toBe(0);
  // Leaving the wall: it springs back past rest (stretched along the normal), then settles.
  const away: FilmMatrix = { ...identity, tx: 100, ty: 0 };
  let high = 0;
  let last = oval;
  for (let f = 80; f < 400; f++) {
    motion.beginFrame();
    const s = motion.shape(tank, away, circles, 1, 1000 + f * FRAME_MS).shapes;
    last = s ? s[0]! : 0;
    high = Math.max(high, last);
    if (f === 80) expect(last).toBeLessThan(-0.1);
  }
  expect(high).toBeGreaterThan(0.005);
  expect(high).toBeLessThanOrEqual(0.1 + 1e-6);
  expect(last).toBe(0);
});

test('during the rules transit the wall squash is let go by the spring, after it held the press', () => {
  const motion = new FilmMotion();
  motion.setRules(motionRules(true, false));
  motion.setArenas([{ x: 0, y: 0, r: 400 }]);
  const tank = tankOf();
  const here: FilmMatrix = { ...identity, tx: 385, ty: 0 };
  const circles = circlesOf([[0, 0, 30, 0]]);
  const run = (from: number, frames: number) => {
    let oval = 0;
    for (let f = 0; f < frames; f++) {
      motion.beginFrame();
      const { shapes } = motion.shape(tank, here, circles, 1, 1000 + (from + f) * FRAME_MS);
      oval = shapes ? shapes[0]! : 0;
    }
    return oval;
  };
  // Pressed against the wall: squashed, and held while the tank keeps touching it.
  expect(run(0, 80)).toBeCloseTo(-DENT_MAX, 2);
  expect(run(80, 60)).toBeCloseTo(-DENT_MAX, 2);
  // The press is still told at the moment the transit starts (the journey reads it once).
  motion.setTransit(true);
  motion.beginFrame();
  motion.shape(tank, here, circles, 1, 1000 + 140 * FRAME_MS);
  expect(wallPress.n).toBe(1);
  // Then the spring lets it go although the tank still touches the wall.
  expect(Math.abs(run(141, 120))).toBeLessThan(0.01);
  // Transit over: it presses again.
  motion.setTransit(false);
  expect(run(261, 80)).toBeCloseTo(-DENT_MAX, 2);
});

test('the wall squash keeps the bubble roughly its size (area) and never cuts a corner', () => {
  // The oval 1 - s cos 2(theta): along the normal 1 - s, along the wall 1 + s.
  const s = DENT_MAX;
  expect(1 - s).toBeLessThan(1);
  expect(1 + s).toBeGreaterThan(1);
  expect((1 - s) * (1 + s)).toBeGreaterThan(0.96);
  let before = 0;
  // The edge changes smoothly round the whole bubble.
  for (let k = 0; k <= 360; k++) {
    const t = (k * Math.PI) / 180,
      r = 1 - s * Math.cos(2 * t);
    if (k > 0) expect(Math.abs(r - before)).toBeLessThan(0.02);
    before = r;
  }
});

test('wallPressState tells the journey how the player presses on the wall, and only the player', () => {
  const motion = new FilmMotion();
  motion.setRules(motionRules(true, false));
  motion.setArenas([{ x: 0, y: 0, r: 400 }]);
  const here: FilmMatrix = { ...identity, tx: 385, ty: 0 };
  const circles = circlesOf([[0, 0, 30, 0]]);
  const enemy = tankOf(),
    player: FilmTank = { uid: 2, side: 'player' };
  for (let f = 0; f < 60; f++) {
    motion.beginFrame();
    motion.shape(enemy, here, circles, 1, 1000 + f * FRAME_MS);
  }
  expect(wallPressState()).toBeNull();
  for (let f = 0; f < 60; f++) {
    motion.beginFrame();
    motion.shape(player, here, circles, 1, 2000 + f * FRAME_MS);
  }
  const s = wallPressState()!;
  expect(s.squash).toBeGreaterThan(0.1);
  expect(s.squash).toBeLessThanOrEqual(0.3);
  expect(Math.abs(s.angle)).toBeLessThan(1e-6);
  expect(s.amount).toBeGreaterThan(3);
  expect(s.width).toBeCloseTo(30 * PRESS_WIDTH, 6);
  motion.beginFrame();
  expect(wallPressState()).toBeNull();
});

test('the press set keeps the strongest contacts and forgets them each frame', () => {
  const p = new WallPress();
  for (let i = 0; i < MAX_PRESS + 3; i++) p.add(0, i * 0.1, 10 + i, 0.05 + i * 0.01);
  expect(p.n).toBe(MAX_PRESS);
  const out = new Float32Array(MAX_PRESS * 4);
  expect(p.fill(0, 2, out)).toBe(MAX_PRESS);
  p.reset();
  expect(p.n).toBe(0);
});

test('wobble: pushes move a bubble a few pixels at most, whatever the tank does', () => {
  const motion = new FilmMotion(),
    circles = circlesOf([
      [0, 0, 40, 0],
      [30, 0, 20, 1],
    ]);
  let worstMove = 0,
    worstShape = 0;
  for (let f = 0; f < 600; f++) {
    // A tank that is thrown about: a huge velocity swing every frame, and spins.
    const swing = f % 2 === 0 ? 1e6 : -1e6,
      tank = tankOf(5, { x: swing, y: -swing });
    const spin = f * 1.7,
      matrix: FilmMatrix = {
        a: Math.cos(spin),
        b: Math.sin(spin),
        c: -Math.sin(spin),
        d: Math.cos(spin),
        tx: 0,
        ty: 0,
      };
    motion.beginFrame();
    if (f % 50 === 0) motion.impulse(5, -1, 1e9, -1e9, 1e9);
    const out = motion.shape(tank, matrix, circles, 2, 1000 + f * FRAME_MS);
    for (let i = 0; i < 2; i++) {
      const o = i * FILM_STRIDE,
        move = Math.hypot(
          out.circles[o + FILM_X]! - circles[o + FILM_X]!,
          out.circles[o + FILM_Y]! - circles[o + FILM_Y]!,
        ),
        breath = out.circles[o + FILM_R]! / circles[o + FILM_R]! - 1;
      worstMove = Math.max(worstMove, move);
      worstShape = Math.max(
        worstShape,
        shapeChange(
          out.shapes?.[i * SHAPE_FLOATS] ?? 0,
          out.shapes?.[i * SHAPE_FLOATS + 1] ?? 0,
          breath,
        ),
      );
    }
  }
  expect(worstMove).toBeGreaterThan(0);
  expect(worstMove).toBeLessThanOrEqual(MAX_OFFSET + 1e-5);
  expect(worstShape).toBeLessThanOrEqual(MAX_SHAPE + 1e-5);
  // The input list is never changed.
  expect(circles[FILM_X]).toBe(0);
});

test('Efficiency Mode and reduced motion turn the motion off as the spec says', () => {
  expect(motionRules(false, false)).toEqual({ wobble: true, dent: true, ripple: true });
  expect(motionRules(true, false)).toEqual({ wobble: false, dent: true, ripple: false });
  expect(motionRules(false, true)).toEqual({ wobble: false, dent: false, ripple: false });
  expect(motionRules(true, true)).toEqual({ wobble: false, dent: false, ripple: false });
  const circles = circlesOf([[0, 0, 30, 0]]),
    tank = tankOf(9, { x: 5, y: 5 });
  const run = (efficient: boolean, reduced: boolean) => {
    const motion = new FilmMotion();
    motion.setRules(motionRules(efficient, reduced));
    motion.setArenas([{ x: 0, y: 0, r: 100 }]);
    motion.beginFrame();
    motion.shape(tank, identity, circles, 1, 1000);
    motion.noteHit(tank, 0, 0, 1010);
    motion.impulse(9, -1, 3, 3, 1);
    motion.beginFrame();
    return motion.shape(tank, { ...identity, tx: 90 }, circles, 1, 1070);
  };
  // Efficiency: no wobble (the circle is not moved or resized) but the dent is there.
  const efficient = run(true, false);
  expect(efficient.circles[FILM_X]).toBe(0);
  expect(efficient.circles[FILM_R]).toBe(30);
  // (The oval there is only the wall's squash; the hit's dent is the param.)
  expect(efficient.shapes![0]).toBeLessThan(0);
  expect(efficient.shapes![3]).not.toBe(0);
  // Reduced motion: nothing at all, and the list is handed back as it is.
  const reduced = run(false, true);
  expect(reduced.circles).toBe(circles);
  expect(reduced.shapes).toBeNull();
  // Everything on: the circle is moved or resized, and there is a dent.
  const full = run(false, false);
  expect(full.circles).not.toBe(circles);
  expect(full.shapes![3]).not.toBe(0);
});

test('ripples: at most eight at once, they end, the oldest makes room', () => {
  expect(MAX_RIPPLES).toBe(8);
  const set = new RippleSet(),
    out = new Float32Array(MAX_RIPPLES * 4);
  for (let i = 0; i < 30; i++) set.add(i * 0.1, 1000 + i);
  expect(set.active(1100)).toBe(MAX_RIPPLES);
  expect(set.fill(1100, out)).toBe(MAX_RIPPLES);
  // The newest eight are the ones that stay (angles 2.2 .. 2.9).
  const angles = [...Array(MAX_RIPPLES).keys()].map((i) => Math.round(out[i * 4]! * 10));
  expect(angles.sort((a, b) => a - b)).toEqual([22, 23, 24, 25, 26, 27, 28, 29]);
  // Age runs 0..1 and the amplitude is set.
  for (let i = 0; i < MAX_RIPPLES; i++) {
    expect(out[i * 4 + 1]!).toBeGreaterThanOrEqual(0);
    expect(out[i * 4 + 1]!).toBeLessThan(1);
    expect(out[i * 4 + 2]).toBe(1);
  }
  expect(set.active(1000 + 29 + RIPPLE_MS)).toBe(0);
  expect(set.fill(1000 + 29 + RIPPLE_MS, out)).toBe(0);
  // A finished ripple's place is taken before a running one's.
  const two = new RippleSet();
  two.add(1, 0);
  two.add(2, RIPPLE_MS + 10);
  two.add(3, RIPPLE_MS + 11);
  expect(two.active(RIPPLE_MS + 12)).toBe(2);
});

test('a shot that ends near the arena wall makes a ripple at its angle, others do not', () => {
  const watch = new ShotWatch(),
    emitted: number[] = [];
  const shot = (uid: number, x: number, y: number, over: Partial<ShotLike> = {}): ShotLike => ({
    uid,
    x,
    y,
    dead: false,
    kind: 'bullet',
    speed: 8,
    ...over,
  });
  const emit = (angle: number) => emitted.push(angle);
  // Shot 1 flies to the wall (scale 2: the wall is at 830) and is gone next frame.
  watch.update([shot(1, 800, 0), shot(2, 100, 0)], 2, emit);
  watch.update([shot(2, 108, 0)], 2, emit);
  expect(emitted).toEqual([0]);
  // Shot 2 ends in the middle of the field: no ripple. Shot 3 is flagged dead near the wall.
  watch.update([shot(3, 0, 815)], 2, emit);
  watch.update([shot(3, 0, 835, { dead: true })], 2, emit);
  expect(emitted.length).toBe(2);
  expect(emitted[1]).toBeCloseTo(Math.PI / 2, 6);
  // A hit near the wall, a beam, a mine and a shot far from the wall: nothing.
  watch.update(
    [
      shot(4, -820, 0, { dead: true, endCause: 'hit' }),
      shot(5, -820, 0, { kind: 'beam', dead: true }),
      shot(6, -820, 0, { kind: 'mine' }),
      shot(7, 300, 300),
    ],
    2,
    emit,
  );
  watch.update([], 2, emit);
  expect(emitted.length).toBe(2);
  // A ripple's own distance: ends just short of 415 s - 12 s (plus a step of speed) do not count.
  watch.update([shot(8, 700, 0)], 2, emit);
  watch.update([], 2, emit);
  expect(emitted.length).toBe(2);
});

test('the arena film shader keeps its uniform vectors far under 224 and carries the ripples', () => {
  for (const source of [ARENA_FILM_SOURCE.vertex, ARENA_FILM_SOURCE.fragment]) {
    expect(countUniformVectors(source)).toBeLessThanOrEqual(224);
  }
  expect(ARENA_FILM_SOURCE.fragment).toContain(`uniform vec4 uRipples[${MAX_RIPPLES}]`);
  expect(countUniformVectors(ARENA_FILM_SOURCE.fragment)).toBeLessThan(40);
  // The film's data is in the texture, still no uniform array in the film shader.
  expect(FILM_FRAGMENT).not.toMatch(/uniform\s+\w+\s+\w+\s*\[/);
  expect(FILM_VERTEX).not.toMatch(/uniform\s+\w+\s+\w+\s*\[/);
  expect(FILM_FLOATS).toBe(24);
});

test('the motion files do not import the simulation', () => {
  for (const file of ['wobble', 'dent', 'ripple', 'film-motion']) {
    const source = readFileSync(
      new URL(`../src/game/render/photoreal/${file}.ts`, import.meta.url),
      'utf8',
    );
    expect(source).not.toMatch(/from\s+['"][^'"]*simulation\//);
  }
});
