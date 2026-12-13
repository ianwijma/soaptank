// Shared base for round 3 (15-17): the 11 "Film: Deep" bubbles and effects, copied unchanged, on a background that is a
// soft lighter teal glow in the centre falling off smoothly to the deep ink at the edges. 15-17 only differ in how the
// bubbles stay readable on the light part. Not a style itself (render.ts ignores files without a number prefix).
export const DEEP = {
  ink: '#02060d',
  player: '#5fd5ee',
  tier: ['#6fdca8', '#5aaee8', '#7f8ff0', '#b085f0', '#e883c4', '#f0906c', '#e8bb5a', '#f1e49a'],
  swatches: [
    { name: 'abyss', color: '#02060d' },
    { name: 'ink', color: '#071a2e' },
    { name: 'teal', color: '#134059' },
    { name: 'glow', color: '#76bac2' },
    { name: 'cyan', color: '#5fd5ee' },
    { name: 'violet', color: '#b085f0' },
    { name: 'gold', color: '#e8bb5a' },
    { name: 'white', color: '#eef6ff' },
  ],
  stops: [[0, 44, 62, 0.7], [0.1, 300, 64, 0.55], [0.22, 252, 70, 0.5], [0.34, 195, 66, 0.65], [0.46, 195, 60, 0.08], [0.5, 195, 60, 0.06]],
  st: 1.05, stDebris: 1.0, stFree: 0.5, bandsMax: 2, bandK: 0.9, bloomK: 0.7, pool: 0.08,
  fill: [0.08, 0.2, 0.5], rimA: 0.9, shiftRange: 36, fx: 0.85, halo: 0.07,
  freeColor: '#9fc8ec', freeFill: [0.02, 0.05, 0.18],
  pHues: [195, 250, 44, 300],
  ui: {
    text: '#e6f0fb', accent: '#9fc8ec', fg: 'rgba(226,238,250,', hairW: 1.2,
    mapFill: 'rgba(6,16,32,.78)', mapStroke: 'rgba(160,200,240,.45)', tick: 'rgba(190,220,250,.7)', track: 'rgba(160,200,240,.18)',
    plate: 'rgba(3,9,18,.95)', plateStroke: 'rgba(160,200,240,.4)', plateText: 'rgba(232,242,252,1)',
    title: 'rgba(244,250,255,.97)', titleGlow: 'rgba(120,180,240,.5)', btn: '190,225,250', icon: 'rgba(232,242,252,.95)',
  },
  bg: {
    radial: {
      gameCx: 790, gameCy: 390, rx: 0.48, ry: 0.85,
      stops: [[0, '#76bac2'], [0.3, '#47909f'], [0.58, '#18475f'], [0.82, '#071b30'], [1, '#02060d']],
    },
    stops: [],
    bloom: 'rgba(150,220,235,.08)', ray: '170,225,240', rayA: 0.035,
    bokeh: [205, 265, 44, 300], bokehA: 0.75, bokehGlint: 0.05, speck: '190,220,245', speckA: 0.9, vignette: 'rgba(0,0,0,0)',
  },
  arena: { glow0: 'rgba(120,170,240,0)', glow1: 'rgba(120,170,240,.07)', a: 0.6, inner: 'rgba(160,200,240,.16)' },
  beam: {
    wob: 0.7, halo: 0.7, membrane: 0.1, tint: 0.1, opaque: false,
    strands: [{ hue: 190, l: 78 }, { hue: 262, l: 80 }, { hue: 44, l: 78 }],
    twist: 11, speed: 2.4, amp: 0.66, sw: 2.2, sa: 1, split: 0, beads: 10, core: 0.95,
  },
};
