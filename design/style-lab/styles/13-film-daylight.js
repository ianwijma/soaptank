// Style 13: Film: Daylight. The same thin-film bubbles on a bright sky-aqua to pale-mint tank with sun glints.
// Interference colours are darker and more saturated, every bubble gets a fine dark rim and a tinted film, and
// the HUD uses dark glass so it stays readable on the light water.
import { makeFilm } from './_film-kit.js';

export default makeFilm({
  id: '13-film-daylight',
  name: 'Film: Daylight',
  blurb: 'Thin-film bubbles on bright sky-aqua water. Darker interference colours, fine dark rims, sun glints, dark-glass HUD.',
  light: true,
  lOff: -28,
  titleWeight: 400,
  ink: '#d6f5e3',
  player: '#0a9fc4',
  tier: ['#139e62', '#1b78d8', '#4552d8', '#9440cc', '#d42f8e', '#d85a28', '#c08a0a', '#a89600'],
  swatches: [
    { name: 'sky', color: '#a9e4f5' },
    { name: 'mint', color: '#d6f5e3' },
    { name: 'teal', color: '#0e7f94' },
    { name: 'cyan', color: '#0a9fc4' },
    { name: 'magenta', color: '#d42f8e' },
    { name: 'gold', color: '#d9a21a' },
    { name: 'violet', color: '#6a4ad8' },
    { name: 'ink', color: '#0b3a52' },
  ],
  stops: [[0, 44, 66, 1], [0.1, 322, 66, 1], [0.22, 268, 68, 0.9], [0.34, 190, 64, 0.95], [0.46, 165, 60, 0.3], [0.5, 165, 60, 0.25]],
  st: 1.35, stDebris: 1.3, stFree: 1.0, bandK: 1.2, bloomK: 1.2, pool: 0.2, sweep: 0.12, shiftRange: 70,
  fill: [0.12, 0.2, 0.38], rimInkA: 0.85, fx: 1.2, halo: 0.12, trailK: 1.2,
  shellDeep: '#0a4a66', shellDark: 0.7, tintK: 0.2,
  freeColor: '#2a8aa8', freeFill: [0.04, 0.1, 0.28],
  pHues: [190, 322, 44, 262],
  ui: {
    text: '#0b3a52', accent: '#0b7a9a', fg: 'rgba(8,52,76,', hairW: 1.6,
    mapFill: 'rgba(255,255,255,.4)', mapStroke: 'rgba(10,80,110,.6)', tick: 'rgba(8,70,100,.9)', track: 'rgba(8,70,100,.22)',
    plate: 'rgba(8,38,58,.94)', plateStroke: 'rgba(255,255,255,.45)', plateText: 'rgba(244,252,255,1)',
    title: '#0b3a52', titleGlow: 'rgba(255,255,255,.95)', btn: '255,255,255', icon: 'rgba(8,52,76,.96)',
  },
  bg: {
    stops: [[0, '#9fdff3'], [0.5, '#b9ece6'], [1, '#d3f4e0']],
    bloom: 'rgba(255,255,255,.5)', ray: '255,255,255', rayA: 0.22,
    caustic: { n: 14, alpha: 0.5, hues: [190, 170, 200], sat: 60, l: 90 },
    bokeh: [190, 320, 44, 262], bokehL: 42, bokehA: 3, bokehGlint: 0.3, speck: '20,100,130', speckA: 0.6,
    glints: true, vignette: 'rgba(20,110,140,.3)',
  },
  arena: { glow0: 'rgba(255,255,255,0)', glow1: 'rgba(255,255,255,.28)', a: 0.9, inner: 'rgba(15,100,130,.35)' },
  beam: {
    wob: 1, halo: 1.1, membrane: 0.3, tint: 0.16, opaque: false,
    strands: [{ hue: 322, l: 66 }, { hue: 190, l: 62 }, { hue: 268, l: 68 }],
    twist: 10, speed: 2.4, amp: 0.62, sw: 3, sa: 1, split: 0, beads: 12, core: 1,
  },
});
