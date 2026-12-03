import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, SIMULATION_BOX } from '../src/game/core/constants';
import type { Settings } from '../src/game/core/types';
import { viewAtScale, windowView } from '../src/game/core/view-geometry';
import { GameInput } from '../src/game/services/game-input';
import { installInputDom } from './support/input-dom';

// The aim in a window that is not 550x450: the pointer is measured in the element that shows the
// visible area (the canvas, which covers the window) with the real view, and lands in the
// simulation box's coordinates, far outside 0..550 x 0..450 when the window is large. The record's
// meaning does not change (tests/input-characterization.test.ts pins it at 550x450).
let dom: ReturnType<typeof installInputDom>;
let settings: Settings;
let input: GameInput | undefined;
beforeEach(() => {
  dom = installInputDom();
  settings = { ...DEFAULT_SETTINGS };
});
afterEach(() => {
  input?.dispose();
  dom.restore();
});

/** A game input on a window of `width` x `height` shown at `scale`, whose canvas fills it. */
function gameIn(width: number, height: number, scale: number) {
  const view = windowView({ width, height, drawSize: scale });
  // The host is the box, somewhere in the middle: its own rectangle must not matter.
  dom.host.rect = {
    left: (width - SIMULATION_BOX.width * scale) / 2,
    top: (height - SIMULATION_BOX.height * scale) / 2,
    width: SIMULATION_BOX.width * scale,
    height: SIMULATION_BOX.height * scale,
  };
  // The canvas fills the window.
  const canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  } as unknown as HTMLElement;
  input = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    { view: () => view, area: () => canvas },
  );
  return view;
}

test.each([
  ['1920x1080 at 2', 1920, 1080, 2],
  ['2560x1080 at 2', 2560, 1080, 2],
  ['600x400 at 2, smaller than the box', 600, 400, 2],
  ['390x844 phone at 1', 390, 844, 1],
  ['844x390 phone at 1', 844, 390, 1],
])('the pointer at the window centre aims at the box centre: %s', (_name, width, height, scale) => {
  gameIn(width, height, scale);
  dom.pointermove(width / 2, height / 2);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx, y: SIMULATION_BOX.cy });
});

test('the aim follows the pointer one box pixel per stage pixel, with no limit', () => {
  gameIn(1920, 1080, 2);
  // 100 client pixels is 50 stage pixels at a draw size of 2.
  dom.pointermove(960 + 100, 540 - 60);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx + 50, y: SIMULATION_BOX.cy - 30 });
  // The window's corners are far outside the box: nothing clamps them.
  dom.pointermove(0, 0);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx - 480, y: SIMULATION_BOX.cy - 270 });
  dom.pointermove(1920, 1080);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx + 480, y: SIMULATION_BOX.cy + 270 });
});

test('zoom still multiplies around the view centre', () => {
  gameIn(1920, 1080, 2);
  settings = { ...settings, zoom: 2 };
  dom.pointermove(960 + 100, 540);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx + 25, y: SIMULATION_BOX.cy });
});

test('a view that is not a draw-size step (the fit of a fixed screen) maps just as well', () => {
  const view = viewAtScale({ width: 390, height: 844, scale: 390 / 550 });
  dom.host.rect = { left: 0, top: 0, width: 390, height: 844 };
  input = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    { view: () => view },
  );
  dom.pointermove(0, 0);
  const aim = input.frame().aim;
  expect(aim.x).toBeCloseTo(SIMULATION_BOX.cx - view.visible.cx, 9);
  expect(aim.y).toBeCloseTo(SIMULATION_BOX.cy - view.visible.cy, 9);
});

test('before any pointer move the aim is 100 pixels right of the view centre, whatever the view', () => {
  gameIn(1920, 1080, 2);
  expect(input!.frame().aim).toEqual({ x: SIMULATION_BOX.cx + 100, y: SIMULATION_BOX.cy });
});
