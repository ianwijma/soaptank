import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import type { FxRecord } from '../src/game/core/types';
import { DEWDROP_SIZE_CLASSES, type DewdropFrames } from '../src/game/render/dewdrop-atlas';
import { FxSystem } from '../src/game/render/fx/fx-system';
import { HitBurst, type HitFxEnv } from '../src/game/render/fx/hit-burst';
import {
  BLOW_COUNT,
  HIT_MS,
  PALE_AQUA,
  blowAlpha,
  blowDistance,
  blowSize,
  collapseRingStroke,
  flashAlpha,
  flashBase,
  flashBlend,
  flashRadius,
  hintAlpha,
  hintColor,
  hintShare,
  hitAge,
  isPopped,
  newRingStroke,
  newSquash,
  paleAlpha,
  popRadius,
  shrinkEase,
  squashAt,
} from '../src/game/render/fx/hit-sequence';

test('squash keyframes at the four fixture ages', () => {
  const s = newSquash();
  squashAt(0, s);
  expect([s.sx, s.sy, s.off]).toEqual([0.88, 1.08, -0.05]);
  squashAt(0.25, s);
  expect(s.sx).toBeCloseTo(0.5);
  expect(s.sy).toBeCloseTo(1.28);
  expect(s.off).toBeCloseTo(0.3);
  squashAt(0.5, s);
  expect(s.sx).toBeCloseTo(1.18);
  expect(s.sy).toBeCloseTo(0.9);
  expect(s.off).toBeCloseTo(0.14);
  squashAt(0.75, s);
  expect([s.sx, s.sy, s.off]).toEqual([1, 1, 0]);
  squashAt(0.9, s);
  expect([s.sx, s.sy, s.off]).toEqual([1, 1, 0]);
  // between keys it stays between them
  squashAt(0.125, s);
  expect(s.sx).toBeLessThan(0.88);
  expect(s.sx).toBeGreaterThan(0.5);
});

test('shrink eases from 0 to 1 over the first 0.75', () => {
  expect(shrinkEase(0)).toBe(0);
  expect(shrinkEase(0.375)).toBeCloseTo(0.5);
  expect(shrinkEase(0.75)).toBe(1);
  expect(shrinkEase(1)).toBe(1);
  expect(hitAge(HIT_MS / 2, 0)).toBe(0.5);
});

test('flash radius, alpha and base', () => {
  expect(flashRadius(20, 0)).toBeCloseTo(11);
  expect(flashRadius(20, 0.75)).toBeCloseTo(23);
  expect(flashAlpha(0)).toBe(1);
  expect(flashAlpha(0.375)).toBeCloseTo(Math.pow(0.5, 1.1));
  expect(flashAlpha(0.75)).toBe(0);
  expect(flashBase(18, 3)).toBe(18);
  expect(flashBase(0, 3)).toBe(12);
});

test('round-8 colour rule at light 0, 0.5 and 1', () => {
  expect(hintShare(0)).toBe(1);
  expect(hintShare(0.5)).toBeCloseTo(0.61);
  expect(hintShare(1)).toBeCloseTo(0.22);
  expect(paleAlpha(1, 0)).toBe(0);
  expect(paleAlpha(1, 0.5)).toBeCloseTo(0.425);
  expect(paleAlpha(1, 1)).toBeCloseTo(0.85);
  expect(paleAlpha(10, 1)).toBe(1);
  expect(hintAlpha(0.5, 1)).toBeCloseTo(0.11);
  expect(flashBlend(0)).toBe('add');
  expect(flashBlend(0.49)).toBe('add');
  expect(flashBlend(0.5)).toBe('normal');
  expect(hintColor(0)).not.toBe(hintColor(1));
});

test('collapse ring strokes: classic-like in the dark, pale over a hint in light water', () => {
  const out = newRingStroke();
  collapseRingStroke(0, 0, out);
  expect(out.paleAlpha).toBe(0);
  expect(out.hintAlpha).toBeCloseTo(0.95);
  expect(out.width).toBe(35);
  collapseRingStroke(0.5, 1, out);
  expect(out.paleAlpha).toBeCloseTo(0.95 * 0.5 * 0.85);
  expect(out.hintAlpha).toBeCloseTo(0.95 * 0.5 * 0.22);
  expect(out.width).toBeCloseTo(17.5);
  collapseRingStroke(1, 1, out);
  expect(out.width).toBe(1);
  expect(out.paleAlpha).toBe(0);
});

