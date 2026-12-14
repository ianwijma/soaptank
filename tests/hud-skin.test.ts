import { expect, test } from 'bun:test';
import { parseFixtureQuery } from '../tools/fixtures/look';
import { cachedHudSkin, hudSkin, hudSkinFor } from '../src/game/render/hud-skin';
import { PANEL_RGB, UI_LIGHT_SWITCH, dewdropPalette } from '../src/game/render/dewdrop-palette';
import { pinWorldLight } from '../src/game/render/world-light-source';
import { World } from '../src/game/simulation/world';

test('the plates are dark glass at every light and the ink on bare water follows the light', () => {
  const light = hudSkin(1);
  const mid = hudSkin(0.5);
  const dark = hudSkin(0);
  for (const skin of [light, mid, dark]) {
    expect(skin.plate.color).toBe(PANEL_RGB);
    expect(skin.ink).toBe(0xe8f2fc);
  }
  // Dark ink on light water, pale ink on dark water; the switch is the palette's.
  expect(light.uiLight).toBe(true);
  expect(mid.uiLight).toBe(0.5 >= UI_LIGHT_SWITCH);
  expect(dark.uiLight).toBe(false);
  expect(light.waterInk).toBe(dewdropPalette(1).ui.text);
  expect(dark.waterInk).toBe(dewdropPalette(0).ui.text);
  expect(light.waterInk).not.toBe(dark.waterInk);
});

test('the hairline is a little heavier in light water and the light is clamped', () => {
  expect(hudSkin(1).hairWidth).toBeGreaterThan(hudSkin(0).hairWidth);
  expect(hudSkin(2).hairWidth).toBe(hudSkin(1).hairWidth);
  expect(hudSkin(-1).hairWidth).toBe(hudSkin(0).hairWidth);
});

test('the cache gives the same skin for the same quantised light', () => {
  expect(cachedHudSkin(0.5)).toBe(cachedHudSkin(0.5));
  expect(cachedHudSkin(0.5)).toBe(cachedHudSkin(0.5 + 1 / 400));
  expect(cachedHudSkin(0.5)).not.toBe(cachedHudSkin(0.7));
});

test('the renderer wiring: a skin only in the new look, from the field light', () => {
  const world = new World([], [], 1);
  expect(hudSkinFor('classic', world)).toBeNull();
  const start = hudSkinFor('new', world)!;
  expect(start).toBe(cachedHudSkin(1));
  expect(start.uiLight).toBe(true);
  pinWorldLight(0);
  try {
    expect(hudSkinFor('classic', world)).toBeNull();
    expect(hudSkinFor('new', world)!.uiLight).toBe(false);
  } finally {
    pinWorldLight(null);
  }
});

test('the fixture address pins a light only inside 0..1', () => {
  expect(parseFixtureQuery('?light=0.5').light).toBe(0.5);
  expect(parseFixtureQuery('?light=0').light).toBe(0);
  expect(parseFixtureQuery('?light=2').light).toBeUndefined();
  expect(parseFixtureQuery('?light=').light).toBeUndefined();
  expect(parseFixtureQuery('?light=dark').light).toBeUndefined();
  expect(parseFixtureQuery('').light).toBeUndefined();
});
