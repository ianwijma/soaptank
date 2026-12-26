import { expect, test } from 'bun:test';
import { projectilePolygons } from '../src/game/core/art/projectile-art';
import type { Projectile } from '../src/game/core/types';
import {
  ellipseRadius,
  fitEllipse,
  pickupRadius,
  shotRadius,
} from '../src/game/render/dewdrop-shots';
import { isHeavyShot } from '../src/game/core/heavy-shot';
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

test('the art of a pierce shot is one turned ellipse that the fit recovers', () => {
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

test('shots without art are sized by their own radius, not by their symbol', () => {
  const a = shotRadius(shot({ symbol: 99999, radius: 2 })),
    b = shotRadius(shot({ symbol: 99999, radius: 4 }));
  expect(b).toBeGreaterThan(a);
  expect(a).toBeCloseTo(Math.max(0.9, 2 * 0.65), 9);
  expect(b).toBeCloseTo(4 * 0.65, 9);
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

test('pickup radii are 8, 4 and 2', () => {
  expect(pickupRadius(1820)).toBe(8);
  expect(pickupRadius(1817)).toBe(4);
  expect(pickupRadius(1234)).toBe(2);
});
