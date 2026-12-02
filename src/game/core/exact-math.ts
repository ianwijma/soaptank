/*
 * Exact math for the rules: sin, cos, atan, atan2 and hypot that give the same bits in every
 * JavaScript engine. The engines' own Math.sin, cos, atan2, hypot and pow differ in the last bits
 * (Bun and V8 measured on 2026-12-02), so the rules never call them; a guard test enforces that.
 *
 * sin, cos, atan and atan2 are a TypeScript port of fdlibm as kept in musl (src/math/__sin.c,
 * __cos.c, __rem_pio2.c, __rem_pio2_large.c, atan.c and atan2.c). They use only + - * /,
 * Math.floor and Math.abs, comparisons and bit access, which every engine computes exactly (IEEE
 * 754 doubles). hypot also uses Math.sqrt, which is exact too. Results stay within 1 ulp of the correctly rounded value
 * for sin, cos and atan, and within 2 ulp for atan2.
 *
 * Argument range: sin and cos work for every finite double. Up to about 2^20 * pi/2 (1.6e6
 * radians) the Cody-Waite reduction of __rem_pio2 is used; larger arguments use the full
 * __rem_pio2_large reduction with 2/pi to 1584 bits. NaN and the infinities give NaN, like
 * Math.sin and Math.cos.
 *
 * The notices below are kept as upstream gives them. The first covers __sin.c (k_sin),
 * __cos.c (k_cos), __rem_pio2.c (e_rem_pio2), __rem_pio2_large.c (k_rem_pio2) and atan2.c
 * (e_atan2); the second covers atan.c (s_atan).
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 *
 * __rem_pio2.c adds this line to the first notice:
 *
 * Optimized by Bruce D. Evans.
 *
 * The second notice, for atan.c:
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunPro, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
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
  PIO2_3T = 8.47842766036889956997e-32;

// Exact powers of two, from the exponent bits.
const TWO_24 = 16777216, // 0x1p24
  TWO_M24 = 5.9604644775390625e-8; // 0x1p-24
const powerOfTwo = (n: number) => {
  view.setUint32(0, 0, true);
  view.setUint32(4, (n + 1023) << 20, true); // normal range only: -1022 <= n <= 1023
  return view.getFloat64(0, true);
};
// fdlibm's scalbn, as multiplications by exact powers of two (musl's structure).
function scalbn(value: number, exponentShift: number): number {
  let y = value,
    n = exponentShift;
  if (n > 1023) {
    y *= powerOfTwo(1023);
    n -= 1023;
    if (n > 1023) {
      y *= powerOfTwo(1023);
      n -= 1023;
      if (n > 1023) n = 1023;
    }
  } else if (n < -1022) {
    // 2^-1022 * 2^53 keeps the intermediate product exact and normal.
    y *= powerOfTwo(-1022) * powerOfTwo(53);
    n += 1022 - 53;
    if (n < -1022) {
      y *= powerOfTwo(-1022) * powerOfTwo(53);
      n += 1022 - 53;
      if (n < -1022) n = -1022;
    }
  }
  return y * powerOfTwo(n);
}

// 2/pi in 24-bit chunks (musl's ipio2, double part): 66 terms, enough for every finite double.
// prettier-ignore
const IPIO2 = Int32Array.of(
  0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1, 0xf534dd, 0xc0db62,
  0x95993c, 0x439041, 0xfe5163, 0xabdebb, 0xc561b7, 0x246e3a,
  0x424dd2, 0xe00649, 0x2eea09, 0xd1921c, 0xfe1deb, 0x1cb129,
  0xa73ee8, 0x8235f5, 0x2ebb44, 0x84e99c, 0x7026b4, 0x5f7e41,
  0x3991d6, 0x398353, 0x39f49c, 0x845f8b, 0xbdf928, 0x3b1ff8,
  0x97ffde, 0x05980f, 0xef2f11, 0x8b5a0a, 0x6d1f6d, 0x367ecf,
  0x27cb09, 0xb74f46, 0x3f669e, 0x5fea2d, 0x7527ba, 0xc7ebe5,
  0xf17b3d, 0x0739f7, 0x8a5292, 0xea6bfb, 0x5fb11f, 0x8d5d08,
  0x560330, 0x46fc7b, 0x6babf0, 0xcfbc20, 0x9af436, 0x1da9e3,
  0x91615e, 0xe61b08, 0x659985, 0x5f14a0, 0x68408d, 0xffd880,
  0x4d7327, 0x310606, 0x1556ca, 0x73a8c9, 0x60e27b, 0xc08c6b,
);

// pi/2 in 24-bit chunks (musl's PIo2).
const PIO2 = [
  1.57079625129699707031, 7.54978941586159635335e-8, 5.39030252995776476554e-15,
  3.28200341580791294123e-22, 1.27065575308067607349e-29, 1.22933308981111328932e-36,
  2.73370053816464559624e-44, 2.16741683877804819444e-51,
];

const iq = new Int32Array(20),
  f = new Float64Array(20),
  fq = new Float64Array(20),
  q = new Float64Array(20);

// The reduced argument of the last reduction, as y0 + y1 = x - n * pi/2.
let y0 = 0,
  y1 = 0;

// __rem_pio2_large for double precision (prec = 1): x holds nx 24-bit pieces of the argument
// scaled by 2^e0. Returns n mod 8 and sets y0, y1.
function reduceLarge(x: Float64Array, e0: number, nx: number): number {
  const jk = 4,
    jp = jk,
    jx = nx - 1;
  let jv = ((e0 - 3) / 24) | 0;
  if (jv < 0) jv = 0;
  let q0 = e0 - 24 * (jv + 1);
  let j = jv - jx;
  const m = jx + jk;
  for (let i = 0; i <= m; i++, j++) f[i] = j < 0 ? 0.0 : IPIO2[j];
  for (let i = 0; i <= jk; i++) {
    let sum = 0.0;
    for (j = 0; j <= jx; j++) sum += x[j] * f[jx + i - j];
    q[i] = sum;
  }
  let jz = jk,
    z: number,
    fw: number,
    n: number,
    ih: number;
  for (;;) {
    // Distill q into iq, reversing.
    z = q[jz];
    for (let i = 0, jj = jz; jj > 0; i++, jj--) {
      fw = (TWO_M24 * z) | 0;
      iq[i] = (z - TWO_24 * fw) | 0;
      z = q[jj - 1] + fw;
    }
    z = scalbn(z, q0); // the actual value of z
    z -= 8.0 * Math.floor(z * 0.125); // trim off the integer part >= 8
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {
      const i = iq[jz - 1] >> (24 - q0);
      n += i;
      iq[jz - 1] -= i << (24 - q0);
      ih = iq[jz - 1] >> (23 - q0);
    } else if (q0 === 0) ih = iq[jz - 1] >> 23;
    else if (z >= 0.5) ih = 2;
    if (ih > 0) {
      // q > 0.5: compute 1 - q
      n += 1;
      let carry = 0;
      for (let i = 0; i < jz; i++) {
        j = iq[i];
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            iq[i] = 0x1000000 - j;
          }
        } else iq[i] = 0xffffff - j;
      }
      if (q0 > 0) {
        if (q0 === 1) iq[jz - 1] &= 0x7fffff;
        else if (q0 === 2) iq[jz - 1] &= 0x3fffff;
      }
      if (ih === 2) {
        z = 1.0 - z;
        if (carry !== 0) z -= scalbn(1.0, q0);
      }
    }
    // Check whether recomputation with more terms is needed.
    if (z === 0.0) {
      j = 0;
      for (let i = jz - 1; i >= jk; i--) j |= iq[i];
      if (j === 0) {
        let k = 1;
        while (iq[jk - k] === 0) k++; // k = the number of terms needed
        for (let i = jz + 1; i <= jz + k; i++) {
          f[jx + i] = IPIO2[jv + i];
          let sum = 0.0;
          for (j = 0; j <= jx; j++) sum += x[j] * f[jx + i - j];
          q[i] = sum;
        }
        jz += k;
        continue;
      }
    }
    break;
  }
  // Chop off zero terms.
  if (z === 0.0) {
    jz -= 1;
    q0 -= 24;
    while (iq[jz] === 0) {
      jz--;
      q0 -= 24;
    }
  } else {
    // Break z into 24-bit pieces if necessary.
    z = scalbn(z, -q0);
    if (z >= TWO_24) {
      fw = (TWO_M24 * z) | 0;
      iq[jz] = (z - TWO_24 * fw) | 0;
      jz += 1;
      q0 += 24;
      iq[jz] = fw;
    } else iq[jz] = z | 0;
  }
  // Convert the integer chunks to floating point.
  fw = scalbn(1.0, q0);
  for (let i = jz; i >= 0; i--) {
    q[i] = fw * iq[i];
    fw *= TWO_M24;
  }
  // Compute PIo2[0..jp] * q[jz..0].
  for (let i = jz; i >= 0; i--) {
    fw = 0.0;
    for (let k = 0; k <= jp && k <= jz - i; k++) fw += PIO2[k] * q[i + k];
    fq[jz - i] = fw;
  }
  // Compress fq into y.
  fw = 0.0;
  for (let i = jz; i >= 0; i--) fw += fq[i];
  y0 = ih === 0 ? fw : -fw;
  fw = fq[0] - fw;
  for (let i = 1; i <= jz; i++) fw += fq[i];
  y1 = ih === 0 ? fw : -fw;
  return n & 7;
}

const tx = new Float64Array(3);

// __rem_pio2: returns the quadrant n (negative for negative x) and sets y0, y1. The caller handles
// |x| ~<= pi/4. hi is the high word of x.
function reduce(x: number, hi: number): number {
  const ix = hi & 0x7fffffff;
  const negative = hi >>> 31 === 1;
  if (ix <= 0x400f6a7a) {
    // |x| ~<= 5pi/4
    if ((ix & 0xfffff) !== 0x921fb) {
      // not near pi/2 or pi, where cancellation needs the medium case
      if (ix <= 0x4002d97c) {
        // |x| ~<= 3pi/4
        if (!negative) {
          const z = x - PIO2_1;
          y0 = z - PIO2_1T;
          y1 = z - y0 - PIO2_1T;
          return 1;
        }
        const z = x + PIO2_1;
        y0 = z + PIO2_1T;
        y1 = z - y0 + PIO2_1T;
        return -1;
      }
      if (!negative) {
        const z = x - 2 * PIO2_1;
        y0 = z - 2 * PIO2_1T;
        y1 = z - y0 - 2 * PIO2_1T;
        return 2;
      }
      const z = x + 2 * PIO2_1;
      y0 = z + 2 * PIO2_1T;
      y1 = z - y0 + 2 * PIO2_1T;
      return -2;
    }
  } else if (ix <= 0x401c463b) {
    // |x| ~<= 9pi/4
    if (ix <= 0x4015fdbc) {
      // |x| ~<= 7pi/4
      if (ix !== 0x4012d97c) {
        // not near 3pi/2
        if (!negative) {
          const z = x - 3 * PIO2_1;
          y0 = z - 3 * PIO2_1T;
          y1 = z - y0 - 3 * PIO2_1T;
          return 3;
        }
        const z = x + 3 * PIO2_1;
        y0 = z + 3 * PIO2_1T;
        y1 = z - y0 + 3 * PIO2_1T;
        return -3;
      }
    } else if (ix !== 0x401921fb) {
      // not near 2pi
      if (!negative) {
        const z = x - 4 * PIO2_1;
        y0 = z - 4 * PIO2_1T;
        y1 = z - y0 - 4 * PIO2_1T;
        return 4;
      }
      const z = x + 4 * PIO2_1;
      y0 = z + 4 * PIO2_1T;
      y1 = z - y0 + 4 * PIO2_1T;
      return -4;
    }
  }
  if (ix < 0x413921fb) {
    // |x| ~< 2^20 * (pi/2): medium size
    let fn = x * INV_PIO2 + TO_INT - TO_INT; // rint(x / (pi/2))
    let n = fn | 0;
    let r = x - fn * PIO2_1;
    let w = fn * PIO2_1T; // first round, good to 85 bits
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
    const ex = ix >>> 20;
    if (ex - ey > 16) {
      // second round, good to 118 bits
      let t = r;
      w = fn * PIO2_2;
      r = t - w;
      w = fn * PIO2_2T - (t - r - w);
      y0 = r - w;
      ey = exponent(y0);
      if (ex - ey > 49) {
        // third round, good to 151 bits, covers all cases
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
  // All other (large) finite arguments. Infinity and NaN never get here.
  // tx[0..2] = |x| scaled to 2^23 <= |x| < 2^24, split into 24-bit pieces.
  view.setFloat64(0, x, true);
  view.setUint32(4, (hi & 0x000fffff) | ((0x3ff + 23) << 20), true);
  let z = view.getFloat64(0, true);
  let i = 0;
  for (; i < 2; i++) {
    tx[i] = z | 0;
    z = (z - tx[i]) * TWO_24;
  }
  tx[i] = z;
  while (tx[i] === 0.0) i--; // skip zero terms; the first term is non-zero
  const n = reduceLarge(tx, (ix >>> 20) - (0x3ff + 23), i + 1);
  if (negative) {
    y0 = -y0;
    y1 = -y1;
    return -n;
  }
  return n;
}

export function sin(x: number): number {
  const hi = high(x),
    ix = hi & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e500000) return x;
    return kernelSin(x, 0, false);
  }
  if (ix >= 0x7ff00000) return x - x;
  switch (reduce(x, hi) & 3) {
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
  const hi = high(x),
    ix = hi & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e46a09e) return 1.0;
    return kernelCos(x, 0);
  }
  if (ix >= 0x7ff00000) return x - x;
  switch (reduce(x, hi) & 3) {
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
    // fabs(y/x): the sign of a quotient that underflowed to -0 is dropped, as fdlibm does, and the
    // quadrant cases below put the sign back.
    z = atan(Math.abs(y / x));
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
