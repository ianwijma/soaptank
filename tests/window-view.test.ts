import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import {
  boxRectInVisible,
  boxToVisible,
  coverRect,
  cssPixelsPerStagePixel,
  SHAKE_MARGIN,
  stageScale,
  viewAtScale,
  fieldToVisible,
  insideVisible,
  outsideVisible,
  radarRing,
  screenToVisible,
  viewGeometry,
  visibleToBox,
  visibleToScreen,
  windowView,
} from '../src/game/core/view-geometry';

const cases = [
  ['1920x1080 at 2', 1920, 1080, 2, 960, 540],
  ['390x844 at 1', 390, 844, 1, 390, 844],
  ['844x390 at 1', 844, 390, 1, 844, 390],
  ['2560x1440 at 0.5', 2560, 1440, 0.5, 5120, 2880],
  ['3440x1440 at 3', 3440, 1440, 3, 3440 / 3, 480],
  ['390x844 at 2', 390, 844, 2, 195, 422],
] as const;

test.each(cases)('window view %s', (_name, width, height, drawSize, vw, vh) => {
  const view = windowView({ width, height, drawSize });
  expect(view.visible.width).toBe(vw);
  expect(view.visible.height).toBe(vh);
  expect(view.visible.cx).toBe(vw / 2);
  expect(view.visible.cy).toBe(vh / 2);
  expect(view.zoom).toBe(1);
  expect(view.drawSize).toBe(drawSize);
  expect(view.box).toBe(SIMULATION_BOX);
  // The centre of the view is the centre of the box.
  const centre = { x: view.visible.cx, y: view.visible.cy };
  expect(visibleToBox(view, centre)).toEqual({ x: SIMULATION_BOX.cx, y: SIMULATION_BOX.cy });
  expect(boxToVisible(view, { x: SIMULATION_BOX.cx, y: SIMULATION_BOX.cy })).toEqual(centre);
  // The box corners: half the spare size in, negative when the view is smaller.
  const rect = boxRectInVisible(view);
  const spare = { x: (vw - SIMULATION_BOX.width) / 2, y: (vh - SIMULATION_BOX.height) / 2 };
  expect(rect).toEqual({
    left: spare.x,
    top: spare.y,
    width: SIMULATION_BOX.width,
    height: SIMULATION_BOX.height,
  });
  expect(boxToVisible(view, { x: 0, y: 0 })).toEqual({ x: spare.x, y: spare.y });
  expect(boxToVisible(view, { x: SIMULATION_BOX.width, y: SIMULATION_BOX.height })).toEqual({
    x: spare.x + SIMULATION_BOX.width,
    y: spare.y + SIMULATION_BOX.height,
  });
  expect(rect.left < 0).toBe(vw < SIMULATION_BOX.width);
  expect(rect.top < 0).toBe(vh < SIMULATION_BOX.height);
  // Screen, visible, box and back.
  const element = { left: 7, top: 3, width, height };
  expect(cssPixelsPerStagePixel(view, element)).toBeCloseTo(drawSize, 9);
  for (const client of [
    { x: 7, y: 3 },
    { x: 7 + width / 3, y: 3 + height / 7 },
    { x: 7 + width, y: 3 + height },
    { x: -20, y: 5000 },
  ]) {
    const visible = screenToVisible(view, element, client);
    const box = visibleToBox(view, visible);
    const back = visibleToScreen(view, element, boxToVisible(view, box));
    expect(back.x).toBeCloseTo(client.x, 6);
    expect(back.y).toBeCloseTo(client.y, 6);
  }
  // Field points keep the avatar at the centre.
  expect(fieldToVisible(view, { x: 40, y: -9 }, { x: 40, y: -9 })).toEqual(centre);
  // Edges and corners of the view count as inside, and a point past them as outside.
  expect(insideVisible(view, { x: 0, y: 0 })).toBe(true);
  expect(insideVisible(view, { x: vw, y: vh })).toBe(true);
  expect(insideVisible(view, { x: vw + 1, y: 0 })).toBe(false);
  expect(outsideVisible(view, { x: vw + 1, y: 0 })).toBe(true);
  expect(outsideVisible(view, { x: vw, y: vh })).toBe(false);
  expect(outsideVisible(view, { x: -1, y: vh / 2 })).toBe(true);
});

