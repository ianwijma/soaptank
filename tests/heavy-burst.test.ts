import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import type { FxRecord } from '../src/game/core/types';
import { DEWDROP_SIZE_CLASSES, type DewdropFrames } from '../src/game/render/dewdrop-atlas';
import { FX_BUDGET_NORMAL, FxSystem } from '../src/game/render/fx/fx-system';
import { FIZZLE, HIT_BURST, burstLook } from '../src/game/render/fx/heavy-burst';
import { HitBurst, type HitFxEnv } from '../src/game/render/fx/hit-burst';

const frames = (): DewdropFrames<Texture> => {
  const body: Record<number, Texture> = {},
    film: Record<number, Texture> = {};
  for (let i = 0; i < DEWDROP_SIZE_CLASSES.length; i++) body[i] = film[i] = Texture.WHITE;
  return { bucket: 0, body, film };
};
const env = (light = 0): HitFxEnv => ({
  light,
  frames: () => frames(),
  partRadius: () => 20,
  center: () => false,
});
const rec = (cause: FxRecord['cause'], over: Partial<FxRecord> = {}): FxRecord => ({
  kind: 'burst',
  x: 10,
  y: 5,
  field: '0,0',
  tankId: 1,
  part: null,
  angle: 0,
  size: 6,
  cause,
  ...over,
});
/** bun has no canvas: stand-in that draws nothing. */
const withCanvas = (run: () => void) => {
  const gradient = { addColorStop: () => undefined },
    context = new Proxy(
      { createRadialGradient: () => gradient },
      {
        get: (target, key) =>
          (target as Record<string | symbol, unknown>)[key] ?? (() => undefined),
      },
    );
  const had = 'document' in globalThis,
    before = (globalThis as { document?: unknown }).document;
  Object.assign(globalThis, {
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    run();
  } finally {
    if (had) Object.assign(globalThis, { document: before });
    else delete (globalThis as { document?: unknown }).document;
  }
};
const burst = (fx: FxSystem) => new HitBurst(fx, () => Texture.WHITE);
const live = (fx: FxSystem) => fx.liveParticles + fx.liveSprites;

test('a hit spawns a full burst: more droplets than a fizzle, and a bigger ring', () => {
  withCanvas(() => {
    const hit = new FxSystem(),
      fizzle = new FxSystem();
    burst(hit).ingest([rec('hit')], 0, env(0));
    burst(fizzle).ingest([rec('neutralised')], 0, env(0));
    expect(live(hit)).toBeGreaterThan(live(fizzle));
    expect(live(fizzle)).toBeGreaterThan(0);
    // 16 droplets in the particle pool against 5.
    expect(hit.liveSprites - hit.liveRingEffects).toBe(HIT_BURST.drops);
    expect(fizzle.liveSprites - fizzle.liveRingEffects).toBe(FIZZLE.drops);
  });
});

test('a shot that left the field draws nothing', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('leave')], 0, env(0));
    expect(live(fx)).toBe(0);
    expect(fx.liveRingEffects).toBe(0);
  });
});

test('a record with no cause is a fizzle', () => {
  withCanvas(() => {
    const none = new FxSystem(),
      fizzle = new FxSystem();
    burst(none).ingest([rec(undefined)], 0, env(0));
    burst(fizzle).ingest([rec('neutralised')], 0, env(0));
    expect(live(none)).toBe(live(fizzle));
    expect(burstLook(undefined)).toBe(FIZZLE);
    expect(burstLook('leave')).toBeNull();
  });
});

test('the fizzle is shorter and fainter than the burst', () => {
  expect(FIZZLE.ms).toBeCloseTo(0.6 * HIT_BURST.ms);
  expect(FIZZLE.dropAlpha).toBeLessThan(HIT_BURST.dropAlpha);
  expect(HIT_BURST.ringTo / HIT_BURST.ringFrom).toBeCloseTo(2.2);
});

test('the pool caps hold under a run of bursts, and the effects end', () => {
  withCanvas(() => {
    const fx = new FxSystem(),
      b = burst(fx);
    for (let i = 0; i < 60; i++) {
      b.ingest([rec('hit', { x: i })], i, env(1));
      expect(fx.liveParticles + fx.liveSprites - fx.liveRingEffects).toBeLessThanOrEqual(
        FX_BUDGET_NORMAL.particles,
      );
      expect(fx.liveRingEffects).toBeLessThanOrEqual(FX_BUDGET_NORMAL.rings);
    }
    fx.update(10_000);
    expect(live(fx)).toBe(0);
  });
});

test('reduced motion: no droplets, the ring only fades', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    fx.setReducedMotion(true);
    burst(fx).ingest([rec('hit')], 0, env(0));
    expect(fx.liveSprites - fx.liveRingEffects).toBe(0);
    expect(fx.liveRingEffects).toBeGreaterThan(0);
  });
});
