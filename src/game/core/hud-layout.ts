import hud from '../data/hud-geometry.json';
import minimap from '../data/minimap-geometry.json';
import { SIMULATION_BOX } from './constants';
import { LIFE_REST_Y } from './hud';
import type { ViewGeometry } from './view-geometry';
import type { Vec } from './types';

/**
 * Where each HUD group goes in a view of any size (pure, in stage pixels, nothing wired in yet).
 *
 * The data places every group in the 550x450 layout. This module returns, per group, the offset to
 * add to that placement. A corner group keeps its distance to its own corner, so at a visible area
 * of exactly the box size on a desktop every offset is exactly (0, 0).
 *
 * Slide-in motion: hud.ts moves `lifeY` only 100 px and `fireY` only 100 px plus the panel height,
 * which does not take a panel off screen from every resting place. So the wiring takes from hud.ts
 * only the progress p (0 = resting, 1 = hidden) and composes it with `slideDistance`, the distance
 * from the resting place to fully off the view:
 *
 *   bars:    p = (lifeY - LIFE_REST_Y) / 100
 *            y = LIFE_REST_Y + offsets.bars.y + s * p * slideDistance.bars
 *            with s = +1 when `slide` is 'bottom' and -1 when it is 'top'
 *   weapons: p = (HUD.fire.y - fireY) / (100 + firePanelHeight(tank))
 *            y = HUD.fire.y + offsets.weapons.y - p * slideDistance.weapons (always from the top)
 *
 * Clamp p to 0..1 (the panel height can change while the panel is hidden). Before the first
 * `revealFire`, `fireY` is still the constructor's `HUD.fire.y - 100`, which gives a p below 1: the
 * wiring has to keep the weapon panel hidden until then, or part of it shows in the first frames.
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
  /** Where the corner groups rest (the minimap in its compact mode). */
  readonly rects: Readonly<Record<'minimap' | 'bars' | 'weapons' | 'pause', Rect>>;
  /** Which edge the bars slide in from. */
  readonly slide: 'bottom' | 'top';
  /** From the resting place to fully off the view, on the side the panel slides to. */
  readonly slideDistance: Readonly<Record<'bars' | 'weapons', number>>;
  /** The bars sit directly below the minimap and weapon panel (phone, no room between them). */
  readonly barsBelow: boolean;
  /**
   * The width of the bars panel in this view; its left edge is `rects.bars.x`. Below
   * `BARS_PANEL_WIDTH` the wiring draws shorter bars and moves the right-aligned text left by the
   * difference; the name and the numbers keep their size.
   */
  readonly barsWidth: number;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const clean = (n: number | undefined): number =>
  n !== undefined && Number.isFinite(n) && n > 0 ? n : 0;
const cleanInsets = (insets: Partial<Insets>): Insets => ({
  top: clean(insets.top),
  right: clean(insets.right),
  bottom: clean(insets.bottom),
  left: clean(insets.left),
});

/**
 * The browser's safe-area insets are CSS pixels, `hudLayout` takes stage pixels: pass them through
 * this with the view's draw size.
 */
export function stageInsets(css: Partial<Insets>, drawSize: number): Insets {
  const { top, right, bottom, left } = cleanInsets(css);
  const draw = clean(drawSize) || 1;
  return { top: top / draw, right: right / draw, bottom: bottom / draw, left: left / draw };
}

// Panel sizes as drawn. The data holds the origins; the panels' own rectangles are numbers in
// src/game/render/hud-view.ts (bars: roundRect -17.7, 0, 524.2, 43; weapons: roundRect -26.05,
// 0.45, 122.45 wide) and the pause hit area is CSS (.pause-hit: right 14, bottom 16, 24x24). They
// are repeated here; the wiring should make hud-view read them from here.
export const BARS_PANEL_WIDTH = 524.2;
/**
 * The bars stop shrinking here. The panel holds the tank name (12.2 px in from the left) and the
 * "N Bubbles left" text (13.55 px in from the right) in 10 px Arial with 1 px letter spacing: about
 * 160 px for a 25-character name (the save dialog's limit) of average letters and 100 px for the
 * count, plus the two insets and a gap. A name of unusually wide letters can still reach the count.
 */
