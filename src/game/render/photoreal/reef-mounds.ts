// The reef's coral mounds and sand, as baked by design/photoreal-lab/ingame/export_reef.py (it
// prints these numbers; copy them here after a new bake). The same for all five depth steps: the
// key pictures share one scene and camera.

/** One mound in the coral atlas `reef-<i>.webp`. */
export interface ReefMound {
  /** Its box in the atlas, in texels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The same box's size in the key picture, in its pixels (so in game at its own size). */
  sourceW: number;
  sourceH: number;
}

export const REEF_MOUNDS: readonly ReefMound[] = [
  { x: 806, y: 515, w: 201, h: 156, sourceW: 220, sourceH: 171 },
  { x: 0, y: 515, w: 455, h: 454, sourceW: 499, sourceH: 498 },
  { x: 0, y: 0, w: 466, h: 507, sourceW: 512, sourceH: 557 },
  { x: 474, y: 0, w: 547, h: 506, sourceW: 601, sourceH: 556 },
  { x: 463, y: 515, w: 335, h: 277, sourceW: 368, sourceH: 304 },
];

/** The sand tiles' mean colours (sRGB, 0..1), shallow first. */
export const REEF_SAND_MEANS: readonly (readonly [number, number, number])[] = [
  [0.5257, 0.5836, 0.5403],
  [0.208, 0.4723, 0.5003],
  [0.0923, 0.1612, 0.2786],
  [0.0102, 0.0899, 0.1514],
  [0.0066, 0.051, 0.1086],
];
