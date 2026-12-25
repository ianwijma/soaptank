// How the parts of the kit are coloured: a tank bubble without its blue. In the menus it is "Smoked",
// over dark water; in the game it is "Clear", so that as much of the arena as can be stays in sight.
export type Colour = readonly [number, number, number];
type Cover = readonly [...Colour, number];
export interface Look {
  /** Colour and cover in the middle and at the edge. */
  inner: Cover;
  outer: Cover;
  edge: Colour;
  /** The light that went through it. */
  glow: Colour;
  /** How golden its edge is. */
  warm: number;
  /** How far the sides bow out, and how much it wobbles, CSS pixels. */
  bow: number;
  jelly: number;
  /** Corner radius; left out for fully round ends. */
  corner?: number;
}

const WATER: Look = {
  inner: [0.07, 0.2, 0.24, 0.66],
  outer: [0.05, 0.15, 0.19, 0.8],
  edge: [0.74, 0.86, 0.9],
  glow: [0.74, 0.86, 0.9],
  warm: 0,
  bow: 1.5,
  jelly: 3,
};
export const SMOKED = {
  water: WATER,
  panel: {
    ...WATER,
    inner: [0.06, 0.17, 0.21, 0.72],
    outer: [0.05, 0.14, 0.18, 0.82],
    bow: 7,
    corner: 60,
  },
  sun: {
    ...WATER,
    inner: [0.96, 0.87, 0.64, 0.95],
    outer: [0.87, 0.72, 0.44, 0.95],
    glow: [1, 0.93, 0.7],
    warm: 0.2,
  },
  danger: {
    ...WATER,
    inner: [0.66, 0.27, 0.33, 0.92],
    outer: [0.5, 0.17, 0.24, 0.94],
    glow: [1, 0.66, 0.74],
  },
  foe: {
    ...WATER,
    inner: [0.9, 0.6, 0.64, 0.94],
    outer: [0.78, 0.44, 0.5, 0.94],
    glow: [1, 0.8, 0.84],
  },
  /** Selected, but still see-through. */
  chosen: { ...WATER, warm: 1 },
  /** An empty tube. */
  tube: {
    ...WATER,
    inner: [0.01, 0.07, 0.09, 0.42],
    outer: [0.01, 0.05, 0.07, 0.6],
    bow: 0,
    jelly: 1.5,
  },
} satisfies Record<string, Look>;
const clear = (look: Look, middle: number, side: number): Look => ({
  ...look,
  inner: [0.05, 0.16, 0.2, middle],
  outer: [0.05, 0.16, 0.2, side],
  edge: [0.88, 0.95, 0.98],
});
/** What is full of colour stays as it is; style.css dims what lies behind a clear panel. */
export const CLEAR: Record<keyof typeof SMOKED, Look> = {
  ...SMOKED,
  water: clear(SMOKED.water, 0.42, 0.5),
  panel: clear(SMOKED.panel, 0.16, 0.3),
  chosen: clear(SMOKED.chosen, 0.42, 0.5),
  tube: {
    ...clear(SMOKED.tube, 0.3, 0.42),
    inner: [0.01, 0.07, 0.09, 0.3],
    outer: [0.01, 0.06, 0.08, 0.42],
  },
};
export const LIQUID = {
  sun: [0.93, 0.79, 0.5],
  blue: [0.5, 0.72, 0.86],
  green: [0.55, 0.76, 0.58],
  foe: [0.84, 0.48, 0.54],
} satisfies Record<string, Colour>;
