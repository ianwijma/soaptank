import { expect, test } from 'bun:test';
import { atan, atan2, cos, hypot, sin } from '../src/game/core/exact-math';
import {
  coordinatePairs,
  digests,
  gameAngles,
  SAMPLES,
  slopes,
  wideAngles,
} from './support/exact-math-digest';

// Cross-engine identity: these digests are hashes of the result bits over 100,000 seeded inputs per
// function. The same values must come out in Bun, Node/V8, Safari and on a server. If one differs,
// the port or an engine broke bit-identity; do not update a digest without checking another engine
// (bundle tests/support/exact-math-digest.ts with `bun build --target=node` and run it with node).
const pinned = {
  sinGame: '27f22fc877e865f4',
  sinWide: 'ceb2081b47bfa9fb',
  cosGame: '6b6684b434e07a71',
  cosWide: 'ffbc526fd891ba24',
  atan: '363813a5a60d0e7f',
  atan2: '8aecb525510f6962',
  hypot: 'cff1938a7d62a877',
};

test('results over seeded game-like inputs match the pinned digests', () => {
  expect(SAMPLES).toBeGreaterThanOrEqual(100_000);
  expect(digests()).toEqual(pinned);
});

test('known values are exact', () => {
  expect(sin(0)).toBe(0);
  expect(cos(0)).toBe(1);
  expect(sin(Math.PI / 2)).toBe(1);
  expect(cos(Math.PI)).toBe(-1);
  expect(sin(Math.PI)).toBe(1.2246467991473532e-16);
  expect(cos(Math.PI / 2)).toBe(6.123233995736766e-17);
  expect(sin(1)).toBe(0.8414709848078965);
  expect(cos(1)).toBe(0.5403023058681398);
  expect(atan(1)).toBe(Math.PI / 4);
  expect(atan2(1, 1)).toBe(Math.PI / 4);
  expect(atan2(1, 0)).toBe(Math.PI / 2);
  expect(atan2(0, -1)).toBe(Math.PI);
  expect(atan2(-1, -1)).toBe((-3 * Math.PI) / 4);
  expect(hypot(3, 4)).toBe(5);
  expect(hypot(-5, 12)).toBe(13);
  expect(hypot(0, 0)).toBe(0);
});

test('special values behave like Math', () => {
  // Object.is tells NaN apart from numbers and -0 from 0.
  for (const x of [NaN, Infinity, -Infinity, 0, -0, Number.MIN_VALUE, 1e-300, -1e-300]) {
    expect([x, Object.is(sin(x), Math.sin(x))]).toEqual([x, true]);
    expect([x, Object.is(cos(x), Math.cos(x))]).toEqual([x, true]);
    expect([x, Object.is(atan(x), Math.atan(x))]).toEqual([x, true]);
  }
  expect(Object.is(sin(-0), -0)).toBe(true);
  expect(Object.is(atan(-0), -0)).toBe(true);
  expect(atan(Infinity)).toBe(Math.PI / 2);
  expect(atan(-Infinity)).toBe(-Math.PI / 2);
  // Huge arguments reduce deterministically (accuracy is only promised below about 1.6e6 rad).
  for (const x of [Number.MAX_VALUE, -Number.MAX_VALUE, 1e300, 1e22]) {
    expect(Math.abs(sin(x))).toBeLessThanOrEqual(1);
    expect(Math.abs(cos(x))).toBeLessThanOrEqual(1);
    expect(sin(x)).toBe(sin(x));
  }
  const values = [NaN, Infinity, -Infinity, 0, -0, 1, -1];
  for (const y of values)
    for (const x of values)
      expect([y, x, Object.is(atan2(y, x), Math.atan2(y, x))]).toEqual([y, x, true]);
  // hypot is sqrt(x*x + y*y): equal to Math.hypot for finite coordinates in range, NaN with NaN.
  expect(Number.isNaN(hypot(NaN, 1))).toBe(true);
  expect(hypot(Infinity, 1)).toBe(Infinity);
  expect(hypot(-0, -0)).toBe(0);
});

// Distance in units in the last place between our result and the native one, as a tolerance
// check only: the native functions are never required to be bit-identical.
const bits = new DataView(new ArrayBuffer(8));
function ulpError(ours: number, native: number): number {
  if (ours === native) return 0;
  bits.setFloat64(0, native);
  const exponent = (bits.getUint32(0) >>> 20) & 0x7ff;
  const ulp = 2 ** (Math.max(exponent, 1) - 1075);
  return Math.abs(ours - native) / ulp;
}
function maxError(inputs: number[], ours: (x: number) => number, native: (x: number) => number) {
  let worst = 0;
  for (const x of inputs) worst = Math.max(worst, ulpError(ours(x), native(x)));
  return worst;
}

test('sin and cos stay within 1 ulp of the native functions', () => {
  for (const angles of [gameAngles(), wideAngles()]) {
    expect(maxError(angles, sin, Math.sin)).toBeLessThanOrEqual(1);
    expect(maxError(angles, cos, Math.cos)).toBeLessThanOrEqual(1);
  }
});

test('atan stays within 1 ulp and atan2 within 2 ulp of the native functions', () => {
  expect(maxError(slopes(), atan, Math.atan)).toBeLessThanOrEqual(1);
  let worst = 0;
  for (const [y, x] of coordinatePairs())
    worst = Math.max(worst, ulpError(atan2(y, x), Math.atan2(y, x)));
  expect(worst).toBeLessThanOrEqual(2);
});

test('hypot stays within 1 ulp of the native function for game coordinates', () => {
  let worst = 0;
  for (const [x, y] of coordinatePairs())
    worst = Math.max(worst, ulpError(hypot(x, y), Math.hypot(x, y)));
  expect(worst).toBeLessThanOrEqual(1);
});
