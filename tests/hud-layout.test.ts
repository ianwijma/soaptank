import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import { HUD, HudState, LIFE_REST_Y, fireLayout } from '../src/game/core/hud';
import {
  BARS_MIN_WIDTH,
  BARS_PANEL_WIDTH,
  hudLayout,
  stageInsets,
  type HudLayout,
  type HudLayoutKind,
  type Insets,
} from '../src/game/core/hud-layout';
import { viewGeometry, windowView } from '../src/game/core/view-geometry';

const view = (width: number, height: number, drawSize: number) =>
  windowView({ width, height, drawSize });
/** The weapon panel height of one row, as `firePanelHeight` gives it. */
const ONE_ROW = fireLayout(1).height;
const layoutOf = (
  v: Parameters<typeof hudLayout>[0],
  kind: HudLayoutKind,
  insets: Partial<Insets> = {},
  weaponHeight = ONE_ROW,
) => hudLayout(v, kind, weaponHeight, insets);
const sizes = [
  ['1920x1080 at 2', view(1920, 1080, 2)],
  ['390x844 at 1', view(390, 844, 1)],
  ['844x390 at 1', view(844, 390, 1)],
  ['2560x1440 at 0.5', view(2560, 1440, 0.5)],
  ['3440x1440 at 3', view(3440, 1440, 3)],
  ['390x844 at 2', view(390, 844, 2)],
] as const;
const allNumbers = (value: unknown): number[] =>
  typeof value === 'number'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(allNumbers)
      : [];
const inside = (r: { x: number; y: number; width: number; height: number }, w: number, h: number) =>
  r.x >= 0 && r.y >= 0 && r.x + r.width <= w && r.y + r.height <= h;
const groups = ['minimap', 'editSlider', 'bars', 'weapons', 'pause', 'secondaryHelp', 'tankInfo'];

test('at the box size on a desktop every offset is exactly zero', () => {
  const layout = layoutOf(viewGeometry(), 'desktop');
  for (const group of groups)
    expect(layout.offsets[group as keyof HudLayout['offsets']]).toEqual({ x: 0, y: 0 });
  expect(layout.slide).toBe('bottom');
  expect(layout.barsWidth).toBe(BARS_PANEL_WIDTH);
  expect(layout.rects.bars.x).toBeCloseTo(12.85, 9);
  expect(layout.rects.bars).toMatchObject({ y: LIFE_REST_Y, width: 524.2, height: 43 });
  expect(layout.rects.weapons.x).toBeCloseTo(414.2, 9);
  expect(layout.rects.weapons.height).toBe(ONE_ROW);
  expect(layout.rects.pause).toEqual({ x: 512, y: 410, width: 24, height: 24 });
});

test.each(sizes)('corner groups keep their corner distance on desktop at %s', (_n, v) => {
  const { width, height } = v.visible;
  const base = layoutOf(viewGeometry(), 'desktop');
  const l = layoutOf(v, 'desktop');
  const right = (r: { x: number; width: number }) => width - (r.x + r.width);
  const baseRight = (r: { x: number; width: number }) => SIMULATION_BOX.width - (r.x + r.width);
  expect(l.rects.minimap.x).toBe(base.rects.minimap.x);
  expect(l.rects.minimap.y).toBe(base.rects.minimap.y);
  if (l.barsWidth > BARS_MIN_WIDTH) expect(l.rects.bars.x).toBeCloseTo(base.rects.bars.x, 9);
  expect(height - (l.rects.bars.y + l.rects.bars.height)).toBeCloseTo(
    SIMULATION_BOX.height - (base.rects.bars.y + base.rects.bars.height),
    9,
  );
  expect(right(l.rects.weapons)).toBeCloseTo(baseRight(base.rects.weapons), 9);
  expect(l.rects.weapons.y).toBe(base.rects.weapons.y);
  expect(right(l.rects.pause)).toBeCloseTo(baseRight(base.rects.pause), 9);
  expect(height - (l.rects.pause.y + l.rects.pause.height)).toBeCloseTo(
    SIMULATION_BOX.height - (base.rects.pause.y + base.rects.pause.height),
    9,
  );
  expect(l.offsets.editSlider).toEqual(l.offsets.minimap);
  // Centred overlays stay centred on the view.
  expect(l.offsets.secondaryHelp).toEqual({
    x: (width - SIMULATION_BOX.width) / 2,
    y: (height - SIMULATION_BOX.height) / 2,
  });
  expect(l.offsets.tankInfo).toEqual(l.offsets.secondaryHelp);
  expect(allNumbers(l).every(Number.isFinite)).toBe(true);
});

