import { expect, test } from 'bun:test';
import { projectilePolygons } from '../src/game/core/art/projectile-art';
import type { Projectile } from '../src/game/core/types';
import {
  HEAVY_TRAIL,
  HEAVY_WOBBLE,
  SHOT_TRAIL,
  ShotTrails,
  drawsAsDrops,
  ellipseRadius,
  fitEllipse,
  hasTrail,
  drawsAsHeavyDrop,
  heavyWobble,
  pickupRadius,
  shotRadius,
  shotSide,
  type ShotDroplet,
} from '../src/game/render/dewdrop-shots';
import { isHeavyShot } from '../src/game/core/heavy-shot';
import { bubbleColor } from '../src/game/render/dewdrop-tank';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { ShotDropView } from '../src/game/render/dewdrop-shot-view';
import { pinRenderTime } from '../src/game/render/render-clock';

const shot = (options: Partial<Projectile> = {}) =>
  createProjectile(1, {
    owner: 0,
    enemy: false,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    angle: 0,
    speed: 5,
    damage: 1,
    ...options,
  });

test('every shot but the heavy ones and the beams is drawn as drops', () => {
  expect(drawsAsDrops(shot())).toBe(true);
  expect(drawsAsDrops(shot({ kind: 'pierce', symbol: 1728 }))).toBe(true);
  expect(drawsAsDrops(shot({ kind: 'rocket', symbol: 2176 }))).toBe(true);
  for (const kind of ['whip', 'turret', 'mine', 'seekerMine', 'orbital', 'flak'] as const)
    expect(drawsAsDrops(shot({ kind }))).toBe(true);
  expect(drawsAsDrops(shot({ radius: 4.9 }))).toBe(true);
  expect(drawsAsDrops(shot({ radius: 5 }))).toBe(false);
  expect(drawsAsDrops(shot({ kind: 'beam' }))).toBe(false);
  expect(drawsAsDrops(shot({ kind: 'healBeam' }))).toBe(false);
});

test('only the plain flying shots and the seekers leave a trail', () => {
  expect(hasTrail(shot())).toBe(true);
  expect(hasTrail(shot({ kind: 'seeker', symbol: 1827 }))).toBe(true);
  expect(hasTrail(shot({ kind: 'mine', symbol: 1792 }))).toBe(false);
  expect(hasTrail(shot({ kind: 'rocket', symbol: 2176 }))).toBe(false);
  expect(hasTrail(shot({ radius: 5 }))).toBe(false);
});

test('the side picks the colour: enemy shots are the enemy orange, all others the player', () => {
  expect(shotSide({ enemy: true })).toBe('enemy');
  expect(shotSide({ enemy: false })).toBe('player');
  expect(bubbleColor(shotSide({ enemy: true }), 1)).not.toBe(
    bubbleColor(shotSide({ enemy: false }), 1),
  );
});

test('the classic art of a pierce shot is one turned ellipse that the fit recovers', () => {
  const fit = (angle: number) => {
    const polygons = projectilePolygons(shot({ kind: 'pierce', symbol: 1728, angle }))!;
    expect(polygons).toHaveLength(1);
    const e = fitEllipse(polygons[0].points)!;
    expect(e).not.toBeNull();
    return e;
  };
  const first = fit(0),
    axes = (e: ReturnType<typeof fit>) =>
      [Math.hypot(e.ux, e.uy), Math.hypot(e.vx, e.vy)].sort((a, b) => b - a);
  // The ellipse is not round, and its size and proportions are the same at every heading.
  expect(axes(first)[0]).toBeGreaterThan(axes(first)[1] * 1.1);
  for (const angle of [30, 90, 200]) {
    const e = fit(angle);
    expect(ellipseRadius(e)).toBeCloseTo(ellipseRadius(first), 6);
    expect(axes(e)[0]).toBeCloseTo(axes(first)[0], 6);
    expect(axes(e)[1]).toBeCloseTo(axes(first)[1], 6);
  }
});

test('a polygon that is not a whole ellipse has no fit', () => {
  const rectangle = [0, 0, 4, 0, 4, 2, 0, 2];
  expect(fitEllipse(rectangle)).toBeNull();
  const ellipse = Array.from({ length: 24 }, (_, k) => [
    Math.cos((k * Math.PI * 2) / 24) * 3,
    Math.sin((k * Math.PI * 2) / 24),
  ]).flat();
  expect(fitEllipse(ellipse)).not.toBeNull();
  // The same ellipse with one point pulled out of place.
  ellipse[7] += 1;
  expect(fitEllipse(ellipse)).toBeNull();
});

