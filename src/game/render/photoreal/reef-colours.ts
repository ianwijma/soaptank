// The reef's colours per depth step (sRGB, 0..1), shallow first: measured on the whole-reef renders
// of steps A-1 to A-5 (backgrounds3/reef3.py + post3.py, round 5), step 0 and 1 then set by hand.

export interface ReefSandColours {
  /** The open sand's darker patches: the mean of the render's darkest fifth of open sand. */
  dark: readonly [number, number, number];
  /** Its lighter patches: the mean of its brightest tenth. */
  light: readonly [number, number, number];
  /**
   * The reef's mean colour at this step. The pieces are rendered in A-1's light: they are tinted
   * by this against step 0's.
   */
  key: readonly [number, number, number];
  /**
   * How strongly the sun shows in the water at this depth: the moving caustics and the light rays
   * (the bake has none of its own). The render's own caustic share per step, 0.7 to 0, times 1.4.
   */
  caustics: number;
  /**
   * How much the water veils the floor at this depth (a share toward its dark sand colour): the
   * pieces are rendered in A-1's clear water and keep their colours otherwise.
   */
  haze: number;
}

export const REEF_SAND_COLOURS: readonly ReefSandColours[] = [
  {
    // set by hand (decision 251): warm pale cream in the light, a little darker and cooler in the
    // darker patches (the bake's averages come out grey-green); the blue-green is the reef's
    // shade (SHADE_TINT in reef.ts)
    dark: [0.47, 0.565, 0.54],
    light: [0.68, 0.645, 0.54],
    key: [0.3822, 0.4331, 0.4065],
    caustics: 1,
    haze: 0,
  },
  {
    // round 4's, warmed toward A-1's cream by hand
    dark: [0.1397, 0.3348, 0.338],
    light: [0.2886, 0.5018, 0.5012],
    key: [0.1604, 0.3612, 0.3719],
    caustics: 0.77,
    haze: 0.22,
  },
  // Steps 2 to 4 set by hand (round 6): the bake's own colours went nearly black from A-4 on, so
  // the reef was gone at depth 40. Now four even steps: blue-green, blue, deep blue with the reef's
  // shapes and muted colour and a weak light from above, then the dark with faint silhouettes.
  {
    dark: [0.085, 0.19, 0.29],
    light: [0.14, 0.28, 0.39],
    key: [0.15, 0.25, 0.33],
    caustics: 0.35,
    haze: 0.28,
  },
  {
    dark: [0.045, 0.12, 0.215],
    light: [0.085, 0.185, 0.3],
    key: [0.12, 0.21, 0.3],
    caustics: 0.16,
    haze: 0.3,
  },
  {
    dark: [0.012, 0.042, 0.088],
    light: [0.022, 0.065, 0.125],
    key: [0.06, 0.1, 0.16],
    caustics: 0,
    haze: 0.32,
  },
];

/**
 * How strongly the reef's bioluminescence shows per depth step (A-1 to A-5): soft spots on the
 * pieces, only in the deep.
 */
export const REEF_GLOW = [0, 0, 0, 0.3, 1] as const;