test('desktop groups stay inside the views wide enough for the bars', () => {
  for (const [, v] of sizes) {
    const l = layoutOf(v, 'desktop');
    if (v.visible.width < 600) continue;
    for (const r of Object.values(l.rects))
      expect(inside(r, v.visible.width, v.visible.height)).toBe(true);
  }
});

test('insets push groups inward', () => {
  const v = view(1920, 1080, 2);
  const insets = { top: 20, right: 30, bottom: 40, left: 50 };
  const plain = layoutOf(v, 'desktop');
  const l = layoutOf(v, 'desktop', insets);
  expect(l.offsets.minimap).toEqual({ x: plain.offsets.minimap.x + 50, y: 20 });
  expect(l.offsets.editSlider).toEqual(l.offsets.minimap);
  expect(l.offsets.weapons).toEqual({ x: plain.offsets.weapons.x - 30, y: 20 });
  expect(l.offsets.bars).toEqual({ x: 50, y: plain.offsets.bars.y - 40 });
  expect(l.offsets.pause).toEqual({ x: plain.offsets.pause.x - 30, y: plain.offsets.pause.y - 40 });
  expect(l.rects.minimap.x).toBe(plain.rects.minimap.x + 50);
  // Bad insets count as zero.
  const bad = layoutOf(v, 'desktop', { top: NaN, left: -5, right: Infinity });
  expect(bad.offsets).toEqual(plain.offsets);
});

test('CSS insets become stage pixels through the draw size', () => {
  expect(stageInsets({ top: 47, bottom: 34 }, 2)).toEqual({
    top: 23.5,
    right: 0,
    bottom: 17,
    left: 0,
  });
  expect(stageInsets({ left: 10 }, 0).left).toBe(10);
});

test.each([
  [390, 390 - 25.7, false],
  [455, 455 - 25.7, false],
  [480, 480 - 25.7, false],
  [820, BARS_PANEL_WIDTH, false],
  [821, BARS_PANEL_WIDTH, true],
  [844, BARS_PANEL_WIDTH, true],
  [960, BARS_PANEL_WIDTH, true],
])('bars on a %p wide view are %p wide', (width, barsWidth, between) => {
  for (const kind of ['desktop', 'phone'] as const) {
    const l = layoutOf(view(width, 844, 1), kind);
    expect(l.barsWidth).toBeCloseTo(barsWidth, 9);
    expect(l.rects.bars.width).toBe(l.barsWidth);
    expect(l.rects.bars.x).toBeGreaterThanOrEqual(12.85 - 1e-9);
    expect(l.rects.bars.x + l.rects.bars.width).toBeLessThanOrEqual(width - 12.85 + 1e-9);
    if (kind === 'phone' && between) {
      expect(l.slide).toBe('top');
      expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo(width / 2, 9);
    } else {
      expect(l.slide).toBe('bottom');
      expect(l.rects.bars.x).toBeCloseTo(12.85, 9);
      expect(l.rects.bars.y).toBeCloseTo(LIFE_REST_Y + 844 - SIMULATION_BOX.height, 9);
    }
  }
});

test('the bars stop shrinking at the minimum width', () => {
  for (const kind of ['desktop', 'phone'] as const) {
    const l = layoutOf(view(390, 844, 2), kind);
    expect(l.barsWidth).toBe(BARS_MIN_WIDTH);
    expect(l.rects.bars.x).toBe(0);
    // Room for the panel but not for its margins: the margins give way evenly.
    expect(layoutOf(view(310, 844, 1), kind).rects.bars.x).toBeCloseTo(5, 9);
  }
});

test('phone: bars centred at the top, level with the minimap, when they fit between', () => {
  for (const [w, h] of [
    [844, 390],
    [1000, 560],
    [1920, 1080],
  ]) {
    const l = layoutOf(view(w, h, 1), 'phone');
    expect(l.slide).toBe('top');
    expect(l.rects.bars.y).toBeCloseTo(l.rects.minimap.y, 9);
    expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo(w / 2, 9);
    expect(l.rects.bars.x).toBeGreaterThan(l.rects.minimap.x + l.rects.minimap.width);
    expect(l.rects.bars.x + l.rects.bars.width).toBeLessThan(l.rects.weapons.x);
  }
});

