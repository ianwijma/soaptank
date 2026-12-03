import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { SIMULATION_BOX, VISIBLE_AREA } from '../src/game/core/constants';
import {
  boxToVisible,
  fieldToVisible,
  insideVisible,
  outsideVisible,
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

test('defaults are today: the visible area is the simulation box', () => {
  const view = viewGeometry();
  expect(view.visible).toBe(VISIBLE_AREA);
  expect(view.box).toBe(SIMULATION_BOX);
  expect(view.zoom).toBe(1);
  expect(visibleToBox(view, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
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
    // The centre of the view is the centre of the box, at any zoom.
    expect(visibleToBox(view, { x: view.visible.cx, y: view.visible.cy })).toEqual({
      x: SIMULATION_BOX.cx,
      y: SIMULATION_BOX.cy,
    });
    expect(boxToVisible(view, { x: SIMULATION_BOX.cx, y: SIMULATION_BOX.cy })).toEqual({
      x: view.visible.cx,
      y: view.visible.cy,
    });
    // At zoom 1 the box's top left is half the spare width and height in from the area's.
    if (zoom === 1) {
      const corner = {
        x: (visible.width - SIMULATION_BOX.width) / 2,
        y: (visible.height - SIMULATION_BOX.height) / 2,
      };
      expect(boxToVisible(view, { x: 0, y: 0 })).toEqual(corner);
      expect(visibleToBox(view, corner)).toEqual({ x: 0, y: 0 });
    }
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

test('the radar check matches the old expression at and around the edges', () => {
  const old = (p: { x: number; y: number }) =>
    Math.abs(p.x - 275) > 275 || Math.abs(p.y - 225) > 225;
  const xs = [-1, -0.01, -1e-13, -1e-20, 0, 275, 550, 550 + 1e-13, 550.01, NaN, Infinity];
  const ys = [-1, -0.01, -1e-13, -1e-20, 0, 225, 450, 450 + 1e-13, 450.01, NaN, -Infinity];
  const view = viewGeometry();
  for (const x of xs)
    for (const y of ys) expect(outsideVisible(view, { x, y })).toBe(old({ x, y }));
  expect(outsideVisible(view, { x: 0, y: 0 })).toBe(false);
  expect(outsideVisible(view, { x: 550, y: 450 })).toBe(false);
  expect(outsideVisible(view, { x: 550.01, y: 225 })).toBe(true);
  expect(outsideVisible(view, { x: 275, y: -0.01 })).toBe(true);
  // Zoom moves the point (through fieldToVisible), not the edges.
  for (const zoom of [0.5, 1, 1.5])
    expect(outsideVisible(viewGeometry({ zoom }), { x: 550.01, y: 225 })).toBe(true);
});

// The rules compute in the simulation box and never read the visible area or its geometry.
const root = resolve(import.meta.dir, '..');
const core = join(root, 'src', 'game', 'core');
// The files that declare the visible area and its geometry; reading them is what is looked for.
const geometry = join(core, 'view-geometry.ts');
const declaring = [join(core, 'constants.ts'), geometry];
// The one known exception: drawing-only HUD state that the World holds and hands `viewZoom` and
// `viewArea` (the visible area the browser sets, a plain drawing-only property). The World itself
// names neither the geometry module nor its functions; it only passes the two numbers on.
const allowed = ['src/game/core/tactical-hud.ts'];

// Relative and `@/` specifiers, resolved as in tests/layer-imports.test.ts; packages are skipped.
function importsOf(file: string, source: string): string[] {
  return ts.preProcessFile(source, true, true).importedFiles.flatMap(({ fileName }) => {
    const base = fileName.startsWith('.')
      ? resolve(dirname(file), fileName)
      : fileName.startsWith('@/')
        ? resolve(root, 'src', fileName.slice(2))
        : undefined;
    if (!base) return [];
    const path = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    );
    if (!path) throw new Error(`${file}: cannot resolve ${fileName}`);
    return [path];
  });
}

test('the simulation reaches the visible area only through the allowed HUD state', () => {
  const simulation = join(root, 'src', 'game', 'simulation');
  // A set is also visited for entries added while looping, so this follows imports transitively.
  const reached = new Set(
    (readdirSync(simulation, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => join(simulation, name)),
  );
  expect(reached.size).toBeGreaterThan(0);
  const readers: string[] = [];
  for (const file of reached) {
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    const imports = importsOf(file, source);
    for (const path of imports) reached.add(path);
    if (
      !declaring.includes(file) &&
      (imports.includes(geometry) || /VISIBLE_AREA|viewGeometry/.test(source))
    )
      readers.push(relative(root, file));
  }
  // Two-way: a new reader fails, and so does an allowed entry that no longer reads or is reached.
  expect(readers.sort()).toEqual(allowed);
});