test('the shot radius is the same at every heading and follows the art scale', () => {
  // Fresh symbols and scales, so the cache of another test does not decide the answer.
  for (const symbol of [1728, 1813]) {
    const radii = [0, 45, 90, 135].map((angle) =>
      shotRadius(shot({ symbol, kind: 'pierce', angle, artScale: 1.3 })),
    );
    for (const r of radii) expect(r).toBeCloseTo(radii[0], 9);
    expect(radii[0]).toBeGreaterThan(0);
  }
  const small = shotRadius(shot({ artScale: 1 })),
    big = shotRadius(shot({ artScale: 2.5, angle: 77 }));
  expect(big).toBeCloseTo(small * 2.5, 5);
});

test('the trail lies on the recorded path, so a bounce bends it', () => {
  const trails = new ShotTrails(),
    field = {},
    r = 2,
    out: ShotDroplet[] = [];
  // Right along y = 0 to x = 20, then up along x = 20 (a bounce off a wall).
  const path: [number, number][] = [];
  for (let x = 0; x <= 20; x += 2) path.push([x, 0]);
  for (let y = 2; y <= 6; y += 2) path.push([20, y]);
  for (const [x, y] of path) {
    trails.begin();
    trails.record(7, field, x, y, r);
    trails.end();
  }
  const [x, y] = path[path.length - 1];
  const n = trails.droplets(7, x, y, r, out);
  expect(n).toBeGreaterThan(2);
  // Every droplet is a point the shot passed, and some are on the leg before the bounce.
  for (let i = 0; i < n; i++)
    expect(path.some(([px, py]) => px === out[i].x && py === out[i].y)).toBe(true);
  const droplets = out.slice(0, n);
  expect(droplets.some((d) => d.y === 0)).toBe(true);
  expect(droplets.some((d) => d.x === 20 && d.y > 0)).toBe(true);
  // Not on the straight line behind the shot (x = 20, y below it) for all of them.
  expect(droplets.every((d) => d.x === 20)).toBe(false);
});

test('trail droplets shrink and fade with age and keep clear of the shot', () => {
  const trails = new ShotTrails(),
    out: ShotDroplet[] = [],
    field = {},
    r = 2;
  for (let x = 0; x <= 40; x += 2) {
    trails.begin();
    trails.record(1, field, x, 0, r);
    trails.end();
  }
  const n = trails.droplets(1, 40, 0, r, out);
  expect(n).toBeGreaterThan(1);
  expect(n).toBeLessThanOrEqual(SHOT_TRAIL.points);
  for (let i = 0; i < n; i++) {
    expect(Math.hypot(out[i].x - 40, out[i].y)).toBeGreaterThanOrEqual(SHOT_TRAIL.hidden * r);
    if (i > 0) {
      expect(out[i].x).toBeLessThan(out[i - 1].x);
      expect(out[i].r).toBeLessThan(out[i - 1].r);
      expect(out[i].alpha).toBeLessThan(out[i - 1].alpha);
    }
  }
  expect(out[0].r).toBeLessThan(r);
});

test('a shot that is gone, or in another field, loses its path', () => {
  const trails = new ShotTrails(),
    a = {},
    b = {};
  for (let x = 0; x < 30; x += 2) {
    trails.begin();
    trails.record(1, a, x, 0, 2);
    trails.record(2, a, x, 5, 2);
    trails.end();
  }
  expect(trails.size).toBe(2);
  // Shot 2 is not recorded this frame: forgotten. Shot 1 moves to field b: a new, empty path.
  trails.begin();
  trails.record(1, b, 100, 100, 2);
  trails.end();
  expect(trails.size).toBe(1);
  expect(trails.droplets(1, 100, 100, 2, [])).toBe(0);
});

