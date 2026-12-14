/**
 * The numbers and curves of the new look's hit sequence (art-direction step 8, decisions 144, 145,
 * 149, 156, 157, 159-161). Pure: no Pixi, no DOM, so a test can run all of it. Port of the mock's
 * `HIT.framesV2` (design/style-lab/lib/scene.js) and the film kit's `impact` and `pop`.
 *
 * One hit lasts HIT_MS; `a` is the age normalised to it. The four fixture ages map to the four mock
 * frames: 0 contact, 0.25 squash, 0.5 blow-off, 0.75 pop ring. Render only.
 */

/** One whole hit, in render milliseconds. */
export const HIT_MS = 480;

/** Contact flash and the part's shrink end here (normalised age). */
export const FLASH_END = 0.75;
/** Blow-off bubbles appear, and the bubbles that pop do so, at these ages. */
export const BLOW_START = 0.35;
export const BLOW_MID = 0.5;
export const POP_START = 0.6;
export const POP_END = 0.75;
/** A pop ring lives this long (ms). */
export const POP_MS = 0.25 * HIT_MS;
/** Mock target radius the blow-off numbers are written for. */
export const MOCK_RADIUS = 62;

export const smoothstep = (x: number): number => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------
// Squash (timeline item 2)
// ---------------------------------------------------------------------------------------------

/** Squash of the struck part: along the hit axis, across it, and the shift along the hit direction (in part radii). */
export interface Squash {
  sx: number;
  sy: number;
  off: number;
}
export const newSquash = (): Squash => ({ sx: 1, sy: 1, off: 0 });

/** Keyframes: age, along-axis scale, across scale, offset along the hit direction (in part radii). */
export const SQUASH_KEYS = [
  [0, 0.88, 1.08, -0.05],
  [0.25, 0.5, 1.28, 0.3],
  [0.5, 1.18, 0.9, 0.14],
  [0.75, 1, 1, 0],
] as const;

/** Writes the squash at age `a` into `out` (smoothstep between keys; identity from 0.75 on). */
export function squashAt(a: number, out: Squash): Squash {
  const keys = SQUASH_KEYS,
    last = keys[keys.length - 1]!;
  if (a >= last[0]) {
    out.sx = out.sy = 1;
    out.off = 0;
    return out;
  }
  if (a <= keys[0][0]) {
    out.sx = keys[0][1];
    out.sy = keys[0][2];
    out.off = keys[0][3];
    return out;
  }
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i]!;
    if (a > k1[0]) continue;
    const k0 = keys[i - 1]!,
      t = smoothstep((a - k0[0]) / (k1[0] - k0[0]));
    out.sx = lerp(k0[1], k1[1], t);
    out.sy = lerp(k0[2], k1[2], t);
    out.off = lerp(k0[3], k1[3], t);
    return out;
  }
  return out;
}

/** Shrink on degrade: 0 at the hit, 1 at 0.75 (smoothstep); the part's drawn scale eases by this. */
export const shrinkEase = (a: number): number => smoothstep(a / FLASH_END);

/** Normalised age of a hit that began at `t0`. */
export const hitAge = (now: number, t0: number): number => (now - t0) / HIT_MS;

// ---------------------------------------------------------------------------------------------
// Round-8 colour rule (decision 145)
// ---------------------------------------------------------------------------------------------

/** The pale aqua of the light-water flash and ring. */
export const PALE_AQUA = 0xeefbff;
/** The film's hue hint (one hue stands for the mock's conic ring): dark / light water. */
export const HINT_DARK = 0x8fdcf0;
export const HINT_LIGHT = 0xc58ae8;

/** The share of film colour that stays over the pale light: 1 in the dark, 0.22 in full light. */
export const hintShare = (wL: number): number => 1 - 0.78 * wL;
/** Alpha of the white / pale-aqua stroke for a strength `a` (mock: a * 0.85 * wL). */
export const paleAlpha = (a: number, wL: number): number => Math.min(1, a * 0.85 * wL);
/** Alpha of the film-colour hint for a strength `a` (mock: a * iK). */
export const hintAlpha = (a: number, wL: number): number => a * hintShare(wL);
/** The film hint colour at a light. */
export const hintColor = (wL: number): number => (wL >= 0.5 ? HINT_LIGHT : HINT_DARK);

