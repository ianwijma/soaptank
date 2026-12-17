// The reef's sand colours per depth step (sRGB, 0..1), shallow first, as baked by
// design/photoreal-lab/ingame/export_reef.py (it prints them; copy them here after a new bake).

export interface ReefSandColours {
  /** The sand tile's mean: its caustics are laid on as differences from it. */
  mean: readonly [number, number, number];
  /**
   * The open sand's darker, blue-green patches. A-1's are set by hand to the pale teal of its
   * shaded water (the bake's average of the darkest sand came out grey).
   */
  dark: readonly [number, number, number];
  /**
   * Its lighter patches. The two shallow steps' are warmed by hand toward the cream of A-1's
   * sunlit sand, which the bake's averaging greys a little.
   */
  light: readonly [number, number, number];
  /** The key tile's mean, for its contrast-keeping blend. */
  key: readonly [number, number, number];
  /** How strongly the sand tile's caustics (the light network) show. */
  caustics: number;
}

export const REEF_SAND_COLOURS: readonly ReefSandColours[] = [
  {
    mean: [0.5257, 0.5836, 0.5403],
    dark: [0.4, 0.55, 0.55],
    light: [0.68, 0.645, 0.54],
    key: [0.3671, 0.4205, 0.3968],
    caustics: 1.4,
  },
  {
    mean: [0.208, 0.4723, 0.5003],
    dark: [0.1397, 0.3348, 0.338],
    light: [0.2886, 0.5018, 0.5012],
    key: [0.1539, 0.3523, 0.3624],
    caustics: 0.8,
  },
  {
    mean: [0.0923, 0.1612, 0.2786],
    dark: [0.0559, 0.1051, 0.1831],
    light: [0.1004, 0.1729, 0.2981],
    key: [0.0631, 0.115, 0.2011],
    caustics: 0.8,
  },
  {
    mean: [0.0102, 0.0899, 0.1514],
    dark: [0.0084, 0.0593, 0.0987],
    light: [0.0117, 0.0969, 0.162],
    key: [0.0092, 0.0664, 0.1105],
    caustics: 0.8,
  },
  {
    mean: [0.0066, 0.051, 0.1086],
    dark: [0.0063, 0.0321, 0.0682],
    light: [0.0072, 0.0564, 0.1167],
    key: [0.0065, 0.0375, 0.0775],
    caustics: 0.8,
  },
];

/**
 * How much of the key tile is reef at each strength threshold (the bake's table): a texel shows
 * reef where its strength is above the threshold.
 */
export const REEF_SHARE_AT: readonly (readonly [number, number])[] = [
  [0, 0.825],
  [0.1, 0.452],
  [0.2, 0.43],
  [0.3, 0.404],
  [0.4, 0.367],
  [0.5, 0.313],
  [0.6, 0.239],
  [0.7, 0.113],
  [0.8, 0],
  [0.9, 0],
  [0.95, 0],
];
