// Style 12: Film: Vivid. Iridescent Film pushed to oil-slick: saturated colour sweeps across every shell, coloured
// caustic light moving through the water, and the most spectacular effects of the set (big prismatic bursts,
// a beam that pinches through a lens and splits into seven spectral strands).
import { makeFilm } from './_film-kit.js';

export default makeFilm({
  id: '12-film-vivid',
  name: 'Film: Vivid',
  blurb: 'Saturated oil-slick sweeps across each shell, colourful caustics in the water, prismatic bursts and a beam that refracts into rainbow strands.',
  ink: '#04061c',
  player: '#33f0ff',
  tier: ['#5dff9f', '#3fb8ff', '#7a7dff', '#c06bff', '#ff5fd0', '#ff7a5a', '#ffc233', '#fff27a'],
  swatches: [
    { name: 'ink', color: '#04061c' },
    { name: 'indigo', color: '#0b1b55' },
    { name: 'cobalt', color: '#1d4fb0' },
    { name: 'cyan', color: '#33f0ff' },
    { name: 'magenta', color: '#ff5fd0' },
    { name: 'gold', color: '#ffc233' },
    { name: 'violet', color: '#9a6bff' },
    { name: 'white', color: '#f8fcff' },
  ],
  stops: [[0, 48, 62, 1], [0.07, 20, 62, 1], [0.14, 330, 64, 1], [0.22, 285, 66, 1], [0.3, 235, 68, 1], [0.38, 190, 64, 1], [0.46, 150, 62, 0.4], [0.5, 150, 60, 0.3]],
  st: 1.2, stDebris: 1.3, stFree: 0.8, bandK: 1.0, bloomK: 0.9, pool: 0.16, sweep: 0.36, shiftRange: 150,
  fill: [0.16, 0.26, 0.5], rimA: 0.7, fx: 1.6, halo: 0.12, trailK: 1.3,
  freeColor: '#a8f0ff', freeFill: [0.03, 0.07, 0.24],
  pHues: [320, 190, 50, 270, 150],
  ui: {
    text: '#f0f6ff', accent: '#8ff4ff', fg: 'rgba(240,246,255,', hairW: 1.3,
    mapFill: 'rgba(10,20,70,.7)', mapStroke: 'rgba(160,230,255,.6)', tick: 'rgba(200,245,255,.85)', track: 'rgba(200,230,255,.2)',
    plate: 'rgba(6,10,40,.94)', plateStroke: 'rgba(160,230,255,.55)', plateText: 'rgba(245,250,255,1)',
    title: 'rgba(250,254,255,.98)', titleGlow: 'rgba(140,230,255,.7)', btn: '210,240,255', icon: 'rgba(244,250,255,.97)',
  },
  bg: {
    stops: [[0, '#14327e'], [0.45, '#0b1b55'], [1, '#04061c']],
    bloom: 'rgba(130,200,255,.26)', ray: '150,220,255', rayA: 0.06,
    caustic: { n: 9, alpha: 0.28, hues: [320, 190, 50, 270, 150], l: 54 },
    bokeh: [188, 318, 44, 262], bokehA: 1.8, bokehGlint: 0.07, speck: '220,240,255', vignette: 'rgba(2,2,14,.6)',
  },
  arena: { glow0: 'rgba(120,200,255,0)', glow1: 'rgba(120,200,255,.1)', a: 0.9, inner: 'rgba(170,240,255,.22)' },
  beam: {
    wob: 1, halo: 0.9, membrane: 0.12, tint: 0.05, opaque: false,
    strands: [0, 40, 90, 160, 205, 260, 310].map((hue) => ({ hue, l: 60 })),
    over: true, twist: 9, speed: 2.6, amp: 0.8, sw: 2.4, sa: 0.95, split: 2.5, lens: 0.24, beads: 20, core: 1,
  },
});