test('a view smaller than the box in one axis only', () => {
  const view = windowView({ width: 1200, height: 800, drawSize: 2 }); // 600x400
  expect(boxRectInVisible(view).left).toBe(25);
  expect(boxRectInVisible(view).top).toBe(-25);
});

test.each([0, -5, NaN, Infinity])('a degenerate window size %p falls back to the box', (bad) => {
  const both = windowView({ width: bad, height: bad, drawSize: 2 });
  expect(both.visible).toEqual({ ...SIMULATION_BOX });
  const one = windowView({ width: 1000, height: bad, drawSize: 2 });
  expect(one.visible.width).toBe(500);
  expect(one.visible.height).toBe(SIMULATION_BOX.height);
});

test.each([
  [0, 0.25],
  [0.01, 0.25],
  [-1, 0.25],
  [99, 3],
  [Infinity, 3],
  [NaN, 2],
])('draw size %p is clamped to %p', (given, drawSize) => {
  const view = windowView({ width: 1920, height: 1080, drawSize: given });
  expect(view.drawSize).toBe(drawSize);
  expect(view.visible.width).toBe(1920 / drawSize);
  expect(view.visible.height).toBe(1080 / drawSize);
});

test('the existing constructor still defaults to the simulation box', () => {
  expect(viewGeometry().visible.width).toBe(SIMULATION_BOX.width);
  expect(boxRectInVisible(viewGeometry())).toEqual({
    left: 0,
    top: 0,
    width: SIMULATION_BOX.width,
    height: SIMULATION_BOX.height,
  });
});

test('the radar ring is 200 to 220 at the box size and follows the smaller half-size', () => {
  expect(radarRing(viewGeometry())).toEqual({ inner: 200, outer: 220 });
  expect(radarRing(windowView({ width: 1920, height: 1080, drawSize: 2 }))).toEqual({
    inner: 245,
    outer: 265,
  });
  expect(radarRing(windowView({ width: 390, height: 844, drawSize: 1 }))).toEqual({
    inner: 170,
    outer: 190,
  });
  expect(radarRing(windowView({ width: 844, height: 390, drawSize: 1 }))).toEqual({
    inner: 170,
    outer: 190,
  });
  expect(radarRing(windowView({ width: 390, height: 844, drawSize: 2 }))).toEqual({
    inner: 72.5,
    outer: 92.5,
  });
  expect(radarRing(windowView({ width: 2560, height: 1440, drawSize: 0.5 }))).toEqual({
    inner: 1415,
    outer: 1435,
  });
  expect(radarRing(windowView({ width: 3440, height: 1440, drawSize: 3 }))).toEqual({
    inner: 215,
    outer: 235,
  });
  expect(radarRing(windowView({ width: 30, height: 30, drawSize: 1 }))).toEqual({
    inner: 0,
    outer: 10,
  });
});

test('a view at a scale that is no draw-size step is not clamped; windowView is one at a step', () => {
  const fit = 390 / 550,
    view = viewAtScale({ width: 390, height: 844, scale: fit });
  expect(view.drawSize).toBe(fit);
  expect(view.visible.width).toBeCloseTo(550, 9);
  expect(view.visible.height).toBeCloseTo(844 / fit, 9);
  expect(viewAtScale({ width: 1920, height: 1080, scale: 2 })).toEqual(
    windowView({ width: 1920, height: 1080, drawSize: 2 }),
  );
});

