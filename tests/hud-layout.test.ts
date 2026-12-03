import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import { hudLayout, type HudLayout } from '../src/game/core/hud-layout';
import { viewGeometry, windowView } from '../src/game/core/view-geometry';

const view = (width: number, height: number, drawSize: number) =>
  windowView({ width, height, drawSize });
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
  const layout = hudLayout(viewGeometry(), 'desktop');
  for (const group of groups)
    expect(layout.offsets[group as keyof HudLayout['offsets']]).toEqual({ x: 0, y: 0 });
  expect(layout.slide).toBe('bottom');
  expect(layout.barsFit).toBe(true);
  expect(layout.rects.bars.x).toBeCloseTo(12.85, 9);
  expect(layout.rects.bars).toMatchObject({ y: 396, width: 524.2, height: 43 });
  expect(layout.rects.weapons.x).toBeCloseTo(414.2, 9);
  expect(layout.rects.pause).toEqual({ x: 512, y: 410, width: 24, height: 24 });
});

test.each(sizes)('corner groups keep their corner distance on desktop at %s', (_n, v) => {
  const { width, height } = v.visible;
  const base = hudLayout(viewGeometry(), 'desktop');
  const l = hudLayout(v, 'desktop');
  const right = (r: { x: number; width: number }) => width - (r.x + r.width);
  const baseRight = (r: { x: number; width: number }) => SIMULATION_BOX.width - (r.x + r.width);
  expect(l.rects.minimap.x).toBe(base.rects.minimap.x);
  expect(l.rects.minimap.y).toBe(base.rects.minimap.y);
  expect(l.rects.bars.x).toBe(base.rects.bars.x);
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
    const l = hudLayout(v, 'desktop');
    if (v.visible.width < 600) continue;
    for (const r of Object.values(l.rects))
      expect(inside(r, v.visible.width, v.visible.height)).toBe(true);
  }
});

test('insets push groups inward', () => {
  const v = view(1920, 1080, 2);
  const insets = { top: 20, right: 30, bottom: 40, left: 50 };
  const plain = hudLayout(v, 'desktop');
  const l = hudLayout(v, 'desktop', insets);
  expect(l.offsets.minimap).toEqual({ x: plain.offsets.minimap.x + 50, y: 20 });
  expect(l.offsets.editSlider).toEqual(l.offsets.minimap);
  expect(l.offsets.weapons).toEqual({ x: plain.offsets.weapons.x - 30, y: 20 });
  expect(l.offsets.bars).toEqual({ x: 50, y: plain.offsets.bars.y - 40 });
  expect(l.offsets.pause).toEqual({ x: plain.offsets.pause.x - 30, y: plain.offsets.pause.y - 40 });
  expect(l.rects.minimap.x).toBe(plain.rects.minimap.x + 50);
  // Bad insets count as zero.
  const bad = hudLayout(v, 'desktop', { top: NaN, left: -5, right: Infinity });
  expect(bad.offsets).toEqual(plain.offsets);
});

test('phone: bars centred at the top, level with the minimap, when they fit between', () => {
  for (const [w, h] of [
    [844, 390],
    [1920, 1080],
  ]) {
    const v = view(w, h, 1);
    const l = hudLayout(v, 'phone');
    expect(l.barsBelow).toBe(false);
    expect(l.barsFit).toBe(true);
    expect(l.slide).toBe('top');
    expect(l.rects.bars.y).toBe(l.rects.minimap.y);
    expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo(w / 2, 9);
    expect(l.rects.bars.x).toBeGreaterThan(l.rects.minimap.x + l.rects.minimap.width);
    expect(l.rects.bars.x + l.rects.bars.width).toBeLessThan(l.rects.weapons.x);
  }
});

test('phone: below the minimap and weapon panel when there is no room between', () => {
  // Fallback applies below this visible width at the default margins (computed in the report).
  const l = hudLayout(view(800, 390, 1), 'phone');
  expect(l.barsBelow).toBe(true);
  expect(l.barsFit).toBe(true);
  expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo(400, 9);
  const taller = Math.max(
    l.rects.minimap.y + l.rects.minimap.height,
    l.rects.weapons.y + l.rects.weapons.height,
  );
  expect(l.rects.bars.y).toBe(taller + l.rects.minimap.y);
  // A tall weapon panel pushes it further down.
  const tall = hudLayout(view(800, 390, 1), 'phone', {}, 9);
  expect(tall.rects.bars.y).toBe(tall.rects.weapons.y + tall.rects.weapons.height + 12.5);
  // The switch happens between 800 and 830 px wide.
  const widths = [800, 810, 820, 821, 822, 830].map((w) => hudLayout(view(w, 390, 1), 'phone'));
  expect(widths.map((x) => x.barsBelow)).toEqual([true, true, true, false, false, false]);
});

test('phone: insets move the top row and the fallback with it', () => {
  const l = hudLayout(view(800, 390, 1), 'phone', { top: 30, left: 40, right: 10 });
  expect(l.rects.minimap.y).toBe(12.5 + 30);
  expect(l.rects.bars.y).toBeGreaterThan(l.rects.minimap.y + l.rects.minimap.height);
  expect(l.rects.bars.x + l.rects.bars.width / 2).toBeCloseTo((40 + 790) / 2, 9);
});

test('phone: a view narrower than the bars panel left-aligns it and says it does not fit', () => {
  for (const [w, h, d] of [
    [390, 844, 1],
    [390, 844, 2],
  ]) {
    const l = hudLayout(view(w, h, d), 'phone');
    expect(l.barsBelow).toBe(true);
    expect(l.barsFit).toBe(false);
    expect(l.rects.bars.x).toBe(0);
    expect(l.rects.bars.y).toBeGreaterThan(l.rects.minimap.y);
    expect(allNumbers(l).every(Number.isFinite)).toBe(true);
    // The other groups stay inside the view.
    for (const key of ['minimap', 'weapons', 'pause'] as const)
      expect(inside(l.rects[key], w / d, h / d)).toBe(true);
  }
});

test('a 195 px wide view: finite, no negative sizes, groups inside, overlap accepted', () => {
  for (const kind of ['desktop', 'phone'] as const) {
    const v = view(390, 844, 2);
    const l = hudLayout(v, kind, { left: 5, right: 5 });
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

test('degenerate views and weapon row counts give finite offsets', () => {
  for (const w of [0, NaN, 1, 100000]) {
    const l = hudLayout(view(w, w, 1), 'phone', {}, NaN);
    expect(allNumbers(l).every(Number.isFinite)).toBe(true);
  }
  expect(allNumbers(hudLayout(viewGeometry(), 'phone', {}, 99)).every(Number.isFinite)).toBe(true);
});
