import { expect, test } from 'bun:test';
import type { Projectile } from '../src/game/core/types';
import {
  SHOT_TRAIL,
  isDewdropShot,
  pickupRadius,
  shotRadius,
  shotSide,
  shotTrail,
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

test('a plain Basic Cannon shell is a bubble shot', () => {
  expect(isDewdropShot(shot())).toBe(true);
  expect(isDewdropShot(shot({ kind: 'pierce', symbol: 1728 }))).toBe(true);
});

test('heavy shots keep the classic drawing from radius 5', () => {
  expect(isDewdropShot(shot({ radius: 4.9 }))).toBe(true);
  expect(isDewdropShot(shot({ radius: 5 }))).toBe(false);
});

test('beams, whips, turrets, mines and rockets are never bubble shots', () => {
  for (const kind of ['beam', 'healBeam', 'whip', 'turret', 'mine', 'seekerMine'] as const)
    expect(isDewdropShot(shot({ kind }))).toBe(false);
  expect(isDewdropShot(shot({ kind: 'rocket', symbol: 2176 }))).toBe(false);
});

test('an art pose without exactly one placement is not round', () => {
  const pose = (n: number) =>
    ({ placements: new Array(n).fill({}) }) as unknown as Projectile['artPose'];
  expect(isDewdropShot(shot({ artPose: pose(0) }))).toBe(false);
  expect(isDewdropShot(shot({ artPose: pose(2) }))).toBe(false);
});

test('the side picks the colour: enemy shots are the enemy pink, all others the player', () => {
  expect(shotSide({ enemy: true })).toBe('enemy');
  expect(shotSide({ enemy: false })).toBe('player');
  expect(bubbleColor(shotSide({ enemy: true }), 1)).not.toBe(
    bubbleColor(shotSide({ enemy: false }), 1),
  );
});

test('the body radius follows the art scale and is cached per symbol and scale', () => {
  const small = shotRadius(shot()),
    big = shotRadius(shot({ artScale: 2.5 }));
  expect(small).toBeGreaterThan(0);
  expect(big).toBeCloseTo(small * 2.5, 5);
  expect(shotRadius(shot({ x: 100, y: 40, angle: 33 }))).toBeCloseTo(small, 1);
});

test('the trail lies behind the shot, shrinking and fading', () => {
  const r = 3,
    trail = shotTrail(10, 20, 0, r);
  expect(trail).toHaveLength(SHOT_TRAIL.length);
  // Heading 0 is +x: the trail is at smaller x, on the shot's y.
  expect(trail.map((d) => d.x)).toEqual(SHOT_TRAIL.map((t) => 10 - t.distance * r));
  for (const d of trail) expect(d.y).toBeCloseTo(20, 9);
  for (let i = 1; i < trail.length; i++) {
    expect(trail[i].x).toBeLessThan(trail[i - 1].x);
    expect(trail[i].r).toBeLessThan(trail[i - 1].r);
    expect(trail[i].alpha).toBeLessThan(trail[i - 1].alpha);
  }
  expect(trail[0].r).toBeLessThan(r);
  // Heading 90 is +y: the trail is above, at smaller y.
  expect(shotTrail(0, 0, 90, 1)[0].y).toBeCloseTo(-SHOT_TRAIL[0].distance, 9);
});

test('pickup radii are the classic 8, 4 and 2', () => {
  expect(pickupRadius(1820)).toBe(8);
  expect(pickupRadius(1817)).toBe(4);
  expect(pickupRadius(1234)).toBe(2);
});
