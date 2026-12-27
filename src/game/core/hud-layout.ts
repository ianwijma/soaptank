import minimap from '../data/minimap-geometry.json';
import { SIMULATION_BOX } from './constants';
import type { EditSliderState } from './edit-slider';
import { HUD as HUD_DATA, LIFE_REST_Y } from './hud';
import { hudSizes, weaponsHeight } from './hud-panels';
import type { MapMode } from './minimap';
import { viewGeometry, type ViewGeometry } from './view-geometry';
import type { Vec } from './types';

/**
 * Where each part of the HUD goes in a view of any size (pure, in stage pixels of the view;
 * decisions 295 and 311). Every part keeps its distance to its own corner: the map top left with the
 * edit button under it, the weapons top right, the bars bottom left, the pause button bottom right.
 *
 * Bars on a phone (decided by the maintainer): top centre, between the map and the weapons, where the
 * full-width panel fits there; else at the bottom.
 *
 * An upright phone (a view taller than wide). Decided by the maintainer: the pause button sits above
 * the bars instead of beside them, and the large map is drawn narrower to fit the width, its cells at
 * their size.
 *
 * Slide-in motion: `HudState` moves `lifeY` and `fireY` by numbers of the 550x450 layout. Only the
 * progress is taken from them (0 = resting, 1 = hidden, clamped: a panel's height can change while it is
 * hidden); the panel itself moves from its resting place to fully off the view. The bars go down when
 * `slide` is 'bottom' and up when it is 'top'; the weapons always go up.
 *
 * Before the first `revealFire`, `fireY` is still near the constructor's `HUD.fire.y - 100`, which
 * gives a progress below 1: hud-view.ts keeps the weapon panel hidden until the first reveal.
 */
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
  readonly kind: HudLayoutKind;
  /** The size of the view the layout was made for. */
  readonly visible: { readonly width: number; readonly height: number };
  /** What to add to the placement from the data of what is still laid out in the 550x450 box. */
  readonly offsets: Readonly<Record<'secondaryHelp', Vec>>;
  /** Where the parts rest (the map in its compact mode). */
  readonly rects: Readonly<Record<'minimap' | 'bars' | 'weapons' | 'pause', Rect>>;
  /** The large map, from the compact one's corner. */
  readonly largeMap: Rect;
  /**
   * Where the preview developer tools' two buttons go, in the top right corner (the weapon panel's
   * old place); null when the tools are off. The stack's height depends on what is open.
   */
  readonly devToolsRect: Pick<Rect, 'x' | 'y' | 'width'> | null;
  /** Which edge the bars slide in from, which is the edge they rest at. */
  readonly slide: 'bottom' | 'top';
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

/** The preview developer tools' buttons are this wide (the same as `.dev-main` in dev-tools.css). */
export const DEV_TOOLS_WIDTH = 122;
/** The large map's size in the data, stage pixels. */
const LARGE_MAP = minimap.modes[1].size!;

/**
 * The layout for a view. `weaponRows` is how many rows the weapon panel has (`weaponRowCount`).
 *
 * Insets are in stage pixels (see `stageInsets`); negative or non-finite ones count as 0. Centred
 * overlays are centred on the view, not on the space inside the insets.
 *
 * The bars get shorter in a view too narrow for them, down to their least width; then the margins at
 * their sides give way, and at last the panel runs off the right edge. No value is ever NaN.
 */
