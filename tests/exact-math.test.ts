import { expect, test } from 'bun:test';
import { atan, atan2, cos, hypot, sin } from '../src/game/core/exact-math';
import { direction, rotate } from '../src/game/core/math';
import {
  coordinatePairs,
  digests,
  gameAngles,
  HUGE_SAMPLES,
  hugeAngles,
  SAMPLES,
  slopes,
  wideAngles,
} from './support/exact-math-digest';

// Cross-engine identity: these digests are hashes of the result bits over seeded inputs (100,000
// per function, 20,000 for the huge band). The same values must come out in Bun, Node/V8, Safari
// and on a server. If one differs, the port or an engine broke bit-identity; do not update a digest
// without checking another engine (bundle tests/support/exact-math-digest.ts with
// `bun build --target=node` and run it with node). Verified so far: Bun and Node (V8) only.
const pinned = {
  sinGame: '27f22fc877e865f4',
  sinWide: 'ceb2081b47bfa9fb',
  cosGame: '6b6684b434e07a71',
  cosWide: 'ffbc526fd891ba24',
  sinHuge: '860ba512b8781164',
  cosHuge: 'e7bbfebe0561ab6d',
  atan: '363813a5a60d0e7f',
  atan2: '8aecb525510f6962',
  hypot: 'cff1938a7d62a877',
};

test('results over seeded inputs match the pinned digests', () => {
  expect(SAMPLES).toBeGreaterThanOrEqual(100_000);
  expect(HUGE_SAMPLES).toBeGreaterThanOrEqual(20_000);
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
  expect(cos(1e22)).toBe(0.523214785395139);
  expect(sin(1e22)).toBe(-0.8522008497671888);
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
  // hypot is sqrt(x*x + y*y): NaN with NaN, Infinity with Infinity.
  expect(Number.isNaN(hypot(NaN, 1))).toBe(true);
  expect(hypot(Infinity, 1)).toBe(Infinity);
  expect(hypot(-0, -0)).toBe(0);
});

