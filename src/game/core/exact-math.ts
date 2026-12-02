/*
 * Exact math for the rules: sin, cos, atan, atan2 and hypot that give the same bits in every
 * JavaScript engine. The engines' own Math.sin, cos, atan2, hypot and pow differ in the last bits
 * (Bun and V8 measured on 2026-12-02), so the rules never call them; a guard test enforces that.
 *
 * sin, cos, atan and atan2 are a TypeScript port of fdlibm (as kept in musl). They use only
 * + - * /, comparisons and bit access, which every engine computes exactly (IEEE 754 doubles).
 * Results stay within 1 ulp of the correctly rounded value for sin, cos and atan, and within
 * 2 ulp for atan2.
 *
 * Argument range: sin and cos are accurate for |x| below 2^20 * pi/2 (about 1.6e6 radians), by
 * fdlibm's Cody-Waite reduction. Beyond that they first reduce with `x % (2 * pi as a double)`,
 * which is exact and deterministic but loses accuracy (the result is a valid answer for a slightly
 * different angle). The game uses angles within a few thousand radians at most. NaN and the
 * infinities give NaN, like Math.sin and Math.cos.
 *
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 */

// Bit access with an explicit byte order, so the word order never depends on the platform.
const view = new DataView(new ArrayBuffer(8));
const high = (x: number) => {
  view.setFloat64(0, x, true);
  return view.getUint32(4, true);
};
const low = (x: number) => {
  view.setFloat64(0, x, true);
  return view.getUint32(0, true);
};
const exponent = (x: number) => (high(x) >>> 20) & 0x7ff;

const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10;
function kernelSin(x: number, y: number, tail: boolean): number {
  const z = x * x,
    w = z * z,
    r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6),
    v = z * x;
  if (!tail) return x + v * (S1 + z * r);
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11;
function kernelCos(x: number, y: number): number {
  const z = x * x,
    w = z * z,
    r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6)),
    hz = 0.5 * z,
    ww = 1.0 - hz;
  return ww + (1.0 - ww - hz + (z * r - x * y));
}

const TO_INT = 6755399441055744, // 1.5 / EPSILON
  INV_PIO2 = 6.36619772367581382433e-1,
  PIO4 = 0.785398163397448279,
  PIO2_1 = 1.57079632673412561417,
  PIO2_1T = 6.07710050650619224932e-11,
  PIO2_2 = 6.0771005063039659766e-11,
  PIO2_2T = 2.02226624879595063154e-21,
  PIO2_3 = 2.0222662487111664558e-21,
  PIO2_3T = 8.47842766036889956997e-32,
  TWO_PI = 6.283185307179586;

// The reduced argument of the last reduce() call, as y0 + y1 = x - n * pi/2.
let y0 = 0,
  y1 = 0;
// Returns the quadrant n and sets y0, y1.
function reduce(argument: number, ix: number): number {
  let x = argument;
  if (ix >= 0x413921fb) x = x % TWO_PI;
  let fn = x * INV_PIO2 + TO_INT - TO_INT;
  let n = fn | 0;
  let r = x - fn * PIO2_1;
  let w = fn * PIO2_1T;
  if (r - w < -PIO4) {
    n--;
    fn--;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  } else if (r - w > PIO4) {
    n++;
    fn++;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  }
  y0 = r - w;
  let ey = exponent(y0);
  const ex = exponent(x);
  if (ex - ey > 16) {
    let t = r;
    w = fn * PIO2_2;
    r = t - w;
    w = fn * PIO2_2T - (t - r - w);
    y0 = r - w;
    ey = exponent(y0);
    if (ex - ey > 31) {
      t = r;
      w = fn * PIO2_3;
      r = t - w;
      w = fn * PIO2_3T - (t - r - w);
      y0 = r - w;
    }
  }
  y1 = r - y0 - w;
  return n;
}

export function sin(x: number): number {
  const ix = high(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e500000) return x;
    return kernelSin(x, 0, false);
  }
  if (ix >= 0x7ff00000) return x - x;
  switch (reduce(x, ix) & 3) {
    case 0:
      return kernelSin(y0, y1, true);
    case 1:
      return kernelCos(y0, y1);
    case 2:
      return -kernelSin(y0, y1, true);
    default:
      return -kernelCos(y0, y1);
  }
}