test('a gap of frames, or a clear, leaves no old points in the next trail', () => {
  const field = {},
    out: ShotDroplet[] = [];
  const run = (trails: ShotTrails, from: number) => {
    for (let x = from; x < from + 30; x += 2) {
      trails.begin();
      trails.record(1, field, x, 0, 2);
      trails.end();
    }
  };
  // Frames pass without the shot recorded (and without `end`, as classic frames do).
  const gap = new ShotTrails();
  run(gap, 0);
  gap.begin();
  gap.begin();
  gap.begin();
  gap.record(1, field, 500, 500, 2);
  expect(gap.droplets(1, 500, 500, 2, out)).toBe(0);
  // A clear, then the next point: only the new point exists.
  const cleared = new ShotTrails();
  run(cleared, 0);
  cleared.clear();
  cleared.begin();
  cleared.record(1, field, 500, 500, 2);
  expect(cleared.droplets(1, 520, 500, 2, out)).toBe(1);
  expect(out[0].x).toBe(500);
});

test('shots without art are sized by their own radius, not by their symbol', () => {
  const a = shotRadius(shot({ symbol: 99999, radius: 2 })),
    b = shotRadius(shot({ symbol: 99999, radius: 4 }));
  expect(b).toBeGreaterThan(a);
  expect(a).toBeCloseTo(Math.max(0.9, 2 * 0.65), 9);
  expect(b).toBeCloseTo(4 * 0.65, 9);
});

test('a shot that stands still records one point', () => {
  const trails = new ShotTrails();
  for (let i = 0; i < 10; i++) {
    trails.begin();
    trails.record(1, {}, 3, 3, 2);
    trails.end();
  }
  expect(trails.droplets(1, 50, 50, 2, [])).toBe(1);
});

/** The shots of the real weapons that are big (radius 5 and up) or the heavy ones. */
const HEAVY_SHOTS = {
  2002: { kind: 'shell', radius: 5 },
  2014: { kind: 'shell', radius: 5 },
  4016: { kind: 'shell', radius: 5, symbol: 1717 },
  3008: { kind: 'pierce', radius: 8, symbol: 1728 },
} as const;
const BIG_NOT_HEAVY = {
  turret: { kind: 'turret', radius: 8, partType: undefined },
  apocalypse: { kind: 'apocalypse', radius: 12, partType: 3017 },
  cluster: { kind: 'cluster', radius: 6, partType: 3018 },
  singularity: { kind: 'singularity', radius: 6, partType: 3020 },
  grow: { kind: 'grow', radius: 7, partType: 2015 },
} as const;

test('the heavy rule: by weapon (2002, 2014, 4016, 3008), not by radius', () => {
  for (const [id, options] of Object.entries(HEAVY_SHOTS))
    expect(isHeavyShot(shot({ ...options, partType: Number(id) }))).toBe(true);
  for (const options of Object.values(BIG_NOT_HEAVY))
    expect(isHeavyShot(shot(options))).toBe(false);
  // radius alone does not make a shot heavy, and a heavy weapon's other shots are not heavy
  expect(isHeavyShot(shot({ radius: 9 }))).toBe(false);
  expect(isHeavyShot(shot({ partType: 2002, radius: 5, kind: 'beam' }))).toBe(false);
  expect(isHeavyShot(shot({ partType: 3018, radius: 2, kind: 'seeker' }))).toBe(false);
  expect(isHeavyShot(shot({ partType: 2001, radius: 2 }))).toBe(false);
});

test('the render path of every shot that is not heavy is the one of develop: radius under 5, no beam', () => {
  for (const options of Object.values(BIG_NOT_HEAVY)) {
    const s = shot(options);
    expect(drawsAsDrops(s)).toBe(s.radius < 5);
    expect(drawsAsHeavyDrop(s)).toBe(false);
  }
  for (const radius of [1, 4.9, 5, 9]) {
    const s = shot({ radius });
    expect(drawsAsDrops(s)).toBe(radius < 5);
    expect(drawsAsHeavyDrop(s)).toBe(false);
  }
});

test('a heavy shot, the pierce shot 3008 too, is one round wobbling drop (#168)', () => {
  for (const id of [2002, 2014, 4016, 3008]) {
    const s = shot({ ...HEAVY_SHOTS[id as 2002], partType: id });
    expect(drawsAsHeavyDrop(s)).toBe(true);
    expect(drawsAsDrops(s)).toBe(false);
  }
});