test('atan2 follows the fdlibm special-case table', () => {
  const values = [NaN, Infinity, -Infinity, 0, -0, 1, -1, 2, -2];
  // Every pair with a NaN, an infinity or a zero is one of the table's special cases.
  const special = (n: number) => !Number.isFinite(n) || n === 0;
  for (const y of values)
    for (const x of values)
      if (special(y) || special(x))
        expect([y, x, Object.is(atan2(y, x), Math.atan2(y, x))]).toEqual([y, x, true]);
  // A tiny quotient keeps the sign of y and the quadrant of x.
  const tiny = Number.MIN_VALUE;
  expect(Object.is(atan2(-tiny, 2), -0)).toBe(true);
  expect(Object.is(atan2(tiny, 2), 0)).toBe(true);
  expect(Object.is(atan2(-tiny, 1), Math.atan2(-tiny, 1))).toBe(true);
  expect(atan2(tiny, -2)).toBe(Math.PI);
  expect(atan2(-tiny, -2)).toBe(-Math.PI);
  expect(Object.is(atan2(-1e-300, 1e300), Math.atan2(-1e-300, 1e300))).toBe(true);
  // A huge quotient is +-pi/2.
  expect(atan2(1e300, 1e-300)).toBe(Math.PI / 2);
  expect(atan2(-1e300, 1e-300)).toBe(-Math.PI / 2);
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

// The reduction switches from the medium path to the large one at |x| ~ 2^20 * pi/2, where the
// high word of the double reaches 0x413921fb.
const fromWords = (hi: number, lo: number) => {
  bits.setUint32(0, hi);
  bits.setUint32(4, lo);
  return bits.getFloat64(0);
};
const steps = (start: number, count: number) => {
  bits.setFloat64(0, start);
  const first = bits.getBigUint64(0);
  return Array.from({ length: count * 2 + 1 }, (_, i) => {
    bits.setBigUint64(0, first + BigInt(i - count));
    return bits.getFloat64(0);
  });
};

test('sin and cos are accurate on both sides of the medium/large switch', () => {
  const edge = fromWords(0x413921fb, 0);
  expect(edge).toBeGreaterThan(1.6e6);
  expect(edge).toBeLessThan(1.7e6);
  const around = [
    ...steps(edge, 500),
    ...steps(-edge, 500),
    ...steps(fromWords(0x413921fa, 0xffffffff), 50),
    ...steps(edge * 1.0000001, 50),
    ...steps(edge * 0.9999999, 50),
    1647099.3,
    1647099.4,
    1.6e6,
    1.7e6,
  ];
  expect(maxError(around, sin, Math.sin)).toBeLessThanOrEqual(1);
  expect(maxError(around, cos, Math.cos)).toBeLessThanOrEqual(1);
  // The reduction itself is continuous across the switch.
  expect(Math.abs(sin(edge) - sin(fromWords(0x413921fa, 0xffffffff)))).toBeLessThan(1e-9);
});

test('sin and cos are accurate for huge arguments', () => {
  const named = [
    1e22,
    (1e24 * Math.PI) / 180,
    1e24 * (Math.PI / 180),
    2 ** 53,
    2 ** 64,
    2 ** 100,
    1e300,
    Number.MAX_VALUE,
    1e24,
    1e15,
    1e9,
  ];
  const huge = [...named, ...named.map((x) => -x), ...hugeAngles(1000)];
  expect(maxError(huge, sin, Math.sin)).toBeLessThanOrEqual(1);
  expect(maxError(huge, cos, Math.cos)).toBeLessThanOrEqual(1);
  for (const x of huge) {
    expect(Math.abs(sin(x))).toBeLessThanOrEqual(1);
    expect(Math.abs(cos(x))).toBeLessThanOrEqual(1);
  }
  // Odd and even symmetry hold bit for bit.
  for (const x of huge) {
    expect(sin(-x)).toBe(-sin(x));
    expect(cos(-x)).toBe(cos(x));
  }
});

test('a part rotation of 1e24 degrees turns by the true angle', () => {
  // The old fallback reduced 1e24 degrees to cos +0.948694 where the true value is -0.999998.
  const degrees = 1e24;
  const radians = degrees * (Math.PI / 180);
  const expectedX = Math.cos(radians),
    expectedY = Math.sin(radians);
  expect(expectedX).toBeLessThan(-0.99);
  const turned = rotate({ x: 1, y: 0 }, degrees);
  expect(Math.abs(turned.x - expectedX)).toBeLessThan(1e-12);
  expect(Math.abs(turned.y - expectedY)).toBeLessThan(1e-12);
  const pointed = direction(degrees, 2);
  expect(Math.abs(pointed.x - 2 * expectedX)).toBeLessThan(1e-12);
  expect(Math.abs(pointed.y - 2 * expectedY)).toBeLessThan(1e-12);
});

test('atan stays within 1 ulp and atan2 within 2 ulp of the native functions', () => {
  expect(maxError(slopes(), atan, Math.atan)).toBeLessThanOrEqual(1);
  let worst = 0;
  for (const [y, x] of coordinatePairs())
    worst = Math.max(worst, ulpError(atan2(y, x), Math.atan2(y, x)));
  expect(worst).toBeLessThanOrEqual(2);
});

test('hypot is its definition and close to the native function', () => {
  // The native hypot differs between engines (2 ulp apart at some inputs), so the definition is
  // the reference: hypot is sqrt(x * x + y * y), exact by construction.
  let worst = 0;
  for (const [x, y] of coordinatePairs()) {
    const ours = hypot(x, y);
    expect(ours).toBe(Math.sqrt(x * x + y * y));
    worst = Math.max(worst, Math.abs(ours - Math.hypot(x, y)) / Math.hypot(x, y));
  }
  // 4e-16 was too tight: V8's native hypot is 2 ulp from ours at one sample (4.08e-16 relative).
  expect(worst).toBeLessThanOrEqual(5e-16);
});
