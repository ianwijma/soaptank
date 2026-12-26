import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import { bakeRing } from '../src/game/render/fx/bake';
import {
  FxSystem,
  type ParticleSpec,
  type RingSpec,
  type SpriteSpec,
} from '../src/game/render/fx/fx-system';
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

const sprite = (over: Partial<SpriteSpec> = {}): SpriteSpec => ({
  texture: Texture.WHITE,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX0: 1,
  scaleX1: 2,
  scaleY0: 1,
  scaleY1: 2,
  alpha0: 1,
  alpha1: 0,
  life: 1000,
  blend: 'add',
  tint: 0xffffff,
  ...over,
});

test('a spawn with a field lands in that field layer, not the root', () => {
  const fx = new FxSystem();
  fx.placeField('0,0', 10, 20, 2);
  fx.spawnParticle({ ...particle(5), field: '0,0' }, 0);
  fx.spawnRing({ ...ring(), field: '0,0' }, 0);
  fx.spawnSprite(sprite({ field: '0,0' }), 0);
  fx.spawnParticle(particle(7), 0);
  expect(fx.fieldCount).toBe(1);
  const layer = fx.container.children.find((c) => c.children.length > 0 && c.x === 10)!;
  expect(layer.children.length).toBe(3);
  // the root particle stays in the root
  expect(fx.container.children.filter((c) => c.x === 7).length).toBe(1);
});

test('placeField moves the layer, and with it everything in it', () => {
  const fx = new FxSystem();
  fx.placeField('1,0', 0, 0, 1);
  fx.spawnSprite(sprite({ field: '1,0', x: 3 }), 0);
  fx.placeField('1,0', 100, 50, 0.5);
  const layer = fx.container.children[0];
  expect([layer.x, layer.y, layer.scale.x]).toEqual([100, 50, 0.5]);
  expect(layer.children[0].x).toBe(3);
  expect(layer.children[0].getGlobalPosition().x).toBeCloseTo(101.5);
});

test('a field that is not placed again is pruned and its nodes return to the pool', () => {
  const fx = new FxSystem();
  fx.placeField('0,0', 0, 0, 1);
  fx.spawnSprite(sprite({ field: '0,0' }), 0);
  fx.spawnParticle({ ...particle(), field: '0,0' }, 0);
  fx.update(10); // placed this frame: kept
  expect(fx.fieldCount).toBe(1);
  fx.update(20); // not placed since: gone
  expect(fx.fieldCount).toBe(0);
  expect(fx.liveSprites).toBe(0);
  expect(fx.liveParticles).toBe(0);
  // the nodes are pooled in the root, hidden, and are reused
  expect(fx.container.children.length).toBe(2);
  expect(fx.container.children.every((c) => !c.visible)).toBe(true);
  fx.spawnSprite(sprite(), 30);
  fx.spawnParticle(particle(), 30);
  expect(fx.container.children.length).toBe(2);
});

test('sprite effects count against the ring or the particle budget and keep the caps', () => {
  const fx = new FxSystem({ particles: 5, rings: 3 });
  for (let i = 0; i < 10; i++) fx.spawnSprite(sprite(), i);
  for (let i = 0; i < 10; i++) fx.spawnSprite(sprite({ pool: 'particles' }), i);
  expect(fx.liveSprites).toBe(3 + 5);
  // rings and ring-pool sprites share one budget
  fx.spawnRing(ring(), 20);
  // rings and ring-pool sprites together never pass the ring budget of 3
  expect(fx.liveRingEffects).toBeLessThanOrEqual(3);
  expect(fx.liveRings).toBe(1);
  fx.spawnSprite(sprite(), 21);
  fx.spawnSprite(sprite(), 22);
  expect(fx.liveRings).toBe(1);
  expect(fx.liveSprites).toBe(5 + 2);
});

test('a keyed sprite is refreshed in place, not stacked', () => {
  const fx = new FxSystem();
  for (let i = 0; i < 30; i++) fx.spawnSprite(sprite({ key: 4, x: i }), i * 16);
  expect(fx.liveSprites).toBe(1);
  expect(fx.container.children[0].x).toBe(29);
});

test('ring budget is shared by rings and ring sprites in any order', () => {
  const fx = new FxSystem({ particles: 5, rings: 3 });
  for (let i = 0; i < 20; i++) {
    if (i % 2) fx.spawnRing(ring(), i);
    else fx.spawnSprite(sprite(), i);
    expect(fx.liveRingEffects).toBeLessThanOrEqual(3);
  }
  expect(fx.liveRingEffects).toBe(3);
});

