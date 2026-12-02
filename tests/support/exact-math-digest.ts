import { atan, atan2, cos, hypot, sin } from '../../src/game/core/exact-math';

// Seeded samples and a hash of result bits, shared by the pinned-results test and by the
// cross-engine check (the same file is bundled to plain JS and run under Node/V8).
// Everything here uses only exact operations (Math.imul, + - * /, power-of-two scaling).

export const SAMPLES = 100_000;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Uniform in [-range, range).
const symmetric = (next: () => number, range: number) => (next() * 2 - 1) * range;

export const gameAngles = (count = SAMPLES) => {
  const next = mulberry32(0x5eed0001);
  return Array.from({ length: count }, () => symmetric(next, 4 * Math.PI)); // +-720 degrees
};
export const wideAngles = (count = SAMPLES) => {
  const next = mulberry32(0x5eed0002);
  return Array.from({ length: count }, () => symmetric(next, 1e4));
};
// Seeded angles spread over the exponents 2^20 to 2^1023, both signs: all of them take the
// large-argument reduction. The power of two is built from its exponent bits.
export const HUGE_SAMPLES = 20_000;
const scale = new DataView(new ArrayBuffer(8));
export const hugeAngles = (count = HUGE_SAMPLES) => {
  const next = mulberry32(0x5eed0005);
  return Array.from({ length: count }, () => {
    const exponent = 20 + Math.floor(next() * 1004);
    scale.setUint32(0, 0, true);
    scale.setUint32(4, (exponent + 1023) << 20, true);
    const sign = next() < 0.5 ? -1 : 1;
    return sign * (1 + next()) * scale.getFloat64(0, true);
  });
};
export const coordinatePairs = (count = SAMPLES): [number, number][] => {
  const next = mulberry32(0x5eed0003);
  return Array.from({ length: count }, () => [symmetric(next, 1200), symmetric(next, 1200)]);
};
export const slopes = (count = SAMPLES) => {
  const next = mulberry32(0x5eed0004);
  return Array.from({ length: count }, () => symmetric(next, 50));
};

const view = new DataView(new ArrayBuffer(8));

// Two FNV-1a lanes over the little-endian words of every float64 result.
export function digest(values: Iterable<number>): string {
  let h1 = 0x811c9dc5,
    h2 = 0x01000193;
  for (const value of values) {
    view.setFloat64(0, value, true);
    for (const word of [view.getUint32(0, true), view.getUint32(4, true)]) {
      h1 = Math.imul(h1 ^ word, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ word, 0x85ebca6b) >>> 0;
      h2 = (h2 ^ (h2 >>> 13)) >>> 0;
    }
  }
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

export function digests(): Record<string, string> {
  const game = gameAngles(),
    wide = wideAngles(),
    huge = hugeAngles(),
    pairs = coordinatePairs(),
    ratios = slopes();
  return {
    sinGame: digest(game.map(sin)),
    sinWide: digest(wide.map(sin)),
    cosGame: digest(game.map(cos)),
    cosWide: digest(wide.map(cos)),
    sinHuge: digest(huge.map(sin)),
    cosHuge: digest(huge.map(cos)),
    atan: digest(ratios.map(atan)),
    atan2: digest(pairs.map(([y, x]) => atan2(y, x))),
    hypot: digest(pairs.map(([x, y]) => hypot(x, y))),
  };
}
