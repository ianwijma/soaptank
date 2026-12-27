import { expect, test } from 'bun:test';
import { parseFixtureQuery } from '../tools/fixtures/query';
import { cachedHudSkin, hudSkin, hudSkinFor } from '../src/game/render/hud-skin';
import { UI_LIGHT_SWITCH, dewdropPalette } from '../src/game/render/dewdrop-palette';
import { pinWorldLight } from '../src/game/render/world-light-source';
import { World } from '../src/game/simulation/world';

test('the ink on bare water follows the light', () => {
  const light = hudSkin(1);
  const mid = hudSkin(0.5);
  const dark = hudSkin(0);
  // Dark ink on light water, pale ink on dark water; the switch is the palette's.
  expect(light.uiLight).toBe(true);
  expect(mid.uiLight).toBe(0.5 >= UI_LIGHT_SWITCH);
  expect(dark.uiLight).toBe(false);
  expect(light.waterInk).toBe(dewdropPalette(1).ui.text);
  expect(dark.waterInk).toBe(dewdropPalette(0).ui.text);
  expect(light.waterInk).not.toBe(dark.waterInk);
});

test('the cache gives the same skin for the same quantised light, which is clamped', () => {
  expect(cachedHudSkin(2)).toBe(cachedHudSkin(1));
  expect(cachedHudSkin(-1)).toBe(cachedHudSkin(0));
  expect(cachedHudSkin(0.5)).toBe(cachedHudSkin(0.5));
  expect(cachedHudSkin(0.5)).toBe(cachedHudSkin(0.5 + 1 / 400));
  expect(cachedHudSkin(0.5)).not.toBe(cachedHudSkin(0.7));
});

test('the renderer wiring: the skin of the field light', () => {
  const world = new World([], [], 1);
  const start = hudSkinFor(world);
  expect(start).toBe(cachedHudSkin(1));
  expect(start.uiLight).toBe(true);
  pinWorldLight(0);
  try {
    expect(hudSkinFor(world).uiLight).toBe(false);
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
