// Round 4: one style module driven by a single parameter `light` (1 = start of the game, lightest; 0 = far out,
// darkest). The lightness belongs to the WORLD: every screen is one even tone that shifts as you travel out. The
// bubbles answer the light: in light water the shells refract it (strong soap-film colour sweeping over them, a thin
// darker rim for definition), and as it darkens the colour fades until it is exactly 11 Film: Deep. Not a style itself
// (render.ts ignores files without a number prefix): 18-22 call worldStyle(light, ...).
import { clamp, lerp, mix, rgb } from '../lib/util.js';
import { makeFilm } from './_film-kit.js';

const DARK_STOPS = [[0, 44, 62, 0.7], [0.1, 300, 64, 0.55], [0.22, 252, 70, 0.5], [0.34, 195, 66, 0.65], [0.46, 195, 60, 0.08], [0.5, 195, 60, 0.06]];
const LIGHT_STOPS = [[0, 48, 60, 1], [0.1, 322, 62, 1], [0.22, 272, 64, 1], [0.34, 200, 60, 1], [0.46, 150, 58, 0.6], [0.5, 150, 58, 0.5]];
const DARK_TIER = ['#6fdca8', '#5aaee8', '#7f8ff0', '#b085f0', '#e883c4', '#f0906c', '#e8bb5a', '#f1e49a'];
const LIGHT_TIER = ['#139e62', '#1b78d8', '#4552d8', '#9440cc', '#d42f8e', '#d85a28', '#c08a0a', '#a89600'];

/**
 * Round 6 bubble rendering option. shell: 'A' clean shell | 'B' soft sphere | 'C' wet film | 'D' dewdrop (see SHELL in
 * _film-kit.js); undefined keeps the round 5 look. iri scales the iridescence (0.65 = about 2/3 of round 5 at light 100%).
 * Boards 18-22 do not use it yet: pass it as the 5th argument of worldStyle to switch them over.
 */
