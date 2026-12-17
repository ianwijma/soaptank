// The reef's sand colours per depth step (sRGB, 0..1), shallow first, as baked by
// design/photoreal-lab/ingame/export_reef.py (it prints them; copy them here after a new bake).

export interface ReefSandColours {
  /** The open sand's darker patches: the mean of the key tile's darkest fifth of open sand. */
  dark: readonly [number, number, number];
  /** Its lighter patches: the mean of its brightest tenth. */
  light: readonly [number, number, number];
  /** The key tile's mean, for its contrast-keeping blend. */
  key: readonly [number, number, number];
  /**
   * How strongly the sun shows in the water at this depth: the moving caustics and the light rays
   * (the bake has none of its own). The render's own caustic share per step, 0.7 to 0, times 1.4.
   */
  caustics: number;
}

export const REEF_SAND_COLOURS: readonly ReefSandColours[] = [
  {
    // set by hand so the sand, with its caustics, has A-1's own mean (0.54, 0.59, 0.54): teal in
    // the shade, cream in the light (the bake's averages come out grey)
    dark: [0.42, 0.51, 0.5],
    light: [0.62, 0.615, 0.53],
    key: [0.3752, 0.4279, 0.4031],
    caustics: 1,
  },
  {
    dark: [0.1436, 0.3589, 0.3737],
    light: [0.2399, 0.508, 0.5406],
    key: [0.1571, 0.3574, 0.3687],
    caustics: 0.77,
  },
  {
    dark: [0.0611, 0.1144, 0.2044],
    light: [0.1016, 0.1749, 0.3028],
    key: [0.0642, 0.1175, 0.205],
    caustics: 0.35,
  },
  {
    dark: [0.0061, 0.0643, 0.1091],
    light: [0.0113, 0.0974, 0.1654],
    key: [0.0073, 0.0678, 0.1128],
    caustics: 0,
  },
  {
    dark: [0.003, 0.0346, 0.0761],
    light: [0.0039, 0.0557, 0.1185],
    key: [0.0033, 0.038, 0.0794],
    caustics: 0,
  },
];

/**
 * How much of the key tile is reef at each strength threshold (the bake's table): a texel shows
 * reef where its strength is above the threshold.
 */
export const REEF_SHARE_AT: readonly (readonly [number, number])[] = [
  [0, 0.429],
  [0.1, 0.36],
  [0.2, 0.336],
  [0.3, 0.319],
  [0.4, 0.276],
  [0.5, 0.249],
  [0.6, 0.002],
  [0.7, 0.001],
  [0.8, 0],
  [0.9, 0],
  [0.95, 0],
];
