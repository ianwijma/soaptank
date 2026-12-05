import { expect, test } from 'bun:test';
import { PoseStore } from '../src/game/core/art/pose-store';
import { catalogArt } from '../src/game/core/art/art-library';
import {
  hitPart,
  hitTest,
  tankDisplayWidth,
  tankProtectionRadius,
} from '../src/game/core/art/tank-shapes';
import { STARTER } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';

// The shape library needs no browser and no asset pack: only the numbers in `src/game/data`.

test('the shape library hits the starter tank at the centre of a part and misses beside it', () => {
  const poses = new PoseStore(catalogArt),
    tank = createTank(1, STARTER, 'player', 40, -30),
    body = tank.design.parts[0];
  const at = (x: number, y: number) => [tank.x + x, tank.y + y] as const;
  expect(hitPart(poses, tank, body, ...at(body.x, body.y))).toBe(true);
  expect(hitTest(poses, tank, ...at(body.x, body.y))).toBe(true);
  // 200px from the tank: outside every part and shield.
  expect(hitPart(poses, tank, body, ...at(200, 0))).toBe(false);
  expect(hitTest(poses, tank, ...at(200, 0))).toBe(false);
  expect(hitTest(poses, tank, ...at(0, -200))).toBe(false);
});

test('a removed part and a part the tank no longer displays cannot be hit', () => {
  const poses = new PoseStore(catalogArt),
    tank = createTank(1, STARTER, 'player'),
    body = tank.design.parts[0];
  tank.removedParts.add(body.key);
  expect(hitPart(poses, tank, body, body.x, body.y)).toBe(false);
  tank.removedParts.clear();
  tank.displayChildren = tank.displayChildren.filter((child) => child !== `part:${body.key}`);
  expect(hitPart(poses, tank, body, body.x, body.y)).toBe(false);
});

test('sizes come from the timelines: the starter tank has a width and a shield radius', () => {
  const poses = new PoseStore(catalogArt),
    tank = createTank(1, STARTER, 'player');
  expect(tankDisplayWidth(poses, tank)).toBeGreaterThan(30);
  expect(tankDisplayWidth(poses, tank)).toBeLessThan(120);
  const radius = tankProtectionRadius(poses, tank);
  expect(Number.isFinite(radius)).toBe(true);
  expect(radius).toBeGreaterThan(0);
});
