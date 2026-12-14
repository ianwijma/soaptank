import { expect, test } from 'bun:test';
import { FxSystem, type ParticleSpec, type RingSpec } from '../src/game/render/fx/fx-system';
import { fxRandom, fxSeed } from '../src/game/render/fx/fx-random';

const particle = (x = 0, life = 1000): ParticleSpec => ({
  x,
  y: 0,
  vx: 0,
  vy: 0,
  life,
  scale0: 1,
  scale1: 0,
  alpha: 1,
  tint: 0xffffff,
});
const ring = (life = 1000): RingSpec => ({
  x: 0,
  y: 0,
  r0: 1,
  r1: 10,
  life,
  width: 2,
  alpha: 1,
  tint: 0xffffff,
});

test('particles stop at the budget and the oldest is recycled', () => {
  const fx = new FxSystem();
  for (let i = 0; i < 500; i++) fx.spawnParticle(particle(i), i);
  expect(fx.liveParticles).toBe(400);
  const xs = fx.container.children.map((c) => c.x).sort((a, b) => a - b);
  expect(xs[0]).toBe(100);
  expect(xs[399]).toBe(499);
  expect(fx.container.children.length).toBe(400);
});

test('rings stop at their budget', () => {
  const fx = new FxSystem();
  for (let i = 0; i < 40; i++) fx.spawnRing(ring(), i);
  expect(fx.liveRings).toBe(24);
});

test('an expired item is freed and its node reused', () => {
  const fx = new FxSystem();
  fx.spawnParticle(particle(0, 100), 0);
  fx.spawnRing(ring(100), 0);
  fx.update(50);
  expect(fx.liveParticles).toBe(1);
  fx.update(100);
  expect(fx.liveParticles).toBe(0);
  expect(fx.liveRings).toBe(0);
  expect(fx.container.children.every((c) => !c.visible)).toBe(true);
  fx.spawnParticle(particle(), 200);
  expect(fx.container.children.length).toBe(2);
  expect(fx.liveParticles).toBe(1);
});

test('a budget of 0 spawns nothing', () => {
  const fx = new FxSystem({ particles: 0, rings: 0 });
  fx.spawnParticle(particle(), 0);
  fx.spawnRing(ring(), 0);
  expect(fx.liveParticles).toBe(0);
  expect(fx.liveRings).toBe(0);
  expect(fx.container.children.length).toBe(0);
});

test('setBudget trims the live items over the new budget, oldest first', () => {
  const fx = new FxSystem();
  for (let i = 0; i < 10; i++) fx.spawnParticle(particle(i), i);
  for (let i = 0; i < 10; i++) fx.spawnRing(ring(), i);
  fx.setBudget({ particles: 4, rings: 2 });
  expect(fx.liveParticles).toBe(4);
  expect(fx.liveRings).toBe(2);
  fx.clear();
  expect(fx.liveParticles).toBe(0);
});

test('the budget holds on every spawn after setBudget, not only once', () => {
  const fx = new FxSystem();
  for (let i = 0; i < 10; i++) fx.spawnParticle(particle(i), i);
  for (let i = 0; i < 10; i++) fx.spawnRing(ring(), i);
  fx.setBudget({ particles: 4, rings: 2 });
  for (let i = 0; i < 6; i++) fx.spawnParticle(particle(i), 20 + i);
  for (let i = 0; i < 6; i++) fx.spawnRing(ring(), 20 + i);
  expect(fx.liveParticles).toBe(4);
  expect(fx.liveRings).toBe(2);
  expect(fx.container.children.filter((c) => c.visible).length).toBe(6);
});

test('fxRandom gives the same sequence for the same seed', () => {
  const a = fxRandom(fxSeed(7, 'p1', 12)),
    b = fxRandom(fxSeed(7, 'p1', 12)),
    c = fxRandom(fxSeed(7, 'p1', 13));
  const first = [a(), a(), a()];
  expect([b(), b(), b()]).toEqual(first);
  expect([c(), c(), c()]).not.toEqual(first);
  for (const v of first) expect(v >= 0 && v < 1).toBe(true);
});
