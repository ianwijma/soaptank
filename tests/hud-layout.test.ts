import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import {
  hudLayout,
  stageInsets,
  type HudLayoutKind,
  type Insets,
  type Rect,
} from '../src/game/core/hud-layout';
import { hudSizes, weaponsHeight } from '../src/game/core/hud-panels';
import { TOUCH_BUTTON_RADIUS, TOUCH_BUTTON_REST_BOTTOM } from '../src/game/core/touch-stick';
import { viewGeometry, windowView } from '../src/game/core/view-geometry';

const view = (width: number, height: number, drawSize: number) =>
  windowView({ width, height, drawSize });
const layoutOf = (
  v: Parameters<typeof hudLayout>[0],
  kind: HudLayoutKind,
  insets: Partial<Insets> = {},
  rows = 1,
) => hudLayout(v, kind, rows, insets);
const sizes = [
  ['1920x1080 at 2', view(1920, 1080, 2)],
  ['390x844 at 1', view(390, 844, 1)],
  ['844x390 at 1', view(844, 390, 1)],
  ['2560x1440 at 0.5', view(2560, 1440, 0.5)],
  ['3440x1440 at 3', view(3440, 1440, 3)],
  ['390x844 at 2', view(390, 844, 2)],
] as const;
const KINDS = ['desktop', 'phone'] as const;
const allNumbers = (value: unknown): number[] =>
  typeof value === 'number'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(allNumbers)
      : [];
const inside = (r: Rect, w: number, h: number) =>
  r.x >= 0 && r.y >= 0 && r.x + r.width <= w + 1e-9 && r.y + r.height <= h + 1e-9;
const apart = (a: Rect, b: Rect) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

test.each(sizes)('every part keeps its distance to its corner on a desktop at %s', (_n, v) => {
  const { width, height } = v.visible,
    { margin, bars, pause, weapons } = hudSizes('desktop'),
    { rects, offsets } = layoutOf(v, 'desktop');
  expect([rects.minimap.x, rects.minimap.y]).toEqual([margin, margin]);
  expect(width - rects.weapons.x - weapons.width).toBeCloseTo(margin, 9);
  expect(rects.weapons.y).toBe(margin);
  expect(rects.bars.x).toBeLessThanOrEqual(margin);
  expect(height - rects.bars.y - bars.height).toBeCloseTo(margin, 9);
  expect(width - rects.pause.x - pause).toBeCloseTo(margin, 9);
  expect(height - rects.pause.y - pause).toBeCloseTo(margin, 9);
  // Centred overlays stay centred on the view.
  expect(offsets.secondaryHelp).toEqual({
    x: (width - SIMULATION_BOX.width) / 2,
    y: (height - SIMULATION_BOX.height) / 2,
  });
});

test('the parts are inside the usual windows and clear of each other, on both devices', () => {
  for (const [w, h, draw, kind] of [
    [1280, 800, 2, 'desktop'],
    [1366, 768, 2, 'desktop'],
    [1920, 1080, 2, 'desktop'],
    [1180, 820, 2, 'desktop'],
    [800, 600, 2, 'desktop'],
    [390, 844, 1, 'phone'],
    [360, 640, 1, 'phone'],
    [320, 568, 1, 'phone'],
    [844, 390, 1, 'phone'],
    [667, 375, 1, 'phone'],
  ] as const) {
    const v = view(w, h, draw),
      { rects } = layoutOf(v, kind, {}, 4),
      all = Object.entries(rects);
    all.forEach(([name, rect], i) => {
      expect(inside(rect, v.visible.width, v.visible.height), `${name} at ${w}x${h}`).toBe(true);
      for (const [other, b] of all.slice(i + 1))
        expect(apart(rect, b), `${name} and ${other} at ${w}x${h}`).toBe(true);
    });
  }
});

