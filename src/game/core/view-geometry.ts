import { SIMULATION_BOX, VISIBLE_AREA } from './constants';
import { clampDrawSize } from './draw-size';
import type { Vec } from './types';

/** A size in stage pixels, with its centre. */
export interface StageSize {
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
}

/** Where the element showing the visible area is on screen, in CSS pixels (a DOMRect's fields). */
export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The four spaces and how they relate (plain data, no DOM):
 * - field: world pixels, the avatar's field-space position is the view's centre;
 * - simulation box: what the rules compute in, centred in the visible area;
 * - visible area: what is drawn, in stage pixels;
 * - screen: CSS pixels of the element that shows the visible area.
 * The rules never read the visible area; only input, drawing and tests convert between spaces.
 */
export interface ViewGeometry {
  readonly visible: StageSize;
  readonly box: StageSize;
  readonly zoom: number;
  /**
   * Where the simulation box's top left is in the visible area, in stage pixels. A window view
   * carries the place the stylesheet laid the box at (rounded to whole CSS pixels, so it may differ
   * from the centred place by under one CSS pixel); without it the box is centred.
   */
  readonly origin?: Vec;
}

/** The box's top left in the visible area (see `ViewGeometry.origin`). */
export const boxOrigin = (view: ViewGeometry): Vec =>
  view.origin ?? { x: view.visible.cx - view.box.cx, y: view.visible.cy - view.box.cy };

/** The box's centre in the visible area: where the avatar is drawn. */
const boxCentre = (view: ViewGeometry): Vec => {
  const origin = boxOrigin(view);
  return { x: origin.x + view.box.cx, y: origin.y + view.box.cy };
};

const size = (width: number, height: number): StageSize => ({
  width,
  height,
  cx: width / 2,
  cy: height / 2,
});

/** Today the visible area is the simulation box; a wider or taller one keeps the box centred. */
export function viewGeometry({
  visible = VISIBLE_AREA,
  zoom = 1,
}: { visible?: { width: number; height: number }; zoom?: number } = {}): ViewGeometry {
  const area = visible === VISIBLE_AREA ? VISIBLE_AREA : size(visible.width, visible.height);
  return { visible: area, box: SIMULATION_BOX, zoom };
}

/** A view made from a window: the draw size it was made with rides along. */
export interface WindowView extends ViewGeometry {
  /** CSS pixels per stage pixel, as `clampDrawSize` made it. */
  readonly drawSize: number;
}

const usable = (n: number): boolean => Number.isFinite(n) && n > 0;

/**
 * The view for a window of `width` x `height` CSS pixels drawn at `drawSize` CSS pixels per stage
 * pixel (clamped by `clampDrawSize`). The visible area is the window size divided by the draw size;
 * the simulation box stays centred in it and may be LARGER than the visible area on a small screen (a phone just sees
 * less). Zoom is 1: the draw size replaces it. `visible` is always computed here, never defaulted
 * to the simulation box, except per axis for a degenerate size (0, negative, NaN, infinite), which
 * falls back to the box's size.
 */
export function windowView({
  width,
  height,
  drawSize,
}: {
  width: number;
  height: number;
  drawSize: number;
}): WindowView {
  return viewAtScale({ width, height, scale: clampDrawSize(drawSize) });
}

/**
 * The view for a window laid out at exactly `scale` CSS pixels per stage pixel, with no clamping
 * (`windowView` is this at a clamped draw size). The fixed-layout screens use it at a scale that is
 * not a draw-size step: the fit (see `stageScale`).
 */
export function viewAtScale({
  width,
  height,
  scale,
  origin,
}: {
  width: number;
  height: number;
  scale: number;
  /** Where the stylesheet put the box's top left, in CSS pixels from the window's; centred when absent. */
  origin?: Vec;
}): WindowView {
  const w = width / scale,
    h = height / scale,
    view = {
      visible: size(usable(w) ? w : SIMULATION_BOX.width, usable(h) ? h : SIMULATION_BOX.height),
      box: SIMULATION_BOX,
      zoom: 1,
      drawSize: scale,
    };
  return origin && usable(scale) && Number.isFinite(origin.x) && Number.isFinite(origin.y)
    ? { ...view, origin: { x: origin.x / scale, y: origin.y / scale } }
    : view;
}

/**
 * The scale at which the 550x450 layout of the fixed screens (`VISIBLE_AREA`) just fits a window of
 * `width` x `height` CSS pixels. The stylesheet computes the same number for `--stage-fit`.
 */
export const fitScale = (width: number, height: number): number =>
  Math.min(width / VISIBLE_AREA.width, height / VISIBLE_AREA.height);

/**
 * CSS pixels per stage pixel the stage is laid out at (maintainer, 2026-12-03: "a phone just sees
 * less"). While the game is the screen it is exactly the draw size, so the view is never shrunk to
 * fit the box. The screens that keep a 550x450 layout (start screen, menu, settings, editor, viewer,
 * My tanks) show at the draw size, or smaller when they would not fit. They stay centred in the
 * window, so "fit" leaves the larger safe-area inset of each axis (CSS pixels) free on both sides.
 * A degenerate window (0, NaN) gives the draw size.
 */
export function stageScale({
  width,
  height,
  drawSize,
  game,
  insets,
}: {
  width: number;
  height: number;
  drawSize: number;
  game: boolean;
  insets?: { top: number; right: number; bottom: number; left: number };
}): number {
  if (game) return drawSize;
  const { top = 0, right = 0, bottom = 0, left = 0 } = insets ?? {};
  const fit = fitScale(width - 2 * Math.max(left, right), height - 2 * Math.max(top, bottom));
  return usable(fit) ? Math.min(drawSize, fit) : drawSize;
}