test.each([
  [390, 844],
  [480, 600],
  [820, 390],
])('phone %px%p: bars where a desktop has them when there is no room between', (w, h) => {
  for (const insets of [{}, { top: 47, bottom: 34, left: 5, right: 7 }]) {
    const l = layoutOf(view(w, h, 1), 'phone', insets);
    const desktop = layoutOf(view(w, h, 1), 'desktop', insets);
    expect(l.rects.bars).toEqual(desktop.rects.bars);
    expect(l.offsets.bars).toEqual(desktop.offsets.bars);
    expect(l.slide).toBe('bottom');
    // Only an upright view moves the pause button and narrows the large map.
    if (w > h) expect(l).toEqual(desktop);
  }
});

test.each([
  [390, 844],
  [360, 640],
])('upright phone %px%p: pause above the bars, the large map inside the view', (w, h) => {
  const insets = { top: 47, bottom: 34 };
  const l = layoutOf(view(w, h, 1), 'phone', insets);
  const desktop = layoutOf(view(w, h, 1), 'desktop', insets);
  const { pause, bars, weapons } = l.rects;
  expect(pause.y + pause.height).toBeCloseTo(bars.y - 8, 9);
  // A comfortable tap, with the right edge of the small button.
  expect([pause.width, pause.height]).toEqual([48, 48]);
  expect(pause.x + pause.width).toBe(desktop.rects.pause.x + desktop.rects.pause.width);
  expect(pause.y).toBeGreaterThan(weapons.y + weapons.height);
  // The compact map's margin at each side.
  expect(l.largeMapWidth).toBeCloseTo(w - 2 * l.rects.minimap.x, 9);
  // A desktop window of the same shape is as it was.
  expect(desktop.rects.pause.y).toBe(h - 34 - 40);
  expect(desktop.largeMapWidth).toBeCloseTo(401.45, 9);
});

test('upright phone: bars above the bottom inset, clear of the top groups', () => {
  const l = layoutOf(view(390, 844, 1), 'phone', { bottom: 34 }, fireLayout(5).secondaryHeight);
  const bars = l.rects.bars;
  // The margin below the panel is that of the 550x450 layout.
  const below = SIMULATION_BOX.height - (LIFE_REST_Y + bars.height);
  expect(bars.y + bars.height).toBeCloseTo(844 - 34 - below, 9);
  expect(bars.x).toBeCloseTo(12.85, 9);
  expect(bars.x + bars.width).toBeCloseTo(390 - 12.85, 9);
  for (const r of [l.rects.minimap, l.rects.weapons])
    expect(bars.y).toBeGreaterThan(r.y + r.height);
  expect(l.slideDistance.bars).toBeCloseTo(844 - bars.y, 9);
});

test.each([4, 5])('%p weapon rows and a secondary fit the weapon rectangle', (rows) => {
  const l = layoutOf(view(390, 844, 1), 'phone', {}, fireLayout(rows).secondaryHeight);
  // The secondary panel's bottom as hud-view.ts draws it.
  const drawnBottom = HUD.fire.y + 42.45 + 15.4 * (rows - 1) + 12;
  expect(l.rects.weapons.y + l.rects.weapons.height).toBeCloseTo(drawnBottom, 9);
});

test('phone: insets move the top row, bars between included', () => {
  const l = layoutOf(view(900, 390, 1), 'phone', { top: 30, left: 40, right: 10 });
  expect(l.slide).toBe('top');
  expect(l.rects.minimap.y).toBe(12.5 + 30);
  expect(l.rects.bars.y).toBeCloseTo(l.rects.minimap.y, 9);
  expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo((40 + 890) / 2, 9);
});

/** Where the panels are drawn at slide progress p, by the module comment's formulas. */
const barsTopAt = (l: HudLayout, p: number) =>
  LIFE_REST_Y + l.offsets.bars.y + (l.slide === 'top' ? -1 : 1) * p * l.slideDistance.bars;
const weaponsTopAt = (l: HudLayout, p: number) => l.rects.weapons.y - p * l.slideDistance.weapons;

