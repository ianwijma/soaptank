import hud from '../data/hud-geometry.json';
import minimap from '../data/minimap-geometry.json';
import { SIMULATION_BOX } from './constants';
import type { ViewGeometry } from './view-geometry';
import type { Vec } from './types';

/**
 * Where each HUD group goes in a view of any size (pure, in stage pixels, nothing wired in yet).
 *
 * The data places every group in the 550x450 layout. This module returns, per group, the offset to
 * add to that placement. A corner group keeps its distance to its own corner, so at a visible area
 * of exactly the box size on a desktop every offset is exactly (0, 0).
 *
 * Slide-in motion (`lifeY`, `fireY` in hud.ts) is relative to the resting place: draw a panel at
 * `animatedY + offset.y`, where `animatedY` is the number hud.ts gives. For the bars, `slide`
 * says which way they come in; when it is 'top' the wiring mirrors the slide, that is draws at
 * `rest + offset.y - (lifeY - rest)`, with `rest` the bars' resting y from the data plus 0.2.
 */
export type HudGroup =
  'minimap' | 'editSlider' | 'bars' | 'weapons' | 'pause' | 'secondaryHelp' | 'tankInfo';
export type HudLayoutKind = 'desktop' | 'phone';
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
/** A rectangle in stage pixels of the visible area. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface HudLayout {
  /** What to add to each group's placement from the data (the CSS placement for `pause`). */
  readonly offsets: Readonly<Record<HudGroup, Vec>>;
  /** Where the corner groups end up (the minimap in its compact mode, the weapon panel at `weaponRows`). */
  readonly rects: Readonly<Record<'minimap' | 'bars' | 'weapons' | 'pause', Rect>>;
  /** Which edge the bars slide in from. */
  readonly slide: 'bottom' | 'top';
  /** The bars sit directly below the minimap and weapon panel (phone, no room between them). */
  readonly barsBelow: boolean;
  /** The bars panel fits inside the visible area between the insets; false only on a very narrow one. */
  readonly barsFit: boolean;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const clean = (n: number | undefined): number =>
  n !== undefined && Number.isFinite(n) && n > 0 ? n : 0;

// Panel sizes as drawn. The data holds the origins; the panels' own rectangles are numbers in
// src/game/render/hud-view.ts (bars: roundRect -17.7, 0, 524.2, 43; weapons: roundRect -26.05,
// 0.45, 122.45, 24 + 15 per extra row) and the pause hit area is CSS (.pause-hit: right 14, bottom
// 16, 24x24). They are repeated here; the wiring should make hud-view read them from here.
const BARS = { left: hud.life.x - 17.7, top: hud.life.y, width: 524.2, height: 43 };
const WEAPONS = { left: hud.fire.x - 26.05, top: hud.fire.y + 0.45, width: 122.45 };
const weaponHeight = (rows: number): number =>
  24 + 15 * (Number.isFinite(rows) ? Math.min(9, Math.max(1, Math.round(rows))) - 1 : 0);
const PAUSE = { right: 14, bottom: 16, size: 24 };
/** The compact map (mode 1) is what the phone layout reads; a larger map overlaps by design. */
const MAP = {
  x: minimap.origin.x,
  y: minimap.origin.y,
  width: minimap.modes[0].size?.width ?? 0,
  height: minimap.modes[0].size?.height ?? 0,
};
/** The gap between the top-row groups, and below them: the minimap's distance from the top. */
const MARGIN = minimap.origin.y;

/**
 * The offsets for a view. `weaponRows` (default 1, at most 9) only matters to the phone fallback,
 * which needs the weapon panel's height. Insets are in stage pixels; negative or non-finite ones
 * count as 0. Centred overlays are centred on the view, not on the space inside the insets.
 *
 * On a visible area too narrow for the bars panel (524 px; for example a 390 px wide phone at draw
 * size 1) the bars are placed with their left edge at the left inset, so they run off the right
 * edge: `barsFit` is false and the wiring has to shrink or crop the panel. Other groups never leave
 * the view in a visible area at least as wide as the weapon panel plus the minimap button; at 195
 * px wide the groups overlap each other but stay inside. No value is ever NaN.
 */
export function hudLayout(
  view: Pick<ViewGeometry, 'visible'>,
  kind: HudLayoutKind,
  insets: Partial<Insets> = NO_INSETS,
  weaponRows = 1,
): HudLayout {
  const inset = {
    top: clean(insets.top),
    right: clean(insets.right),
    bottom: clean(insets.bottom),
    left: clean(insets.left),
  };
  const { width, height } = view.visible;
  const spareX = width - SIMULATION_BOX.width,
    spareY = height - SIMULATION_BOX.height;
  const left = inset.left,
    top = inset.top,
    right = spareX - inset.right,
    bottom = spareY - inset.bottom;
  const weaponsRect = {
    x: WEAPONS.left + right,
    y: WEAPONS.top + top,
    width: WEAPONS.width,
    height: weaponHeight(weaponRows),
  };
  const mapRect = { x: MAP.x + left, y: MAP.y + top, width: MAP.width, height: MAP.height };

  let barsOffset: Vec = { x: left, y: bottom };
  let barsBelow = false;
  if (kind === 'phone') {
    const usable = { from: left, to: width - inset.right };
    const centreX = (usable.from + usable.to) / 2;
    const fitsBetween =
      centreX - BARS.width / 2 >= mapRect.x + mapRect.width + MARGIN &&
      centreX + BARS.width / 2 <= weaponsRect.x - MARGIN;
    barsBelow = !fitsBetween;
    const rowBottom = Math.max(mapRect.y + mapRect.height, weaponsRect.y + weaponsRect.height);
    const targetTop = barsBelow ? rowBottom + MARGIN : MAP.y + top;
    // Wider than the space: left-aligned, never centred outside the view.
    const targetLeft = Math.max(usable.from, centreX - BARS.width / 2);
    barsOffset = { x: targetLeft - BARS.left, y: targetTop - BARS.top };
  }
  const barsRect = {
    x: BARS.left + barsOffset.x,
    y: BARS.top + barsOffset.y,
    width: BARS.width,
    height: BARS.height,
  };
  const pauseOffset = { x: right, y: bottom };
  const centred = { x: spareX / 2, y: spareY / 2 };
  return {
    offsets: {
      minimap: { x: left, y: top },
      editSlider: { x: left, y: top },
      bars: barsOffset,
      weapons: { x: right, y: top },
      pause: pauseOffset,
      secondaryHelp: centred,
      tankInfo: centred,
    },
    rects: {
      minimap: mapRect,
      bars: barsRect,
      weapons: weaponsRect,
      pause: {
        x: SIMULATION_BOX.width - PAUSE.right - PAUSE.size + pauseOffset.x,
        y: SIMULATION_BOX.height - PAUSE.bottom - PAUSE.size + pauseOffset.y,
        width: PAUSE.size,
        height: PAUSE.size,
      },
    },
    slide: kind === 'phone' ? 'top' : 'bottom',
    barsBelow,
    barsFit: barsRect.x >= left && barsRect.x + barsRect.width <= width - inset.right,
  };
}