test('the heavy wobble: x and y in counter-phase, inside the amplitude, with a period', () => {
  const { amplitude, periodMs } = HEAVY_WOBBLE;
  for (let t = 0; t < 2000; t += 37) {
    const k = heavyWobble(3, t);
    expect(Math.abs(k)).toBeLessThanOrEqual(amplitude + 1e-9);
    expect(heavyWobble(3, t + periodMs)).toBeCloseTo(k, 9);
  }
  // it really moves, and two shots are not in step
  const seen = [0, 50, 100, 150, 200].map((t) => heavyWobble(1, t));
  expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.02);
  expect(heavyWobble(1, 0)).not.toBeCloseTo(heavyWobble(2, 0), 3);
  expect(amplitude).toBeGreaterThanOrEqual(0.06);
  expect(amplitude).toBeLessThanOrEqual(0.08);
  expect(periodMs).toBeGreaterThanOrEqual(350);
  expect(periodMs).toBeLessThanOrEqual(500);
});

test('the heavy trail: more points, droplets from 0.45 down to 0.15, fading', () => {
  expect(HEAVY_TRAIL.points).toBeGreaterThan(SHOT_TRAIL.points);
  // the newest point lies under the shot, so one droplet fewer than points is drawn
  const shown = HEAVY_TRAIL.points - 1;
  expect(HEAVY_TRAIL.radius.length).toBe(shown);
  expect(HEAVY_TRAIL.alpha.length).toBe(shown);
  expect(HEAVY_TRAIL.radius[0]).toBeCloseTo(0.45, 9);
  expect(HEAVY_TRAIL.radius[shown - 1]).toBeCloseTo(0.15, 9);
  for (let i = 1; i < shown; i++) {
    expect(HEAVY_TRAIL.radius[i]).toBeLessThan(HEAVY_TRAIL.radius[i - 1]!);
    expect(HEAVY_TRAIL.alpha[i]).toBeLessThan(HEAVY_TRAIL.alpha[i - 1]!);
  }
  const trails = new ShotTrails(),
    out: ShotDroplet[] = [],
    field = {};
  for (let i = 0; i < 30; i++) {
    trails.begin();
    trails.record(1, field, i * 8, 0, 6, HEAVY_TRAIL);
    trails.end();
  }
  const n = trails.droplets(1, 29 * 8, 0, 6, out, HEAVY_TRAIL);
  expect(n).toBe(shown);
  expect(out[0]!.r).toBeCloseTo(0.45 * 6, 9);
  expect(out[n - 1]!.r).toBeCloseTo(0.15 * 6, 9);
  expect(out[0]!.x).toBeGreaterThan(out[n - 1]!.x);
});