test.each([
  // [window, draw size, game scale, fixed-layout scale]
  ['1920x1080 desktop', 1920, 1080, 2, 2, 2],
  ['2560x1080 ultrawide', 2560, 1080, 2, 2, 2],
  ['1366x768 desktop', 1366, 768, 2, 2, 1366 / 550 > 768 / 450 ? 768 / 450 : 1366 / 550],
  ['600x400 small window', 600, 400, 2, 2, 400 / 450],
  ['390x844 phone', 390, 844, 1, 1, 390 / 550],
  ['844x390 phone, landscape', 844, 390, 1, 1, 390 / 450],
])('scale per screen: %s', (_name, width, height, drawSize, game, fixed) => {
  // The game is laid out at exactly the draw size, whatever the window; a 550x450 layout at
  // min(draw size, fit).
  expect(stageScale({ width, height, drawSize, game: true })).toBe(game);
  expect(stageScale({ width, height, drawSize, game: false })).toBeCloseTo(fixed, 12);
  // Either way the box is centred and the view reaches the window's edges.
  for (const isGame of [true, false]) {
    const scale = stageScale({ width, height, drawSize, game: isGame }),
      view = viewAtScale({ width, height, scale });
    expect(view.visible.width * scale).toBeCloseTo(width, 9);
    expect(view.visible.height * scale).toBeCloseTo(height, 9);
  }
});

test('the 550x450 layout always fits its window, and the game does not shrink to fit', () => {
  const fixed = viewAtScale({
    width: 390,
    height: 844,
    scale: stageScale({ width: 390, height: 844, drawSize: 1, game: false }),
  });
  expect(fixed.visible.width).toBeGreaterThanOrEqual(550 - 1e-9);
  const game = viewAtScale({
    width: 390,
    height: 844,
    scale: stageScale({ width: 390, height: 844, drawSize: 1, game: true }),
  });
  // A phone just sees less: 390 stage pixels, narrower than the box.
  expect(game.visible.width).toBe(390);
  expect(boxRectInVisible(game).left).toBe(-80);
});

test('a 550x450 layout fits inside the safe area on both sides; the game ignores it', () => {
  const insets = { top: 47, right: 0, bottom: 34, left: 0 },
    landscape = { top: 0, right: 47, bottom: 21, left: 47 };
  // The box stays centred, so the larger inset of an axis counts twice.
  expect(
    stageScale({ width: 844, height: 390, drawSize: 1, game: false, insets: landscape }),
  ).toBeCloseTo((390 - 2 * 21) / 450, 12);
  expect(stageScale({ width: 390, height: 844, drawSize: 1, game: false, insets })).toBeCloseTo(
    390 / 550,
    12,
  );
  expect(stageScale({ width: 844, height: 390, drawSize: 1, game: true, insets: landscape })).toBe(
    1,
  );
});

test('a degenerate window gives the draw size', () => {
  expect(stageScale({ width: 0, height: 0, drawSize: 2, game: false })).toBe(2);
  expect(stageScale({ width: NaN, height: 100, drawSize: 2, game: false })).toBe(2);
});

test('flashes and screen effects cover the visible area, plus the shake margin when asked', () => {
  const box = viewGeometry(),
    wide = windowView({ width: 1920, height: 1080, drawSize: 2 }),
    narrow = windowView({ width: 390, height: 844, drawSize: 1 });
  expect(coverRect(box)).toEqual({ left: -275, top: -225, width: 550, height: 450 });
  expect(coverRect(box, SHAKE_MARGIN)).toEqual({ left: -315, top: -265, width: 630, height: 530 });
  expect(coverRect(wide)).toEqual({ left: -480, top: -270, width: 960, height: 540 });
  expect(coverRect(wide, SHAKE_MARGIN)).toEqual({
    left: -520,
    top: -310,
    width: 1040,
    height: 620,
  });
  expect(coverRect(narrow)).toEqual({ left: -195, top: -422, width: 390, height: 844 });
  // Centred on the view's centre, which is the box's centre.
  for (const view of [wide, narrow]) {
    const rect = coverRect(view, SHAKE_MARGIN);
    expect(rect.left + rect.width / 2).toBe(0);
    expect(rect.top + rect.height / 2).toBe(0);
  }
});