export const BARS_MIN_WIDTH = 300;
const BARS = { left: hud.life.x - 17.7, top: LIFE_REST_Y, height: 43 };
const WEAPONS = { left: hud.fire.x - 26.05, top: hud.fire.y + 0.45, width: 122.45 };
const PAUSE = { right: 14, bottom: 16, size: 24 };
/**
 * The layout uses the compact map. The large map (401 x 274) covers the top-centre bars on a phone
 * while it is open; that is left as it is for now (a reading the maintainer has not confirmed).
 */
const MAP = {
  x: minimap.origin.x,
  y: minimap.origin.y,
  width: minimap.modes[0].size?.width ?? 0,
  height: minimap.modes[0].size?.height ?? 0,
};
/** The gap between the top-row groups, and below them: the minimap's distance from the top. */
const MARGIN = minimap.origin.y;

/**
 * The offsets for a view.
 *
 * `weaponPanelHeight` is `firePanelHeight(tank)` from hud.ts, in stage pixels: the height from the
 * weapon panel's top edge to the bottom of the secondary panel under it. hud.ts gives about that
 * height for a tank without a secondary weapon too, so the rectangle then reaches below the art.
 *
 * Insets are in stage pixels (see `stageInsets`); negative or non-finite ones count as 0. Centred
 * overlays are centred on the view, not on the space inside the insets.
 *
 * The bars panel keeps its side margin (that of the 550 px layout) on both sides and is shortened,
 * down to `BARS_MIN_WIDTH`, when the view is narrower than panel plus margins. In a view too narrow
 * even for that, the margins give way first and then the panel runs off the right edge. Other groups
 * never leave the view in a visible area at least as wide as the weapon panel plus the minimap
 * button; at 195 px wide the groups overlap each other but stay inside. No value is ever NaN.
 */
export function hudLayout(
  view: Pick<ViewGeometry, 'visible'>,
  kind: HudLayoutKind,
  weaponPanelHeight: number,
  insets: Partial<Insets> = NO_INSETS,
): HudLayout {
  const inset = cleanInsets(insets);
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
    height: clean(weaponPanelHeight),
  };
  const mapRect = { x: MAP.x + left, y: MAP.y + top, width: MAP.width, height: MAP.height };

  const usable = width - inset.left - inset.right;
  const barsWidth = Math.max(BARS_MIN_WIDTH, Math.min(BARS_PANEL_WIDTH, usable - 2 * BARS.left));
  /** The normal side margin, less only when even the shortest panel needs the room. */
  const sideMargin = Math.max(0, Math.min(BARS.left, (usable - barsWidth) / 2));

  // Written as margin minus BARS.left so that the normal case is exactly 0.
  let barsOffset: Vec = { x: left + (sideMargin - BARS.left), y: bottom };
  let barsBelow = false;
  if (kind === 'phone') {
    const centreX = left + usable / 2;
    // Only the full-width panel goes between the two: the bars are never shortened to squeeze in.
    const fitsBetween =
      barsWidth === BARS_PANEL_WIDTH &&
      centreX - BARS_PANEL_WIDTH / 2 >= mapRect.x + mapRect.width + MARGIN &&
      centreX + BARS_PANEL_WIDTH / 2 <= weaponsRect.x - MARGIN;
    barsBelow = !fitsBetween;
    const rowBottom = Math.max(mapRect.y + mapRect.height, weaponsRect.y + weaponsRect.height);
    const targetTop = barsBelow ? rowBottom + MARGIN : MAP.y + top;
    // Wider than the space: left-aligned, never centred outside the view.
    const targetLeft = Math.max(left, centreX - barsWidth / 2);
    barsOffset = { x: targetLeft - BARS.left, y: targetTop - BARS.top };
  }
  const barsRect = {
    x: BARS.left + barsOffset.x,
    y: BARS.top + barsOffset.y,
    width: barsWidth,
    height: BARS.height,
  };
  const slide = kind === 'phone' ? 'top' : 'bottom';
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
    slide,
    slideDistance: {
      bars: Math.max(0, slide === 'top' ? barsRect.y + barsRect.height : height - barsRect.y),
      weapons: weaponsRect.y + weaponsRect.height,
    },
    barsBelow,
    barsWidth,
  };
}
