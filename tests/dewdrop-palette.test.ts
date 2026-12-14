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

for (const light of [0, 0.5, 1]) {
  test(`palette at light ${light} matches the mock`, () => {
    const m: any = worldConfig(light, 'x', 'x', 'x');
    const p = dewdropPalette(light);
    expect(p.uiLight).toBe(m.light);
    expect(p.player).toBe(hex(m.player));
    expect(p.ink).toBe(hex(m.ink));
    expect(p.shellIri).toBe(m.shellIri ?? 0.65);
    expect(p.lightMix).toBe(m.lightMix ?? 0);
    expect(p.bgBlend).toBe(m.bgBlend ?? 0);
    for (const key of [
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
      'pHues',
      'pickupSolid',
      'projOutline',
    ])
      expect(p[key as keyof typeof p]).toEqual(m[key]);
    expect(p.shellDeep).toBe(hex(m.shellDeep));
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
  });
}

test('the UI text switches to dark ink at the light switch', () => {
  expect(UI_LIGHT_SWITCH).toBe(0.55);
  expect(dewdropPalette(0.549).uiLight).toBe(false);
  expect(dewdropPalette(0.55).uiLight).toBe(true);
});

test('light outside 0..1 is clamped', () => {
  expect(dewdropPalette(-2)).toEqual(dewdropPalette(0));
  expect(dewdropPalette(5)).toEqual(dewdropPalette(1));
});
