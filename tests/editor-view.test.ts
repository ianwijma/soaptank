import { expect, test } from 'bun:test';
import { BOSSES, ENEMIES } from '../src/game/data/catalog';
import { CLASS_RINGS } from '../src/game/core/constants';
import type { TankPart } from '../src/game/core/types';
import {
  DEFAULT_VIEW,
  FIT_PADDING,
  PAN_LIMIT,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEPS,
  centerOn,
  clampZoom,
  fitTank,
  fitView,
  minimapFrame,
  minimapToTank,
  panBy,
  partsBounds,
  ringBounds,
  screenToTank,
  stepZoom,
  tankToMinimap,
  tankToScreen,
  visibleBounds,
  zoomAround,
  zoomByFactor,
  zoomPercent,
  zoomStep,
  type EditorView,
} from '../src/game/core/editor-view';

const viewport = { width: 800, height: 600 };
const part = (x: number, y: number, radius = 10, scale = 1): TankPart => ({
  key: `${x}_${y}`,
  type: 1003,
  twin: '',
  x,
  y,
  rotation: 0,
  scale,
  radius,
});
const spiral = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    part(Math.cos(i) * (5 + i * 1.7), Math.sin(i) * (5 + i * 1.7), 8, 1 + (i % 3) * 0.2),
  );
const onScreen = (parts: readonly TankPart[], view: EditorView) =>
  parts.every((p) => {
    const reach = p.radius * p.scale * view.zoom,
      at = tankToScreen(view, viewport, p);
    return (
      at.x - reach >= -1e-6 &&
      at.y - reach >= -1e-6 &&
      at.x + reach <= viewport.width + 1e-6 &&
      at.y + reach <= viewport.height + 1e-6
    );
  });

test('screen and tank coordinates round trip, also zoomed and panned', () => {
  for (const view of [
    DEFAULT_VIEW,
    { zoom: 2.5, centerX: -37.25, centerY: 12.5 },
    { zoom: ZOOM_MIN, centerX: 400, centerY: -300 },
    { zoom: ZOOM_MAX, centerX: 0.01, centerY: 1999.99 },
  ]) {
    for (const point of [
      { x: 0, y: 0 },
      { x: 175, y: -175 },
      { x: -12.35, y: 0.07 },
    ]) {
      const back = screenToTank(view, viewport, tankToScreen(view, viewport, point));
      expect(back.x).toBeCloseTo(point.x, 9);
      expect(back.y).toBeCloseTo(point.y, 9);
    }
    const screen = { x: 123.5, y: 456.25 },
      tank = tankToScreen(view, viewport, screenToTank(view, viewport, screen));
    expect(tank.x).toBeCloseTo(screen.x, 9);
    expect(tank.y).toBeCloseTo(screen.y, 9);
  }
});

test('the view centre sits in the middle of the viewport and y points down on both sides', () => {
  const view = { zoom: 2, centerX: 10, centerY: 20 };
  expect(tankToScreen(view, viewport, { x: 10, y: 20 })).toEqual({ x: 400, y: 300 });
  expect(tankToScreen(view, viewport, { x: 11, y: 21 })).toEqual({ x: 402, y: 302 });
  expect(visibleBounds(view, viewport)).toEqual({ xMin: -190, yMin: -130, xMax: 210, yMax: 170 });
});

test('zoom around a point keeps the tank point under it fixed', () => {
  let view: EditorView = { zoom: 1.5, centerX: 33.3, centerY: -81.7 };
  const cursor = { x: 640, y: 90 },
    anchor = screenToTank(view, viewport, cursor);
  for (const factor of [1.1, 1.1, 0.5, 3, 0.9, 1.25]) {
    view = zoomByFactor(view, viewport, cursor, factor);
    const at = tankToScreen(view, viewport, anchor);
    expect(at.x).toBeCloseTo(cursor.x, 9);
    expect(at.y).toBeCloseTo(cursor.y, 9);
  }
  for (const zoom of [0.25, 0.8, 4, 8]) {
    const next = zoomAround(view, viewport, cursor, zoom),
      at = tankToScreen(next, viewport, anchor);
    expect(next.zoom).toBe(zoom);
    expect(at.x).toBeCloseTo(cursor.x, 9);
    expect(at.y).toBeCloseTo(cursor.y, 9);
  }
});