/**
 * A rectangle that covers the visible area plus `margin` stage pixels on every side (the margin is
 * what screen shake moves the picture by). Offsets from the box's centre, so `left` and `top` are
 * negative (a view may place the box a fraction of a pixel off the view's centre).
 */
export const coverRect = (view: ViewGeometry, margin = 0): ScreenRect => {
  const centre = boxCentre(view);
  return {
    left: -(centre.x + margin),
    top: -(centre.y + margin),
    width: view.visible.width + 2 * margin,
    height: view.visible.height + 2 * margin,
  };
};

/** How far the picture may move while the screen shakes; drawn covers reach this far past the view. */
export const SHAKE_MARGIN = 40;

/**
 * Where the simulation box is inside the visible area, in stage pixels. The origin is negative
 * when the visible area is smaller than the box on that axis.
 */
export const boxRectInVisible = (view: ViewGeometry): ScreenRect => {
  const centre = boxCentre(view);
  return {
    left: centre.x - view.box.cx * view.zoom,
    top: centre.y - view.box.cy * view.zoom,
    width: view.box.width * view.zoom,
    height: view.box.height * view.zoom,
  };
};

/** CSS pixels one stage pixel covers on the element at `rect` (its width over the visible width). */
export const cssPixelsPerStagePixel = (view: ViewGeometry, rect: ScreenRect): number =>
  rect.width / view.visible.width;

/**
 * The ring the radar arrows sit on, around the view's centre: the smaller half-size of the visible
 * area minus 25 and minus 5, so 200 and 220 at 550x450 as today. A reading the maintainer has not
 * confirmed. Never negative.
 */
export const RADAR_RING_INNER_MARGIN = 25;
export const RADAR_RING_OUTER_MARGIN = 5;
export function radarRing(view: ViewGeometry): { inner: number; outer: number } {
  const half = Math.min(view.visible.cx, view.visible.cy);
  return {
    inner: Math.max(0, half - RADAR_RING_INNER_MARGIN),
    outer: Math.max(0, half - RADAR_RING_OUTER_MARGIN),
  };
}

/** A client point to the visible area, through the element's screen rectangle. */
export const screenToVisible = (view: ViewGeometry, rect: ScreenRect, client: Vec): Vec => ({
  x: ((client.x - rect.left) * view.visible.width) / rect.width,
  y: ((client.y - rect.top) * view.visible.height) / rect.height,
});

/** A visible-area point back to the client point it is under. */
export const visibleToScreen = (view: ViewGeometry, rect: ScreenRect, point: Vec): Vec => ({
  x: rect.left + (point.x * rect.width) / view.visible.width,
  y: rect.top + (point.y * rect.height) / view.visible.height,
});

/** Whether a visible-area point is on the visible area (edges count). */
export const insideVisible = (view: ViewGeometry, point: Vec): boolean =>
  point.x >= 0 && point.x <= view.visible.width && point.y >= 0 && point.y <= view.visible.height;

/**
 * Whether a visible-area point is further from the centre than the edges (the radar's check).
 * Not the negation of `insideVisible`: rounding in the subtraction, and NaN, count as not outside.
 */
export const outsideVisible = (view: ViewGeometry, point: Vec): boolean =>
  Math.abs(point.x - view.visible.cx) > view.visible.cx ||
  Math.abs(point.y - view.visible.cy) > view.visible.cy;

/** A visible-area point to the simulation box: zoom divides the offset from the centre. */
export const visibleToBox = (view: ViewGeometry, point: Vec): Vec => {
  const centre = boxCentre(view);
  return {
    x: view.box.cx + (point.x - centre.x) / view.zoom,
    y: view.box.cy + (point.y - centre.y) / view.zoom,
  };
};

/** A simulation-box point to the visible area. */
export const boxToVisible = (view: ViewGeometry, point: Vec): Vec => {
  const centre = boxCentre(view);
  return {
    x: centre.x + (point.x - view.box.cx) * view.zoom,
    y: centre.y + (point.y - view.box.cy) * view.zoom,
  };
};

/**
 * Where a teleport goes for an aim stick pushed like `push` (not zero; a length over 1 counts as
 * 1), in the visible area: a full push reaches the edge of the visible view in the stick's direction
 * (decided on 2026-12-04), half a push half of the way from the avatar.
 */
export const teleportPoint = (view: ViewGeometry, push: Vec): Vec => {
  const pushed = Math.sqrt(push.x * push.x + push.y * push.y),
    x = push.x / pushed,
    y = push.y / pushed,
    tank = boxToVisible(view, { x: view.box.cx, y: view.box.cy }),
    // From the tank to the view's edge that way, in pixels of the visible area.
    edge = Math.min(
      x ? (x > 0 ? view.visible.width - tank.x : -tank.x) / x : Infinity,
      y ? (y > 0 ? view.visible.height - tank.y : -tank.y) / y : Infinity,
    ),
    reach = Math.min(1, pushed) * edge;
  return { x: tank.x + x * reach, y: tank.y + y * reach };
};

/** A field point to the visible area, with `center` (the avatar) held at the box's centre. */
export const fieldToVisible = (view: ViewGeometry, point: Vec, center: Vec): Vec => {
  const centre = boxCentre(view);
  return {
    x: centre.x + (point.x - center.x) * view.zoom,
    y: centre.y + (point.y - center.y) * view.zoom,
  };
};