test('blow-off curves follow the mock frames', () => {
  const unit = 1;
  expect(blowDistance(0.35, 56, 84, unit)).toBe(0);
  expect(blowDistance(0.5, 56, 84, unit)).toBeCloseTo(56);
  expect(blowDistance(0.75, 56, 84, unit)).toBeCloseTo(84);
  expect(blowDistance(0.5, 56, 84, 2)).toBeCloseTo(112);
  expect(blowAlpha(0.3)).toBe(0);
  expect(blowAlpha(0.5)).toBe(1);
  expect(blowAlpha(0.75)).toBeCloseTo(0.7);
  expect(blowAlpha(1)).toBe(0);
  expect(blowSize(0.5)).toBe(1);
  expect(blowSize(0.75)).toBeCloseTo(0.9);
  expect(popRadius(5, 0)).toBeCloseTo(12.1);
  expect(popRadius(20, 1)).toBeCloseTo(58);
  expect([0, 1, 2, 3, 4, 5, 6].filter(isPopped)).toEqual([1, 3, 6]);
});

// --- HitBurst / ingest ---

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
  center: (_id, out) => {
    out.x = 0;
    out.y = 0;
    return true;
  },
});
const rec = (kind: FxRecord['kind'], over: Partial<FxRecord> = {}): FxRecord => ({
  kind,
  x: 10,
  y: 5,
  field: '0,0',
  tankId: 1,
  part: 'p1',
  angle: 0.5,
  size: 20,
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
/** The effect nodes of every field layer. */
const nodes = (fx: FxSystem) => fx.container.children.flatMap((layer) => layer.children);
const burst = (fx: FxSystem) => new HitBurst(fx, () => Texture.WHITE);

test('a hit spawns the contact flash, in the ring pool, nothing else', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('hit')], 0, env(0));
    // dark: core, bloom, hint ring (no pale ring)
    expect(fx.liveSprites).toBe(3);
    expect(fx.liveRingEffects).toBe(3);
    const fx2 = new FxSystem();
    burst(fx2).ingest([rec('hit')], 0, env(1));
    expect(fx2.liveSprites).toBe(4);
  });
});

test('a degrade blows off seven bubbles (popped ones end early) plus rings and droplets', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('degrade', { angle: 0 })], 0, env(0));
    // 7 bubbles: 4 unpopped x 3 segments + 3 popped x 2 segments = 18; pop rings: 3 x (1 ring) in dark;
    // 3 x 14 dots; 16 droplets
    expect(fx.liveRingEffects).toBe(3);
    expect(fx.liveParticles + fx.liveSprites - fx.liveRingEffects).toBe(18 + 3 * 14 + 16);
    expect(BLOW_COUNT).toBe(7);
  });
});

test('delayed sprites wait hidden, then show', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('remove', { angle: 0 })], 100, env(0));
    const visible = () => nodes(fx).filter((c) => c.visible).length;
    expect(visible()).toBe(0);
    fx.update(100 + 0.35 * HIT_MS + 1);
    expect(visible()).toBeGreaterThan(0);
  });
});

test('a pop record spawns one pop ring at the tank and droplets', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('pop', { part: null, size: 30 })], 0, env(1));
    // light: pale + hint ring
    expect(fx.liveRingEffects).toBe(2);
    expect(fx.liveSprites).toBe(2 + 14 + 16);
  });
});

test('a burst that left the field and a beam record draw nothing here', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('burst', { cause: 'leave' }), rec('beam')], 0, env(0));
    expect(fx.liveSprites).toBe(0);
  });
});

test('ingest is a no-op for the classic look and without an env', () => {
  const fx = new FxSystem();
  fx.ingest([rec('hit'), rec('degrade'), rec('pop')], 'classic', 0, env(0));
  fx.ingest([rec('hit')], 'new', 0);
  fx.ingest([], 'new', 0, env(0));
  expect(fx.liveSprites).toBe(0);
  expect(fx.container.children.length).toBe(0);
});

test('a long run of hits stays inside the budgets', () => {
  withCanvas(() => {
    const fx = new FxSystem(),
      b = burst(fx);
    for (let i = 0; i < 60; i++)
      b.ingest([rec('hit'), rec('degrade', { angle: 0 }), rec('pop')], i * 10, env(i % 2));
    expect(fx.liveParticles + 0).toBeLessThanOrEqual(400);
    expect(fx.liveRingEffects).toBeLessThanOrEqual(24);
  });
});