export function hudLayout(
  view: Pick<ViewGeometry, 'visible'>,
  kind: HudLayoutKind,
  weaponRows: number,
  insets: Partial<Insets> = NO_INSETS,
  devTools = false,
): HudLayout {
  const inset = cleanInsets(insets),
    sizes = hudSizes(kind),
    { margin, gap } = sizes,
    { width, height } = view.visible,
    left = inset.left + margin,
    top = inset.top + margin,
    right = width - inset.right - margin,
    bottom = height - inset.bottom - margin,
    upright = kind === 'phone' && height > width;
  // With the preview developer tools the weapon panel makes room: it moves left by the buttons'
  // width plus a gap. Without them (every release build) nothing moves.
  const weapons = {
    x: right - sizes.weapons.width - (devTools ? DEV_TOOLS_WIDTH + gap : 0),
    y: top,
    width: sizes.weapons.width,
    height: weaponsHeight(kind, clean(weaponRows)),
  };
  // Narrower beside the weapons on the smallest phones.
  const map = {
    x: left,
    y: top,
    width: Math.max(sizes.map.least, Math.min(sizes.map.width, clean(weapons.x - gap - left))),
    height: sizes.map.height,
  };

  const usable = width - inset.left - inset.right,
    // The pause button stands beside the bars, but upright above them.
    beside = upright ? 0 : sizes.pause + gap,
    barsWidth = Math.max(
      sizes.bars.least,
      Math.min(sizes.bars.width, usable - 2 * margin - beside),
    ),
    middle = inset.left + usable / 2;
  // Only the full-width panel goes between the two: the bars are never shortened to squeeze in.
  const barsAtTop =
    kind === 'phone' &&
    barsWidth === sizes.bars.width &&
    middle - barsWidth / 2 >= map.x + map.width + gap &&
    middle + barsWidth / 2 <= weapons.x - gap;
  const bars = {
    x: barsAtTop
      ? middle - barsWidth / 2
      : // The normal margin, less only when even the shortest panel needs the room.
        inset.left + Math.max(0, Math.min(margin, (usable - barsWidth) / 2)),
    y: barsAtTop ? top : bottom - sizes.bars.height,
    width: barsWidth,
    height: sizes.bars.height,
  };
  const pause = {
    x: right - sizes.pause,
    y: (upright && !barsAtTop ? bars.y - gap : bottom) - sizes.pause,
    width: sizes.pause,
    height: sizes.pause,
  };
  return {
    kind,
    visible: { width, height },
    offsets: {
      secondaryHelp: {
        x: (width - SIMULATION_BOX.width) / 2,
        y: (height - SIMULATION_BOX.height) / 2,
      },
    },
    rects: { minimap: map, bars, weapons, pause },
    largeMap: {
      x: map.x,
      y: map.y,
      width: upright ? Math.min(LARGE_MAP.width, right - left) : LARGE_MAP.width,
      // Lower in a low view, so that the edit button under it stays clear of the bars.
      height: barsAtTop
        ? LARGE_MAP.height
        : Math.max(map.height, Math.min(LARGE_MAP.height, bars.y - 2 * gap - sizes.edit - map.y)),
    },
    devToolsRect: devTools ? { x: right - DEV_TOOLS_WIDTH, y: top, width: DEV_TOOLS_WIDTH } : null,
    slide: barsAtTop ? 'top' : 'bottom',
    upright,
  };
}

/** The 550x450 desktop layout: what the HUD uses when it is given no other. */
export const DEFAULT_HUD_LAYOUT: HudLayout = hudLayout(viewGeometry(), 'desktop', 1);

/**
 * Where the pause button goes. For the components: tests/command-channel.test.ts reads any
 * `.pause` there as the World's own.
 */
export const pauseButtonRect = (layout: HudLayout): Rect => layout.rects.pause;

/** The button that changes the map's size: in the map's corner, and all there is of a hidden map. */
export function mapButtonRect({ kind, rects: { minimap } }: HudLayout): Rect {
  const { mapButton } = hudSizes(kind);
  return { x: minimap.x, y: minimap.y, width: mapButton, height: mapButton };
}
/** What is drawn of the map in a mode. */
export const mapRect = (layout: HudLayout, mode: MapMode): Rect =>
  mode === 1 ? layout.rects.minimap : mode === 2 ? layout.largeMap : mapButtonRect(layout);

const progress = (moved: number, travel: number): number =>
  Math.max(0, Math.min(1, moved / travel));

/** The edit button under the map, where its state has it: it slides in from the left edge. */
export function editButtonRect(
  layout: HudLayout,
  state: Pick<EditSliderState, 'x' | 'mapMode' | 'layout'>,
): Rect {
  const { edit, gap } = hudSizes(layout.kind),
    map = mapRect(layout, state.mapMode),
    // `EditSliderState` moves between 24 and its own width past the edge.
    hidden = progress(24 - state.x, 24 + state.layout.bounds.width + 10),
    width = state.mapMode === 3 ? map.width : layout.rects.minimap.width;
  return {
    x: map.x - hidden * (map.x + width + gap),
    y: map.y + map.height + gap,
    width,
    height: edit,
  };
}

/** How far `HudState.advance` moves the bars between resting and hidden. */
const BARS_TRAVEL = 100;
/** The top of the bars for `HudState`'s `lifeY`. */
export function barsSlideY(layout: HudLayout, lifeY: number): number {
  const { y, height } = layout.rects.bars,
    { gap } = hudSizes(layout.kind),
    p = progress(lifeY - LIFE_REST_Y, BARS_TRAVEL);
  return layout.slide === 'top'
    ? y - p * (y + height + gap)
    : y + p * (layout.visible.height - y + gap);
}

/**
 * The top of the weapon panel for `HudState`'s `fireY`. `stateHeight` is `firePanelHeight` of the tank
 * the state advanced with, `height` the panel's own now: the layout may be a few frames older.
 */
export function weaponsSlideY(
  layout: HudLayout,
  fireY: number,
  stateHeight: number,
  height: number,
): number {
  const { y } = layout.rects.weapons,
    p = progress(HUD_DATA.fire.y - fireY, 100 + stateHeight);
  return y - p * (y + height + hudSizes(layout.kind).gap);
}
