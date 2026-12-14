import { expect, test } from 'bun:test';
import { projectilePolygons } from '../src/game/core/art/projectile-art';
import type { Projectile } from '../src/game/core/types';
import {
  SHOT_TRAIL,
  ShotTrails,
  drawsAsDrops,
  ellipseRadius,
  fitEllipse,
  hasTrail,
  pickupRadius,
  shotRadius,
  shotSide,
  type ShotDroplet,
} from '../src/game/render/dewdrop-shots';
import { bubbleColor } from '../src/game/render/dewdrop-tank';
import { createProjectile } from '../src/game/simulation/create-projectile';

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

test('pickup radii are the classic 8, 4 and 2', () => {
  expect(pickupRadius(1820)).toBe(8);
  expect(pickupRadius(1817)).toBe(4);
  expect(pickupRadius(1234)).toBe(2);
});
