/**
 * How the parts of the UI kit are coloured (decision 294): the film of a tank bubble without its
 * blue. In the menus the kit is "smoked", over dark water; in the game it is "clear", so that as much
 * of the arena as can be stays in sight. What is full of colour looks the same in both.
 *
 * A part is always one smooth bubble with a pale edge. A tank is a lump of many small clear bubbles
 * with a blue or red one: that difference keeps the two apart, so no part gets a team's colour as its
 * edge, and none is built from a string of bubbles.
 */
export type KitColour = readonly [red: number, green: number, blue: number];
type Cover = readonly [...KitColour, alpha: number];
export type KitWater = 'smoked' | 'clear';
export type KitTone = 'water' | 'panel' | 'window' | 'sun' | 'danger' | 'tube' | 'well';

export interface KitLook {
  /** Colour and cover in the middle and at the edge. */
  readonly inner: Cover;
  readonly outer: Cover;
  readonly edge: KitColour;
  /** How golden the edge is, 0 to 1. */
  readonly warm: number;
  /** How far the sides bow out and how far a touch makes them wobble, CSS pixels. */
  readonly bow: number;
  readonly jelly: number;
  /** The corner radius, CSS pixels; left out for fully round ends. */
  readonly corner?: number;
}

const water: KitLook = {
  inner: [0.07, 0.2, 0.24, 0.66],
  outer: [0.05, 0.15, 0.19, 0.8],
  edge: [0.74, 0.86, 0.9],
  warm: 0,
  bow: 1.5,
  jelly: 3,
};
/** The empty part of a switch, a choice or a field. */
const tube: KitLook = {
  ...water,
  inner: [0.01, 0.07, 0.09, 0.42],
  outer: [0.01, 0.05, 0.07, 0.6],
  bow: 0,
  jelly: 1.5,
};
/** A window over a screen: the roundest there is. */
const window: KitLook = {
  ...water,
  inner: [0.06, 0.17, 0.21, 0.72],
  outer: [0.05, 0.14, 0.18, 0.82],
  bow: 7,
  corner: 44,
};
const smoked: Record<KitTone, KitLook> = {
  water,
  window,
  /** A part of a screen, full to its corners: they are smaller, so that they leave its text alone. */
  panel: { ...window, bow: 4, corner: 26 },
  /** Selected, or the main action. */
  sun: {
    ...water,
    inner: [0.96, 0.87, 0.64, 0.95],
    outer: [0.87, 0.72, 0.44, 0.95],
    warm: 0.2,
  },
  danger: { ...water, inner: [0.66, 0.27, 0.33, 0.92], outer: [0.5, 0.17, 0.24, 0.94] },
  tube,
  /** A tube with room for more than a line: a text box, a list, a picture. */
  well: { ...tube, corner: 22 },
};
const clear = (look: KitLook, inner: Cover, outer: Cover): KitLook => ({
  ...look,
  inner,
  outer,
  edge: [0.88, 0.95, 0.98],
});

export const KIT_LOOKS: Record<KitWater, Record<KitTone, KitLook>> = {
  smoked,
  clear: {
    ...smoked,
    water: clear(water, [0.05, 0.16, 0.2, 0.42], [0.05, 0.16, 0.2, 0.5]),
    // `kit.css` dims and blurs what lies behind a clear panel, so its text stays readable.
    // It hardly bows: the blur ends at the panel's box, and past it the sand would show undimmed.
    window: { ...clear(window, [0.05, 0.16, 0.2, 0.16], [0.05, 0.16, 0.2, 0.3]), bow: 1.5 },
    panel: { ...clear(smoked.panel, [0.05, 0.16, 0.2, 0.16], [0.05, 0.16, 0.2, 0.3]), bow: 1.5 },
    tube: clear(smoked.tube, [0.01, 0.07, 0.09, 0.3], [0.01, 0.06, 0.08, 0.42]),
    well: clear(smoked.well, [0.01, 0.07, 0.09, 0.3], [0.01, 0.06, 0.08, 0.42]),
  },
};