test('zoom stays between the limits, also for factors that overshoot or are not numbers', () => {
  const cursor = { x: 400, y: 300 };
  expect(zoomByFactor(DEFAULT_VIEW, viewport, cursor, 1000).zoom).toBe(ZOOM_MAX);
  expect(zoomByFactor(DEFAULT_VIEW, viewport, cursor, 0.0001).zoom).toBe(ZOOM_MIN);
  expect(zoomByFactor(DEFAULT_VIEW, viewport, cursor, Number.NaN).zoom).toBe(1);
  expect(clampZoom(Number.NaN)).toBe(1);
  expect(clampZoom(-3)).toBe(ZOOM_MIN);
  expect(clampZoom(Infinity)).toBe(1);
});

test('zoom steps are ordered, reach both limits and move to the next step from between two', () => {
  expect([...ZOOM_STEPS].sort((a, b) => a - b)).toEqual([...ZOOM_STEPS]);
  expect(ZOOM_STEPS[0]).toBe(ZOOM_MIN);
  expect(ZOOM_STEPS.at(-1)).toBe(ZOOM_MAX);
  expect(stepZoom(1, 1)).toBe(1.5);
  expect(stepZoom(1, -1)).toBe(0.75);
  expect(stepZoom(1.2, 1)).toBe(1.5);
  expect(stepZoom(1.2, -1)).toBe(1);
  expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
  expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
  let zoom: number = ZOOM_MIN;
  const seen = [zoom];
  while (stepZoom(zoom, 1) !== zoom) seen.push((zoom = stepZoom(zoom, 1)));
  expect(seen).toEqual([...ZOOM_STEPS]);
});

test('zoom buttons zoom around the viewport centre and the pill shows whole percent', () => {
  const view = { zoom: 1, centerX: 50, centerY: -20 },
    next = zoomStep(view, viewport, 1);
  expect(next).toEqual({ zoom: 1.5, centerX: 50, centerY: -20 });
  expect(zoomPercent(next.zoom)).toBe(150);
  expect(zoomPercent(0.3333)).toBe(33);
  expect(zoomPercent(100)).toBe(800);
});

test('panning moves the tank with the pointer and stays inside the limit', () => {
  const view = { zoom: 2, centerX: 0, centerY: 0 },
    tank = { x: 30, y: 40 },
    before = tankToScreen(view, viewport, tank),
    moved = panBy(view, 25, -10),
    after = tankToScreen(moved, viewport, tank);
  expect(after.x - before.x).toBeCloseTo(25, 9);
  expect(after.y - before.y).toBeCloseTo(-10, 9);
  expect(panBy(view, -1e9, 1e9)).toEqual({ zoom: 2, centerX: PAN_LIMIT, centerY: -PAN_LIMIT });
  expect(panBy(view, Number.NaN, 4)).toEqual({ zoom: 2, centerX: 0, centerY: -2 });
  expect(centerOn(view, { x: 99999, y: -5 })).toEqual({ zoom: 2, centerX: PAN_LIMIT, centerY: -5 });
});

test('fit uses the artwork reach the canvas passes, which can be larger than radius × scale', () => {
  const parts = [part(0, -175, 10.5, 1)],
    plain = fitTank(parts, viewport, 175),
    wide = fitTank(parts, viewport, 175, () => 31.3);
  expect(wide.zoom).toBeLessThan(plain.zoom);
  const top = tankToScreen(wide, viewport, { x: 0, y: -175 - 31.3 });
  expect(top.y).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
  expect(partsBounds(parts, () => 31.3)).toEqual({
    xMin: -31.3,
    yMin: -206.3,
    xMax: 31.3,
    yMax: -143.7,
  });
});