export function cos(x: number): number {
  const ix = high(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e46a09e) return 1.0;
    return kernelCos(x, 0);
  }
  if (ix >= 0x7ff00000) return x - x;
  switch (reduce(x, ix) & 3) {
    case 0:
      return kernelCos(y0, y1);
    case 1:
      return -kernelSin(y0, y1, true);
    case 2:
      return -kernelCos(y0, y1);
    default:
      return kernelSin(y0, y1, true);
  }
}

const ATAN_HI = [
  4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1,
  1.570796326794896558,
];
const ATAN_LO = [
  2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
  6.12323399573676603587e-17,
];
const AT0 = 3.33333333333329318027e-1,
  AT1 = -1.99999999998764832476e-1,
  AT2 = 1.42857142725034663711e-1,
  AT3 = -1.1111110405462355788e-1,
  AT4 = 9.09088713343650656196e-2,
  AT5 = -7.69187620504482999495e-2,
  AT6 = 6.66107313738753120669e-2,
  AT7 = -5.83357013379057348645e-2,
  AT8 = 4.97687799461593236017e-2,
  AT9 = -3.6531572744216915527e-2,
  AT10 = 1.62858201153657823623e-2;

export function atan(argument: number): number {
  let x = argument;
  const hx = high(x);
  const negative = hx >>> 31 === 1;
  const ix = hx & 0x7fffffff;
  let id: number;
  if (ix >= 0x44100000) {
    if (x !== x) return x;
    const z = ATAN_HI[3] + 7.52316384526264005099991383822e-37;
    return negative ? -z : z;
  }
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e400000) return x;
    id = -1;
  } else {
    x = negative ? -x : x;
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) {
        id = 0;
        x = (2.0 * x - 1.0) / (2.0 + x);
      } else {
        id = 1;
        x = (x - 1.0) / (x + 1.0);
      }
    } else if (ix < 0x40038000) {
      id = 2;
      x = (x - 1.5) / (1.0 + 1.5 * x);
    } else {
      id = 3;
      x = -1.0 / x;
    }
  }
  const z = x * x,
    w = z * z,
    s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10))))),
    s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATAN_HI[id] - (x * (s1 + s2) - ATAN_LO[id] - x);
  return negative ? -r : r;
}

const PI = 3.141592653589793116,
  PI_LO = 1.2246467991473531772e-16;
export function atan2(y: number, x: number): number {
  if (x !== x || y !== y) return x + y;
  let ix = high(x) | 0;
  const lx = low(x);
  let iy = high(y) | 0;
  const ly = low(y);
  if (((ix - 0x3ff00000) | lx) === 0) return atan(y);
  const m = ((iy >>> 31) & 1) | ((ix >>> 30) & 2);
  ix &= 0x7fffffff;
  iy &= 0x7fffffff;
  if ((iy | ly) === 0) {
    switch (m) {
      case 0:
      case 1:
        return y;
      case 2:
        return PI;
      default:
        return -PI;
    }
  }
  if ((ix | lx) === 0) return m & 1 ? -PI / 2 : PI / 2;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) {
      switch (m) {
        case 0:
          return PI / 4;
        case 1:
          return -PI / 4;
        case 2:
          return (3 * PI) / 4;
        default:
          return (-3 * PI) / 4;
      }
    }
    switch (m) {
      case 0:
        return 0.0;
      case 1:
        return -0.0;
      case 2:
        return PI;
      default:
        return -PI;
    }
  }
  if (ix + (64 << 20) < iy || iy === 0x7ff00000) return m & 1 ? -PI / 2 : PI / 2;
  let z: number;
  if (m & 2 && iy + (64 << 20) < ix) z = 0;
  else {
    const q = y / x;
    z = atan(q < 0 ? -q : q);
  }
  switch (m) {
    case 0:
      return z;
    case 1:
      return -z;
    case 2:
      return PI - (z - PI_LO);
    default:
      return z - PI_LO - PI;
  }
}

// Math.hypot with two arguments, as the plain formula. It overflows to Infinity above about 1e154
// and underflows below about 1e-154, which the game's coordinates never reach.
export const hypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);
