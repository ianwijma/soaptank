/**
 * Dewdrop palette: the numbers of the round-7 style-lab mock (`worldConfig` in
 * design/style-lab/styles/_world-film.js), ported 1:1 for one light value (1 = lightest,
 * 0 = darkest). Render only: nothing in core, simulation or rules may import this file.
 * Plan: docs/art-direction-plan.md section 4. Decisions 141, 142, 143.
 * Enemies share one colour (decisions 151, 159) and piñata tanks have their own (decision 160).
 * Left out on purpose: beam (step 10), arena, swatches, title numbers.
 */
import { clamp } from '../core/math';
import { PINATA_DEWDROP } from './growth-colors';

/** From this light up the water is light and text switches to dark ink (mock `on`). */
export const UI_LIGHT_SWITCH = 0.55;

/** A colour as a Pixi number plus a separate alpha. */
export type ColorAlpha = { color: number; alpha: number };

export type DewdropPalette = {
  /** Light water: dark ink on the water (mock `light`). */
  uiLight: boolean;
  player: number;
  /** The one enemy bubble colour (decision 159). */
  enemy: number;
  /** The piñata tank's bubble colour (decision 160). */
  pinata: number;
  /** The gold of the weapon bubble's ring (decision 161). */
  weapon: number;
  ink: number;
  /** Film amount (decision 142). */
  shellIri: number;
  lightMix: number;
  /** Lightness offset in percent added to every film stop (mock `lOff`, 0 to -8). */
  lOff: number;
  st: number;
  stDebris: number;
  stFree: number;
  bandsMax: number;
  bandK: number;
  bloomK: number;
  pool: number;
  sweep: number;
  shiftRange: number;
  fill: [number, number, number];
  fillLift: number;
  rimA: number;
  rimInkA: number;
  rimDarken: number;
  rimInkW: number;
  halo: number;
  trailK: number;
  fx: number;
  shellDeep: number;
  shellDark: number;
  tintK: number;
  /** Film hue stops (mock `stops`): position, hue in degrees, lightness in percent, strength. */
  filmStops: { at: number; hue: number; l: number; k: number }[];
  /** Colour of a free bubble (mock `freeColor`). */
  freeColor: number;
  freeFill: [number, number, number];
  pHues: number[];
  /** Null when the light is 0.05 or lower (the mock gives undefined). */
  darkRim: { ink: number; rim: number; shadow: number; halo: number } | null;
  pickupSolid: number;
  projOutline: number;
  /** Share of the background that follows the light (0 at light 0). */
  bgBlend: number;
  bg: {
    stops: { at: number; color: number }[];
    bloom: ColorAlpha;
    ray: number;
    rayA: number;
    caustic: { n: number; alpha: number; hues: number[]; sat: number; l: number } | null;
    bokeh: number[];
    bokehL: number;
    bokehA: number;
    bokehGlint: number;
    speck: number;
    speckA: number;
    /** 0 to 1; 0 when the mock gives false. */
    glints: number;
    vignette: ColorAlpha;
  };
  ui: {
    text: number;
    accent: number;
    /** Level plate; null when the light is 0.05 or lower. */
    lvPlate: ColorAlpha | null;
    plate: number;
  };
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => x * x * (3 - 2 * x);
const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const pack = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

/** Per-channel lerp with Math.round, like the mock's `mix`. */
export function mixColor(a: number, b: number, t: number): number {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return pack(
    Math.round(lerp(ar, br, t)),
    Math.round(lerp(ag, bg, t)),
    Math.round(lerp(ab, bb, t)),
  );
}

/** The mock's `rgbaM`: rgb lerped and rounded, alpha lerped and rounded to 3 decimals. */
function mixColorAlpha(
  a: [number, number, number, number],
  b: [number, number, number, number],
  t: number,
): ColorAlpha {
  return {
    color: pack(
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t)),
    ),
    alpha: Number(lerp(a[3], b[3], t).toFixed(3)),
  };
}

/** Film hue stops at light 0 and light 1: [position, hue, lightness, strength]. */
const DARK_STOPS = [
  [0, 44, 62, 0.7],
  [0.1, 300, 64, 0.55],
  [0.22, 252, 70, 0.5],
  [0.34, 195, 66, 0.65],
  [0.46, 195, 60, 0.08],
  [0.5, 195, 60, 0.06],
] as const;
const LIGHT_STOPS = [
  [0, 48, 60, 1],
  [0.1, 322, 62, 1],
  [0.22, 272, 64, 1],
  [0.34, 200, 60, 1],
  [0.46, 150, 58, 0.6],
  [0.5, 150, 58, 0.5],
] as const;

const rgbOf = (r: number, g: number, b: number) => pack(r, g, b);
const INK_RGB = rgbOf(3, 28, 50);
/** Dark glass of the HUD plates (mock `plate`). */
export const PANEL_RGB = rgbOf(3, 9, 18);

export type BubbleSide = 'player' | 'enemy' | 'pinata' | 'weapon';