test('fit shows a draft part past the pan limit; pan can only move back from there', () => {
  const far = [part(2100, 0, 10, 1)],
    view = fitTank(far, viewport);
  expect(onScreen(far, view)).toBe(true);
  expect(view.centerX).toBe(2100);
  expect(panBy(view, 100, 0).centerX).toBeLessThan(2100);
  expect(panBy(view, -100, 0).centerX).toBe(2100);
  expect(centerOn(view, { x: 99999, y: 0 }).centerX).toBe(2100);
  expect(centerOn(view, { x: 0, y: 0 }).centerX).toBe(0);
});

test('zoom around a point still holds the point when the view sits at the pan limit', () => {
  const view = { zoom: 1, centerX: PAN_LIMIT, centerY: -PAN_LIMIT },
    cursor = { x: 0, y: 0 },
    anchor = screenToTank(view, viewport, cursor),
    next = zoomAround(view, viewport, cursor, 0.5),
    at = tankToScreen(next, viewport, anchor);
  expect(at.x).toBeCloseTo(0, 9);
  expect(at.y).toBeCloseTo(0, 9);
});

test('bounds of parts include their radius and scale; no parts, no bounds', () => {
  expect(partsBounds([])).toBeNull();
  expect(partsBounds([part(10, -20, 5, 2), part(-30, 4, 1, 1)])).toEqual({
    xMin: -31,
    yMin: -30,
    xMax: 20,
    yMax: 5,
  });
  expect(ringBounds(55)).toEqual({ xMin: -55, yMin: -55, xMax: 55, yMax: 55 });
});

test('fit of a 4-part tank: all parts and the ring are inside, centred, with the padding', () => {
  const tank = ENEMIES.find((t) => t.parts.length === 4);
  expect(tank).toBeDefined();
  const parts = tank!.parts,
    ring = CLASS_RINGS[tank!.classId - 1],
    view = fitTank(parts, viewport, ring);
  expect(onScreen(parts, view)).toBe(true);
  const corner = tankToScreen(view, viewport, { x: -ring, y: -ring });
  expect(corner.y).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
  expect(view.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
  expect(view.zoom).toBeLessThanOrEqual(ZOOM_MAX);
  // the larger the room, the larger the tank; one of the two sides touches the padding
  const bounds = ringBounds(ring),
    fitted = Math.min(
      (viewport.width - 2 * FIT_PADDING) / (bounds.xMax - bounds.xMin),
      (viewport.height - 2 * FIT_PADDING) / (bounds.yMax - bounds.yMin),
    );
  expect(view.zoom).toBeCloseTo(Math.min(fitted, ZOOM_MAX), 9);
});

test('fit of a 94-part tank shows every part and zooms out for it', () => {
  const parts = spiral(94);
  expect(parts.length).toBe(94);
  const view = fitTank(parts, viewport),
    small = fitTank(parts.slice(0, 4), viewport);
  expect(onScreen(parts, view)).toBe(true);
  expect(view.zoom).toBeLessThan(small.zoom);
  const bounds = partsBounds(parts)!;
  expect(view.centerX).toBeCloseTo((bounds.xMin + bounds.xMax) / 2, 9);
  expect(view.centerY).toBeCloseTo((bounds.yMin + bounds.yMax) / 2, 9);
});

test('fit of the largest built-in tanks keeps every part on screen', () => {
  for (const tank of [...ENEMIES, ...BOSSES].filter((t) => t.parts.length >= 60)) {
    const view = fitTank(tank.parts, viewport, CLASS_RINGS[tank.classId - 1]);
    expect(onScreen(tank.parts, view)).toBe(true);
  }
});

test('fit works on a narrow phone viewport and keeps parts past the ring in view', () => {
  const phone = { width: 360, height: 420 },
    parts = [part(0, 0), part(260, 0, 12), part(-40, -300, 12)],
    view = fitTank(parts, phone, 100);
  for (const p of parts) {
    const at = tankToScreen(view, phone, p);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x).toBeLessThanOrEqual(phone.width);
    expect(at.y).toBeGreaterThanOrEqual(0);
    expect(at.y).toBeLessThanOrEqual(phone.height);
  }
});

