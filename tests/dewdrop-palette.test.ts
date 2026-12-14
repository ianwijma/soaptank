import { expect, test } from 'bun:test';
// The round-7 mock is the source of the numbers; the palette must agree with it field by field.
import { worldConfig } from '../design/style-lab/styles/_world-film.js';
import { UI_LIGHT_SWITCH, dewdropPalette } from '../src/game/render/dewdrop-palette';

const hex = (css: string) => parseInt(css.replace('#', ''), 16);
const rgbList = (css: string) => {
  const [r, g, b] = css.split(',').map(Number);
  return (r << 16) | (g << 8) | b;
};
const rgba = (css: string) => {
  const [r, g, b, a] = /rgba\((.*)\)/.exec(css)![1].split(',').map(Number);
  return { color: (r << 16) | (g << 8) | b, alpha: a };
};

const SAME_KEYS = [
  'st',
  'stDebris',
  'stFree',
  'bandsMax',
  'bandK',
  'bloomK',
  'pool',
  'sweep',
  'shiftRange',
  'fill',
  'fillLift',
  'rimA',
  'rimInkA',
  'rimDarken',
  'rimInkW',
  'halo',
  'trailK',
  'fx',
  'shellDark',
  'tintK',
  'freeFill',
  'pHues',
  'pickupSolid',
  'projOutline',
];

/** Compares the palette at one light with the mock config, field by field. */
function expectMatchesMock(light: number) {
  // Shell 'D' is the dewdrop bubble, as the round-7 boards 23 to 25 call it.
  const m: any = worldConfig(light, 'x', 'x', 'x', 'D');
  const p = dewdropPalette(light);
  expect(p.uiLight).toBe(m.light);
  expect(p.player).toBe(hex(m.player));
  expect(p.ink).toBe(hex(m.ink));
  expect(p.shellIri).toBe(m.shellIri);
  expect(p.lightMix).toBe(m.lightMix ?? 0);
  expect(p.lOff).toBe(m.lOff);
  expect(p.bgBlend).toBe(m.bgBlend ?? 0);
  for (const key of SAME_KEYS) expect(p[key as keyof typeof p]).toEqual(m[key]);
  expect(p.shellDeep).toBe(hex(m.shellDeep));
  expect(p.freeColor).toBe(hex(m.freeColor));
  expect(p.filmStops.length).toBe(m.stops.length);
  m.stops.forEach(([at, hue, l, k]: number[], i: number) => {
    expect(p.filmStops[i]!.at).toBe(at);
    expect(p.filmStops[i]!.hue).toBeCloseTo(hue!, 9);
    expect(p.filmStops[i]!.l).toBeCloseTo(l!, 9);
    expect(p.filmStops[i]!.k).toBeCloseTo(k!, 9);
  });
  expect(p.darkRim).toEqual(m.darkRim ? { ...m.darkRim, ink: rgbList(m.darkRim.ink) } : null);
  expect(p.bg.stops).toEqual(
    m.bg.stops.map(([at, c]: [number, string]) => ({ at, color: hex(c) })),
  );
  expect(p.bg.bloom).toEqual(rgba(m.bg.bloom));
  expect(p.bg.ray).toBe(rgbList(m.bg.ray));
  expect(p.bg.rayA).toBe(m.bg.rayA);
  expect(p.bg.caustic).toEqual(m.bg.caustic ?? null);
  for (const key of ['bokeh', 'bokehL', 'bokehA', 'bokehGlint', 'speckA'])
    expect(p.bg[key as keyof typeof p.bg]).toEqual(m.bg[key]);
  expect(p.bg.speck).toBe(rgbList(m.bg.speck));
  expect(p.bg.glints).toBe(m.bg.glints || 0);
  expect(p.bg.vignette).toEqual(rgba(m.bg.vignette));
  expect(p.ui.text).toBe(hex(m.ui.text));
  expect(p.ui.accent).toBe(hex(m.ui.accent));
  if (m.ui.lvPlate === undefined) expect(p.ui.lvPlate).toBeNull();
  else {
    const plate = rgba(m.ui.lvPlate);
    expect(p.ui.lvPlate!.color).toBe(plate.color);
    expect(p.ui.lvPlate!.alpha).toBeCloseTo(plate.alpha, 12);
  }
  expect(p.ui.plate).toBe(0.95);
}

// 0 to 1 in steps of 0.01, plus every threshold of the mock and a hair either side of it.
const sweep = Array.from({ length: 101 }, (_, i) => i / 100);
for (const edge of [0.05, 0.2, 0.3, 0.55, 0.75, 0.8]) sweep.push(edge, edge - 1e-9, edge + 1e-9);

test('palette matches the mock across the whole light range', () => {
  for (const light of sweep) {
    try {
      expectMatchesMock(light);
    } catch (error) {
      throw new Error(`light ${light}: ${error instanceof Error ? error.message : error}`);
    }
  }
});

test('the UI text switches to dark ink at the light switch', () => {
  expect(UI_LIGHT_SWITCH).toBe(0.55);
  expect(dewdropPalette(0.549).uiLight).toBe(false);
  expect(dewdropPalette(0.55).uiLight).toBe(true);
});

test('the enemy colour is #f0906c in the dark and #d85a28 in the light (decision 159)', () => {
  expect(dewdropPalette(0).enemy).toBe(0xf0906c);
  expect(dewdropPalette(1).enemy).toBe(0xd85a28);
});

test('the pinata colour is the growth bubble rim in the dark and its body in the light (#160)', () => {
  expect(dewdropPalette(0).pinata).toBe(0xb6ff63);
  expect(dewdropPalette(1).pinata).toBe(0x5bc52e);
});

test('light outside 0..1 is clamped', () => {
  expect(dewdropPalette(-2)).toEqual(dewdropPalette(0));
  expect(dewdropPalette(5)).toEqual(dewdropPalette(1));
});
