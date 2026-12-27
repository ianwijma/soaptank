import { expect, test } from 'bun:test';
import { HUD, HudState, LIFE_REST_Y, firePanelHeight } from '../src/game/core/hud';
import {
  DEFAULT_HUD_LAYOUT,
  barsSlideY,
  editButtonRect,
  hudLayout,
  mapButtonRect,
  mapRect,
  weaponsSlideY,
} from '../src/game/core/hud-layout';
import { EditSliderState } from '../src/game/core/edit-slider';
import {
  MOST_WEAPON_ROWS,
  clipName,
  fittingText,
  hudSizes,
  nameRoom,
  weaponRowCount,
  weaponsHeight,
} from '../src/game/core/hud-panels';
import { windowView } from '../src/game/core/view-geometry';
import type { Tank } from '../src/game/core/types';

const KINDS = ['desktop', 'phone'] as const;
const layoutAt = (width: number, height: number, kind: (typeof KINDS)[number] = 'desktop') =>
  hudLayout(windowView({ width, height, drawSize: 1 }), kind, 1);
/** What `HudState` moves the panel of one row by. */
const ONE_ROW = 54;

test('the parts are about as large on both devices, at the draw size each has', () => {
  const desktop = hudSizes('desktop'),
    phone = hudSizes('phone');
  // Draw size 2 on a desktop, 1 on a phone.
  expect(desktop.map.width * 2).toBe(phone.map.width);
  expect(desktop.pause * 2).toBe(phone.pause);
  expect(phone.mapButton).toBeGreaterThanOrEqual(44);
  expect(phone.pause).toBeGreaterThanOrEqual(44);
});

test.each(KINDS)('what is on the panels of a %s lies inside them, in order', (kind) => {
  const { bars, weapons } = hudSizes(kind);
  expect(bars.name - bars.text / 2).toBeGreaterThan(0);
  expect(bars.name + bars.text / 2).toBeLessThan(bars.health.y);
  expect(bars.health.y + bars.health.height).toBeLessThan(bars.growth.y);
  expect(bars.growth.y + bars.growth.height).toBeLessThan(bars.height);
  const row = weapons.line + weapons.space + weapons.bar;
  expect(weaponsHeight(kind, 1)).toBeCloseTo(2 * weapons.top + row, 9);
  expect(weaponsHeight(kind, 0)).toBe(weaponsHeight(kind, 1));
  expect(weaponsHeight(kind, 3) - weaponsHeight(kind, 2)).toBeCloseTo(row + weapons.between, 9);
  // No more rows than fit: nine kinds and the secondary weapons.
  expect(weaponsHeight(kind, 40)).toBe(weaponsHeight(kind, MOST_WEAPON_ROWS + 1));
});

test('the tallest weapon panel leaves the pause button of a phone on its side free', () => {
  const { rects } = hudLayout(
    windowView({ width: 844, height: 390, drawSize: 1 }),
    'phone',
    MOST_WEAPON_ROWS + 1,
  );
  expect(rects.weapons.y + rects.weapons.height).toBeLessThanOrEqual(rects.pause.y);
});

test('a row for each kind of primary weapon and one for all secondary ones', () => {
  const tank = (...types: number[]) =>
    ({ guns: types.map((type) => ({ part: { type }, counter: 0 })) }) as unknown as Tank;
  expect(weaponRowCount(tank())).toBe(0);
  expect(weaponRowCount(tank(2001, 2001))).toBe(1);
  expect(weaponRowCount(tank(2001, 2002, 3001, 3015))).toBe(3);
  expect(weaponRowCount(tank(3001))).toBe(1);
  expect(weaponRowCount(tank(...Array.from({ length: 12 }, (_, i) => 2001 + i), 3001))).toBe(10);
});

test('a long name is cut with an ellipsis and a fitting one is left alone', () => {
  // 10 wide per character.
  const measure = (text: string) => Array.from(text).length * 10,
    { bars, gap } = hudSizes('phone');
  const room = nameRoom('phone', bars.least, 100);
  expect(room).toBe(bars.least - 2 * bars.side - 100 - gap);
  for (const long of ['W'.repeat(25), 'W'.repeat(100), '🫧'.repeat(25)]) {
    const shown = clipName(long, room, measure);
    expect(shown.endsWith('…')).toBe(true);
    expect(long.startsWith(shown.slice(0, -1))).toBe(true);
    expect(measure(shown)).toBeLessThanOrEqual(room);
    // No shorter than it has to be.
    expect(measure(shown) + 10).toBeGreaterThan(room);
  }
  expect(clipName('Basic Tank', room, measure)).toBe('Basic Tank');
});

