import { expect, test } from 'bun:test';
import { PINATA } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import {
  FILM_FLOATS,
  TINT_ENEMY,
  TINT_PINATA,
  TINT_PLAYER,
  buildNeighbours,
  newNeighbourCache,
  packTank,
  tintOf,
} from '../src/game/render/photoreal/film-data';
import { FILM_FRAGMENT } from '../src/game/render/photoreal/film-shader-source';
import { PopSystem, STRETCH_MS } from '../src/game/render/photoreal/pop';
import { POP_FRAGMENT } from '../src/game/render/photoreal/pop-shader-source';
import {
  PINATA_GLOW_HIGH,
  PINATA_GLOW_LOW,
  PINATA_GLOW_STEADY,
  PINATA_PULSE_FRAMES,
  pinataGlowAlpha,
  withPinataGlow,
  type PinataGlow,
} from '../src/game/render/photoreal/pinata-glow';
import {
  FILM_STRIDE,
  type FilmMatrix,
  type FilmTank,
  type TankFilmHook,
} from '../src/game/render/tank-film-hook';

const M: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** Two body bubbles side by side: x, y, r, part, type, angle, alpha. */
const circles = () => Float64Array.from([0, 0, 10, 0, 1001, 0, 1, 12, 0, 10, 1, 1001, 0, 1]);

test('the tint follows the tank: the piñata is green, enemies pink, the rest blue (decisions 240, 242)', () => {
  expect(new Set([TINT_PLAYER, TINT_ENEMY, TINT_PINATA]).size).toBe(3);
  expect(tintOf({ side: 'player' })).toBe(TINT_PLAYER);
  expect(tintOf({ side: 'ally' })).toBe(TINT_PLAYER);
  expect(tintOf({ side: 'enemy' })).toBe(TINT_ENEMY);
  expect(tintOf({ side: 'enemy', pinata: true })).toBe(TINT_PINATA);
  // The real piñata the world spawns carries the flag the film reads.
  const bonus = createTank(1, PINATA, 'enemy', 0, 0, undefined, undefined, undefined, false, true);
  expect(tintOf(bonus)).toBe(TINT_PINATA);
  expect(tintOf(createTank(2, PINATA, 'enemy', 0, 0))).toBe(TINT_ENEMY);
});

test('the film data carries the piñata tint in the first texel of each of its bubbles', () => {
  const c = circles(),
    cache = newNeighbourCache();
  buildNeighbours(cache, c, 2);
  const out = new Float32Array(2 * FILM_FLOATS);
  expect(packTank(out, 0, cache, 9, tintOf({ side: 'enemy', pinata: true }), M, c, 2)).toBe(2);
  expect(out[3]).toBe(TINT_PINATA);
  expect(out[FILM_FLOATS + 3]).toBe(TINT_PINATA);
});

test('the shaders turn tint 2 green and keep tints 0 and 1 as they were', () => {
  for (const source of [FILM_FRAGMENT, POP_FRAGMENT]) expect(source).toContain('step(1.5');
  // Blue and pink are still in there.
  expect(FILM_FRAGMENT).toContain('vec3(0.50, 0.74, 1.00)');
  expect(FILM_FRAGMENT).toContain('vec3(1.00, 0.46, 0.74)');
  expect(POP_FRAGMENT).toContain('vec3(0.55, 0.78, 1.0)');
  expect(POP_FRAGMENT).toContain('vec3(1.0, 0.55, 0.80)');
  // The green body glow and green rim live in the film shader.
  expect(FILM_FRAGMENT).toContain('vec3(0.45, 1.00, 0.28)');
  expect(FILM_FRAGMENT).toContain('* pk');
  expect(POP_FRAGMENT).toContain('vec3(0.50, 1.0, 0.30)');
});