test('the view draws a heavy shot wider and shorter, then taller and narrower, a quarter period on', () => {
  const view = new ShotDropView({ drops: () => ({}) as never, film: () => ({}) as never }, {
    addChild: () => {},
  } as never);
  const seen: { ux: number; vy: number }[] = [];
  (view as unknown as { layer: object }).layer = {
    drop: () => {},
    // ellipse(drops, film, x, y, ux, uy, vx, vy, filmRadius, alpha, resolution)
    ellipse: (...a: number[]) => seen.push({ ux: a[4]!, vy: a[7]! }),
  };
  const b = shot({ symbol: 1721, radius: 5, artScale: 2.5, partType: 2002 });
  // the pierce shot 3008 takes the same path: it wobbles and draws a trail too
  const dropCalls: number[] = [];
  const pierceView = view as unknown as { layer: { drop: (...a: unknown[]) => void } };
  pierceView.layer.drop = () => dropCalls.push(1);
  const pierce = shot({ ...HEAVY_SHOTS[3008], partType: 3008, x: 0, y: 0 });
  const pierceField = {};
  const trails = (view as unknown as { trails: ShotTrails }).trails;
  const drawPierce = (x: number) => {
    pierce.x = x;
    trails.begin();
    (view as unknown as { heavy: (...args: unknown[]) => void }).heavy(
      pierce,
      pierceField,
      x,
      0,
      { x: 0, y: 0, scale: 1 },
      {},
      {},
      1,
    );
    trails.end();
  };
  for (let i = 0; i < 30; i++) drawPierce(i * 10);
  expect(dropCalls.length).toBeGreaterThan(0);
  const pierceRadius = shotRadius(pierce);
  const lastPierce = seen[seen.length - 1]!;
  expect(Math.abs(lastPierce.ux / pierceRadius - 1)).toBeLessThanOrEqual(
    HEAVY_WOBBLE.amplitude + 1e-9,
  );
  seen.length = 0;
  const draw = (ms: number) => {
    pinRenderTime(ms);
    (view as unknown as { heavy: (...args: unknown[]) => void }).heavy(
      b,
      {},
      0,
      0,
      { x: 0, y: 0, scale: 1 },
      {},
      {},
      1,
    );
  };
  try {
    const q = HEAVY_WOBBLE.periodMs / 4;
    // Start where the wobble crosses zero, then a quarter period to its top and three to its bottom.
    const zero = (-b.uid * 2.399963 * HEAVY_WOBBLE.periodMs) / (2 * Math.PI);
    for (const ms of [zero, zero + q, zero + 2 * q, zero + 3 * q]) draw(ms);
  } finally {
    pinRenderTime(null);
  }
  const r = shotRadius(b);
  const [a0, a1, a2, a3] = seen as [
    (typeof seen)[0],
    (typeof seen)[0],
    (typeof seen)[0],
    (typeof seen)[0],
  ];
  expect(a0.ux).toBeCloseTo(r, 6);
  expect(a0.vy).toBeCloseTo(r, 6);
  // a quarter period on: x grows and y shrinks by the amplitude
  expect(a1.ux).toBeCloseTo(r * (1 + HEAVY_WOBBLE.amplitude), 6);
  expect(a1.vy).toBeCloseTo(r * (1 - HEAVY_WOBBLE.amplitude), 6);
  expect(a2.ux).toBeCloseTo(r, 6);
  // three quarters on: the other way round
  expect(a3.ux).toBeCloseTo(r * (1 - HEAVY_WOBBLE.amplitude), 6);
  expect(a3.vy).toBeCloseTo(r * (1 + HEAVY_WOBBLE.amplitude), 6);
  expect(a1.ux - a0.ux).toBeGreaterThan(0);
  expect(a1.vy - a0.vy).toBeLessThan(0);
});

test('efficiency draws a heavy shot without wobble but with its trail; reduced motion has neither', () => {
  const run = (setup: (view: ShotDropView) => void) => {
    const view = new ShotDropView({ drops: () => ({}) as never, film: () => ({}) as never }, {
      addChild: () => {},
    } as never);
    setup(view);
    const ux: number[] = [];
    let drops = 0;
    (view as unknown as { layer: object }).layer = {
      drop: () => drops++,
      ellipse: (...a: number[]) => ux.push(a[4]!),
    };
    const b = shot({ symbol: 1721, radius: 5, artScale: 2.5, partType: 2002 });
    const trails = (view as unknown as { trails: ShotTrails }).trails;
    const field = {};
    try {
      // Mid-wobble: a quarter period past the zero crossing, where the wobble is at its top.
      const zero = (-b.uid * 2.399963 * HEAVY_WOBBLE.periodMs) / (2 * Math.PI);
      for (let i = 0; i < 30; i++) {
        pinRenderTime(zero + HEAVY_WOBBLE.periodMs / 4);
        trails.begin();
        (view as unknown as { heavy: (...args: unknown[]) => void }).heavy(
          b,
          field,
          i * 10,
          0,
          { x: 0, y: 0, scale: 1 },
          {},
          {},
          1,
        );
        trails.end();
      }
    } finally {
      pinRenderTime(null);
    }
    return { r: shotRadius(b), ux: ux[ux.length - 1]!, drops };
  };
  const normal = run(() => {});
  expect(normal.ux).toBeCloseTo(normal.r * (1 + HEAVY_WOBBLE.amplitude), 6);
  expect(normal.drops).toBeGreaterThan(0);
  const efficient = run((v) => v.setWobble(false));
  expect(efficient.ux).toBeCloseTo(efficient.r, 6);
  expect(efficient.drops).toBe(normal.drops);
  const reduced = run((v) => v.setReducedMotion(true));
  expect(reduced.ux).toBeCloseTo(reduced.r, 6);
  expect(reduced.drops).toBe(0);
});

test('pickup radii are the classic 8, 4 and 2', () => {
  expect(pickupRadius(1820)).toBe(8);
  expect(pickupRadius(1817)).toBe(4);
  expect(pickupRadius(1234)).toBe(2);
});
