import minimap from '../data/minimap-geometry.json';
import { SIMULATION_BOX } from './constants';
import { HUD as HUD_DATA, LIFE_REST_Y, fireLayout } from './hud';
import { BARS_PANEL, PAUSE_BUTTON, WEAPONS_PANEL } from './hud-panels';
import { viewGeometry, type ViewGeometry } from './view-geometry';
import type { Vec } from './types';

/**
 * Where each HUD group goes in a view of any size (pure, in stage pixels).
 *
 * The data places every group in the 550x450 layout. This module returns, per group, the offset to
 * add to that placement. A corner group keeps its distance to its own corner, so at a visible area
 * of exactly the box size on a desktop every offset is exactly (0, 0).
 *
 * Bars on a phone (decided by the maintainer): top centre, between the minimap and the weapon
 * panel, where the full-width panel fits there. On a narrower view they are placed as on a
 * desktop, at the bottom: the bars are slim, and the place under the minimap is taken by the edit
 * button. As on a desktop of that width, the pause button then sits over the panel's right end
 * where the two meet.
 *
 * Slide-in motion: hud.ts moves `lifeY` only 100 px and `fireY` only 100 px plus the panel height,
 * which does not take a panel off screen from every resting place. So `barsSlideY` and
 * `weaponsSlideY` take from hud.ts only the progress p (0 = resting, 1 = hidden, clamped: the panel
 * height can change while the panel is hidden) and move the panel p times a travel from its resting
 * place. The travel is `slideDistance` (from the resting place to fully off the view), but never
 * less than hud.ts's own, so where hud.ts already clears the edge, as at 550x450 on a desktop, the
 * motion is exactly hud.ts's. The bars go down when `slide` is 'bottom' and up when it is 'top';
 * the weapon panel always goes up.
 *
 * The weapon panel's travel uses its live height (`weaponsSlideY`), as the layout may be older
 * than the panel.
 *
 * An upright phone (a view taller than wide). Decided by the maintainer: the pause button sits
 * above the bars instead of over their right end, and the large map is drawn narrower to fit the
 * width, its cells at their size. Readings the maintainer has NOT confirmed: the button is larger
 * there (`UPRIGHT_PAUSE_SIZE`), and while pause is up the renderer leaves the large map and the
 * field's hint text out of the held picture.
 *
 * Narrow views (a reading the maintainer has NOT confirmed): below the minimum bars width of 300
 * game pixels (`BARS_MIN_WIDTH`) the panel no longer shrinks. The side margins shrink first, then
 * the panel runs off the right edge (a view narrower than about 325).
 *
 * For the follow-up wiring, once the game view takes the window's shape:
 * - The renderer then shifts its whole stage by the simulation box's position inside the view. HUD
 *   groups that live in that same container (minimap, bars, weapon panel, edit slider) must be
 *   placed in VIEW coordinates (their layout rectangles), not box coordinates plus offset, or they
 *   are shifted twice.
 * - The layout must be recomputed from the real view, the device kind and the safe-area insets.
 *
 * Before the first `revealFire`, `fireY` is still near the constructor's `HUD.fire.y - 100`, which
 * gives a p below 1: hud-view.ts keeps the weapon panel hidden until the first reveal.
 */
export type HudGroup =
  | 'minimap'
  | 'editSlider'
  | 'devTools'
  | 'bars'
  | 'weapons'
  | 'pause'
  | 'secondaryHelp'
  | 'tankInfo';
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
  /** The size of the view the layout was made for. */
  readonly visible: { readonly width: number; readonly height: number };
  /** What to add to each group's placement from the data (the CSS placement for `pause`). */
  readonly offsets: Readonly<Record<HudGroup, Vec>>;
  /** Where the corner groups rest (the minimap in its compact mode). */
  readonly rects: Readonly<Record<'minimap' | 'bars' | 'weapons' | 'pause', Rect>>;
  /**
   * Where the preview developer tools' two buttons go, in the top right corner (the weapon panel's
   * old place); null when the tools are off. The stack's height depends on what is open.
   */
  readonly devToolsRect: Pick<Rect, 'x' | 'y' | 'width'> | null;
  /** Which edge the bars slide in from, which is the edge they rest at. */
  readonly slide: 'bottom' | 'top';
  /** From the resting place to fully off the view, on the side the panel slides to. */
  readonly slideDistance: Readonly<Record<'bars' | 'weapons', number>>;
  /**
   * The width of the bars panel in this view; its left edge is `rects.bars.x`. Below
   * `BARS_PANEL_WIDTH` the bars are drawn shorter and the right-aligned text moves left by the
   * difference (`barsContent`); the name and the numbers keep their size.
   */
  readonly barsWidth: number;
  /** The width of the large map: the data's, narrower on an upright phone too narrow for it. */
  readonly largeMapWidth: number;
  /** A phone's view taller than wide (see the module comment). */
  readonly upright: boolean;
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

