import type { TankPart, Vec } from './types';

/**
 * Pure view transform of the tank editor canvas: zoom, pan, fit, screen ↔ tank coordinates and
 * the mini-map frame. No DOM, no drawing. Tank units are the rule units of `TankPart.x/y` (x right,
 * y down, like the screen). Screen units are CSS pixels inside the canvas, origin top left.
 */

/** `zoom` is screen pixels per tank unit (1 = 100 %). `centerX/Y` is the tank point at the viewport centre. */
export interface EditorView {
  zoom: number;
  centerX: number;
  centerY: number;
}
export interface Viewport {
  width: number;
  height: number;
}
export interface Bounds {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 8;
/** Zoom buttons and keys step through these; wheel and pinch use any value in between. */
export const ZOOM_STEPS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
/** The tank centre may not be panned further than this: the position limit of the library. */
export const PAN_LIMIT = 2000;
/** Space left around the content by `fitView`, in screen pixels. */
export const FIT_PADDING = 24;
export const DEFAULT_VIEW: Readonly<EditorView> = { zoom: 1, centerX: 0, centerY: 0 };

const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const usable = (viewport: Viewport) =>
  Number.isFinite(viewport.width) &&
  Number.isFinite(viewport.height) &&
  viewport.width > 0 &&
  viewport.height > 0;

export const clampZoom = (zoom: number) => clamp(finite(zoom, 1), ZOOM_MIN, ZOOM_MAX);
/** The whole percent the zoom pill shows. */
export const zoomPercent = (zoom: number) => Math.round(clampZoom(zoom) * 100);

/** The next step above (`1`) or below (`-1`) the current zoom, which may sit between two steps. */
export function stepZoom(zoom: number, direction: 1 | -1) {
  const now = clampZoom(zoom),
    epsilon = 1e-9;
  if (direction > 0) return ZOOM_STEPS.find((step) => step > now + epsilon) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((step) => step < now - epsilon) ?? ZOOM_MIN;
}

/** Only the zoom is limited; zoom and fit never move the centre away from what they computed. */
const sane = (view: EditorView): EditorView => ({
  zoom: clampZoom(view.zoom),
  centerX: finite(view.centerX, 0),
  centerY: finite(view.centerY, 0),
});
/**
 * Pan and jump stop at `PAN_LIMIT`. A centre that already lies beyond it (a draft part past ±2000,
 * after Fit) may only move back towards the limit, never further out.
 */
function clampPan(from: Readonly<EditorView>, view: EditorView): EditorView {
  const limit = (was: number) => Math.max(PAN_LIMIT, Math.abs(finite(was, 0)));
  return {
    zoom: clampZoom(view.zoom),
    centerX: clamp(finite(view.centerX, 0), -limit(from.centerX), limit(from.centerX)),
    centerY: clamp(finite(view.centerY, 0), -limit(from.centerY), limit(from.centerY)),
  };
}

export function tankToScreen(view: Readonly<EditorView>, viewport: Viewport, point: Vec): Vec {
  return {
    x: viewport.width / 2 + (point.x - view.centerX) * view.zoom,
    y: viewport.height / 2 + (point.y - view.centerY) * view.zoom,
  };
}
export function screenToTank(view: Readonly<EditorView>, viewport: Viewport, point: Vec): Vec {
  return {
    x: view.centerX + (point.x - viewport.width / 2) / view.zoom,
    y: view.centerY + (point.y - viewport.height / 2) / view.zoom,
  };
}
/** The part of the tank plane that the viewport shows. */
export function visibleBounds(view: Readonly<EditorView>, viewport: Viewport): Bounds {
  const half = { x: viewport.width / 2 / view.zoom, y: viewport.height / 2 / view.zoom };
  return {
    xMin: view.centerX - half.x,
    yMin: view.centerY - half.y,
    xMax: view.centerX + half.x,
    yMax: view.centerY + half.y,
  };
}

/** Zoom to `zoom` (clamped) and keep the tank point under `screenPoint` where it is on screen. */
export function zoomAround(
  view: Readonly<EditorView>,
  viewport: Viewport,
  screenPoint: Vec,
  zoom: number,
): EditorView {
  const next = clampZoom(zoom),
    anchor = screenToTank(view, viewport, screenPoint);
  return sane({
    zoom: next,
    centerX: anchor.x - (screenPoint.x - viewport.width / 2) / next,
    centerY: anchor.y - (screenPoint.y - viewport.height / 2) / next,
  });
}
/** Wheel and pinch: multiply the zoom by `factor` around the pointer. */
export const zoomByFactor = (
  view: Readonly<EditorView>,
  viewport: Viewport,
  screenPoint: Vec,
  factor: number,
) => zoomAround(view, viewport, screenPoint, view.zoom * finite(factor, 1));
/** Zoom buttons: the next step around the viewport centre. */
export const zoomStep = (view: Readonly<EditorView>, viewport: Viewport, direction: 1 | -1) =>
  zoomAround(
    view,
    viewport,
    { x: viewport.width / 2, y: viewport.height / 2 },
    stepZoom(view.zoom, direction),
  );

/** Drag on empty space: the tank follows the pointer by `dx`, `dy` screen pixels. */
export const panBy = (view: Readonly<EditorView>, dx: number, dy: number): EditorView =>
  clampPan(view, {
    ...view,
    centerX: view.centerX - finite(dx, 0) / view.zoom,
    centerY: view.centerY - finite(dy, 0) / view.zoom,
  });
export const centerOn = (view: Readonly<EditorView>, point: Vec): EditorView =>
  clampPan(view, { ...view, centerX: point.x, centerY: point.y });

export const unionBounds = (a: Bounds | null, b: Bounds | null): Bounds | null =>
  !a || !b
    ? (a ?? b)
    : {
        xMin: Math.min(a.xMin, b.xMin),
        yMin: Math.min(a.yMin, b.yMin),
        xMax: Math.max(a.xMax, b.xMax),
        yMax: Math.max(a.yMax, b.yMax),
      };
/** The square of a tier ring, centred on the tank. */
export const ringBounds = (ring: number): Bounds => ({
  xMin: -ring,
  yMin: -ring,
  xMax: ring,
  yMax: ring,
});
type Placed = Pick<TankPart, 'x' | 'y' | 'radius' | 'scale'>;
/** How far a part's artwork reaches from its position, in tank units. */
export type PartReach = (part: Placed) => number;
const radiusReach: PartReach = (part) => Math.abs(part.radius * part.scale);
/**
 * Every part with its reach, so a part is never cut at the edge. `reach` defaults to the part's
 * `radius × scale`; the canvas passes the real reach of the drawn artwork, which can be larger
 * (weapons stick out further than their radius). `null` without parts.
 */
export function partsBounds(parts: readonly Placed[], reachOf: PartReach = radiusReach) {
  let bounds: Bounds | null = null;
  for (const part of parts) {
    const reach = Math.abs(finite(reachOf(part), 0));
    bounds = unionBounds(bounds, {
      xMin: part.x - reach,
      yMin: part.y - reach,
      xMax: part.x + reach,
      yMax: part.y + reach,
    });
  }
  return bounds;
}

/** The view that shows all of `bounds` with `padding` pixels around it, as large as the limits allow. */
export function fitView(
  bounds: Bounds | null,
  viewport: Viewport,
  padding = FIT_PADDING,
): EditorView {
  if (!bounds || !usable(viewport)) return { ...DEFAULT_VIEW };
  const width = bounds.xMax - bounds.xMin,
    height = bounds.yMax - bounds.yMin,
    room = {
      x: Math.max(1, viewport.width - 2 * padding),
      y: Math.max(1, viewport.height - 2 * padding),
    },
    zoom = Math.min(width > 0 ? room.x / width : Infinity, height > 0 ? room.y / height : Infinity);
  return sane({
    zoom: Number.isFinite(zoom) ? zoom : 1,
    centerX: (bounds.xMin + bounds.xMax) / 2,
    centerY: (bounds.yMin + bounds.yMax) / 2,
  });
}
/**
 * Fit button: the parts and the tier ring together (`ring` omitted: the parts alone). An empty tank
 * fits the ring alone.
 */
export const fitTank = (
  parts: readonly Placed[],
  viewport: Viewport,
  ring?: number,
  reachOf?: PartReach,
) =>
  fitView(
    unionBounds(partsBounds(parts, reachOf), ring === undefined ? null : ringBounds(ring)),
    viewport,
  );

/** Mini-map: the whole `world` drawn uniformly scaled and centred inside `size`. */
function minimapLayout(world: Bounds, size: Viewport) {
  const width = Math.max(world.xMax - world.xMin, 1e-6),
    height = Math.max(world.yMax - world.yMin, 1e-6),
    scale = Math.min(size.width / width, size.height / height);
  return {
    scale,
    x: (size.width - width * scale) / 2 - world.xMin * scale,
    y: (size.height - height * scale) / 2 - world.yMin * scale,
  };
}
/** The frame of the visible area inside the mini-map, in mini-map pixels, cut at the mini-map edge. */
export function minimapFrame(
  view: Readonly<EditorView>,
  viewport: Viewport,
  world: Bounds,
  size: Viewport,
) {
  const layout = minimapLayout(world, size),
    seen = visibleBounds(view, viewport),
    left = clamp(seen.xMin * layout.scale + layout.x, 0, size.width),
    top = clamp(seen.yMin * layout.scale + layout.y, 0, size.height),
    right = clamp(seen.xMax * layout.scale + layout.x, 0, size.width),
    bottom = clamp(seen.yMax * layout.scale + layout.y, 0, size.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/** Click or drag on the mini-map: the tank point under that mini-map pixel. */
export function minimapToTank(world: Bounds, size: Viewport, point: Vec): Vec {
  const layout = minimapLayout(world, size);
  return { x: (point.x - layout.x) / layout.scale, y: (point.y - layout.y) / layout.scale };
}
/** The mini-map pixel of a tank point, the inverse of `minimapToTank`. */
export function tankToMinimap(world: Bounds, size: Viewport, point: Vec): Vec {
  const layout = minimapLayout(world, size);
  return { x: point.x * layout.scale + layout.x, y: point.y * layout.scale + layout.y };
}