/** The Dewdrop palette for one light value; light is clamped to 0..1. */
export function dewdropPalette(light: number): DewdropPalette {
  const t = clamp(light, 0, 1);
  const n = (a: number, b: number) => lerp(a, b, t);
  const cm = (a: number, b: number) => mixColor(a, b, t);
  const on = t >= UI_LIGHT_SWITCH;
  // Bubble colour peaks at half light (u); glow and light-water looks cross-fade with lw.
  const u = Math.min(1, t / 0.5);
  const lw = smooth(clamp((t - 0.2) / 0.6, 0, 1));
  const cu = (a: number, b: number) => lerp(a, b, u);
  return {
    uiLight: on,
    player: cm(0x5fd5ee, 0x0aa0c8),
    enemy: cm(0xf0906c, 0xd85a28),
    pinata: cm(PINATA_DEWDROP.dark, PINATA_DEWDROP.light),
    weapon: cm(0xe8bb5a, 0xc08a0a),
    ink: cm(0x02050b, 0x62bcdc),
    shellIri: 0.65,
    lightMix: t <= 0 ? 0 : lw,
    lOff: -8 * clamp((t - 0.1) / 0.4, 0, 1),
    st: cu(1.05, 1.375) * (1 - 0.48 * lw),
    stDebris: cu(1.0, 1.25) * (1 - 0.48 * lw),
    stFree: cu(0.5, 0.75),
    bandsMax: t > 0.3 ? 3 : 2,
    bandK: cu(0.9, 1.2),
    bloomK: cu(0.7, 1.15) * (1 - 0.4 * lw),
    pool: cu(0.08, 0.15) * (1 - 0.4 * lw),
    sweep: cu(0, 0.17) * (1 - 0.4 * lw),
    shiftRange: cu(36, 88),
    fill: [n(0.08, 0.1), n(0.2, 0.15), n(0.5, 0.32)],
    fillLift: 0.4 * lw,
    rimA: 0.9,
    rimInkA: n(0.5, 0.74),
    rimDarken: 0.4,
    rimInkW: 0.034,
    halo: n(0.07, 0.1),
    trailK: cu(1, 1.1),
    fx: cu(0.85, 1.125),
    shellDeep: cm(0x0b2c3a, 0x0a4a66),
    shellDark: n(1.1, 0.7),
    tintK: n(0.12, 0.2),
    filmStops: DARK_STOPS.map((d, i) => ({
      at: d[0],
      hue: n(d[1], LIGHT_STOPS[i]![1]),
      l: n(d[2], LIGHT_STOPS[i]![2]),
      k: n(d[3], LIGHT_STOPS[i]![3]),
    })),
    freeColor: cm(0x9fc8ec, 0x2a8aa8),
    freeFill: [n(0.02, 0.04), n(0.05, 0.1), n(0.18, 0.28)],
    pHues: on ? [190, 322, 44, 262] : [195, 250, 44, 300],
    darkRim:
      t > 0.05
        ? { ink: INK_RGB, rim: 0.16 * lw, shadow: 0.08 * lw + 0.02 * t, halo: 0.05 * lw }
        : null,
    pickupSolid: t > 0.05 ? t : 0,
    projOutline: t > 0.05 ? t : 0,
    bgBlend: t <= 0 ? 0 : clamp((t - 0.3) / 0.45, 0, 1),
    bg: {
      stops: [
        { at: 0, color: cm(0x0b2036, 0x9fe3f1) },
        { at: 0.45, color: cm(0x060f20, 0x7fd1e8) },
        { at: 1, color: cm(0x02050b, 0x62bcdc) },
      ],
      bloom: mixColorAlpha([90, 150, 230, 0.15], [255, 255, 255, 0.34], t),
      ray: pack(
        Math.round(lerp(120, 255, t)),
        Math.round(lerp(170, 255, t)),
        Math.round(lerp(240, 255, t)),
      ),
      rayA: n(0.03, 0.2),
      caustic:
        t >= 0.05 ? { n: 10, alpha: 0.55 * t * t, hues: [190, 170, 200], sat: 60, l: 90 } : null,
      bokeh: [205, 265, 44, 300],
      bokehL: n(65, 44),
      bokehA: n(0.75, 2.8),
      bokehGlint: n(0.04, 0.28),
      speck: pack(
        Math.round(lerp(170, 20, t)),
        Math.round(lerp(200, 100, t)),
        Math.round(lerp(240, 130, t)),
      ),
      speckA: n(0.9, 0.5),
      glints: t > 0.3 ? clamp((t - 0.3) / 0.5, 0, 1) : 0,
      vignette: mixColorAlpha([0, 2, 6, 0.7], [10, 80, 110, 0.18], t),
    },
    ui: {
      text: on ? 0x0b3a52 : 0xe6f0fb,
      accent: on ? 0x0b7a9a : 0x9fc8ec,
      lvPlate: t > 0.05 ? { color: PANEL_RGB, alpha: Math.min(1, t * 2.2) * 0.9 } : null,
      plate: 0.95,
    },
  };
}