export const BARS_PANEL_WIDTH: number = BARS_PANEL.width;
/** The preview developer tools' buttons are this wide (the same as `.dev-main` in dev-tools.css). */
export const DEV_TOOLS_WIDTH = 122;
/**
 * The bars stop shrinking here. The panel holds the tank name (12.2 px in from the left) and the
 * "N Bubbles left" text (13.55 px in from the right) in 10 px Arial with 1 px letter spacing: about
 * 160 px for a 25-character name (the save dialog's limit) of average letters and 100 px for the
 * count, plus the two insets and a gap. A name too long for the room (wide letters, or an imported
 * design) is cut short with an ellipsis before the count (`nameRoom`, `clipName`).
 */
export const BARS_MIN_WIDTH = 300;
const BARS = {
  left: HUD_DATA.life.x + BARS_PANEL.x,
  top: LIFE_REST_Y + BARS_PANEL.y,
  height: BARS_PANEL.height,
};
const WEAPONS = {
  left: HUD_DATA.fire.x + WEAPONS_PANEL.x,
  top: HUD_DATA.fire.y + WEAPONS_PANEL.y,
  width: WEAPONS_PANEL.width,
};
/** The large map's width in the data. */
const LARGE_MAP_WIDTH = minimap.modes[1].size?.width ?? 0;
/** On an upright phone: the space between the pause button and the bars below it. */
const PAUSE_ABOVE_BARS = 8;
/** On an upright phone the pause button is this wide and high: a comfortable tap at draw size 1. */
export const UPRIGHT_PAUSE_SIZE = 48;
/**
 * The layout uses the compact map. The large map (401 x 274) covers the top-centre bars on a phone
 * held sideways while it is open; that is left as it is for now (a reading the maintainer has not
 * confirmed). On an upright phone it is only narrowed (`largeMapWidth`).
 */