test('a glow refreshed every frame is never evicted from a full budget', () => {
  const fx = new FxSystem({ particles: 5, rings: 3 });
  fx.spawnSprite(sprite({ key: 1, x: 99 }), 0);
  for (let i = 1; i < 60; i++) {
    fx.spawnSprite(sprite({ key: 1, x: 99 }), i * 16);
    fx.spawnSprite(sprite({ x: i }), i * 16);
    expect(fx.container.children.some((c) => c.visible && c.x === 99)).toBe(true);
  }
  expect(fx.liveRingEffects).toBe(3);
});

test('sprite alpha can ease out to exactly 0 at the end of its life', () => {
  const fx = new FxSystem();
  fx.spawnSprite(sprite({ alpha0: 1, alpha1: 0, life: 100, easeAlpha: true }), 0);
  const node = fx.container.children[0];
  fx.update(50);
  expect(node.alpha).toBeCloseTo(0.25);
  fx.update(99);
  expect(node.alpha).toBeLessThan(0.001);
});

test('reduced motion: no particles, rings and sprites only fade', () => {
  const fx = new FxSystem();
  fx.spawnParticle(particle(), 0);
  fx.spawnSprite(sprite({ pool: 'particles' }), 0);
  fx.setReducedMotion(true);
  expect(fx.liveParticles + fx.liveSprites).toBe(0);
  fx.spawnParticle(particle(), 1);
  fx.spawnSprite(sprite({ pool: 'particles' }), 1);
  expect(fx.liveParticles + fx.liveSprites).toBe(0);
  fx.spawnSprite(sprite(), 2);
  const node = fx.container.children.find((c) => c.visible)!;
  const first = node.scale.x;
  fx.update(502);
  expect(node.scale.x).toBe(first);
  expect(node.alpha).toBeCloseTo(0.5);
});

/** Runs `run` with a document whose canvases record what is drawn (bun has no canvas). */
function withRecordingCanvas<T>(run: () => T): T {
  const had = 'document' in globalThis,
    before = (globalThis as { document?: unknown }).document;
  Object.assign(globalThis, {
    document: {
      createElement: () => {
        const canvas = { width: 0, height: 0, extent: 0 } as {
          width: number;
          height: number;
          extent: number;
          getContext: () => unknown;
        };
        const g = {
          lineWidth: 1,
          createRadialGradient: () => ({ addColorStop: () => undefined }),
          reach(x: number, y: number) {
            const c = canvas.width / 2;
            canvas.extent = Math.max(
              canvas.extent,
              Math.hypot(x - c, y - c) + (g.lineWidth as number) / 2,
            );
          },
          moveTo: (x: number, y: number) => g.reach(x, y),
          lineTo: (x: number, y: number) => g.reach(x, y),
          arc: (x: number, y: number, r: number) =>
            (canvas.extent = Math.max(
              canvas.extent,
              Math.hypot(x - canvas.width / 2, y - canvas.width / 2) + r + g.lineWidth / 2,
            )),
        };
        canvas.getContext = () =>
          new Proxy(g, {
            get: (target, key) =>
              (target as Record<string | symbol, unknown>)[key] ?? (() => undefined),
            set: (target, key, value) => {
              (target as Record<string | symbol, unknown>)[key] = value;
              return true;
            },
          });
        return canvas;
      },
    },
  });
  try {
    return run();
  } finally {
    if (had) Object.assign(globalThis, { document: before });
    else delete (globalThis as { document?: unknown }).document;
  }
}

test('the ring shape fits inside its texture with a margin', () => {
  withRecordingCanvas(() => {
    const canvas = bakeRing() as unknown as { width: number; extent: number };
    expect(canvas.extent).toBeGreaterThan(40);
    expect(canvas.extent).toBeLessThanOrEqual(canvas.width / 2 - 4);
  });
});

test('a clock that goes backwards expires pooled effects instead of keeping them forever', () => {
  const fx = new FxSystem();
  fx.spawnParticle(particle(0, 100), 1000);
  fx.spawnRing(ring(100), 1000);
  fx.spawnSprite(sprite({ life: 100 }), 1000);
  fx.update(1050);
  expect(fx.liveParticles + fx.liveRings + fx.liveSprites).toBe(3);
  fx.update(10);
  expect(fx.liveParticles + fx.liveRings + fx.liveSprites).toBe(0);
});
