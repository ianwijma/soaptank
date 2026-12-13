// Style 14: Film: Solid. Bubbles are less see-through: a tinted pearly body in the clear team / tier colour sits under
// the iridescent sheen and a dark separating outline, so dense tanks read as solid shapes. Slightly bolder UI.
import { makeFilm } from './_film-kit.js';

export default makeFilm({
  id: '14-film-solid',
  name: 'Film: Solid',
  blurb: 'Pearly tinted bodies under the iridescent sheen: team and tier colour read at a glance in dense tanks. Bolder hairlines and plates.',
  ink: '#03080e',
  player: '#2fd8ee',
  tier: ['#4fe08f', '#3fa8f5', '#7a86ff', '#b377ff', '#ff6fc4', '#ff8a5e', '#ffc24a', '#f5e87a'],
  swatches: [
    { name: 'ink', color: '#03080e' },
    { name: 'deep', color: '#0a2c37' },
    { name: 'teal', color: '#12616b' },
    { name: 'cyan', color: '#2fd8ee' },
    { name: 'pink', color: '#ff6fc4' },
    { name: 'gold', color: '#ffc24a' },
    { name: 'violet', color: '#7a86ff' },
    { name: 'pearl', color: '#f4fdff' },
  ],
  stops: [[0, 44, 68, 0.9], [0.1, 322, 72, 0.9], [0.22, 268, 78, 0.75], [0.34, 190, 70, 0.8], [0.46, 165, 66, 0.2], [0.5, 165, 66, 0.18]],
  solid: { a: [0.78, 0.66, 0.88], pearl: 0.5 },
  st: 1.1, stDebris: 1.1, stFree: 0.7, bandK: 0.85, sweep: 0.14, shiftRange: 60, bloomK: 0.6, pool: 0.1,
  tintK: 0.55, shellDark: 0.8, shellDeep: '#0e5a70', rimA: 0.85, fx: 1.1, halo: 0.1,
  freeColor: '#9fe8f0', freeFill: [0.02, 0.05, 0.2],
  pHues: [190, 322, 44, 262],
  ui: {
    text: '#e8f6f8', accent: '#8fe8f2', fg: 'rgba(232,246,248,', hairW: 2,
    mapFill: 'rgba(4,22,30,.8)', mapStroke: 'rgba(180,240,250,.7)', tick: 'rgba(210,250,255,.9)', track: 'rgba(200,245,255,.25)',
    plate: 'rgba(3,18,26,.96)', plateStroke: 'rgba(180,240,250,.65)', plateText: 'rgba(240,252,255,1)',
    title: 'rgba(248,254,255,.98)', titleGlow: 'rgba(120,235,250,.6)', btn: '210,250,255', icon: 'rgba(240,252,255,.97)',
  },
  titleWeight: 400,
  bg: {
    stops: [[0, '#0b3d49'], [0.45, '#062229'], [1, '#02060a']],
    bloom: 'rgba(110,230,240,.18)', ray: '120,235,245', rayA: 0.04,
    bokeh: [188, 318, 44, 262], bokehA: 0.8, speck: '200,245,255', vignette: 'rgba(0,4,8,.6)',
  },
  arena: { glow0: 'rgba(120,230,245,0)', glow1: 'rgba(120,230,245,.09)', a: 0.85, inner: 'rgba(160,240,255,.22)' },
  beam: {
    wob: 0.9, halo: 0.8, membrane: 0.12, tint: 0.5, opaque: true,
    strands: [{ hue: 322, l: 56 }, { hue: 190, l: 56 }, { hue: 48, l: 58 }],
    over: true, twist: 9, speed: 2.2, amp: 0.55, sw: 3.6, sa: 0.95, split: 0, beads: 10, core: 1,
  },
});