test('fit of an empty tank is the ring; with nothing at all, or no room, the default view', () => {
  const ring = fitTank([], viewport, 75);
  expect(ring.centerX).toBe(0);
  expect(ring.centerY).toBe(0);
  expect(ring.zoom).toBeCloseTo((600 - 2 * FIT_PADDING) / 150, 9);
  expect(fitTank([], viewport)).toEqual(DEFAULT_VIEW);
  expect(fitView(ringBounds(50), { width: 0, height: 600 })).toEqual(DEFAULT_VIEW);
  expect(fitView(ringBounds(50), { width: Number.NaN, height: 600 })).toEqual(DEFAULT_VIEW);
});

test('fit of a single point or a line does not divide by zero and stays inside the limits', () => {
  const point = fitView({ xMin: 5, yMin: -5, xMax: 5, yMax: -5 }, viewport),
    line = fitView({ xMin: -100, yMin: 3, xMax: 100, yMax: 3 }, viewport);
  expect(point).toEqual({ zoom: 1, centerX: 5, centerY: -5 });
  expect(line.zoom).toBeCloseTo((800 - 2 * FIT_PADDING) / 200, 9);
  expect(line.centerY).toBe(3);
  expect(fitView({ xMin: 0, yMin: 0, xMax: 1, yMax: 1 }, viewport).zoom).toBe(ZOOM_MAX);
  expect(fitView({ xMin: 0, yMin: 0, xMax: 1e6, yMax: 1 }, viewport).zoom).toBe(ZOOM_MIN);
});

test('mini-map frame: whole view over a world that fits, round trip with click to jump', () => {
  const world = ringBounds(175),
    size = { width: 120, height: 120 },
    view = { zoom: 2, centerX: 0, centerY: 0 },
    frame = minimapFrame(view, viewport, world, size);
  // 400 × 300 tank units are seen; the world is 350 wide and fills 120 px: 0.343 px per unit
  expect(frame.x).toBe(0);
  expect(frame.width).toBe(120);
  expect(frame.height).toBeCloseTo((300 / 350) * 120, 9);
  expect(frame.y).toBeCloseTo((120 - frame.height) / 2, 9);

  const zoomed = minimapFrame({ ...view, zoom: 4 }, viewport, world, size);
  expect(zoomed.width).toBeCloseTo((200 / 350) * 120, 9);
  expect(zoomed.x).toBeCloseTo((120 - zoomed.width) / 2, 9);

  for (const point of [
    { x: 0, y: 0 },
    { x: 60, y: 60 },
    { x: 17, y: 101 },
  ]) {
    const tank = minimapToTank(world, size, point),
      back = tankToMinimap(world, size, tank);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  }
  expect(minimapToTank(world, size, { x: 60, y: 60 })).toEqual({ x: 0, y: 0 });
});

test('mini-map frame follows a pan and click to jump centres the frame on the click', () => {
  const world = ringBounds(175),
    size = { width: 100, height: 100 },
    view = { zoom: 4, centerX: 0, centerY: 0 },
    still = minimapFrame(view, viewport, world, size),
    panned = minimapFrame(panBy(view, -200, 0), viewport, world, size);
  expect(panned.x).toBeGreaterThan(still.x);
  expect(panned.width).toBeCloseTo(still.width, 9);
  const click = { x: 55, y: 40 },
    jumped = centerOn(view, minimapToTank(world, size, click)),
    frame = minimapFrame(jumped, viewport, world, size);
  expect(frame.x + frame.width / 2).toBeCloseTo(click.x, 9);
  expect(frame.y + frame.height / 2).toBeCloseTo(click.y, 9);
});

test('mini-map frame is cut at the mini-map edge when the view shows more than the world', () => {
  const world = ringBounds(50),
    size = { width: 100, height: 100 },
    frame = minimapFrame({ zoom: ZOOM_MIN, centerX: 0, centerY: 0 }, viewport, world, size);
  expect(frame).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  const away = minimapFrame({ zoom: 1, centerX: 1000, centerY: 0 }, viewport, world, size);
  expect(away.width).toBe(0);
});
