import type { FoamSeat } from './menu-foam';

/** The buttons of the win screen, in the order the keyboard walks them (decision 312, "Trophy"). */
export type WinButton = 'continue' | 'menu';

/** The winning tank in the large bubble, the buttons at its right. */
const WIDE: readonly FoamSeat[] = [
  { id: 'tank', x: 0, y: 0, r: 190, button: true },
  { id: 'continue', x: 242, y: -20, r: 96, button: true, warm: true },
  { id: 'menu', x: 202, y: 118, r: 66, button: true },
  // Small foam that is only there to pop.
  { id: 'suds-0', x: 158, y: -130, r: 34 },
  { id: 'suds-1', x: -178, y: 96, r: 28 },
  { id: 'suds-2', x: -190, y: -70, r: 22 },
  { id: 'suds-3', x: 286, y: 82, r: 26 },
];
/** The same in a view taller than wide: the buttons under it. */
const TALL: readonly FoamSeat[] = [
  { id: 'tank', x: 0, y: -30, r: 172, button: true },
  { id: 'continue', x: -72, y: 184, r: 84, button: true, warm: true },
  { id: 'menu', x: 82, y: 180, r: 66, button: true },
  { id: 'suds-0', x: 148, y: 110, r: 24 },
  { id: 'suds-1', x: -158, y: 96, r: 22 },
  { id: 'suds-2', x: 8, y: 236, r: 20 },
];

/** Room round the lump for its soft edge and for the droplets of what bursts, CSS pixels. */
const ROOM = 70;
/** Between the words and the lump. */
const GAP = 24;

/**
 * Where the lump, the tank in it and the words lie in a view of this size, CSS pixels. The words stand
 * over the lump; in a low view, as on a phone on its side, beside it.
 */
export function winLayout(width: number, height: number) {
  const beside = height < 500 && width > height,
    seats = !beside && width < height * 0.9 ? TALL : WIDE,
    left = Math.min(...seats.map(({ x, r }) => x - r)),
    right = Math.max(...seats.map(({ x, r }) => x + r)),
    top = Math.min(...seats.map(({ y, r }) => y - r)),
    bottom = Math.max(...seats.map(({ y, r }) => y + r)),
    small = beside || width < 600,
    // The most the words take: on a phone two lines of heading and three of text, else one and three.
    wordsHeight = small ? 165 : 140,
    // Clear of a notch at the side.
    side = 50,
    room = beside
      ? Math.min((height - 24) / (bottom - top), ((width - 2 * side) * 0.55) / (right - left))
      : Math.min(
          (width - 20) / (right - left),
          (height - wordsHeight - GAP - 40) / (bottom - top),
          1.25,
        ),
    scale = Math.max(0.5, room),
    lumpWidth = (right - left) * scale,
    lumpHeight = (bottom - top) * scale,
    lumpTop = beside
      ? (height - lumpHeight) / 2
      : (height - wordsHeight - GAP - lumpHeight) / 2 + wordsHeight + GAP,
    x = (beside ? side : (width - lumpWidth) / 2) - left * scale,
    y = lumpTop - top * scale,
    tank = seats[0]!,
    wordsLeft = beside ? side + lumpWidth + GAP : 20;
  return {
    seats,
    scale,
    x,
    y,
    picture: {
      left: x + left * scale - ROOM,
      top: lumpTop - ROOM,
      width: lumpWidth + 2 * ROOM,
      height: lumpHeight + 2 * ROOM,
    },
    /** The box the tank's picture fills: its corners touch the bubble, and its edge is always clear. */
    tank: {
      x: x + tank.x * scale,
      y: y + tank.y * scale,
      width: tank.r * scale * 1.64,
      height: tank.r * scale * 1.3,
    },
    words: {
      beside,
      left: wordsLeft,
      width: Math.max(0, width - wordsLeft - (beside ? side : 20)),
      /** Their middle beside the lump, else their bottom. */
      y: beside ? height / 2 : lumpTop - GAP,
      // On one line where they stand over a wide lump: it is about 17 times its size long.
      heading: small ? Math.min(beside ? 25 : 31, width * 0.078) : Math.min(44, (width - 40) / 18),
      text: small ? (beside ? 14 : 15) : 17,
    },
  };
}