export function worldConfig(t, id, name, blurb, bubble) {
  t = clamp(t);
  const shell = typeof bubble === 'string' ? bubble : bubble?.shell;
  const iri = typeof bubble === 'object' && bubble?.iri != null ? bubble.iri : 0.65;
  const n = (a, b) => lerp(a, b, t);
  const cm = (a, b) => mix(a, b, t);
  const on = t >= 0.55; // the light-water UI switch for text and effects: dark ink on the water
  // Round 5: bubble colour peaks at the old 50% amount and stays there in the light (u), so it only fades toward the
  // dark end; the glow look and the light-water look of a shell are cross-faded continuously (lw), never switched.
  const u = Math.min(1, t / 0.5);
  const lw = ((x) => x * x * (3 - 2 * x))(clamp((t - 0.2) / 0.6));
  const cu = (a, b) => lerp(a, b, u);
  const rgbaM = (a, b) => `rgba(${[0, 1, 2].map((i) => Math.round(lerp(a[i], b[i], t))).join(',')},${lerp(a[3], b[3], t).toFixed(3)})`;
  const rgbM = (a, b) => [0, 1, 2].map((i) => Math.round(lerp(a[i], b[i], t))).join(',');
  const beamDark = {
    wob: 0.7, halo: 0.7, membrane: 0.1, tint: 0.1, opaque: false,
    strands: [{ hue: 190, l: 78 }, { hue: 262, l: 80 }, { hue: 44, l: 78 }],
    twist: 11, speed: 2.4, amp: 0.66, sw: 2.2, sa: 1, split: 0, beads: 10, core: 0.95,
  };
  const beamMid = {
    wob: 0.9, halo: 0.9, membrane: n(0.1, 0.2), tint: 0.12, opaque: false,
    strands: [190, 262, 44, 322].map((hue) => ({ hue, l: 62 })),
    over: true, twist: 10, speed: 2.4, amp: 0.7, sw: 2.5, sa: n(1, 0.72), split: 0, beads: 12, core: 1,
  };
  return {
    id, name, blurb,
    shell, shellIri: shell ? iri : undefined,
    light: on,
    lightMix: t <= 0 ? undefined : lw,
    bgBlend: t <= 0 ? undefined : clamp((t - 0.3) / 0.45),
    lOff: -8 * clamp((t - 0.1) / 0.4),
    titleWeight: on ? 400 : 300,
    ink: cm('#02050b', '#62bcdc'),
    player: cm('#5fd5ee', '#0aa0c8'),
    tier: DARK_TIER.map((c, i) => cm(c, LIGHT_TIER[i])),
    swatches: [
      { name: 'top', color: cm('#0b2036', '#9fe3f1') },
      { name: 'low', color: cm('#02050b', '#62bcdc') },
      { name: 'cyan', color: cm('#5fd5ee', '#0aa0c8') },
      { name: 'violet', color: cm('#b085f0', '#9440cc') },
      { name: 'rose', color: cm('#e883c4', '#d42f8e') },
      { name: 'gold', color: cm('#e8bb5a', '#c08a0a') },
      { name: 'film', color: cm('#9fc8ec', '#e44fb0') },
      { name: 'ink', color: cm('#eef6ff', '#0b3a52') },
    ],
    stops: DARK_STOPS.map((d, i) => [d[0], n(d[1], LIGHT_STOPS[i][1]), n(d[2], LIGHT_STOPS[i][2]), n(d[3], LIGHT_STOPS[i][3])]),
    st: cu(1.05, 1.375) * (1 - 0.48 * lw), stDebris: cu(1.0, 1.25) * (1 - 0.48 * lw), stFree: cu(0.5, 0.75), bandsMax: t > 0.3 ? 3 : 2,
    bandK: cu(0.9, 1.2), bloomK: cu(0.7, 1.15) * (1 - 0.4 * lw),
    pool: cu(0.08, 0.15) * (1 - 0.4 * lw), sweep: cu(0, 0.17) * (1 - 0.4 * lw), shiftRange: cu(36, 88),
    fill: [n(0.08, 0.1), n(0.2, 0.15), n(0.5, 0.32)], fillLift: 0.4 * lw,
    rimA: 0.9, rimInkA: n(0.5, 0.74), rimDarken: 0.4, rimInkW: 0.034, fx: cu(0.85, 1.125), halo: n(0.07, 0.1), trailK: cu(1, 1.1),
    shellDeep: cm('#0b2c3a', '#0a4a66'), shellDark: n(1.1, 0.7), tintK: n(0.12, 0.2),
    freeColor: cm('#9fc8ec', '#2a8aa8'), freeFill: [n(0.02, 0.04), n(0.05, 0.1), n(0.18, 0.28)],
    pHues: on ? [190, 322, 44, 262] : [195, 250, 44, 300],
    darkRim: t > 0.05 ? { ink: '3,28,50', rim: 0.16 * lw, shadow: 0.08 * lw + 0.02 * t, halo: 0.05 * lw } : undefined,
    pickupSolid: t > 0.05 ? t : 0,
    projOutline: t > 0.05 ? t : 0,
    ui: {
      text: on ? '#0b3a52' : '#e6f0fb', accent: on ? '#0b7a9a' : '#9fc8ec',
      fg: on ? 'rgba(8,52,76,' : 'rgba(226,238,250,', hudFg: 'rgba(226,238,250,', hairW: n(1.2, 1.6),
      lvPlate: t > 0.05 ? `rgba(3,9,18,${Math.min(1, t * 2.2) * 0.9})` : undefined,
      mapFill: 'rgba(6,16,32,.78)', mapStroke: 'rgba(160,200,240,.45)', tick: 'rgba(190,220,250,.7)', track: 'rgba(160,200,240,.18)',
      plate: 'rgba(3,9,18,.95)', plateStroke: 'rgba(160,200,240,.4)', plateText: 'rgba(232,242,252,1)',
      title: on ? '#0b3a52' : 'rgba(244,250,255,.97)', titleGlow: on ? 'rgba(255,255,255,.95)' : 'rgba(120,180,240,.5)',
      btn: on ? '255,255,255' : '190,225,250', icon: on ? 'rgba(8,52,76,.96)' : 'rgba(232,242,252,.95)',
    },
    bg: {
      stops: [[0, cm('#0b2036', '#9fe3f1')], [0.45, cm('#060f20', '#7fd1e8')], [1, cm('#02050b', '#62bcdc')]],
      bloom: rgbaM([90, 150, 230, 0.15], [255, 255, 255, 0.34]), ray: rgbM([120, 170, 240], [255, 255, 255]), rayA: n(0.03, 0.2),
      caustic: t >= 0.05 ? { n: 10, alpha: 0.55 * t * t, hues: [190, 170, 200], sat: 60, l: 90 } : undefined,
      bokeh: [205, 265, 44, 300], bokehL: n(65, 44), bokehA: n(0.75, 2.8), bokehGlint: n(0.04, 0.28),
      speck: rgbM([170, 200, 240], [20, 100, 130]), speckA: n(0.9, 0.5), glints: t > 0.3 ? clamp((t - 0.3) / 0.5) : false,
      vignette: rgbaM([0, 2, 6, 0.7], [10, 80, 110, 0.18]),
    },
    arena: {
      glow0: rgbaM([120, 170, 240, 0], [255, 255, 255, 0]), glow1: rgbaM([120, 170, 240, 0.07], [255, 255, 255, 0.22]),
      a: n(0.6, 0.9), inner: rgbaM([160, 200, 240, 0.16], [15, 100, 130, 0.35]),
    },
    beam: t < 0.35 ? beamDark : beamMid,
  };
}