/** The strokes of the toned-down collapse ring at `progress` 0..1 (timeline item 5). */
export interface RingStroke {
  paleAlpha: number;
  hintAlpha: number;
  width: number;
}
export const newRingStroke = (): RingStroke => ({ paleAlpha: 0, hintAlpha: 0, width: 1 });
/** The collapse ring in the new look: a pale stroke over a film-colour hint, same width as classic. */
export function collapseRingStroke(progress: number, wL: number, out: RingStroke): RingStroke {
  const fade = 1 - progress;
  out.paleAlpha = paleAlpha(0.95 * fade, wL);
  out.hintAlpha = 0.95 * fade * hintShare(wL);
  out.width = Math.max(1, 35 * fade);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Contact flash (item 1)
// ---------------------------------------------------------------------------------------------

/** Radius of the flash at age `a`: R * (0.55 + 0.6 k), k = a / 0.75. */
export const flashRadius = (R: number, a: number): number =>
  R * (0.55 + 0.6 * Math.min(1, Math.max(0, a / FLASH_END)));
/** Alpha of the flash at age `a`: (1 - k)^1.1; gone from 0.75 on. */
export const flashAlpha = (a: number): number => {
  const k = a / FLASH_END;
  return k >= 1 ? 0 : Math.pow(1 - Math.max(0, k), 1.1);
};
/** Flash radius base: the struck part's radius, else 4 times the record's size. */
export const flashBase = (partRadius: number, recordSize: number): number =>
  partRadius > 0 ? partRadius : recordSize * 4;
/** Additive in the dark, normal in light water (the mock's switch at half light). */
export const flashBlend = (wL: number): 'add' | 'normal' => (wL < 0.5 ? 'add' : 'normal');

// ---------------------------------------------------------------------------------------------
// Blow-off bubbles (item 3) and pops (item 4)
// ---------------------------------------------------------------------------------------------

export const BLOW_COUNT = 7;
/** Mock `spec`: angle (hit heading 0 = the fan points back along -x), distance at 0.5, at 0.75, radius. */
export const BLOW_ANGLE = [-2.55, -2.05, -1.62, 2.6, 2.15, 1.7, -2.95] as const;
export const BLOW_D3 = [56, 66, 54, 50, 64, 56, 40] as const;
export const BLOW_D4 = [84, 105, 100, 78, 100, 96, 55] as const;
export const BLOW_R = [14, 8, 11, 6, 13, 8, 5] as const;
/** A blown-off bubble is drawn this much bigger than the mock's scale and flies this much further, with a floor radius (px). */
export const BLOW_GROW = 2.6;
export const BLOW_REACH = 1.5;
export const BLOW_MIN_R = 4;
/** The bubbles (indices) that pop at 0.6..0.75. */
export const POPPED = [1, 3, 6] as const;
export const isPopped = (i: number): boolean => i === 1 || i === 3 || i === 6;

/** Distance from the hit point at age `a`, in units of `unit` = R / 62: piecewise linear through the mock's frames. */
export function blowDistance(a: number, d3: number, d4: number, unit: number): number {
  if (a <= BLOW_START) return 0;
  if (a <= BLOW_MID) return d3 * unit * ((a - BLOW_START) / (BLOW_MID - BLOW_START));
  if (a <= POP_END) return unit * lerp(d3, d4, (a - BLOW_MID) / (POP_END - BLOW_MID));
  return unit * d4 * (1 + 0.1 * Math.min(1, (a - POP_END) / (1 - POP_END)));
}
/** Alpha: 0 at 0.35, 1 at 0.5, 0.7 by 0.75, 0 at 1. */
export function blowAlpha(a: number): number {
  if (a <= BLOW_START) return 0;
  if (a <= BLOW_MID) return (a - BLOW_START) / (BLOW_MID - BLOW_START);
  if (a <= POP_END) return lerp(1, 0.7, (a - BLOW_MID) / (POP_END - BLOW_MID));
  return a >= 1 ? 0 : lerp(0.7, 0, (a - POP_END) / (1 - POP_END));
}
/** Size multiplier: 0.8 at 0.35 growing to 1 at 0.5, 0.9 by 0.75 and after. */
export function blowSize(a: number): number {
  if (a <= BLOW_START) return 0.8;
  if (a <= BLOW_MID) return lerp(0.8, 1, (a - BLOW_START) / (BLOW_MID - BLOW_START));
  if (a <= POP_END) return lerp(1, 0.9, (a - BLOW_MID) / (POP_END - BLOW_MID));
  return 0.9;
}

/** Fine droplets of one blow-off: count, radius range in px, spread (rad) and distance range (mock px). */
export const DROP_COUNT = 16;
export const DROP_R_MIN = 1.3;
export const DROP_R_MAX = 3.5;
export const DROP_SPREAD = 3.6;
export const DROP_D0 = 12;
export const DROP_D1 = 80;
/** Droplets live this long (ms). */
export const DROP_MS = 0.6 * HIT_MS;
export const POP_DOTS = 14;

/** Pop ring radius: max(r, 11) * (1.1 + 1.8 k) over its own life, k 0..1. */
export const popRadius = (r: number, k: number): number => Math.max(r, 11) * (1.1 + 1.8 * k);
/** Pop ring alpha and the dots' distance at k. */
export const popAlpha = (k: number): number => 0.95 * (1 - k);
export const popDotDistance = (R: number, k: number, n: number): number =>
  R * (1.15 + k * 0.9 + 0.12 * (n % 3));
/** Colour of a pop dot: pale on odd dots in light water, else the hint hue; its alpha. */
export const popDotAlpha = (k: number, n: number, wL: number): number => {
  const fade = 1 - k;
  return hintShare(wL) < 1 && n % 2 ? 0.9 * fade : 0.95 * fade * (hintShare(wL) < 1 ? 0.55 : 1);
};

/** An `h` degrees, `s`/`l` percent colour as a Pixi number (the mock's `hc` without alpha). */
export function hslColor(h: number, s: number, l: number): number {
  const S = s / 100,
    L = l / 100,
    k = (n: number) => (n + h / 30) % 12,
    a = S * Math.min(L, 1 - L),
    f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}
/** Droplet / dot hues (mock `pHues`) for dark and light water. */
export const P_HUES_DARK = [195, 250, 44, 300] as const;
export const P_HUES_LIGHT = [190, 322, 44, 262] as const;
export const particleColor = (i: number, wL: number): number => {
  const hues = wL >= 0.5 ? P_HUES_LIGHT : P_HUES_DARK;
  return hslColor(hues[i % hues.length]!, 74, wL >= 0.5 ? 56 : 66);
};