test('a popping piñata throws green droplets: the pop carries tint 2; an enemy keeps pink', () => {
  const pops = (pinata: boolean) => {
    const sys = new PopSystem(),
      t: FilmTank = { uid: 5, side: 'enemy', ...(pinata && { pinata: true }) },
      all = Float64Array.from([0, 0, 20, 0, 1001, 0, 1, 10, 0, 20, 1, 1001, 0, 1]),
      fewer = Float64Array.from([0, 0, 20, 0, 1001, 0, 1]);
    for (const now of [0, 16, 32]) {
      sys.beginFrame(now);
      sys.apply(t, M, all, 2, now, 'full');
    }
    sys.beginFrame(48);
    sys.apply(t, M, fewer, 1, 48, 'full');
    expect(sys.popsStarted).toBe(1);
    expect(STRETCH_MS).toBeGreaterThan(0);
    return new Set(sys.fx.tint);
  };
  expect(pops(true).has(TINT_PINATA)).toBe(true);
  expect(pops(false).has(TINT_PINATA)).toBe(false);
  expect(pops(false).has(TINT_ENEMY)).toBe(true);
});

test('the glow pulses with the frame counter and holds still when steady', () => {
  // The pulse starts at its low, peaks half a period later and repeats.
  expect(pinataGlowAlpha(0, false)).toBeCloseTo(PINATA_GLOW_LOW, 6);
  expect(pinataGlowAlpha(PINATA_PULSE_FRAMES / 2, false)).toBeCloseTo(PINATA_GLOW_HIGH, 6);
  expect(pinataGlowAlpha(PINATA_PULSE_FRAMES, false)).toBeCloseTo(PINATA_GLOW_LOW, 6);
  for (let frame = 0; frame < 3 * PINATA_PULSE_FRAMES; frame += 7) {
    const a = pinataGlowAlpha(frame, false);
    expect(a).toBeGreaterThanOrEqual(PINATA_GLOW_LOW - 1e-9);
    expect(a).toBeLessThanOrEqual(PINATA_GLOW_HIGH + 1e-9);
    // Reduced motion and Efficiency Mode: the same glow at every frame.
    expect(pinataGlowAlpha(frame, true)).toBe(PINATA_GLOW_STEADY);
  }
  expect(PINATA_GLOW_STEADY).toBeGreaterThan(PINATA_GLOW_LOW);
  expect(PINATA_GLOW_STEADY).toBeLessThan(PINATA_GLOW_HIGH);
});

test('the glow hook gives only a piñata a halo, and passes every call on', () => {
  const log: string[] = [];
  const inner: TankFilmHook = {
    active: true,
    beginFrame: () => log.push('inner begin'),
    drawTank: (tank) => log.push(`inner draw ${tank.uid}`),
    endFrame: () => log.push('inner end'),
    noteHit: (tank) => log.push(`inner hit ${tank.uid}`),
  };
  const glow = {
    begin: () => log.push('glow begin'),
    add: (_m: FilmMatrix, _c: Float64Array, count: number) => log.push(`glow add ${count}`),
    end: () => log.push('glow end'),
  } as unknown as PinataGlow;
  const hook = withPinataGlow(inner, glow);
  expect(hook.active).toBe(true);
  expect(hook.impulse).toBeUndefined();
  hook.beginFrame();
  hook.drawTank({ uid: 1, side: 'enemy', pinata: true }, M, circles(), 2);
  hook.drawTank({ uid: 2, side: 'enemy' }, M, circles(), 2);
  hook.drawTank({ uid: 3, side: 'player' }, M, circles(), 2);
  hook.noteHit!({ uid: 1, side: 'enemy', pinata: true }, 0, 0, 0);
  hook.endFrame();
  expect(log).toEqual([
    'glow begin',
    'inner begin',
    'glow add 2',
    'inner draw 1',
    'inner draw 2',
    'inner draw 3',
    'inner hit 1',
    'glow end',
    'inner end',
  ]);
  expect(FILM_STRIDE).toBe(7);
});
