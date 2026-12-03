import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SIMULATION_BOX, VISIBLE_AREA } from '../src/game/core/constants';
import {
  boxToVisible,
  fieldToVisible,
  insideVisible,
  screenToVisible,
  viewGeometry,
  visibleToBox,
  visibleToScreen,
} from '../src/game/core/view-geometry';

const rect = { left: 40, top: 10, width: 1100, height: 900 };
const points = [
  { x: 0, y: 0 },
  { x: 137.5, y: 61.25 },
  { x: VISIBLE_AREA.cx, y: VISIBLE_AREA.cy },
  { x: VISIBLE_AREA.width, y: VISIBLE_AREA.height },
  { x: -80, y: 700 },
  { x: 900, y: -33 },
];

test('defaults are today: the visible area is the simulation box, offset 0', () => {
  const view = viewGeometry();
  expect(view.visible).toBe(VISIBLE_AREA);
  expect(view.box).toBe(SIMULATION_BOX);
  expect(view.boxOffset).toEqual({ x: 0, y: 0 });
  expect(view.zoom).toBe(1);
});

test.each([0.5, 1, 1.5])('visible to box matches the old formula at zoom %p', (zoom) => {
  const view = viewGeometry({ zoom });
  for (const p of points)
    expect(visibleToBox(view, p)).toEqual({
      x: SIMULATION_BOX.cx + (p.x - VISIBLE_AREA.cx) / zoom,
      y: SIMULATION_BOX.cy + (p.y - VISIBLE_AREA.cy) / zoom,
    });
});

test.each([0.5, 1, 1.5])('field to visible matches the old formula at zoom %p', (zoom) => {
  const view = viewGeometry({ zoom }),
    avatar = { x: -12.5, y: 40.75 };
  for (const p of points)
    expect(fieldToVisible(view, p, avatar)).toEqual({
      x: VISIBLE_AREA.cx + (p.x - avatar.x) * zoom,
      y: VISIBLE_AREA.cy + (p.y - avatar.y) * zoom,
    });
});

test('screen to visible matches the old formula, including points outside the element', () => {
  const view = viewGeometry();
  for (const c of [
    { x: 40, y: 10 },
    { x: 590.3, y: 477.7 },
    { x: 5, y: 2000 },
    { x: 1140, y: 910 },
  ])
    expect(screenToVisible(view, rect, c)).toEqual({
      x: ((c.x - rect.left) * VISIBLE_AREA.width) / rect.width,
      y: ((c.y - rect.top) * VISIBLE_AREA.height) / rect.height,
    });
});

test('visible to screen matches the old formula and inverts screen to visible', () => {
  const view = viewGeometry();
  for (const p of points) {
    expect(visibleToScreen(view, rect, p)).toEqual({
      x: rect.left + (p.x * rect.width) / VISIBLE_AREA.width,
      y: rect.top + (p.y * rect.height) / VISIBLE_AREA.height,
    });
    const back = screenToVisible(view, rect, visibleToScreen(view, rect, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  }
});

test('box to visible matches the old formula and inverts visible to box', () => {
  for (const zoom of [0.5, 1, 1.5]) {
    const view = viewGeometry({ zoom });
    for (const p of points) {
      expect(boxToVisible(view, p)).toEqual({
        x: VISIBLE_AREA.cx + (p.x - SIMULATION_BOX.cx) * zoom,
        y: VISIBLE_AREA.cy + (p.y - SIMULATION_BOX.cy) * zoom,
      });
      const back = visibleToBox(view, boxToVisible(view, p));
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  }
});

test('inside the visible area includes the edges and excludes the rest', () => {
  const view = viewGeometry();
  expect(insideVisible(view, { x: 0, y: 0 })).toBe(true);
  expect(insideVisible(view, { x: VISIBLE_AREA.width, y: VISIBLE_AREA.height })).toBe(true);
  expect(insideVisible(view, { x: -0.01, y: 10 })).toBe(false);
  expect(insideVisible(view, { x: 10, y: VISIBLE_AREA.height + 0.01 })).toBe(false);
});

test.each([
  ['wider', { width: 1000, height: SIMULATION_BOX.height }],
  ['taller', { width: SIMULATION_BOX.width, height: 800 }],
  ['both', { width: 1000, height: 800 }],
])('a %s visible area keeps the simulation box centred', (_name, visible) => {
  for (const zoom of [0.5, 1, 1.5]) {
    const view = viewGeometry({ visible, zoom });
    expect(view.visible).toEqual({
      ...visible,
      cx: visible.width / 2,
      cy: visible.height / 2,
    });
    expect(view.boxOffset).toEqual({
      x: (visible.width - SIMULATION_BOX.width) / 2,
      y: (visible.height - SIMULATION_BOX.height) / 2,
    });
    // The centre of the view is the centre of the box, at any zoom.
    expect(visibleToBox(view, { x: view.visible.cx, y: view.visible.cy })).toEqual({
      x: SIMULATION_BOX.cx,
      y: SIMULATION_BOX.cy,
    });
    expect(boxToVisible(view, { x: SIMULATION_BOX.cx, y: SIMULATION_BOX.cy })).toEqual({
      x: view.visible.cx,
      y: view.visible.cy,
    });
    // At zoom 1 the box's corners land on the box offset.
    if (zoom === 1) expect(boxToVisible(view, { x: 0, y: 0 })).toEqual(view.boxOffset);
  }
});

test('screen to visible follows a different visible size', () => {
  const view = viewGeometry({ visible: { width: 1000, height: 800 } });
  expect(
    screenToVisible(view, { left: 0, top: 0, width: 500, height: 400 }, { x: 250, y: 200 }),
  ).toEqual({
    x: 500,
    y: 400,
  });
});

// The rules compute in the simulation box and never read the visible area or its geometry.
function* sourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(path);
    else if (/\.tsx?$/.test(entry.name)) yield path;
  }
}

test('nothing under src/game/simulation reads the visible area or view geometry', () => {
  const simulation = join(resolve(import.meta.dir, '..'), 'src', 'game', 'simulation');
  const offenders = [...sourceFiles(simulation)].filter((file) =>
    /VISIBLE_AREA|view-geometry|viewGeometry/.test(readFileSync(file, 'utf8')),
  );
  expect(offenders).toEqual([]);
});