const MAP = {
  x: minimap.origin.x,
  y: minimap.origin.y,
  width: minimap.modes[0].size?.width ?? 0,
  height: minimap.modes[0].size?.height ?? 0,
};
/** The gap between the top-row groups: the minimap's distance from the top. */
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
  devTools = false,
): HudLayout {
  const inset = cleanInsets(insets);
  const { width, height } = view.visible;
  const spareX = width - SIMULATION_BOX.width,
    spareY = height - SIMULATION_BOX.height;
  const left = inset.left,
    top = inset.top,
    right = spareX - inset.right,
    bottom = spareY - inset.bottom;
  // With the preview developer tools the weapon panel makes room: it moves left by the buttons'
  // width plus a gap. Without them (every release build) nothing moves.
  const weaponsShift = devTools ? DEV_TOOLS_WIDTH + MARGIN : 0;
  const weaponsRect = {
    x: WEAPONS.left + right - weaponsShift,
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
  const centreX = left + usable / 2;
  // Only the full-width panel goes between the two: the bars are never shortened to squeeze in.
  const barsAtTop =
    kind === 'phone' &&
    barsWidth === BARS_PANEL_WIDTH &&
    centreX - BARS_PANEL_WIDTH / 2 >= mapRect.x + mapRect.width + MARGIN &&
    centreX + BARS_PANEL_WIDTH / 2 <= weaponsRect.x - MARGIN;
  const barsOffset: Vec = barsAtTop
    ? { x: centreX - BARS_PANEL_WIDTH / 2 - BARS.left, y: MAP.y + top - BARS.top }
    : { x: left + (sideMargin - BARS.left), y: bottom };
  const barsRect = {
    x: BARS.left + barsOffset.x,
    y: BARS.top + barsOffset.y,
    width: barsWidth,
    height: BARS.height,
  };
  const slide = barsAtTop ? 'top' : 'bottom';
  const upright = kind === 'phone' && height > width;
  const pauseTop = SIMULATION_BOX.height - PAUSE_BUTTON.bottom - PAUSE_BUTTON.size;
  const pauseSize = upright ? UPRIGHT_PAUSE_SIZE : PAUSE_BUTTON.size;
  // A larger button keeps the right edge the small one has.
  const pauseOffset = {
    x: right - (pauseSize - PAUSE_BUTTON.size),
    y: upright && !barsAtTop ? barsRect.y - PAUSE_ABOVE_BARS - pauseSize - pauseTop : bottom,
  };
  const centred = { x: spareX / 2, y: spareY / 2 };
  return {
    visible: { width, height },
    offsets: {
      minimap: { x: left, y: top },
      editSlider: { x: left, y: top },
      devTools: { x: right, y: top },
      bars: barsOffset,
      weapons: { x: right - weaponsShift, y: top },
      pause: pauseOffset,
      secondaryHelp: centred,
      tankInfo: centred,
    },
    rects: {
      minimap: mapRect,
      bars: barsRect,
      weapons: weaponsRect,
      pause: {
        x: SIMULATION_BOX.width - PAUSE_BUTTON.right - PAUSE_BUTTON.size + pauseOffset.x,
        y: pauseTop + pauseOffset.y,
        width: pauseSize,
        height: pauseSize,
      },
    },
    devToolsRect: devTools
      ? {
          // In the weapon panel's old place: its right edge and its top.
          x: WEAPONS.left + WEAPONS.width + right - DEV_TOOLS_WIDTH,
          y: WEAPONS.top + top,
          width: DEV_TOOLS_WIDTH,
        }
      : null,
    slide,
    slideDistance: {
      bars: Math.max(0, slide === 'top' ? barsRect.y + barsRect.height : height - barsRect.y),
      weapons: weaponsRect.y + weaponsRect.height,
    },
    barsWidth,
    // The margin at each side is the compact map's.
    largeMapWidth: upright ? Math.min(LARGE_MAP_WIDTH, usable - 2 * MAP.x) : LARGE_MAP_WIDTH,
    upright,
  };
}

/** The 550x450 desktop layout: every offset zero. What the HUD uses when it is given no other. */
export const DEFAULT_HUD_LAYOUT: HudLayout = hudLayout(
  viewGeometry(),
  'desktop',
  fireLayout(1).height,
);

/**
 * Where the pause button goes. For the components: tests/command-channel.test.ts reads any
 * `.pause` there as the World's own.
 */
export const pauseButtonRect = (layout: HudLayout): Rect => layout.rects.pause;

const progress = (moved: number, travel: number): number =>
  Math.max(0, Math.min(1, moved / travel));
/** How far hud.ts itself moves the bars between resting and hidden (`HudState.advance`). */
const BARS_TRAVEL = 100;

/** Where the bars panel's origin is drawn for hud.ts's `lifeY` (see the module comment). */
export function barsSlideY(layout: HudLayout, lifeY: number): number {
  const p = progress(lifeY - LIFE_REST_Y, BARS_TRAVEL);
  const travel = Math.max(BARS_TRAVEL, layout.slideDistance.bars);
  return LIFE_REST_Y + layout.offsets.bars.y + (layout.slide === 'bottom' ? 1 : -1) * p * travel;
}

/**
 * Where the weapon panel's origin is drawn for hud.ts's `fireY`. `panelHeight` is
 * `firePanelHeight` of the tank hud.ts advanced with. The travel uses this height, not the one the
 * layout was made with (`rects.weapons.height`, `slideDistance.weapons`): that one can be a few
 * frames old.
 */
export function weaponsSlideY(layout: HudLayout, fireY: number, panelHeight: number): number {
  const hudTravel = 100 + panelHeight;
  const p = progress(HUD_DATA.fire.y - fireY, hudTravel);
  const travel = Math.max(hudTravel, layout.rects.weapons.y + panelHeight);
  return HUD_DATA.fire.y + layout.offsets.weapons.y - p * travel;
}
