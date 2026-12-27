import { secondaryRate, weaponRows } from './hud';
import type { HudLayoutKind } from './hud-layout';
import type { Tank } from './types';

/**
 * The sizes of the HUD's parts. They are written in CSS pixels at the device's own draw size (2 on a
 * desktop, 1 on a phone; `core/draw-size`) and given out in stage pixels, so that a part has about the
 * same size everywhere, and grows with a draw size the player chooses. Drawing (`render/hud-view`,
 * `minimap-view`, `edit-slider-view`), placement (`hud-layout`) and the buttons over them read these.
 */
const SHARED = {
  map: { width: 152, least: 100, height: 116, cell: 26, dot: 7 },
  mapButton: 44,
  edit: 36,
  /** Between a part and the one below it. */
  gap: 8,
  pause: 52,
  corner: 26,
};
const SIZES = {
  desktop: {
    ...SHARED,
    margin: 16,
    bars: {
      width: 420,
      least: 300,
      height: 80,
      side: 20,
      text: 14,
      name: 20,
      health: { y: 36, height: 14 },
      growth: { y: 57, height: 7 },
    },
    // As wide as the longest name of a weapon ("Exploding Pierce Cannon").
    weapons: { width: 210, side: 18, top: 13, text: 14, line: 16, space: 4, bar: 7, between: 8 },
  },
  phone: {
    ...SHARED,
    margin: 12,
    // Three rows of fields, and no more: upright the arena's panel opens under it, above the tank.
    map: { ...SHARED.map, height: 94 },
    // Low, so that upright the pause button above it stays clear of the resting "2ND" button.
    bars: {
      width: 420,
      least: 290,
      height: 66,
      side: 18,
      text: 12,
      name: 16,
      health: { y: 29, height: 12 },
      growth: { y: 47, height: 6 },
    },
    weapons: { width: 174, side: 14, top: 10, text: 12, line: 14, space: 3, bar: 5, between: 6 },
  },
};
export type HudSizes = (typeof SIZES)['desktop'];

/** Stage pixels for a CSS pixel at the device's own draw size. */
const UNIT: Record<HudLayoutKind, number> = { desktop: 0.5, phone: 1 };
export const hudUnit = (kind: HudLayoutKind): number => UNIT[kind];

const scaled = <T>(value: T, by: number): T =>
  (typeof value === 'number'
    ? value * by
    : Object.fromEntries(
        Object.entries(value as object).map(([key, one]) => [key, scaled(one, by)]),
      )) as T;
const inStagePixels: Record<HudLayoutKind, HudSizes> = {
  desktop: scaled(SIZES.desktop, UNIT.desktop),
  phone: scaled(SIZES.phone, UNIT.phone),
};
export const hudSizes = (kind: HudLayoutKind): HudSizes => inStagePixels[kind];

/** The most kinds of weapon that get a row. */
export const MOST_WEAPON_ROWS = 9;
/** The rows of the weapon panel: one for each kind of primary weapon, one for all secondary ones. */
export const weaponRowCount = (tank: Pick<Tank, 'guns'>) =>
  Math.min(MOST_WEAPON_ROWS, weaponRows(tank).length) + (secondaryRate(tank) > 0 ? 1 : 0);
/** How high the weapon panel is with this many rows. */
export function weaponsHeight(kind: HudLayoutKind, rows: number): number {
  const { top, line, space, bar, between } = hudSizes(kind).weapons,
    shown = Math.max(1, Math.min(MOST_WEAPON_ROWS + 1, rows || 1));
  return 2 * top + shown * (line + space + bar + between) - between;
}

/** How wide the tank's name may be so that it ends clear of a count `countWidth` wide. */
export function nameRoom(kind: HudLayoutKind, width: number, countWidth: number): number {
  const { bars, gap } = hudSizes(kind);
  return Math.max(0, width - 2 * bars.side - countWidth - gap);
}

/** Letters never get smaller than this part of their size to fit. */
const LEAST_TEXT = 0.8;
/** The size at which a line `wide` at `size` fits in `room`: `size`, or a little smaller. */
export const fittingText = (size: number, wide: number, room: number): number =>
  wide <= room ? size : size * Math.max(LEAST_TEXT, room / wide);

/** The name as it is, or cut short with an ellipsis so that `measure` of it is at most `room`. */
export function clipName(name: string, room: number, measure: (text: string) => number): string {
  if (measure(name) <= room) return name;
  // By code point, so that no character is cut in half.
  const letters = Array.from(name);
  let kept = 0,
    over = letters.length;
  while (over - kept > 1) {
    const middle = (kept + over) >> 1;
    if (measure(`${letters.slice(0, middle).join('')}…`) <= room) kept = middle;
    else over = middle;
  }
  return `${letters.slice(0, kept).join('')}…`;
}