/**
 * Round 4 look, kept so that sheet stays reproducible: bubbles at full colour in the light (up to the 100% step), a hard
 * switch between the additive and the dark-rim look at light 0.55, a rainbow beam in the light. Only the bubble and
 * effect parameters differ from worldConfig; the background and UI are the same in both rounds.
 */
export function worldConfigR4(t, id, name, blurb) {
  t = clamp(t);
  const n = (a, b) => lerp(a, b, t);
  const mid = {
    wob: 0.9, halo: 0.9, membrane: n(0.1, 0.3), tint: 0.12, opaque: false,
    strands: [190, 262, 44, 322].map((hue) => ({ hue, l: 62 })),
    over: true, twist: 10, speed: 2.4, amp: 0.7, sw: 2.5, sa: 1, split: 0, beads: 12, core: 1,
  };
  const rainbow = {
    wob: 1, halo: 1.1, membrane: 0.3, tint: 0.16, opaque: false,
    strands: [322, 48, 150, 190, 268].map((hue) => ({ hue, l: 66 })),
    over: true, twist: 9, speed: 2.4, amp: 0.8, sw: 2.8, sa: 1, split: 1.7, lens: 0.28, beads: 16, core: 1,
  };
  const base = worldConfig(t, id, name, blurb);
  return {
    ...base,
    lightMix: undefined, fillLift: undefined, rimDarken: undefined, rimInkW: undefined,
    lOff: -19 * clamp((t - 0.15) / 0.85),
    st: n(1.05, 1.7), stDebris: n(1.0, 1.5), stFree: n(0.5, 1.0), bandK: n(0.9, 1.5), bloomK: n(0.7, 1.6),
    pool: n(0.08, 0.22), sweep: n(0, 0.34), shiftRange: n(36, 140),
    fill: [n(0.08, 0.14), n(0.2, 0.22), n(0.5, 0.4)],
    rimInkA: n(0.5, 0.85), fx: n(0.85, 1.4), halo: n(0.07, 0.12), trailK: n(1, 1.2),
    darkRim: t > 0.05 ? { ink: '3,28,50', rim: 0.4 * t, shadow: 0.1 * t, halo: 0.06 * t } : undefined,
    beam: t < 0.35 ? base.beam : t < 0.7 ? mid : rainbow,
  };
}

/** The whole style for one light value. */
export const worldStyle = (t, id, name, blurb, bubble) => makeFilm(worldConfig(t, id, name, blurb, bubble));