test.each([
  ['phone, bars at the bottom', view(390, 844, 1), 'phone', {}],
  ['phone, at the bottom with a bottom inset', view(390, 844, 1), 'phone', { bottom: 34 }],
  ['phone, bars between with a top inset', view(844, 390, 1), 'phone', { top: 47 }],
  ['desktop', view(1920, 1080, 2), 'desktop', {}],
  ['desktop with a bottom inset', view(1920, 1080, 2), 'desktop', { bottom: 34 }],
] as const)('hidden panels are fully off the view: %s', (_n, v, kind, insets) => {
  const l = layoutOf(v, kind, insets);
  expect(barsTopAt(l, 0)).toBeCloseTo(l.rects.bars.y, 9);
  if (l.slide === 'top') expect(barsTopAt(l, 1) + l.rects.bars.height).toBeCloseTo(0, 9);
  else expect(barsTopAt(l, 1)).toBeCloseTo(v.visible.height, 9);
  expect(weaponsTopAt(l, 1) + l.rects.weapons.height).toBeCloseTo(0, 9);
});

test('the slide progress from hud.ts runs from 0 at rest to 1 when hidden', () => {
  const state = new HudState();
  const bars = { life: 1, maxLife: 1, growth: 0, growthLength: 1 };
  const height = fireLayout(4).secondaryHeight;
  const progress = () => [
    (state.lifeY - LIFE_REST_Y) / 100,
    (HUD.fire.y - state.fireY) / (100 + height),
  ];
  state.revealFire();
  for (let frame = 0; frame < 60; frame++) state.advance(bars, height);
  for (const p of progress()) expect(p).toBeCloseTo(0, 3);
  for (let frame = 0; frame < 150; frame++) state.advance(bars, height);
  for (const p of progress()) expect(p).toBeCloseTo(1, 3);
});

test('a 195 px wide view: finite, no negative sizes, groups inside, overlap accepted', () => {
  for (const kind of ['desktop', 'phone'] as const) {
    const l = layoutOf(view(390, 844, 2), kind, { left: 5, right: 5 });
    expect(allNumbers(l).every(Number.isFinite)).toBe(true);
    for (const r of Object.values(l.rects)) {
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
    }
    for (const key of ['minimap', 'weapons', 'pause'] as const)
      expect(inside(l.rects[key], 195, 422)).toBe(true);
    // The minimap and the weapon panel overlap here.
    expect(l.rects.minimap.x + l.rects.minimap.width).toBeGreaterThan(l.rects.weapons.x);
  }
});

test('degenerate views and weapon panel heights give finite offsets', () => {
  for (const w of [0, NaN, 1, 100000]) {
    const l = layoutOf(view(w, w, 1), 'phone', {}, NaN);
    expect(allNumbers(l).every(Number.isFinite)).toBe(true);
  }
});

test('with the developer tools off the weapon panel and the bars are exactly where they were', () => {
  for (const [, v] of sizes)
    for (const kind of ['desktop', 'phone'] as const) {
      const off = hudLayout(v, kind, ONE_ROW, { left: 3, right: 5 }, false);
      const plain = hudLayout(v, kind, ONE_ROW, { left: 3, right: 5 });
      expect(off).toEqual(plain);
      expect(off.devToolsRect).toBeNull();
      expect(off.offsets.weapons).toEqual({ x: v.visible.width - SIMULATION_BOX.width - 5, y: 0 });
    }
  const desktop = hudLayout(viewGeometry(), 'desktop', ONE_ROW);
  expect(desktop.offsets.weapons).toEqual({ x: 0, y: 0 });
  expect(desktop.offsets.bars).toEqual({ x: 0, y: 0 });
});

test('with the developer tools on they take the weapon panel place and it moves left', () => {
  for (const [, v] of sizes)
    for (const kind of ['desktop', 'phone'] as const) {
      const off = hudLayout(v, kind, ONE_ROW);
      const on = hudLayout(v, kind, ONE_ROW, {}, true);
      const tools = on.devToolsRect!;
      // Same right edge and top as the weapon panel had; the panel ends before the buttons start.
      expect(tools.x + tools.width).toBeCloseTo(off.rects.weapons.x + off.rects.weapons.width);
      expect(tools.y).toBeCloseTo(off.rects.weapons.y);
      expect(on.rects.weapons.x + on.rects.weapons.width).toBeLessThan(tools.x);
      expect(on.rects.weapons.y).toBe(off.rects.weapons.y);
      expect(on.rects.weapons.width).toBe(off.rects.weapons.width);
      expect(inside({ ...tools, height: 1 }, v.visible.width, v.visible.height)).toBe(true);
    }
});