test('a blow-off with no angle follows the last hit of that part', () => {
  withCanvas(() => {
    const fx = new FxSystem(),
      b = burst(fx);
    b.ingest([rec('hit', { angle: 1 }), rec('degrade', { angle: 0 })], 0, env(0));
    // the same drain with a different last hit gives a different fan
    const fx2 = new FxSystem();
    burst(fx2).ingest([rec('hit', { angle: -2 }), rec('degrade', { angle: 0 })], 0, env(0));
    const xs = (f: FxSystem) => nodes(f).reduce((s, c) => s + c.x + c.y, 0);
    expect(xs(fx)).not.toBe(xs(fx2));
    expect(PALE_AQUA).toBe(0xeefbff);
  });
});

/** The sorted positions of every effect node: equal lists mean the same fan. */
const layout = (f: FxSystem) =>
  nodes(f)
    .map((c) => `${c.x.toFixed(3)},${c.y.toFixed(3)}`)
    .sort();

test('a degrade of another part follows the last hit of the same tank, in this drain', () => {
  withCanvas(() => {
    const viaHit = new FxSystem();
    burst(viaHit).ingest(
      [rec('hit', { part: 'other', angle: 40 }), rec('degrade', { angle: 0 })],
      0,
      env(0),
    );
    // The same blow-off with the heading given on the record itself (degrees), no hit before it.
    const direct = new FxSystem();
    burst(direct).ingest([rec('degrade', { angle: 40 })], 0, env(0));
    for (const s of layout(direct)) expect(layout(viaHit)).toContain(s);
    // Not the fan away from the tank centre, which is what a lost heading falls back to.
    const away = new FxSystem();
    burst(away).ingest([rec('degrade', { angle: 0 })], 0, env(0));
    expect(layout(away).some((s) => !layout(viaHit).includes(s))).toBe(true);
  });
});

test('a hit of an earlier drain is not a heading for a later blow-off', () => {
  withCanvas(() => {
    const fx = new FxSystem(),
      b = burst(fx);
    b.ingest([rec('hit', { part: 'p1', angle: 90 })], 0, env(0));
    const afterHit = layout(fx);
    b.ingest([rec('degrade', { angle: 0 })], 0, env(0));
    // A burst that never saw the hit: the same fan (away from the tank centre).
    const fresh = new FxSystem();
    burst(fresh).ingest([rec('degrade', { angle: 0 })], 0, env(0));
    const added = layout(fx).filter((s) => !afterHit.includes(s));
    expect(added.length).toBeGreaterThan(5);
    for (const s of layout(fresh)) expect(layout(fx)).toContain(s);
  });
});

test('the same tank and part degraded again in one drain blows off once', () => {
  withCanvas(() => {
    const once = new FxSystem();
    burst(once).ingest([rec('degrade', { angle: 0 })], 0, env(0));
    const twice = new FxSystem();
    burst(twice).ingest([rec('degrade', { angle: 0 }), rec('remove', { angle: 0 })], 0, env(0));
    expect(twice.liveSprites).toBe(once.liveSprites);
    // Another part of the tank, or another tank, still blows off.
    const other = new FxSystem();
    burst(other).ingest(
      [rec('degrade', { angle: 0 }), rec('degrade', { part: 'p2', angle: 0 })],
      0,
      env(0),
    );
    expect(other.liveSprites).toBeGreaterThan(once.liveSprites);
    // A later drain blows the same part off again.
    const later = new FxSystem(),
      b = burst(later);
    b.ingest([rec('degrade', { angle: 0 })], 0, env(0));
    b.ingest([rec('degrade', { angle: 0 })], 0, env(0));
    expect(later.liveSprites).toBeGreaterThan(once.liveSprites);
  });
});

test('record headings are degrees: a blow-off at 360 degrees fans like one at 0', () => {
  withCanvas(() => {
    const fx = new FxSystem();
    burst(fx).ingest([rec('degrade', { angle: 360 })], 0, env(0));
    const fx2 = new FxSystem();
    burst(fx2).ingest([rec('hit', { angle: 0 }), rec('degrade', { angle: 0 })], 0, env(0));
    // The second drain also has the contact flash (4 ring-pool sprites at the same spot); leave those out.
    const spots = (f: FxSystem) =>
      nodes(f)
        .filter((c) => c.x !== 0 || c.y !== 0)
        .map((c) => `${c.x.toFixed(3)},${c.y.toFixed(3)}`)
        .sort();
    const a = spots(fx),
      b = spots(fx2);
    expect(a.length).toBeGreaterThan(5);
    for (const s of a) expect(b).toContain(s);
  });
});