test('insets push the parts inward, and bad ones count as zero', () => {
  const v = view(1920, 1080, 2),
    insets = { top: 20, right: 30, bottom: 40, left: 50 },
    plain = layoutOf(v, 'desktop').rects,
    { rects } = layoutOf(v, 'desktop', insets);
  expect([rects.minimap.x, rects.minimap.y]).toEqual([plain.minimap.x + 50, plain.minimap.y + 20]);
  expect([rects.weapons.x, rects.weapons.y]).toEqual([plain.weapons.x - 30, plain.weapons.y + 20]);
  expect([rects.bars.x, rects.bars.y]).toEqual([plain.bars.x + 50, plain.bars.y - 40]);
  expect([rects.pause.x, rects.pause.y]).toEqual([plain.pause.x - 30, plain.pause.y - 40]);
  expect(layoutOf(v, 'desktop', { top: NaN, left: -5, right: Infinity }).rects).toEqual(plain);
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

test('the bars get shorter in a narrow view, down to their least width', () => {
  const { bars, margin, pause, gap } = hudSizes('phone');
  // Upright: the whole width between the margins. On its side the pause button stands beside them.
  expect(layoutOf(view(390, 844, 1), 'phone').rects.bars.width).toBe(390 - 2 * margin);
  expect(layoutOf(view(430, 420, 1), 'phone').rects.bars.width).toBe(
    430 - 2 * margin - pause - gap,
  );
  expect(layoutOf(view(900, 420, 1), 'phone').rects.bars.width).toBe(bars.width);
  const tight = layoutOf(view(300, 600, 1), 'phone').rects.bars;
  expect(tight.width).toBe(bars.least);
  // Room for the panel but not for its margins: the margins give way evenly.
  expect(tight.x).toBeCloseTo(5, 9);
  expect(layoutOf(view(200, 600, 1), 'phone').rects.bars.x).toBe(0);
});

test('phone: the bars are at the top, level with the map, when they fit between', () => {
  for (const [w, h] of [
    [844, 390],
    [1000, 560],
    [1920, 1080],
  ]) {
    const { slide, rects } = layoutOf(view(w!, h!, 1), 'phone');
    expect(slide).toBe('top');
    expect(rects.bars.y).toBe(rects.minimap.y);
    expect(rects.bars.x + rects.bars.width / 2).toBeCloseTo(w! / 2, 9);
    expect(apart(rects.bars, rects.minimap)).toBe(true);
    expect(apart(rects.bars, rects.weapons)).toBe(true);
  }
  // A desktop keeps them at the bottom.
  expect(layoutOf(view(1920, 1080, 1), 'desktop').slide).toBe('bottom');
  expect(layoutOf(view(720, 390, 1), 'phone').slide).toBe('bottom');
});

test.each([
  [390, 844],
  [360, 640],
])('upright phone %px%p: pause above the bars, the large map inside the view', (w, h) => {
  const { gap, margin, pause } = hudSizes('phone'),
    { rects, largeMap, upright } = layoutOf(view(w, h, 1), 'phone', { top: 47, bottom: 34 }, 5);
  expect(upright).toBe(true);
  expect(rects.pause.y + pause).toBeCloseTo(rects.bars.y - gap, 9);
  expect(rects.pause.y).toBeGreaterThan(rects.weapons.y + rects.weapons.height);
  expect(largeMap.width).toBeCloseTo(w - 2 * margin, 9);
  expect(layoutOf(view(w, h, 1), 'desktop').largeMap.width).toBeCloseTo(401.45, 9);
  // Clear of the resting "2ND" button (both are measured from the safe area's bottom).
  expect(h - 34 - rects.pause.y).toBeLessThanOrEqual(
    TOUCH_BUTTON_REST_BOTTOM - TOUCH_BUTTON_RADIUS,
  );
});

test('under the large map the edit button is clear of bars at the bottom, in low views too', () => {
  for (const [w, h, draw, kind, insets] of [
    // A phone on its side with a notch: no room for the bars at the top.
    [844, 390, 1, 'phone', { left: 47, right: 47, bottom: 21 }],
    [667, 375, 1, 'phone', {}],
    [390, 844, 1, 'phone', { top: 47, bottom: 34 }],
    [800, 600, 2, 'desktop', {}],
    [1920, 1080, 2, 'desktop', {}],
  ] as const) {
    const { largeMap, rects, slide } = layoutOf(view(w, h, draw), kind, insets, 4),
      { edit, gap } = hudSizes(kind);
    expect(slide).toBe('bottom');
    expect(largeMap.y + largeMap.height + gap + edit).toBeLessThanOrEqual(rects.bars.y - gap);
    expect(largeMap.height).toBeGreaterThan(rects.minimap.height);
  }
});

test('the weapon panel is as high as its rows', () => {
  for (const kind of KINDS)
    for (const rows of [1, 3, 10])
      expect(layoutOf(view(900, 700, 1), kind, {}, rows).rects.weapons.height).toBe(
        weaponsHeight(kind, rows),
      );
});

test('a 195 px wide view and degenerate ones: finite, no negative sizes', () => {
  for (const kind of KINDS)
    for (const v of [view(390, 844, 2), view(0, 0, 1), view(NaN, NaN, 1), view(1, 1, 1)]) {
      const l = layoutOf(v, kind, { left: 5, right: 5 }, NaN);
      expect(allNumbers(l.rects).every(Number.isFinite)).toBe(true);
      for (const { width, height } of Object.values(l.rects)) {
        expect(width).toBeGreaterThan(0);
        expect(height).toBeGreaterThan(0);
      }
    }
});

test('with the developer tools on they take the weapon panel place and it moves left', () => {
  for (const [, v] of sizes)
    for (const kind of KINDS) {
      const off = hudLayout(v, kind, 1),
        on = hudLayout(v, kind, 1, {}, true),
        tools = on.devToolsRect!;
      expect(off.devToolsRect).toBeNull();
      expect(hudLayout(v, kind, 1, {}, false)).toEqual(off);
      // Same right edge and top as the weapon panel had; the panel ends before the buttons start.
      expect(tools.x + tools.width).toBeCloseTo(off.rects.weapons.x + off.rects.weapons.width);
      expect(tools.y).toBeCloseTo(off.rects.weapons.y);
      expect(on.rects.weapons.x + on.rects.weapons.width).toBeLessThan(tools.x);
      expect(on.rects.weapons.width).toBe(off.rects.weapons.width);
    }
  expect(hudLayout(viewGeometry(), 'desktop', 1, {}, true).devToolsRect).not.toBeNull();
});