test('a line that is too long gets a little smaller, and no smaller than four fifths', () => {
  expect(fittingText(14, 100, 174)).toBe(14);
  // "2× Exploding Pierce Cannons" on a desktop.
  expect(fittingText(14, 197, 174)).toBeCloseTo((14 * 174) / 197, 9);
  expect(fittingText(14, 900, 174)).toBeCloseTo(14 * 0.8, 9);
});

test('the panels follow the progress of `HudState` and rest at their places', () => {
  const state = new HudState(),
    bars = { life: 1, maxLife: 1, growth: 0, growthLength: 100 },
    { rects } = DEFAULT_HUD_LAYOUT;
  state.revealFire();
  for (let i = 0; i < 60; i++) state.advance(bars, ONE_ROW);
  expect(barsSlideY(DEFAULT_HUD_LAYOUT, state.lifeY)).toBeCloseTo(rects.bars.y, 1);
  expect(weaponsSlideY(DEFAULT_HUD_LAYOUT, state.fireY, ONE_ROW, 20)).toBeCloseTo(
    rects.weapons.y,
    1,
  );
  for (let i = 0; i < 150; i++) state.advance(bars, ONE_ROW);
  expect(barsSlideY(DEFAULT_HUD_LAYOUT, state.lifeY)).toBeGreaterThan(450 - 0.1);
  expect(weaponsSlideY(DEFAULT_HUD_LAYOUT, state.fireY, ONE_ROW, 20)).toBeLessThan(-20 + 0.1);
});

test.each([
  [550, 450, 'desktop'],
  [1280, 720, 'desktop'],
  [390, 844, 'phone'],
  [844, 390, 'phone'],
] as const)(
  'hidden panels are off a %ix%i %s view, whatever their height',
  (width, height, kind) => {
    const layout = layoutAt(width, height, kind),
      top = barsSlideY(layout, LIFE_REST_Y + 100);
    // The upright phone is too narrow for bars at the top; the phone on its side is not.
    expect(layout.slide).toBe(kind === 'phone' && width > height ? 'top' : 'bottom');
    if (layout.slide === 'top') expect(top + layout.rects.bars.height).toBeLessThan(0);
    else expect(top).toBeGreaterThan(height);
    for (const rows of [1, 4, 10]) {
      const tall = weaponsHeight(kind, rows);
      expect(weaponsSlideY(layout, HUD.fire.y - 100 - ONE_ROW, ONE_ROW, tall) + tall).toBeLessThan(
        0,
      );
    }
  },
);

test('the slide progress is clamped to the resting and hidden places', () => {
  const layout = layoutAt(390, 844, 'phone');
  expect(barsSlideY(layout, LIFE_REST_Y - 20)).toBe(layout.rects.bars.y);
  expect(barsSlideY(layout, LIFE_REST_Y + 300)).toBe(barsSlideY(layout, LIFE_REST_Y + 100));
  expect(weaponsSlideY(layout, HUD.fire.y + 20, ONE_ROW, 30)).toBe(layout.rects.weapons.y);
  expect(weaponsSlideY(layout, -900, ONE_ROW, 30)).toBe(
    weaponsSlideY(layout, HUD.fire.y - 100 - ONE_ROW, ONE_ROW, 30),
  );
  expect(firePanelHeight({ guns: [] })).toBe(ONE_ROW);
});

test.each(KINDS)(
  'the edit button of a %s lies under the map of every mode, and slides out',
  (kind) => {
    const layout = layoutAt(900, 700, kind),
      { edit, gap } = hudSizes(kind),
      state = new EditSliderState();
    expect(editButtonRect(layout, state).x + editButtonRect(layout, state).width).toBeLessThan(0);
    for (const mode of [1, 2, 3] as const) {
      const map = mapRect(layout, mode);
      state.trigger(1, mode);
      expect(editButtonRect(layout, state).x + editButtonRect(layout, state).width).toBeLessThan(0);
      for (let i = 0; i < 300; i++) state.advance();
      const rect = editButtonRect(layout, state);
      expect(rect.x).toBeCloseTo(map.x, 6);
      expect(rect.y).toBeCloseTo(map.y + map.height + gap, 6);
      expect(rect.height).toBe(edit);
      expect(rect.width).toBeLessThanOrEqual(map.width);
      state.hide();
      for (let i = 0; i < 300; i++) state.advance();
      expect(editButtonRect(layout, state).x + editButtonRect(layout, state).width).toBeLessThan(0);
    }
    // The button in the map's corner is all there is of a hidden one.
    expect(mapRect(layout, 3)).toEqual(mapButtonRect(layout));
  },
);
